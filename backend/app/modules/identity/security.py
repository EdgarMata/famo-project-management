"""Username normalization, display name validation, and opaque session token helpers."""

import hashlib
import re
import secrets
import unicodedata

# Canonical lowercase ASCII username: starts with letter/digit, 3..64 chars, allows . _ -
_USERNAME_PATTERN = re.compile(r"^[a-z0-9][a-z0-9._-]{2,63}$")
_OPAQUE_TOKEN_BYTES = 32  # 256 bits of cryptographic entropy


def normalize_username(raw_username: str) -> str:
    """Normalize a username deterministically (NFKC, strip, lowercase) and validate format."""
    if not isinstance(raw_username, str):
        raise ValueError("O nome de utilizador deve ser uma cadeia de texto.")

    normalized = unicodedata.normalize("NFKC", raw_username).strip().lower()
    if not _USERNAME_PATTERN.match(normalized):
        raise ValueError(
            "O nome de utilizador deve ter entre 3 e 64 caracteres, começar por letra "
            "ou dígito e conter apenas letras minúsculas sem acentos, dígitos, '.', '_' ou '-'."
        )
    return normalized


def normalize_username_for_lookup(raw_username: str) -> str:
    """Normalize a login candidate without revealing format rules on invalid input."""
    return unicodedata.normalize("NFKC", raw_username).strip().lower()


def validate_display_name(raw_display_name: str) -> str:
    """Trim and validate a user's human-readable display name."""
    if not isinstance(raw_display_name, str):
        raise ValueError("O nome de apresentação deve ser uma cadeia de texto.")

    cleaned = unicodedata.normalize("NFKC", raw_display_name).strip()
    if not cleaned or len(cleaned) > 120:
        raise ValueError("O nome de apresentação deve ter entre 1 e 120 caracteres.")
    if any(ord(ch) < 32 for ch in cleaned):
        raise ValueError("O nome de apresentação contém caracteres de controlo inválidos.")
    return cleaned


def generate_opaque_token() -> str:
    """Generate a cryptographically secure 256-bit URL-safe opaque token without PII."""
    return secrets.token_urlsafe(_OPAQUE_TOKEN_BYTES)


def digest_opaque_token(raw_token: str) -> str:
    """Derive a deterministic 64-character hex SHA-256 digest for database storage."""
    return hashlib.sha256(raw_token.encode("utf-8")).hexdigest()
