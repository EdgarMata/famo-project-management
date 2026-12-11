"""Authentication for the single administrator of the private installation."""

import getpass
import hmac
import os
import re
import secrets
import sys
import time
from dataclasses import dataclass, field
from ipaddress import ip_address
from pathlib import Path
from threading import Lock

from argon2 import PasswordHasher, Type, extract_parameters
from argon2.exceptions import InvalidHashError, VerifyMismatchError


SESSION_COOKIE = "__Host-famo-session"
LOGIN_COOKIE = "__Host-famo-login"
SESSION_SECONDS = 8 * 60 * 60
LOGIN_SECONDS = 15 * 60
LOGIN_ATTEMPTS = 5
PASSWORD_MIN_CHARS = 16
PASSWORD_MAX_BYTES = 1024
LOGIN_SCHEMA = """
CREATE TABLE IF NOT EXISTS private_sessions (
 digest TEXT PRIMARY KEY, expires_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS private_login_limit (
 id INTEGER PRIMARY KEY CHECK(id = 1), started_at INTEGER NOT NULL,
 failures INTEGER NOT NULL);
"""

HASHER = PasswordHasher()
TOKEN_PATTERN = re.compile(r"[A-Za-z0-9_-]{43}")
USERNAME_PATTERN = re.compile(r"[a-zA-Z0-9_.@-]{1,64}")
HOST_LABEL = re.compile(r"[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?")


@dataclass(frozen=True)
class PrivateConfig:
    host: str
    proxy_ip: str
    username: str
    password_hash: str = field(repr=False)

    @classmethod
    def from_environment(cls):
        origin = os.environ.get("FAMO_PUBLIC_ORIGIN", "")
        host = origin.removeprefix("https://")
        labels = host.split(".")
        if (
            origin != f"https://{host}"
            or len(host) > 253
            or len(labels) < 2
            or not all(HOST_LABEL.fullmatch(label) for label in labels)
            or labels[-1].isdigit()
        ):
            raise RuntimeError("FAMO_PUBLIC_ORIGIN deve ser https:// seguido do domínio público.")
        try:
            proxy_ip = ip_address(os.environ.get("FAMO_PROXY_IP", ""))
        except ValueError:
            raise RuntimeError("FAMO_PROXY_IP deve conter um único endereço IP do proxy.") from None
        if proxy_ip.is_loopback or proxy_ip.is_unspecified or proxy_ip.is_multicast:
            raise RuntimeError("FAMO_PROXY_IP deve ser o endereço do proxy na rede Docker.")

        username = os.environ.get("FAMO_ADMIN_USERNAME", "")
        if not USERNAME_PATTERN.fullmatch(username):
            raise RuntimeError("FAMO_ADMIN_USERNAME deve conter entre 1 e 64 caracteres válidos.")
        try:
            password_hash = Path(os.environ["FAMO_ADMIN_PASSWORD_FILE"]).read_text(
                encoding="utf-8"
            ).strip()
            parameters = extract_parameters(password_hash)
        except (KeyError, OSError, UnicodeError, InvalidHashError, ValueError):
            raise RuntimeError("FAMO_ADMIN_PASSWORD_FILE deve conter um hash Argon2id válido.") from None
        if (
            parameters.type != Type.ID
            or parameters.version != 19
            or parameters.memory_cost < 19456
            or parameters.time_cost < 2
            or parameters.salt_len < 16
            or parameters.hash_len < 32
        ):
            raise RuntimeError("Gere um novo hash com python -m backend.private_auth.")
        return cls(host, str(proxy_ip), username, password_hash)

    @property
    def origin(self):
        return f"https://{self.host}"


def new_token():
    return secrets.token_urlsafe(32)


def valid_token(token):
    return bool(token and TOKEN_PATTERN.fullmatch(token))


def csrf_matches(expected, submitted):
    # CSRF secrets are ASCII. Reject non-ASCII input before compare_digest.
    return bool(submitted and submitted.isascii() and hmac.compare_digest(expected, submitted))


class PrivateAuth:
    def __init__(self, config, connect):
        self.config = config
        self.connect = connect
        self.login_lock = Lock()

    def session_digest(self, token):
        # Changing the configured username or password hash revokes old sessions.
        key = self.config.password_hash.encode()
        return hmac.digest(key, f"{self.config.username}:{token}".encode(), "sha256").hex()

    def active_session(self, token):
        if not valid_token(token):
            return False
        with self.connect() as conn:
            return conn.execute(
                "SELECT 1 FROM private_sessions WHERE digest = ? AND expires_at > ?",
                (self.session_digest(token), int(time.time())),
            ).fetchone() is not None

    @staticmethod
    def csrf_token(token):
        return hmac.digest(token.encode(), b"famo-form-csrf", "sha256").hex()

    def login(self, username, password, previous_session):
        # One process and one account. Check the persisted limit before running Argon2.
        with self.login_lock:
            now = int(time.time())
            with self.connect() as conn:
                row = conn.execute(
                    "SELECT started_at, failures FROM private_login_limit WHERE id = 1"
                ).fetchone()
            start, failures = row if row and now < row[0] + LOGIN_SECONDS else (now, 0)
            if failures >= LOGIN_ATTEMPTS:
                return None, start + LOGIN_SECONDS - now

            try:
                verified = HASHER.verify(self.config.password_hash, password)
            except VerifyMismatchError:
                verified = False
            username_ok = hmac.compare_digest(username.encode(), self.config.username.encode())
            if not (verified and username_ok):
                with self.connect() as conn:
                    conn.execute(
                        "INSERT INTO private_login_limit VALUES (1, ?, ?) "
                        "ON CONFLICT(id) DO UPDATE SET started_at = excluded.started_at, "
                        "failures = excluded.failures",
                        (start, failures + 1),
                    )
                return None, 0

            token = new_token()
            with self.connect() as conn:
                conn.execute("DELETE FROM private_login_limit")
                conn.execute("DELETE FROM private_sessions WHERE expires_at <= ?", (now,))
                if valid_token(previous_session):
                    conn.execute(
                        "DELETE FROM private_sessions WHERE digest = ?",
                        (self.session_digest(previous_session),),
                    )
                conn.execute(
                    "INSERT INTO private_sessions VALUES (?, ?)",
                    (self.session_digest(token), now + SESSION_SECONDS),
                )
            return token, 0

    def revoke(self, token):
        if valid_token(token):
            with self.connect() as conn:
                conn.execute("DELETE FROM private_sessions WHERE digest = ?", (self.session_digest(token),))


def main():
    if len(sys.argv) != 2:
        raise SystemExit("Utilização: python -m backend.private_auth CAMINHO_DO_HASH")
    if not sys.stdin.isatty():
        raise SystemExit("Corra este comando num terminal interativo.")
    password = getpass.getpass("Palavra-passe do administrador: ")
    if len(password) < PASSWORD_MIN_CHARS or len(password.encode()) > PASSWORD_MAX_BYTES:
        raise SystemExit("Use pelo menos 16 caracteres e um máximo de 1024 bytes.")
    if password != getpass.getpass("Confirme a palavra-passe: "):
        raise SystemExit("As palavras-passe não coincidem.")
    digest = HASHER.hash(password)
    with os.fdopen(os.open(sys.argv[1], os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600),
                   "w", encoding="utf-8") as handle:
        handle.write(digest + "\n")


if __name__ == "__main__":
    main()
