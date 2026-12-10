"""Governed writes + the per-request read context.

Every write checks in this order: 400 validation -> 503 store / kiosk -> 403 role or segregation of duties ->
404 unknown entity -> 409 stale / duplicate / wrong state, then runs in ONE transaction with ``SELECT ... FOR UPDATE``
and appends change-history (+ outbox) rows in the same transaction. Notifications are dispatched right after.
"""
from __future__ import annotations

import datetime as dt
import json
import logging
import re
import threading
from typing import Any

from psycopg import sql

from backend.core import lakebase, migrations, reader
from backend.core import roles as roles_mod
from backend.core.config import get_settings
from backend.core.errors import Conflict, Forbidden, NotFound, StoreUnavailable, ValidationFailed, classify_store_error
from backend.core.identity import Actor
from backend.core.jsonutil import parse_date, parse_ts
from backend.core.reader import ReadResult, combine
from backend.domain import engine, notify, perms, seed
from backend.domain.rules import iso, policy_key_for_priority, utcnow
from backend.domain.store import history, ident, load_state, outbox, rows

log = logging.getLogger("tp.workflow")

GOLD_TABLES = {"headers": "gold_tender_header", "positions": "gold_tender_sku_position",
               "inventory": "gold_sku_branch_inventory", "trace": "gold_order_trace", "bids": "gold_tender_bids",
               "lots": "silver_inventory"}
PRIORITIES = ("P1", "P2", "P3", "P4")
_sweep_lock = threading.Lock()
_last_sweep: dict[str, Any] = {}


# --------------------------------------------------------------------------------------------- read context

def load_gold() -> tuple[dict, ReadResult]:
    results = {k: reader.read_table(t) for k, t in GOLD_TABLES.items()}
    return {k: r.rows for k, r in results.items()}, combine(*results.values())


def load_workflow(gold: dict) -> tuple[dict, ReadResult]:
    """Workflow state from Lakebase, or the labelled synthetic seed state when the store cannot answer."""
    try:
        if migrations.state().get("status") != "ok":
            migrations.ensure()
        with lakebase.connection() as conn:
            state = load_state(conn)
        if not state["reviews"]:
            raise StoreUnavailable("the app schema is not seeded yet (first start in progress)", code="seed_pending")
        return state, ReadResult([], "lakebase", iso(utcnow()), None, "workflow", "lakebase")
    except Exception as exc:  # noqa: BLE001 — reads degrade, never fail
        why = getattr(exc, "detail", None) or f"{type(exc).__name__}: {str(exc)[:160]}"
        return seed.build_state(gold), ReadResult([], "synthetic", iso(utcnow()), f"workflow store: {why}", "workflow",
                                                  "lakebase")


def load_context(actor: Actor | None):
    from backend.domain.views import Model

    gold, g = load_gold()
    state, w = load_workflow(gold)
    return Model(gold, state, utcnow(), actor), combine(g, w)


# --------------------------------------------------------------------------------------------- helpers

def _writable() -> None:
    perms.require_writable()
    migrations.ensure()


def _recipients(*role_list: str) -> str:
    emails: list[str] = []
    for r in role_list:
        for e in roles_mod.holders(r):
            if e not in emails:
                emails.append(e)
    return ", ".join(emails) if emails else f"role:{'/'.join(role_list)} (no user assigned)"


def _txn(fn):
    """Run ``fn(conn)`` in one transaction; store errors are classified (503 / 409 / 400)."""
    try:
        with lakebase.connection() as conn:
            with conn.transaction():
                return fn(conn)
    except (ValidationFailed, Forbidden, NotFound, Conflict, StoreUnavailable):
        raise
    except Exception as exc:  # noqa: BLE001
        raise classify_store_error(exc) from exc


def _one(conn, table: str, where: str, params: tuple, lock: bool = True) -> dict | None:
    q = sql.SQL("SELECT * FROM {} WHERE " + where + (" FOR UPDATE" if lock else "")).format(ident(table))
    got = rows(conn, q, params)
    return got[0] if got else None


def _after_write() -> None:
    try:
        notify.dispatch_pending()
    except Exception:  # noqa: BLE001 — a failed dispatch never fails the write
        log.info("dispatch after write failed", exc_info=True)


def review_payload(tender_id: str, actor: Actor) -> dict:
    m, _ = load_context(actor)
    return m.reviews[tender_id]


# --------------------------------------------------------------------------------------------- priority

def _clean_text(v: Any, name: str, min_len: int = 0, max_len: int = 1000, required: bool = False) -> str | None:
    text = (str(v).strip() if v is not None else "")
    if required and len(text) < min_len:
        raise ValidationFailed(f"{name} is required (at least {min_len} characters)", code=f"{name}_required")
    if text and len(text) > max_len:
        raise ValidationFailed(f"{name} is too long (max {max_len} characters)")
    return text or None


def _cycle(v: Any) -> int:
    try:
        c = int(v)
    except (TypeError, ValueError):
        raise ValidationFailed("cycle must be the review cycle number you are deciding on") from None
    if c < 1:
        raise ValidationFailed("cycle must be >= 1")
    return c


def _decision_notice(conn, r: dict, final: str, actor: Actor, action: str, reason: str | None) -> None:
    tid = r["tender_id"]
    outbox(conn, kind="DECISION_RECORDED", channel="EMAIL", recipients=_recipients("PLANNING", "TENDER_OPS"),
           recipient_role="PLANNING", subject=f"[Tender priority] {tid} set to {final} ({action.split('_')[-1].lower()})",
           body=f"{actor.email} ({actor.role_for('BUSINESS_HEAD')}) {action.split('_')[-1].lower()} the priority of {tid}: "
                f"recommended {r['recommended_priority']} -> final {final}. {reason or ''}".strip(),
           tender_id=tid, entity_type="PRIORITY", entity_key=tid,
           dedupe_key=f"prio:{tid}:c{r['cycle']}:decided:v{int(r['version']) + 1}")


def confirm(actor: Actor, tender_id: str, cycle: Any, comment: Any = None) -> dict:
    c = _cycle(cycle)
    note = _clean_text(comment, "comment")
    _writable()
    perms.require(actor, "priority.decide")

    def run(conn):
        r = _one(conn, "priority_review", "tender_id = %s", (tender_id,))
        if r is None:
            raise NotFound(f"no priority review for {tender_id}")
        if r["cycle"] != c:
            raise Conflict(f"the recommendation changed (now cycle {r['cycle']}, you decided on {c}) - reload and review again",
                           code="stale_cycle")
        if r["status"] != "PENDING_REVIEW":
            raise Conflict(f"{tender_id} is already {r['status'].lower()} - use override to re-prioritise", code="already_decided")
        reason = note or "Confirmed the recommended priority."
        conn.execute(sql.SQL("UPDATE {} SET status = 'CONFIRMED', final_priority = recommended_priority, decided_by = %s, "
                             "decided_role = 'BUSINESS_HEAD', decided_at = now(), decision_reason = %s, version = version + 1, "
                             "updated_at = now() WHERE tender_id = %s").format(ident("priority_review")),
                     (actor.email, reason, tender_id))
        history(conn, actor=actor.email, actor_role="BUSINESS_HEAD", action="PRIORITY_CONFIRMED", entity_type="PRIORITY",
                entity_key=tender_id, tender_id=tender_id, field="final_priority", old=r["recommended_priority"],
                new=r["recommended_priority"], reason=reason)
        _decision_notice(conn, r, r["recommended_priority"], actor, "PRIORITY_CONFIRMED", reason)

    _txn(run)
    _after_write()
    return review_payload(tender_id, actor)


def override(actor: Actor, tender_id: str, cycle: Any, priority: Any, reason: Any) -> dict:
    c = _cycle(cycle)
    p = str(priority or "").upper()
    if p not in PRIORITIES:
        raise ValidationFailed("priority must be one of P1, P2, P3, P4", code="priority_invalid")
    why = _clean_text(reason, "reason", min_len=10, required=True)
    _writable()
    perms.require(actor, "priority.decide")

    def run(conn):
        r = _one(conn, "priority_review", "tender_id = %s", (tender_id,))
        if r is None:
            raise NotFound(f"no priority review for {tender_id}")
        if r["cycle"] != c:
            raise Conflict(f"the recommendation changed (now cycle {r['cycle']}, you decided on {c}) - reload and review again",
                           code="stale_cycle")
        if r["status"] == "AUTO_CLOSED":
            raise Conflict(f"{tender_id} is auto-closed (L1 lost / cancelled) - nothing to prioritise", code="auto_closed")
        current = r["final_priority"] or r["recommended_priority"]
        if r["status"] == "PENDING_REVIEW" and p == r["recommended_priority"]:
            raise ValidationFailed("that is the recommended priority - use confirm instead", code="use_confirm")
        if r["status"] != "PENDING_REVIEW" and p == current:
            raise ValidationFailed(f"{tender_id} is already {p}", code="no_change")
        conn.execute(sql.SQL("UPDATE {} SET status = 'OVERRIDDEN', final_priority = %s, decided_by = %s, "
                             "decided_role = 'BUSINESS_HEAD', decided_at = now(), decision_reason = %s, version = version + 1, "
                             "updated_at = now() WHERE tender_id = %s").format(ident("priority_review")),
                     (p, actor.email, why, tender_id))
        history(conn, actor=actor.email, actor_role="BUSINESS_HEAD", action="PRIORITY_OVERRIDDEN", entity_type="PRIORITY",
                entity_key=tender_id, tender_id=tender_id, field="final_priority",
                old=current if r["status"] != "PENDING_REVIEW" else r["recommended_priority"], new=p, reason=why)
        _decision_notice(conn, r, p, actor, "PRIORITY_OVERRIDDEN", why)

    _txn(run)
    _after_write()
    return review_payload(tender_id, actor)


def _insert_cycle(conn, h: dict, rec: dict, cycle: int, trigger: str, actor_label: str, prev: dict | None) -> None:
    tid = h["tender_id"]
    if rec["auto_close"]:
        status, final, by, reason = "AUTO_CLOSED", "P4", "system:priority-rules", "; ".join(rec["rules"])
    else:
        status, final, by, reason = "PENDING_REVIEW", None, None, None
    params = (cycle, status, rec["priority"], rec["score"], json.dumps(rec["factors"]), json.dumps(rec["rules"]),
              rec["engine_version"], final, by, reason)
    if prev is None:
        conn.execute(sql.SQL("INSERT INTO {} (cycle, status, recommended_priority, score, factors, rules, engine_version, "
                             "recommended_at, final_priority, decided_by, decided_at, decision_reason, requested_at, tender_id) "
                             "VALUES (%s, %s, %s, %s, %s, %s, %s, now(), %s, %s, CASE WHEN %s::text IS NULL THEN NULL ELSE now() END, "
                             "%s, now(), %s)").format(ident("priority_review")),
                     params[:9] + (final, reason, tid))
    else:
        conn.execute(sql.SQL("UPDATE {} SET cycle = %s, status = %s, recommended_priority = %s, score = %s, factors = %s, "
                             "rules = %s, engine_version = %s, recommended_at = now(), final_priority = %s, decided_by = %s, "
                             "decided_role = NULL, decided_at = CASE WHEN %s::text IS NULL THEN NULL ELSE now() END, "
                             "decision_reason = %s, requested_at = now(), reminder_count = 0, last_reminder_at = NULL, "
                             "escalated_at = NULL, version = version + 1, updated_at = now() WHERE tender_id = %s")
                     .format(ident("priority_review")), params[:9] + (final, reason, tid))
    conn.execute(sql.SQL("INSERT INTO {} (tender_id, cycle, recommended_priority, score, factors, rules, engine_version, "
                         "trigger) VALUES (%s, %s, %s, %s, %s, %s, %s, %s) ON CONFLICT (tender_id, cycle) DO NOTHING")
                 .format(ident("priority_recommendation")),
                 (tid, cycle, rec["priority"], rec["score"], json.dumps(rec["factors"]), json.dumps(rec["rules"]),
                  rec["engine_version"], trigger))
    history(conn, actor="system:priority-engine", actor_role=None, action="PRIORITY_RECOMMENDED", entity_type="PRIORITY",
            entity_key=tid, tender_id=tid, field="recommended_priority",
            old=prev["recommended_priority"] if prev else None, new=rec["priority"],
            reason=f"Score {rec['score']:.0f}/100 ({trigger.lower()} by {actor_label})"
                   + (f"; {'; '.join(rec['rules'])}" if rec["rules"] else ""), source="RULE")
    if status == "PENDING_REVIEW":
        outbox(conn, kind="REVIEW_REQUESTED", channel="EMAIL", recipients=_recipients("BUSINESS_HEAD"),
               recipient_role="BUSINESS_HEAD",
               subject=f"[Tender priority] {tid} {h['buyer_name']}: review recommended {rec['priority']}",
               body=(f"The priority engine recommends {rec['priority']} (score {rec['score']:.0f}/100) for {h['buyer_name']} - "
                     f"{h['tender_title']} ({engine.fmt_inr(h.get('estimated_value_inr'))}). Please confirm or override."),
               tender_id=tid, entity_type="PRIORITY", entity_key=tid, dedupe_key=f"prio:{tid}:c{cycle}:requested")


def recompute(actor: Actor, reason: Any = None) -> dict:
    _clean_text(reason, "reason")
    _writable()
    perms.require(actor, "priority.recompute")
    gold, _ = load_gold()
    today = utcnow().date()
    result = {"evaluated": 0, "changed": 0, "unchanged": 0, "new_cycles": []}

    def run(conn):
        for h in sorted(gold["headers"], key=lambda x: x["tender_id"]):
            rec = engine.recommend(h, today)
            result["evaluated"] += 1
            r = _one(conn, "priority_review", "tender_id = %s", (h["tender_id"],))
            if r is None:
                _insert_cycle(conn, h, rec, 1, "RECOMPUTE", actor.email, None)
                result["changed"] += 1
                result["new_cycles"].append(h["tender_id"])
            elif rec["priority"] != r["recommended_priority"] or rec["auto_close"] != (r["status"] == "AUTO_CLOSED"):
                _insert_cycle(conn, h, rec, int(r["cycle"]) + 1, "RECOMPUTE", actor.email, r)
                result["changed"] += 1
                result["new_cycles"].append(h["tender_id"])
            else:
                conn.execute(sql.SQL("UPDATE {} SET score = %s, factors = %s, rules = %s, updated_at = now() "
                                     "WHERE tender_id = %s").format(ident("priority_review")),
                             (rec["score"], json.dumps(rec["factors"]), json.dumps(rec["rules"]), h["tender_id"]))
                result["unchanged"] += 1

    _txn(run)
    _after_write()
    return result


# --------------------------------------------------------------------------------------------- manual updates

INVOICE_RE = re.compile(r"^\d{8}$")


def _entity_current(m, entity_type: str, entity_key: str, field: str) -> tuple[dict, str | None]:
    """→ (entity context incl. tender_id, current effective value as text). Raises NotFound."""
    if entity_type == "POSITION":
        p = next((x for x in m.positions if x["position_id"] == entity_key), None)
        if p is None:
            raise NotFound(f"no tender line {entity_key}")
        cur = p["fulfilled_qty"] if field == "fulfilled_qty" else p.get("planned_branch")
        return p, None if cur is None else str(cur)
    if entity_type == "SHIPMENT":
        s = next((x for x in m.shipments if str(x["shipment_no"]) == entity_key), None)
        if s is None:
            raise NotFound(f"no shipment {entity_key}")
        cur = s["status"] if field == "shipment_status" else s.get("delivered_date")
        return s, None if cur is None else str(cur)
    t = next((x for x in m.trace if x["trace_id"] == entity_key), None)
    if t is None:
        raise NotFound(f"no order line {entity_key}")
    return t, None if t.get("invoice_no") is None else str(t["invoice_no"])


def _validate_value(m, spec: dict, entity: dict, field: str, value: str, current: str | None) -> str:
    today = m.today
    if field == "fulfilled_qty":
        try:
            n = int(value)
        except ValueError:
            raise ValidationFailed("fulfilled quantity must be a whole number") from None
        if not 0 <= n <= int(entity["requested_qty"]):
            raise ValidationFailed(f"fulfilled quantity must be between 0 and the requested {entity['requested_qty']}")
        value = str(n)
    elif field == "planned_branch":
        from backend.domain.reference import BRANCH_CODES

        value = value.upper()
        if value not in BRANCH_CODES:
            raise ValidationFailed(f"unknown branch {value} (use one of {', '.join(BRANCH_CODES)})")
    elif field == "shipment_status":
        value = value.upper()
        if value not in [o["value"] for o in spec.get("options", [])]:
            raise ValidationFailed("shipment status must be IN_TRANSIT, AT_CUSTOMER_GRN_PENDING or DELIVERED")
    elif field == "delivered_date":
        d = parse_date(value)
        if d is None:
            raise ValidationFailed("delivered date must be YYYY-MM-DD")
        if d > today:
            raise ValidationFailed("delivered date cannot be in the future")
        ship = parse_date(entity.get("ship_date"))
        if ship and d < ship:
            raise ValidationFailed(f"delivered date cannot be before the ship date {ship.isoformat()}")
        value = d.isoformat()
    elif field == "invoice_no":
        if not INVOICE_RE.match(value):
            raise ValidationFailed("invoice number must be 8 digits")
        if entity.get("trace_status") != "SHIPPED_NOT_INVOICED":
            raise ValidationFailed("only ship-confirmed lines without an invoice can take a manual invoice number")
    if current is not None and value == current:
        raise ValidationFailed(f"the system value is already {current}", code="no_change")
    return value


def create_manual(actor: Actor, body: dict) -> dict:
    et = str(body.get("entity_type") or "").upper()
    ek = str(body.get("entity_key") or "").strip()
    field = str(body.get("field") or "")
    spec = perms.field_spec(field)
    if spec is None or spec["entity_type"] != et:
        raise ValidationFailed(f"field '{field}' cannot be updated manually on {et or 'that entity'}", code="field_invalid")
    raw = str(body.get("new_value") if body.get("new_value") is not None else "").strip()
    if not raw:
        raise ValidationFailed("new_value is required")
    reason = _clean_text(body.get("reason"), "reason", min_len=10, required=True)
    evidence = _clean_text(body.get("evidence_ref"), "evidence_ref", max_len=300)
    m, _ = load_context(actor)
    entity, current = _entity_current(m, et, ek, field)
    value = _validate_value(m, spec, entity, field, raw, current)
    _writable()
    perms.require(actor, "manual.request")
    if not actor.has(*spec["roles"]):
        raise Forbidden(f"{spec['label']} updates are requested by {' or '.join(spec['roles'])}", code="field_forbidden")
    role = actor.role_for(*spec["roles"])
    tid = str(entity["tender_id"])

    def run(conn):
        rid = "MU-" + str(conn.execute(sql.SQL("SELECT nextval({})").format(
            sql.Literal(f'"{get_settings().app_schema}".manual_update_seq'))).fetchone()[0]).zfill(4)
        conn.execute(sql.SQL("INSERT INTO {} (request_id, entity_type, entity_key, tender_id, field, current_value, new_value, "
                             "reason, evidence_ref, status, requested_by, requested_role) VALUES "
                             "(%s, %s, %s, %s, %s, %s, %s, %s, %s, 'PENDING', %s, %s)").format(ident("manual_update")),
                     (rid, et, ek, tid, field, current, value, reason, evidence, actor.email, role))
        history(conn, actor=actor.email, actor_role=role, action="MANUAL_UPDATE_REQUESTED", entity_type=et, entity_key=ek,
                tender_id=tid, field=field, old=current, new=value, reason=reason)
        outbox(conn, kind="APPROVAL_REQUESTED", channel="EMAIL", recipients=_recipients("BUSINESS_HEAD", "PLANNING"),
               recipient_role="BUSINESS_HEAD", subject=f"[Approval needed] {rid} {spec['label']} on {tid}",
               body=f"{actor.email} ({role}) requests {spec['label']}: {current or '-'} -> {value}. Reason: {reason}",
               tender_id=tid, entity_type=et, entity_key=ek, dedupe_key=f"mu:{rid}:requested")
        return rid

    try:
        rid = _txn(run)
    except Conflict as exc:
        if exc.code == "duplicate":
            raise Conflict("a manual update for this field is already pending approval", code="duplicate_pending") from exc
        raise
    _after_write()
    return manual_payload(rid, actor)


def manual_payload(request_id: str, actor: Actor) -> dict:
    m, _ = load_context(actor)
    row = m.manual_by_id.get(request_id)
    if row is None:
        raise NotFound(f"no manual update {request_id}")
    return m.manual_out(row)


def _review_manual(actor: Actor, request_id: str, decision: str, comment: Any) -> dict:
    if decision == "REJECTED":
        note = _clean_text(comment, "comment", min_len=5, required=True)
    else:
        note = _clean_text(comment, "comment")
    _writable()
    if decision == "WITHDRAWN":
        perms.require(actor, "manual.request")
    else:
        perms.require(actor, "manual.approve")

    def run(conn):
        r = _one(conn, "manual_update", "request_id = %s", (request_id,))
        if r is None:
            raise NotFound(f"no manual update {request_id}")
        if decision == "WITHDRAWN" and r["requested_by"] != actor.email:
            raise Forbidden("only the requester can withdraw a manual update", code="not_maker")
        if decision != "WITHDRAWN" and r["requested_by"] == actor.email:
            raise Forbidden("you requested this update - a different checker must approve or reject it "
                            "(segregation of duties)", code="segregation_of_duties")
        if r["status"] != "PENDING":
            raise Conflict(f"{request_id} is already {r['status'].lower()}", code="not_pending")
        role = actor.role_for("BUSINESS_HEAD", "PLANNING") if decision != "WITHDRAWN" else r["requested_role"]
        conn.execute(sql.SQL("UPDATE {} SET status = %s, reviewed_by = %s, reviewed_role = %s, reviewed_at = now(), "
                             "review_comment = %s, version = version + 1 WHERE request_id = %s").format(ident("manual_update")),
                     (decision, actor.email, role, note, request_id))
        action = {"APPROVED": "MANUAL_UPDATE_APPROVED", "REJECTED": "MANUAL_UPDATE_REJECTED",
                  "WITHDRAWN": "MANUAL_UPDATE_WITHDRAWN"}[decision]
        history(conn, actor=actor.email, actor_role=role, action=action, entity_type=r["entity_type"],
                entity_key=r["entity_key"], tender_id=r["tender_id"], field=r["field"], old=r["current_value"],
                new=r["new_value"], reason=note or r["reason"])
        if decision == "APPROVED":
            history(conn, actor=actor.email, actor_role=role, action="FIELD_UPDATED", entity_type=r["entity_type"],
                    entity_key=r["entity_key"], tender_id=r["tender_id"], field=r["field"], old=r["current_value"],
                    new=r["new_value"], reason=f"{request_id} approved (maker {r['requested_by']}): {r['reason']}")
        if decision != "WITHDRAWN":
            outbox(conn, kind="APPROVAL_DECIDED", channel="EMAIL", recipients=_recipients(r["requested_role"]),
                   recipient_role=r["requested_role"], subject=f"[{decision.title()}] {request_id} {r['field']} on {r['tender_id']}",
                   body=f"{actor.email} ({role}) {decision.lower()} {request_id}: {note or 'no comment'}",
                   tender_id=r["tender_id"], entity_type=r["entity_type"], entity_key=r["entity_key"],
                   dedupe_key=f"mu:{request_id}:decided")

    _txn(run)
    _after_write()
    return manual_payload(request_id, actor)


def approve_manual(actor: Actor, request_id: str, comment: Any = None) -> dict:
    return _review_manual(actor, request_id, "APPROVED", comment)


def reject_manual(actor: Actor, request_id: str, comment: Any) -> dict:
    return _review_manual(actor, request_id, "REJECTED", comment)


def withdraw_manual(actor: Actor, request_id: str, comment: Any = None) -> dict:
    return _review_manual(actor, request_id, "WITHDRAWN", comment)


# --------------------------------------------------------------------------------------------- notes

def add_note(actor: Actor, tender_id: str, body: Any) -> dict:
    text = _clean_text(body, "body", min_len=1, max_len=2000, required=True)
    _writable()
    perms.require(actor, "note.add")
    gold, _ = load_gold()
    if not any(h["tender_id"] == tender_id for h in gold["headers"]):
        raise NotFound(f"no tender {tender_id}")
    role = actor.role_label

    def run(conn):
        got = rows(conn, sql.SQL("INSERT INTO {} (tender_id, author, author_role, body) VALUES (%s, %s, %s, %s) "
                                 "RETURNING note_id, tender_id, author, author_role, body, created_at").format(ident("tender_note")),
                   (tender_id, actor.email, role, text))
        history(conn, actor=actor.email, actor_role=role, action="NOTE_ADDED", entity_type="TENDER", entity_key=tender_id,
                tender_id=tender_id, reason=text[:120])
        return got[0]

    row = _txn(run)
    return {**row, "created_at": iso(parse_ts(row["created_at"]))}


# --------------------------------------------------------------------------------------------- SLA sweep

def sweep(trigger: str = "schedule") -> dict:
    """Apply the SLA rules to every pending decision and approval (idempotent per cycle), then dispatch."""
    now = utcnow()
    res = {"at": iso(now), "reminders": 0, "escalations": 0, "dispatched": 0, "evaluated": 0}
    with _sweep_lock:
        def run(conn):
            pol = {p["policy_key"]: p for p in rows(conn, sql.SQL("SELECT * FROM {}").format(ident("sla_policy")))}
            pending = rows(conn, sql.SQL("SELECT r.*, now() AS db_now FROM {} r WHERE status = 'PENDING_REVIEW' "
                                         "FOR UPDATE SKIP LOCKED").format(ident("priority_review")))
            for r in pending:
                res["evaluated"] += 1
                p = pol.get(policy_key_for_priority(r["recommended_priority"]))
                if not p:
                    continue
                age = (r["db_now"] - r["requested_at"]).total_seconds() / 3600.0
                tid = r["tender_id"]
                if age >= float(p["reminder_after_hours"]) and int(r["reminder_count"]) == 0:
                    if outbox(conn, kind="REMINDER", channel="EMAIL", recipients=_recipients("BUSINESS_HEAD"),
                              recipient_role="BUSINESS_HEAD", subject=f"[Reminder] Priority decision pending: {tid}",
                              body=(f"Recommended {r['recommended_priority']} (score {float(r['score']):.0f}) has waited {age:.0f} h "
                                    f"(reminder after {float(p['reminder_after_hours']):.0f} h, escalation after "
                                    f"{float(p['escalate_after_hours']):.0f} h)."),
                              tender_id=tid, entity_type="PRIORITY", entity_key=tid,
                              dedupe_key=f"prio:{tid}:c{r['cycle']}:reminder"):
                        res["reminders"] += 1
                    conn.execute(sql.SQL("UPDATE {} SET reminder_count = reminder_count + 1, last_reminder_at = now() "
                                         "WHERE tender_id = %s").format(ident("priority_review")), (tid,))
                    history(conn, actor="system:sla-rules", actor_role=None, action="REMINDER_SENT", entity_type="PRIORITY",
                            entity_key=tid, tender_id=tid, field="sla", old=None, new=f"{age:.0f}h",
                            reason=f"{p['policy_key']}: reminder after {float(p['reminder_after_hours']):.0f} h", source="RULE")
                if age >= float(p["escalate_after_hours"]) and r["escalated_at"] is None:
                    target = p["escalate_to_role"]
                    for channel in ("EMAIL", "TEAMS"):
                        if outbox(conn, kind="ESCALATION", channel=channel, recipients=_recipients(target, "BUSINESS_HEAD"),
                                  recipient_role=target, subject=f"[Escalation] Priority decision overdue: {tid}",
                                  body=(f"No Business Head decision for {age:.0f} h on {tid} (recommended "
                                        f"{r['recommended_priority']}); escalation threshold {float(p['escalate_after_hours']):.0f} h."),
                                  tender_id=tid, entity_type="PRIORITY", entity_key=tid,
                                  dedupe_key=f"prio:{tid}:c{r['cycle']}:escalation:{channel.lower()}"):
                            res["escalations"] += 1 if channel == "EMAIL" else 0
                    conn.execute(sql.SQL("UPDATE {} SET escalated_at = now() WHERE tender_id = %s")
                                 .format(ident("priority_review")), (tid,))
                    history(conn, actor="system:sla-rules", actor_role=None, action="ESCALATED", entity_type="PRIORITY",
                            entity_key=tid, tender_id=tid, field="sla", old=None, new=target,
                            reason=f"{p['policy_key']}: escalation after {float(p['escalate_after_hours']):.0f} h ({age:.0f} h pending)",
                            source="RULE")
            mp = pol.get("MANUAL_UPDATE")
            mrows = rows(conn, sql.SQL("SELECT m.*, now() AS db_now FROM {} m WHERE status = 'PENDING' FOR UPDATE SKIP LOCKED")
                         .format(ident("manual_update")))
            for m_ in mrows:
                res["evaluated"] += 1
                if not mp:
                    continue
                age = (m_["db_now"] - m_["requested_at"]).total_seconds() / 3600.0
                rid = m_["request_id"]
                if age >= float(mp["reminder_after_hours"]) and int(m_["reminder_count"]) == 0:
                    if outbox(conn, kind="APPROVAL_REMINDER", channel="EMAIL",
                              recipients=_recipients("BUSINESS_HEAD", "PLANNING"), recipient_role="BUSINESS_HEAD",
                              subject=f"[Reminder] {rid} awaits a checker",
                              body=f"{m_['field']} {m_['current_value'] or '-'} -> {m_['new_value']} on {m_['tender_id']} has waited {age:.0f} h.",
                              tender_id=m_["tender_id"], entity_type=m_["entity_type"], entity_key=m_["entity_key"],
                              dedupe_key=f"mu:{rid}:reminder"):
                        res["reminders"] += 1
                    conn.execute(sql.SQL("UPDATE {} SET reminder_count = reminder_count + 1, last_reminder_at = now() "
                                         "WHERE request_id = %s").format(ident("manual_update")), (rid,))
                    history(conn, actor="system:sla-rules", actor_role=None, action="REMINDER_SENT", entity_type=m_["entity_type"],
                            entity_key=m_["entity_key"], tender_id=m_["tender_id"], field="sla", new=f"{age:.0f}h",
                            reason=f"MANUAL_UPDATE: reminder after {float(mp['reminder_after_hours']):.0f} h for {rid}", source="RULE")
                if age >= float(mp["escalate_after_hours"]) and m_["escalated_at"] is None:
                    for channel in ("EMAIL", "TEAMS"):
                        if outbox(conn, kind="APPROVAL_ESCALATION", channel=channel,
                                  recipients=_recipients(mp["escalate_to_role"]), recipient_role=mp["escalate_to_role"],
                                  subject=f"[Escalation] {rid} not reviewed for {age:.0f} h",
                                  body=f"{m_['field']} on {m_['tender_id']} requested by {m_['requested_by']} still pending.",
                                  tender_id=m_["tender_id"], entity_type=m_["entity_type"], entity_key=m_["entity_key"],
                                  dedupe_key=f"mu:{rid}:escalation:{channel.lower()}"):
                            res["escalations"] += 1 if channel == "EMAIL" else 0
                    conn.execute(sql.SQL("UPDATE {} SET escalated_at = now() WHERE request_id = %s")
                                 .format(ident("manual_update")), (rid,))
                    history(conn, actor="system:sla-rules", actor_role=None, action="ESCALATED", entity_type=m_["entity_type"],
                            entity_key=m_["entity_key"], tender_id=m_["tender_id"], field="sla", new=mp["escalate_to_role"],
                            reason=f"MANUAL_UPDATE: escalation after {float(mp['escalate_after_hours']):.0f} h for {rid}", source="RULE")

        _txn(run)
        try:
            res["dispatched"] = notify.dispatch_pending()
        except Exception:  # noqa: BLE001
            log.info("dispatch failed during sweep", exc_info=True)
        res["trigger"] = trigger
        _last_sweep.clear()
        _last_sweep.update(res)
    return res


def run_sweep(actor: Actor) -> dict:
    _writable()
    perms.require(actor, "sla.sweep")
    out = sweep(trigger=f"manual by {actor.email}")
    return {k: out[k] for k in ("at", "reminders", "escalations", "dispatched", "evaluated")}


def last_sweep() -> dict | None:
    return {k: _last_sweep[k] for k in ("at", "reminders", "escalations", "dispatched", "evaluated")} if _last_sweep else None


# --------------------------------------------------------------------------------------------- admin

EMAIL_RE = re.compile(r"^[^@\s\"'<>\\,;]+@[^@\s\"'<>\\,;]+\.[^@\s\"'<>\\,;]+$")


def _role_args(email: Any, role: Any, reason: Any) -> tuple[str, str, str]:
    e = str(email or "").strip().lower()
    if not EMAIL_RE.match(e):
        raise ValidationFailed("a valid email is required", code="email_invalid")
    r = str(role or "").strip().upper()
    if r not in roles_mod.ROLES:
        raise ValidationFailed(f"role must be one of {', '.join(roles_mod.ROLES)}", code="role_invalid")
    why = _clean_text(reason, "reason", min_len=10, required=True)
    return e, r, why  # type: ignore[return-value]


def grant_role(actor: Actor, email: Any, role: Any, reason: Any) -> None:
    e, r, why = _role_args(email, role, reason)
    _writable()
    perms.require(actor, "admin.manage")

    def run(conn):
        cur = _one(conn, "app_user_role", "email = %s AND role = %s", (e, r))
        if cur and cur["revoked_at"] is None:
            raise Conflict(f"{e} already holds {r}", code="already_granted")
        conn.execute(sql.SQL("INSERT INTO {} (email, role, granted_by, reason) VALUES (%s, %s, %s, %s) "
                             "ON CONFLICT (email, role) DO UPDATE SET granted_by = EXCLUDED.granted_by, granted_at = now(), "
                             "reason = EXCLUDED.reason, revoked_by = NULL, revoked_at = NULL, revoke_reason = NULL")
                     .format(ident("app_user_role")), (e, r, actor.email, why))
        conn.execute(sql.SQL("INSERT INTO {} (actor, action, email, role, reason) VALUES (%s, 'GRANT', %s, %s, %s)")
                     .format(ident("role_audit")), (actor.email, e, r, why))
        history(conn, actor=actor.email, actor_role="ADMIN", action="ROLE_GRANTED", entity_type="ROLE", entity_key=e,
                field="role", new=r, reason=why)

    _txn(run)
    roles_mod.invalidate()


def revoke_role(actor: Actor, email: Any, role: Any, reason: Any) -> None:
    e, r, why = _role_args(email, role, reason)
    _writable()
    perms.require(actor, "admin.manage")
    if r == "ADMIN" and e in roles_mod.bootstrap_emails():
        raise Conflict(f"{e} is a bootstrap admin (set at deploy time) and cannot be revoked in-app", code="bootstrap_admin")

    def run(conn):
        cur = _one(conn, "app_user_role", "email = %s AND role = %s", (e, r))
        if not cur or cur["revoked_at"] is not None:
            raise NotFound(f"{e} does not hold {r}")
        if r == "ADMIN":
            others = {x["email"] for x in rows(conn, sql.SQL("SELECT email FROM {} WHERE role = 'ADMIN' AND revoked_at IS NULL "
                                                             "AND email <> %s").format(ident("app_user_role")), (e,))}
            if not (others | roles_mod.bootstrap_emails()) - {e}:
                raise Conflict("cannot revoke the last admin", code="last_admin")
        conn.execute(sql.SQL("UPDATE {} SET revoked_by = %s, revoked_at = now(), revoke_reason = %s WHERE email = %s AND role = %s")
                     .format(ident("app_user_role")), (actor.email, why, e, r))
        conn.execute(sql.SQL("INSERT INTO {} (actor, action, email, role, reason) VALUES (%s, 'REVOKE', %s, %s, %s)")
                     .format(ident("role_audit")), (actor.email, e, r, why))
        history(conn, actor=actor.email, actor_role="ADMIN", action="ROLE_REVOKED", entity_type="ROLE", entity_key=e,
                field="role", old=r, reason=why)

    _txn(run)
    roles_mod.invalidate()


def update_policy(actor: Actor, key: str, reminder: Any, escalate: Any, reason: Any) -> dict:
    try:
        rem, esc = float(reminder), float(escalate)
    except (TypeError, ValueError):
        raise ValidationFailed("reminder_after_hours and escalate_after_hours must be numbers") from None
    if not (0 < rem < esc <= 720):
        raise ValidationFailed("need 0 < reminder_after_hours < escalate_after_hours <= 720", code="sla_invalid")
    why = _clean_text(reason, "reason", min_len=10, required=True)
    _writable()
    perms.require(actor, "admin.manage")

    def run(conn):
        cur = _one(conn, "sla_policy", "policy_key = %s", (key,))
        if cur is None:
            raise NotFound(f"no SLA policy {key}")
        conn.execute(sql.SQL("UPDATE {} SET reminder_after_hours = %s, escalate_after_hours = %s, updated_by = %s, "
                             "updated_at = now() WHERE policy_key = %s").format(ident("sla_policy")), (rem, esc, actor.email, key))
        history(conn, actor=actor.email, actor_role="ADMIN", action="SLA_POLICY_CHANGED", entity_type="SLA_POLICY",
                entity_key=key, field="hours",
                old=f"{float(cur['reminder_after_hours']):g}/{float(cur['escalate_after_hours']):g}", new=f"{rem:g}/{esc:g}",
                reason=why)
        got = rows(conn, sql.SQL("SELECT * FROM {} WHERE policy_key = %s").format(ident("sla_policy")), (key,))[0]
        return got

    row = _txn(run)
    return {**row, "reminder_after_hours": float(row["reminder_after_hours"]),
            "escalate_after_hours": float(row["escalate_after_hours"]), "updated_at": iso(parse_ts(row["updated_at"]))}


RESET_TABLES = ("priority_review", "priority_recommendation", "manual_update", "change_history", "notification_outbox",
                "tender_note", "sla_policy")


def install_seed(conn, gold: dict) -> dict:
    return seed.install(conn, gold, recipients=lambda role: _recipients(role))


def reset_demo(actor: Actor, reason: Any) -> dict:
    why = _clean_text(reason, "reason", min_len=10, required=True)
    _writable()
    perms.require(actor, "admin.manage")
    gold, _ = load_gold()

    def run(conn):
        conn.execute(sql.SQL("TRUNCATE {} RESTART IDENTITY").format(sql.SQL(", ").join(ident(t) for t in RESET_TABLES)))
        counts = install_seed(conn, gold)
        history(conn, actor=actor.email, actor_role="ADMIN", action="DEMO_RESET", entity_type="APP", entity_key="demo",
                reason=why, source="APP")
        return counts

    counts = _txn(run)
    sweep(trigger=f"reset by {actor.email}")
    return {"reset": True, "counts": counts}


def seed_if_empty() -> dict:
    """First start: install the seed when the app schema has no reviews (idempotent under concurrent starts)."""
    gold, res = load_gold()
    if not gold["headers"]:
        seed.set_status(status="failed", error="no gold rows readable from any tier")
        return seed.status()

    def run(conn):
        conn.execute("SELECT pg_advisory_xact_lock(6060261210)")
        n = conn.execute(sql.SQL("SELECT count(*) FROM {}").format(ident("priority_review"))).fetchone()[0]
        if n:
            return None
        return install_seed(conn, gold)

    try:
        counts = _txn(run)
        seed.set_status(status="seeded" if counts else "present", error=None, counts=counts or {}, gold_source=res.source)
    except Exception as exc:  # noqa: BLE001
        seed.set_status(status="failed", error=getattr(exc, "detail", str(exc))[:300])
    return seed.status()


def sync_bootstrap_admins() -> int:
    """Record each bootstrap admin (deployer from BOOTSTRAP_ADMINS, app creator) as an ADMIN grant + audit row once."""
    added = 0
    admins = roles_mod.bootstrap_admins()
    if not admins:
        return 0

    def run(conn):
        nonlocal added
        for email, src in admins:
            cur = conn.execute(sql.SQL("INSERT INTO {} (email, role, granted_by, reason) VALUES (%s, 'ADMIN', 'system:bootstrap', %s) "
                                       "ON CONFLICT (email, role) DO NOTHING").format(ident("app_user_role")),
                               (email, f"Bootstrap admin ({src}) from the deployment"))
            if cur.rowcount == 1:
                added += 1
                conn.execute(sql.SQL("INSERT INTO {} (actor, action, email, role, reason) VALUES ('system:bootstrap', 'GRANT', %s, 'ADMIN', %s)")
                             .format(ident("role_audit")), (email, f"Bootstrap admin ({src}) from the deployment"))

    _txn(run)
    roles_mod.invalidate()
    return added


def now_utc() -> dt.datetime:
    return utcnow()
