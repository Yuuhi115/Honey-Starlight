import base64
import hashlib
import smtplib
import socket
import ssl
from email.message import EmailMessage
from email.utils import formataddr, formatdate, make_msgid
from html import escape

from cryptography.fernet import Fernet, InvalidToken
from pydantic import EmailStr, TypeAdapter

from .config import Settings
from .errors import APIError
from .models import SmtpConfig
from .schemas import validate_host

ADDRESS = TypeAdapter(EmailStr)
PURPOSES = {"register": "注册", "login": "登录", "reset_password": "重置密码"}


def _cipher(settings: Settings) -> Fernet:
    material = settings.jwt_secret.get_secret_value() + ":smtp-config-v1"
    return Fernet(base64.urlsafe_b64encode(hashlib.sha256(material.encode()).digest()))


def encrypt_smtp_password(settings: Settings, password: str) -> str:
    return _cipher(settings).encrypt(password.encode()).decode("ascii")


def decrypt_smtp_password(settings: Settings, encrypted: str) -> str:
    return _cipher(settings).decrypt(encrypted.encode()).decode()


def smtp_ready(config: SmtpConfig | None, settings: Settings) -> bool:
    if not (config and config.host and config.port and 1 <= config.port <= 65535
            and config.username and config.username.strip() and config.password_encrypted
            and config.security in ("ssl", "starttls", "none")):
        return False
    try:
        validate_host(config.host)
        sender = config.from_email or config.username
        if not sender.isascii() or ADDRESS.validate_python(sender) != sender:
            return False
        return bool(decrypt_smtp_password(settings, config.password_encrypted).strip())
    except (InvalidToken, ValueError):
        return False


def verification_enabled(config: SmtpConfig | None, settings: Settings) -> bool:
    return bool(config and config.enabled and smtp_ready(config, settings))


def build_message(config: SmtpConfig, recipient: str, purpose: str | None, code: str | None) -> EmailMessage:
    sender = config.from_email or config.username
    message = EmailMessage()
    message["From"] = formataddr((config.from_name, sender))
    message["To"] = recipient
    message["Date"] = formatdate(localtime=True)
    message["Message-ID"] = make_msgid(domain=sender.rsplit("@", 1)[1])
    if purpose is None:
        subject = "测试邮件"
        content = "您已成功收到测试邮件，发信邮箱配置正常。"
        html = f"<p>{content}</p>"
    else:
        subject = f"{PURPOSES[purpose]}验证码"
        note = "验证码 10 分钟内有效，请勿转发或透露给他人。如非本人操作，请忽略此邮件。"
        content = f"您的{subject}为 {code}。\n\n{note}"
        html = f"<p>您的{subject}</p><strong style='font-size:28px;letter-spacing:4px'>{code}</strong><p>{note}</p>"
    message["Subject"] = f"Honey & Starlight · {subject}"
    message.set_content(content)
    message.add_alternative(f"<html lang='zh-CN'><body><h2>{escape('Honey & Starlight')}</h2>{html}</body></html>",
                            subtype="html")
    return message


def smtp_error(exc: Exception) -> str:
    # Never interpolate server replies, credentials or exception text.
    status = getattr(exc, "smtp_code", None)
    if status == 535 or isinstance(exc, smtplib.SMTPAuthenticationError):
        return "SMTP 认证失败，请检查账号和授权码，并确认已开启 SMTP 服务（535）"
    if status == 553:
        return "发件人被拒绝，请确保发件邮箱与 SMTP 登录账号一致（553）"
    if isinstance(exc, socket.gaierror):
        return "SMTP 服务器域名解析失败，请检查主机名和 DNS"
    if isinstance(exc, TimeoutError):
        return "SMTP 连接超时，请检查网络、端口和防火墙"
    if isinstance(exc, ConnectionRefusedError):
        return "SMTP 服务器拒绝连接，请检查主机名和端口"
    if isinstance(exc, (ssl.SSLError, smtplib.SMTPNotSupportedError)):
        return "SMTP 安全连接或认证失败，请检查证书、加密方式和端口"
    if isinstance(exc, smtplib.SMTPRecipientsRefused):
        return "SMTP 服务器拒绝收件地址，请检查收件邮箱"
    return "邮件发送失败，请检查 SMTP 配置或稍后重试"


def send_email(config: SmtpConfig, settings: Settings, recipient: str,
               purpose: str | None = None, code: str | None = None):
    try:
        message = build_message(config, recipient, purpose, code)
        password = decrypt_smtp_password(settings, config.password_encrypted)
        if config.security == "ssl":
            connection = smtplib.SMTP_SSL(config.host, config.port, timeout=15, context=ssl.create_default_context())
        else:
            connection = smtplib.SMTP(config.host, config.port, timeout=15)
        with connection as smtp:
            if config.security == "starttls":
                smtp.starttls(context=ssl.create_default_context())
            smtp.login(config.username, password)
            smtp.send_message(message)
    except Exception as exc:
        raise APIError(502, smtp_error(exc), "EMAIL_SEND_FAILED") from None
