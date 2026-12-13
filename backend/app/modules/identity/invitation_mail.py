"""Transactional email transport for invitation links."""

from email.headerregistry import Address
from email.message import EmailMessage
from html import escape
import logging
import smtplib
import ssl

from app.core.config import Settings

logger = logging.getLogger("app.auth")


def send_invitation(settings: Settings, email: str, link: str) -> bool:
    """Return whether SMTP accepted the message without logging its contents."""
    mode = settings.invite_mail_mode
    if mode == "disabled":
        return False

    message = EmailMessage()
    sender = settings.smtp_username if mode == "smtp" else "convites@famo.invalid"
    message["From"] = Address(display_name="FAMO — Gestão de Projetos", addr_spec=sender)
    message["To"] = email
    message["Subject"] = "Convite para a FAMO"
    message.set_content(f"Defina a sua palavra-passe para aceder à FAMO. O convite é válido por 24 horas.\n\n{link}\n")
    message.add_alternative(
        '<p>Defina a sua palavra-passe para aceder à FAMO. O convite é válido por 24 horas.</p>'
        f'<p><a href="{escape(link, quote=True)}">Aceitar convite</a></p>',
        subtype="html",
    )
    try:
        if mode == "capture":
            client = smtplib.SMTP("mailpit", 1025, timeout=5)
        else:
            assert settings.smtp_username and settings.smtp_password
            client = smtplib.SMTP_SSL(
                settings.smtp_host, settings.smtp_port, timeout=5, context=ssl.create_default_context(),
            )
        try:
            if mode == "smtp":
                client.login(settings.smtp_username, settings.smtp_password.get_secret_value())
            client.send_message(message)
        finally:
            client.close()
    except (OSError, smtplib.SMTPException):
        # SMTP replies may contain addresses or message contents. Omit the reply.
        logger.warning("Falha no envio de convite", extra={"event": "auth.invitation.delivery_failed"})
        return False
    return True
