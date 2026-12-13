"""Invitation SMTP identity and encrypted transport."""

from email.message import EmailMessage
import ssl
from uuid import uuid4

import pytest

from app.core.config import Settings
from app.modules.identity.invitation_mail import send_invitation


def test_hostinger_authenticates_as_the_named_sender(monkeypatch: pytest.MonkeyPatch) -> None:
    password = uuid4().hex
    events: list[str] = []

    class HostingerSMTP:
        def __init__(self, host: str, port: int, *, timeout: int, context: ssl.SSLContext) -> None:
            assert (host, port) == ("smtp.hostinger.com", 465)
            assert timeout > 0
            assert context.check_hostname and context.verify_mode == ssl.CERT_REQUIRED
            events.append("tls")

        def login(self, username: str, candidate: str) -> None:
            assert username == "convites@famo.live" and candidate == password
            events.append("authenticated")

        def send_message(self, message: EmailMessage) -> None:
            (sender,) = message["From"].addresses
            assert sender.addr_spec == "convites@famo.live"
            assert sender.display_name == "FAMO — Gestão de Projetos"
            events.append("sent")

        def close(self) -> None:
            events.append("closed")

    monkeypatch.setattr("app.modules.identity.invitation_mail.smtplib.SMTP_SSL", HostingerSMTP)
    settings = Settings(
        app_env="production", invite_mail_mode="smtp", smtp_password=password,
    )
    assert send_invitation(settings, "destinatario@example.test", "https://projects.famo.live/#convite=ensaio")
    assert events == ["tls", "authenticated", "sent", "closed"]
