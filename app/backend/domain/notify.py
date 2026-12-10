"""Notification service: outbox dispatcher + channel adapters.

* EMAIL  — SMTP (``SMTP_HOST`` [+ PORT, USER, PASSWORD, FROM]); STARTTLS when the server offers it.
* TEAMS  — POST an Adaptive Card to ``TEAMS_WEBHOOK_URL`` (Workflows / incoming-webhook URL).
An adapter is used only when configured; otherwise the message is marked SIMULATED with a note, so the in-app
Notifications page is the delivery record. Messages addressed to a role nobody holds are SIMULATED as well.
"""
from __future__ import annotations

import json
import logging
import smtplib
import urllib.request
from email.message import EmailMessage

from psycopg import sql

from backend.core import lakebase
from backend.core.config import get_settings
from backend.domain.store import ident, rows

log = logging.getLogger("tp.notify")


def channels() -> dict:
    s = get_settings()
    return {
        "email": {"configured": bool(s.smtp_host),
                  "detail": f"SMTP {s.smtp_host}:{s.smtp_port}" if s.smtp_host
                  else "SMTP_HOST not set - e-mails are recorded in the outbox as SIMULATED"},
        "teams": {"configured": bool(s.teams_webhook_url),
                  "detail": "Teams webhook configured (Adaptive Card)" if s.teams_webhook_url
                  else "TEAMS_WEBHOOK_URL not set - Teams cards are recorded in the outbox as SIMULATED"},
    }


def adaptive_card(msg: dict) -> dict:
    return {"type": "message", "attachments": [{
        "contentType": "application/vnd.microsoft.card.adaptive",
        "content": {"$schema": "http://adaptivecards.io/schemas/adaptive-card.json", "type": "AdaptiveCard",
                    "version": "1.4", "body": [
                        {"type": "TextBlock", "text": msg["subject"], "weight": "Bolder", "size": "Medium", "wrap": True},
                        {"type": "TextBlock", "text": msg["body"], "wrap": True},
                        {"type": "FactSet", "facts": [{"title": "Kind", "value": msg["kind"]},
                                                      {"title": "Tender", "value": msg.get("tender_id") or "-"}]}]}}]}


def _send_email(msg: dict, to: list[str]) -> tuple[str, str]:
    s = get_settings()
    em = EmailMessage()
    em["Subject"] = msg["subject"]
    em["From"] = s.smtp_from or s.smtp_user or f"{s.app_name}@localhost"
    em["To"] = ", ".join(to)
    em.set_content(msg["body"])
    with smtplib.SMTP(s.smtp_host, s.smtp_port, timeout=10) as smtp:  # type: ignore[arg-type]
        smtp.ehlo()
        if smtp.has_extn("starttls"):
            smtp.starttls()
            smtp.ehlo()
        if s.smtp_user and s.smtp_password:
            smtp.login(s.smtp_user, s.smtp_password)
        smtp.send_message(em)
    return "SENT", f"SMTP accepted for {len(to)} recipient(s)"


def _send_teams(msg: dict) -> tuple[str, str]:
    s = get_settings()
    req = urllib.request.Request(s.teams_webhook_url, data=json.dumps(adaptive_card(msg)).encode("utf-8"),  # type: ignore[arg-type]
                                 headers={"Content-Type": "application/json"}, method="POST")
    with urllib.request.urlopen(req, timeout=10) as resp:  # noqa: S310 — URL is operator configuration
        code = resp.status
    return ("SENT", f"Teams webhook HTTP {code}") if 200 <= code < 300 else ("FAILED", f"Teams webhook HTTP {code}")


def deliver(msg: dict) -> tuple[str, str]:
    """→ (status, adapter_note) for one outbox message. Never raises."""
    s = get_settings()
    to = [r.strip() for r in str(msg.get("recipients") or "").split(",") if "@" in r]
    try:
        if msg["channel"] == "EMAIL":
            if not s.smtp_host:
                return "SIMULATED", "SMTP_HOST not configured - recorded in the outbox only"
            if not to:
                return "SIMULATED", "no user holds the target role - assign one in Admin"
            return _send_email(msg, to)
        if not s.teams_webhook_url:
            return "SIMULATED", "TEAMS_WEBHOOK_URL not configured - recorded in the outbox only"
        return _send_teams(msg)
    except Exception as exc:  # noqa: BLE001 — a broken adapter marks the message FAILED
        return "FAILED", f"{type(exc).__name__}: {str(exc)[:200]}"


def dispatch_pending(limit: int = 50) -> int:
    """Deliver PENDING outbox rows (FOR UPDATE SKIP LOCKED, so concurrent dispatchers never double-send)."""
    n = 0
    with lakebase.connection() as conn:
        with conn.transaction():
            pend = rows(conn, sql.SQL("SELECT * FROM {} WHERE status = 'PENDING' ORDER BY message_id LIMIT %s "
                                      "FOR UPDATE SKIP LOCKED").format(ident("notification_outbox")), (limit,))
            for msg in pend:
                status, note = deliver(msg)
                conn.execute(sql.SQL("UPDATE {} SET status = %s, adapter_note = %s, attempts = attempts + 1, sent_at = now() "
                                     "WHERE message_id = %s").format(ident("notification_outbox")),
                             (status, note, msg["message_id"]))
                n += 1
    return n
