"""Workflow state access (Lakebase app schema) + write helpers.

``load_state(conn)`` returns every workflow table as lists of JSON-safe dicts (the tables are small by design), so
every read view is a pure function of (gold rows, workflow state, now, identity). When Lakebase is unreachable the
same shape is built in memory from the deterministic seed (``seed.build_state``) and labelled synthetic.
"""
from __future__ import annotations

import json
import logging
from typing import Any

import psycopg
from psycopg import sql

from backend.core.config import get_settings
from backend.core.jsonutil import clean

log = logging.getLogger("tp.store")

STATE_TABLES = {
    "reviews": ("priority_review", "tender_id"),
    "recommendations": ("priority_recommendation", "rec_id"),
    "manual": ("manual_update", "request_id"),
    "history": ("change_history", "history_id DESC"),
    "outbox": ("notification_outbox", "message_id DESC"),
    "policies": ("sla_policy", "policy_key"),
    "notes": ("tender_note", "note_id DESC"),
    "grants": ("app_user_role", "email, role"),
    "role_audit": ("role_audit", "audit_id DESC"),
    "refreshes": ("serving_refresh", "refresh_id DESC"),
}


def ident(name: str) -> sql.Composed:
    return sql.SQL("{}.{}").format(sql.Identifier(get_settings().app_schema), sql.Identifier(name))


def rows(conn: psycopg.Connection, query: Any, params: Any = None) -> list[dict]:
    with conn.cursor() as cur:
        cur.execute(query, params)
        if cur.description is None:
            return []
        cols = [d.name for d in cur.description]
        return [dict(zip(cols, r)) for r in cur.fetchall()]


def load_state(conn: psycopg.Connection) -> dict[str, list[dict]]:
    out: dict[str, list[dict]] = {}
    for key, (table, order) in STATE_TABLES.items():
        out[key] = clean(rows(conn, sql.SQL("SELECT * FROM {} ORDER BY " + order).format(ident(table))))
    for r in out["reviews"] + out["recommendations"]:
        for k in ("factors", "rules"):
            if isinstance(r.get(k), str):
                r[k] = json.loads(r[k])
        r["score"] = float(r["score"])
    for p in out["policies"]:
        p["reminder_after_hours"] = float(p["reminder_after_hours"])
        p["escalate_after_hours"] = float(p["escalate_after_hours"])
    return out


def history(conn: psycopg.Connection, *, actor: str, actor_role: str | None, action: str, entity_type: str,
            entity_key: str, tender_id: str | None = None, field: str | None = None, old: Any = None, new: Any = None,
            reason: str | None = None, source: str = "APP", at: Any = None) -> None:
    cols = ["actor", "actor_role", "action", "entity_type", "entity_key", "tender_id", "field", "old_value",
            "new_value", "reason", "source"]
    vals = [actor, actor_role, action, entity_type, entity_key, tender_id, field,
            None if old is None else str(old), None if new is None else str(new), reason, source]
    if at is not None:
        cols.append("at")
        vals.append(at)
    conn.execute(sql.SQL("INSERT INTO {} ({}) VALUES ({})").format(
        ident("change_history"), sql.SQL(", ").join(map(sql.Identifier, cols)),
        sql.SQL(", ").join(sql.Placeholder() * len(cols))), vals)


def outbox(conn: psycopg.Connection, *, kind: str, channel: str, recipients: str, recipient_role: str | None,
           subject: str, body: str, tender_id: str | None, entity_type: str | None, entity_key: str | None,
           dedupe_key: str, at: Any = None) -> bool:
    """Insert one outbox message; returns False when the dedupe key already exists (idempotent)."""
    cols = ["kind", "channel", "recipients", "recipient_role", "subject", "body", "tender_id", "entity_type",
            "entity_key", "dedupe_key"]
    vals = [kind, channel, recipients, recipient_role, subject, body, tender_id, entity_type, entity_key, dedupe_key]
    if at is not None:
        cols.append("created_at")
        vals.append(at)
    cur = conn.execute(sql.SQL("INSERT INTO {} ({}) VALUES ({}) ON CONFLICT (dedupe_key) DO NOTHING").format(
        ident("notification_outbox"), sql.SQL(", ").join(map(sql.Identifier, cols)),
        sql.SQL(", ").join(sql.Placeholder() * len(cols))), vals)
    return cur.rowcount == 1


def counts(conn: psycopg.Connection) -> dict[str, int]:
    from backend.domain.schema import WORKFLOW_TABLES
    from backend.core import catalog

    names = WORKFLOW_TABLES + [f"srv_{t}" for t in catalog.serving_tables()]
    parts = [sql.SQL("SELECT {} AS t, count(*) AS n FROM {}").format(sql.Literal(n), ident(n)) for n in names]
    return {r["t"]: int(r["n"]) for r in rows(conn, sql.SQL(" UNION ALL ").join(parts))}
