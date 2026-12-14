"""Invitation SMTP identity and encrypted transport."""

from email.message import EmailMessage
import re
import smtplib
import ssl
import struct
from uuid import uuid4

import pytest

from app.core.config import Settings
from app.modules.identity.invitation_mail import build_invitation, send_invitation


def test_invitation_has_matching_links_and_inline_brand() -> None:
    link = 'https://projects.famo.live/#convite=ensaio&origem="teste"'
    message = build_invitation("convites@famo.live", "destinatario@example.test", link)
    assert str(message["Subject"]) == "Convite para a FAMO — Gestão de Projeto"
    assert message.get_content_type() == "multipart/alternative"
    plain, related = list(message.iter_parts())
    assert plain.get_content_type() == "text/plain"
    assert related.get_content_type() == "multipart/related"
    html, image = list(related.iter_parts())
    assert html.get_content_type() == "text/html"
    plain_text = plain.get_content()
    html_text = html.get_content()
    assert link in plain_text.splitlines()
    assert re.findall('href="([^"]+)"', html_text) == [
        "https://projects.famo.live/#convite=ensaio&amp;origem=&quot;teste&quot;",
    ]
    assert plain_text.startswith("FAMO — Gestão de Projeto\n")
    assert "Foste convidado a juntar-te à equipa" in plain_text and "Foste convidado a juntar-te à equipa" in html_text
    assert "background-color:#FFFFFF;color:#1B2028" in html_text
    assert '<strong style="color:#D3232C;font-weight:700;">24 horas</strong>' in html_text
    assert "Se não esperavas este convite, podes ignorar este e-mail." in plain_text and "ignorar este e-mail." in html_text
    assert image.get_content_type() == "image/png"
    assert image.get_content_disposition() == "inline"
    assert f'src="cid:{image["Content-ID"][1:-1]}"' in html_text and 'alt="FAMO"' in html_text
    png = image.get_content()
    assert png.startswith(b"\x89PNG\r\n\x1a\n")
    assert struct.unpack_from(">II", png, 16) == (410, 104)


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


def test_capture_transport_omits_smtp_diagnostics_from_logs(monkeypatch, caplog) -> None:
    recipient = "destinatario@example.test"
    link = "http://127.0.0.1:5173/#convite=teste-privado"

    class CaptureSMTP:
        def __init__(self, host: str, port: int, *, timeout: int) -> None:
            assert (host, port) == ("mailpit", 1025)

        def send_message(self, message: EmailMessage) -> None:
            assert message["From"].addresses[0].addr_spec == "convites@famo.live"
            raise smtplib.SMTPException(f"{recipient}: {link}")

        def close(self) -> None:
            pass

    monkeypatch.setattr("app.modules.identity.invitation_mail.smtplib.SMTP", CaptureSMTP)
    assert not send_invitation(Settings(app_env="test", invite_mail_mode="capture"), recipient, link)
    assert "Falha no envio de convite" in caplog.text
    assert recipient not in caplog.text and link not in caplog.text
