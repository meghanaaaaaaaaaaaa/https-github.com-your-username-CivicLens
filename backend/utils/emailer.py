"""Lightweight SMTP email helper for CivicLens citizen notifications."""

from email.message import EmailMessage
import logging
import os
import smtplib
import threading

logger = logging.getLogger(__name__)


def _deliver(
    host: str,
    port: int,
    user: str,
    password: str,
    msg: EmailMessage,
    to_address: str,
) -> bool:
    """Connect to the SMTP server with STARTTLS and send the email."""
    try:
        with smtplib.SMTP(host, port, timeout=10) as smtp:
            smtp.starttls()
            if user and password:
                smtp.login(user, password)
            smtp.send_message(msg)
        return True
    except (smtplib.SMTPException, OSError) as exc:
        logger.warning("Failed to send email to %s: %s", to_address, exc)
        return False


def send_email(
    to_address: str,
    subject: str,
    body: str,
    background: bool = True,
) -> bool:
    """Send an email via SMTP if enabled; never raises on failure."""
    if not to_address:
        return False

    if os.environ.get("CIVICLENS_EMAIL_ENABLED", "0") != "1":
        return False

    host = os.environ.get("CIVICLENS_SMTP_HOST", "").strip()
    if not host:
        return False

    port_raw = os.environ.get("CIVICLENS_SMTP_PORT", "587").strip()
    try:
        port = int(port_raw) if port_raw else 587
    except ValueError:
        logger.warning("Invalid CIVICLENS_SMTP_PORT %r; defaulting to 587", port_raw)
        port = 587

    user = os.environ.get("CIVICLENS_SMTP_USER", "").strip()
    password = os.environ.get("CIVICLENS_SMTP_PASSWORD", "")
    mail_from = os.environ.get("CIVICLENS_MAIL_FROM", "").strip() or user

    msg = EmailMessage()
    msg["Subject"] = subject
    if mail_from:
        msg["From"] = mail_from
    msg["To"] = to_address
    msg.set_content(body)

    if background:
        thread = threading.Thread(
            target=_deliver,
            args=(host, port, user, password, msg, to_address),
            daemon=True,
        )
        thread.start()
        return True

    return _deliver(host, port, user, password, msg, to_address)
