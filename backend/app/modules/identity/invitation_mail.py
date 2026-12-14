"""Transactional email transport for invitation links."""

from email.headerregistry import Address
from email.message import EmailMessage
from email.utils import make_msgid
from html import escape
import logging
from pathlib import Path
import smtplib
import ssl

from app.core.config import Settings

logger = logging.getLogger("app.auth")

SUBJECT = "Convite para a FAMO — Gestão de Projeto"
TITLE = "Foste convidado a juntar-te à equipa"
INTRO = ("Recebeste um convite para aceder à aplicação FAMO. Aceita-o para escolheres "
         "o teu nome de utilizador e definires a tua palavra-passe.")
CALL_TO_ACTION = "Aceitar convite"
VALIDITY = "A ligação é válida durante {duration} e só pode ser usada uma vez."
FOOTER = "Se não esperavas este convite, podes ignorar este e-mail."


def build_invitation(sender: str, email: str, link: str) -> EmailMessage:
    message = EmailMessage()
    message["From"] = Address(display_name="FAMO — Gestão de Projetos", addr_spec=sender)
    message["To"] = email
    message["Subject"] = SUBJECT
    message.set_content("\n\n".join((
        "FAMO — Gestão de Projeto", TITLE, INTRO, CALL_TO_ACTION + "\n" + link,
        VALIDITY.format(duration="24 horas"), FOOTER,
    )))

    logo_id = make_msgid(domain="famo.live")
    duration = '<strong style="color:#D3232C;font-weight:700;">24 horas</strong>'
    message.add_alternative(
        f"""<!doctype html>
<html lang="pt-PT">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"></head>
<body style="margin:0;padding:0;background-color:#FFFFFF;color:#1B2028;font-family:Arial,Helvetica,sans-serif;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" bgcolor="#FFFFFF">
    <tr><td align="center">
      <table role="presentation" width="100%" cellspacing="0" cellpadding="0"
        style="max-width:520px;background-color:#FFFFFF;color:#1B2028;text-align:left;">
        <tr><td style="padding:16px 22px 34px;">
          <table role="presentation" cellspacing="0" cellpadding="0">
            <tr>
              <td valign="middle" style="padding-right:12px;">
                <img src="cid:{logo_id[1:-1]}" width="104" height="26" alt="FAMO"
                  style="display:block;border:0;width:104px;height:26px;color:#1B2028;">
              </td>
              <td valign="middle" style="border-left:3px solid #D3232C;padding-left:12px;
                font-size:13px;line-height:20px;color:#1B2028;">Gestão de Projeto</td>
            </tr>
          </table>
        </td></tr>
        <tr><td style="padding:0 22px 16px;">
          <h1 style="margin:0 0 12px;color:#1B2028;font-size:24px;line-height:30px;font-weight:700;">{TITLE}</h1>
          <p style="margin:0 0 16px;color:#1B2028;font-size:15px;line-height:22px;">{INTRO}</p>
          <table role="presentation" cellspacing="0" cellpadding="0">
            <tr><td bgcolor="#246395" style="background-color:#246395;border-radius:5px;">
              <a href="{escape(link, quote=True)}" style="display:inline-block;padding:12px 17px;
                border-radius:5px;color:#FFFFFF;font-size:15px;line-height:18px;font-weight:700;
                text-decoration:none;">{CALL_TO_ACTION}</a>
            </td></tr>
          </table>
        </td></tr>
        <tr><td style="padding:0 22px 44px;">
          <table role="presentation" width="100%" cellspacing="0" cellpadding="0">
            <tr><td bgcolor="#F2F2F2" style="padding:10px 12px;background-color:#F2F2F2;border-radius:4px;
              color:#1B2028;font-size:13px;line-height:18px;">{VALIDITY.format(duration=duration)}</td></tr>
          </table>
        </td></tr>
        <tr><td style="padding:14px 22px 16px;border-top:1px solid #E5E5E5;color:#424954;
          font-size:12px;line-height:17px;">{FOOTER}</td></tr>
      </table>
    </td></tr>
  </table>
</body>
</html>""",
        subtype="html",
    )
    # Rasterized from frontend/public/brand/logo-dark.svg and embedded to work without remote images.
    message.get_payload()[-1].add_related(
        Path(__file__).with_name("invitation-logo.png").read_bytes(),
        maintype="image", subtype="png", cid=logo_id,
    )
    return message


def send_invitation(settings: Settings, email: str, link: str) -> bool:
    """Return whether SMTP accepted the message without logging its contents."""
    mode = settings.invite_mail_mode
    if mode == "disabled":
        return False

    sender = settings.smtp_username if mode == "smtp" else "convites@famo.live"
    message = build_invitation(sender, email, link)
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
