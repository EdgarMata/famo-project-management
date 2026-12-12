"""Password policy validation and Argon2id hashing/verification service."""

import secrets

from argon2 import PasswordHasher, Type
from argon2.exceptions import InvalidHashError, VerificationError, VerifyMismatchError

from app.core.config import Settings


class PasswordPolicyError(ValueError):
    """Raised when a candidate password violates the configured password policy."""


def validate_password_policy(
    password: str,
    *,
    settings: Settings,
    username: str | None = None,
) -> None:
    """Validate password length and safety without silent truncation or arbitrary composition rules.

    Policy aligns with NIST SP 800-63B / OWASP guidelines for password-only auth (without MFA):
    - Minimum length >= 12 characters (supports long passphrases).
    - Maximum length <= 128 characters (prevents DoS without silent truncation).
    - Rejects blank/whitespace-only passwords, null bytes, control chars, and username equality.
    """
    if not isinstance(password, str):
        raise PasswordPolicyError("A palavra-passe é obrigatória.")

    if "\x00" in password:
        raise PasswordPolicyError("A palavra-passe contém caracteres nulos inválidos.")

    if any(ord(ch) < 32 or ord(ch) == 127 for ch in password):
        raise PasswordPolicyError("A palavra-passe não pode conter caracteres de controlo.")

    if len(password) < settings.auth_password_min_length:
        raise PasswordPolicyError(
            f"A palavra-passe deve ter pelo menos {settings.auth_password_min_length} caracteres."
        )

    if len(password) > settings.auth_password_max_length:
        raise PasswordPolicyError(
            f"A palavra-passe não pode exceder {settings.auth_password_max_length} caracteres."
        )

    if not password.strip():
        raise PasswordPolicyError("A palavra-passe não pode conter apenas espaços em branco.")

    if username is not None and password.strip().lower() == username.strip().lower():
        raise PasswordPolicyError(
            "A palavra-passe não pode ser igual ao nome de utilizador."
        )


class PasswordService:
    """Argon2id password hashing, verification, rehash detection, and timing mitigation."""

    def __init__(self, settings: Settings) -> None:
        self._settings = settings
        self._hasher = PasswordHasher(
            time_cost=settings.auth_argon2_time_cost,
            memory_cost=settings.auth_argon2_memory_cost,
            parallelism=settings.auth_argon2_parallelism,
            hash_len=32,
            salt_len=16,
            type=Type.ID,
        )
        # Precomputed dummy Argon2id hash with identical cost parameters to reduce
        # timing differences between existing and non-existent accounts during login.
        self._dummy_hash = self._hasher.hash(secrets.token_urlsafe(24))

    def hash_password(self, password: str, *, username: str | None = None) -> str:
        """Validate password policy and produce an Argon2id PHC hash with random salt."""
        validate_password_policy(password, settings=self._settings, username=username)
        return self._hasher.hash(password)

    def verify_password(self, stored_hash: str, candidate_password: str) -> bool:
        """Verify candidate password against an Argon2id hash safely."""
        if not candidate_password or len(candidate_password) > self._settings.auth_password_max_length:
            # Always perform constant-cost dummy verification to avoid fast-fail timing oracle.
            self.verify_dummy_password()
            return False
        try:
            return bool(self._hasher.verify(stored_hash, candidate_password))
        except (VerifyMismatchError, VerificationError, InvalidHashError):
            return False

    def verify_dummy_password(self) -> None:
        """Execute a constant-cost Argon2id verification against the dummy hash."""
        try:
            self._hasher.verify(self._dummy_hash, "dummy-timing-equalization-probe")
        except (VerifyMismatchError, VerificationError, InvalidHashError):
            return

    def needs_rehash(self, stored_hash: str) -> bool:
        """Return True when the stored hash uses outdated Argon2id parameters."""
        try:
            return bool(self._hasher.check_needs_rehash(stored_hash))
        except InvalidHashError:
            return True
