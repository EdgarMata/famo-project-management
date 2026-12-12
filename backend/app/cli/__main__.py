"""Local administrative CLI (`python -m app.cli create-user`).

Reads passwords exclusively through protected interactive prompt (`getpass`) or stdin
(`--password-stdin`), never as command-line arguments, and never prints passwords, hashes,
or tokens.
"""

import argparse
from collections.abc import Sequence
import getpass
import logging
import sys

from app.core.config import Settings
from app.core.logging import configure_logging
from app.db.engine import create_db_engine
from app.db.session import create_session_factory, transactional_session
from app.modules.identity.password import PasswordPolicyError, PasswordService
from app.modules.identity.service import DuplicateUsernameError, create_user

logger = logging.getLogger("app.auth")


def _read_password(*, from_stdin: bool) -> str:
    if from_stdin:
        raw = sys.stdin.readline()
        return raw.rstrip("\r\n")

    password = getpass.getpass("Palavra-passe: ")
    confirm = getpass.getpass("Confirmar palavra-passe: ")
    if password != confirm:
        raise ValueError("As palavras-passe introduzidas não coincidem.")
    return password


def _build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog="python -m app.cli",
        description="Ferramentas administrativas locais da plataforma FAMO.",
    )
    subparsers = parser.add_subparsers(dest="command", required=True)

    create_parser = subparsers.add_parser(
        "create-user",
        help="Criar uma conta de utilizador local de forma segura (sem password na linha de comandos).",
    )
    create_parser.add_argument(
        "--username",
        help="Nome de utilizador (normalizado para minúsculas; solicitado se omitido).",
    )
    create_parser.add_argument(
        "--display-name",
        help="Nome de apresentação do utilizador (solicitado se omitido).",
    )
    create_parser.add_argument("--superadmin", action="store_true", help="Conceder administração da aplica??o.")
    create_parser.add_argument(
        "--inactive",
        action="store_true",
        help="Criar a conta no estado inativo.",
    )
    create_parser.add_argument(
        "--password-stdin",
        action="store_true",
        help="Ler a palavra-passe a partir de stdin (sem exposição em argumentos CLI).",
    )
    subparsers.add_parser("seed-test-catalogue", help="Criar apenas o artigo sintético de ensaio.")
    return parser


def _cmd_create_user(args: argparse.Namespace, settings: Settings) -> int:
    if not settings.is_database_configured:
        print(
            "ERRO: Configuração PostgreSQL em falta (defina POSTGRES_HOST, POSTGRES_DB, "
            "POSTGRES_USER e POSTGRES_PASSWORD).",
            file=sys.stderr,
        )
        return 1

    username = args.username if args.username is not None else input("Nome de utilizador: ")
    display_name = (
        args.display_name if args.display_name is not None else input("Nome de apresentação: ")
    )

    try:
        password = _read_password(from_stdin=bool(args.password_stdin))
    except (EOFError, KeyboardInterrupt):
        print("\nOperação cancelada.", file=sys.stderr)
        return 130
    except ValueError as exc:
        print(f"ERRO: {exc}", file=sys.stderr)
        return 1

    engine = create_db_engine(settings)
    if engine is None:
        print("ERRO: Não foi possível inicializar o motor PostgreSQL.", file=sys.stderr)
        return 1

    session_factory = create_session_factory(engine)
    password_service = PasswordService(settings)

    try:
        with transactional_session(session_factory) as db:
            user = create_user(
                db,
                username=username,
                display_name=display_name,
                password=password,
                password_service=password_service,
                active=not bool(args.inactive),
                is_superadmin=args.superadmin,
            )
    except (DuplicateUsernameError, PasswordPolicyError, ValueError) as exc:
        print(f"ERRO: {exc}", file=sys.stderr)
        return 1
    finally:
        engine.dispose()

    logger.info(
        "Utilizador criado via CLI administrativo",
        extra={
            "event": "auth.user.created",
            "user_id": str(user.id),
        },
    )
    print(
        f"Utilizador criado com sucesso: id={user.id} username={user.username} "
        f"display_name={user.display_name} active={str(user.active).lower()}"
    )
    return 0


def main(argv: Sequence[str] | None = None, settings: Settings | None = None) -> int:
    """CLI entrypoint returning a standard process exit code."""
    parser = _build_parser()
    args = parser.parse_args(argv)
    resolved_settings = settings or Settings()
    configure_logging(resolved_settings)

    if args.command == "create-user":
        return _cmd_create_user(args, resolved_settings)

    if args.command == "seed-test-catalogue":
        from app.modules.catalog.fixture import seed_catalogue

        seed_catalogue(resolved_settings)
        print("Artigo e desenhos sintéticos preparados.")
        return 0
    parser.print_help()
    return 2


if __name__ == "__main__":
    raise SystemExit(main())
