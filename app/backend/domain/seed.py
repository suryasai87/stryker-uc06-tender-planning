"""Deterministic workflow seed — one pure builder used twice:

* ``install(conn, gold)`` writes it into the app schema on first start (``seed_if_empty``) and on "Reset demo";
* ``build_state(gold, now)`` is the labelled synthetic workflow state when Lakebase is unreachable.

Timestamps are relative to install time, so SLA reminders / escalations happen for real: the PGIMER review was
requested 120 h ago (P1 policy: remind 12 h, escalate 48 h) and the SLA sweep escalates it; JIPMER (30 h) and MMGPA
(52 h) get reminders; HITES (6 h) is on track but its legacy sheet priority (P3) contradicts the engine (P1).
No email addresses are seeded: seeded people are names; notification recipients resolve to real role holders.
"""
from __future__ import annotations

import datetime as dt
import json
import logging
import threading
from typing import Any

import psycopg
from psycopg import sql

from backend.domain import engine
from backend.domain.rules import iso, utcnow
from backend.domain.store import history, ident, outbox

log = logging.getLogger("tp.seed")

PENDING_HOURS = {"TND-2026-0003": 120, "TND-2026-0011": 30, "TND-2026-0016": 6, "TND-2026-0020": 2,
                 "TND-2026-0024": 52, "TND-2026-0026": 20, "TND-2026-0027": 10, "TND-2026-0030": 1}

POLICIES = [
    ("PRIORITY_P1", "P1 Critical decisions", 12, 48, "ADMIN"),
    ("PRIORITY_P2", "P2 High decisions", 24, 72, "ADMIN"),
    ("PRIORITY_P3", "P3 Medium decisions", 48, 120, "ADMIN"),
    ("PRIORITY_P4", "P4 Low decisions", 72, 168, "ADMIN"),
    ("MANUAL_UPDATE", "Manual-update approvals (maker-checker)", 24, 72, "BUSINESS_HEAD"),
]

NOTES = [
    ("TND-2026-0001", "Rohit Malhotra", "SALES", 30,
     "AIIMS stores confirmed the second femoral call-off must land before 20-Dec - the OT schedule depends on it."),
    ("TND-2026-0001", "Neha Gupta", "PLANNING", 22,
     "Import indent for femoral #5 raised (ETA 28-Dec). Requesting a Bhiwandi -> Gurugram transfer for the gap."),
    ("TND-2026-0003", "Kavita Rao", "TENDER_OPS", 100,
     "PGIMER PO received 01-Dec. Mojave cages backordered - waiting for the priority decision before releasing Gurugram stock."),
    ("TND-2026-0002", "Senthil Kumar", "SALES", 200,
     "Lost to Meril on price (8.3 % gap). Reservation order S5 712428 can be released."),
    ("TND-2026-0004", "Kavita Rao", "TENDER_OPS", 18,
     "Safexpress: consignment held at the Delhi Cantt gate pending AFMS escort clearance - chasing daily."),
]

_state_lock = threading.Lock()
_status: dict[str, Any] = {"status": "pending", "error": None, "counts": {}}


def _legacy_ts(day: str | None, fallback: dt.datetime) -> dt.datetime:
    if not day:
        return fallback
    try:
        d = dt.date.fromisoformat(str(day)[:10])
    except ValueError:
        return fallback
    return dt.datetime(d.year, d.month, d.day, 4, 0, 0)     # 09:30 IST


def _find(trace: list[dict], tender_id: str, **match: Any) -> dict | None:
    for t in trace:
        if t["tender_id"] == tender_id and all(t.get(k) == v for k, v in match.items()):
            return t
    return None


def build_rows(gold: dict, now: dt.datetime) -> dict[str, list[dict]]:
    """Every seeded workflow row (no ids for serial columns)."""
    today = now.date()
    headers = sorted(gold["headers"], key=lambda h: h["tender_id"])
    reviews, recs, hist, out, notes, manual = [], [], [], [], [], []
    for h in headers:
        tid = h["tender_id"]
        r = engine.recommend(h, today)
        legacy = h.get("legacy_priority")
        if tid in PENDING_HOURS:
            requested = now - dt.timedelta(hours=PENDING_HOURS[tid])
            review = {"status": "PENDING_REVIEW", "final_priority": None, "decided_by": None, "decided_role": None,
                      "decided_at": None, "decision_reason": None, "requested_at": requested}
            hist.append({"at": requested, "actor": "system:priority-engine", "actor_role": None,
                         "action": "PRIORITY_RECOMMENDED", "entity_type": "PRIORITY", "entity_key": tid, "tender_id": tid,
                         "field": "recommended_priority", "old": None, "new": r["priority"],
                         "reason": f"Score {r['score']:.0f}/100" + (f"; {'; '.join(r['rules'])}" if r["rules"] else ""),
                         "source": "SEED"})
            out.append({"kind": "REVIEW_REQUESTED", "channel": "EMAIL", "role": "BUSINESS_HEAD", "at": requested,
                        "tender_id": tid, "entity_type": "PRIORITY", "entity_key": tid,
                        "subject": f"[Tender priority] {tid} {h['buyer_name']}: review recommended {r['priority']}",
                        "body": (f"The priority engine recommends {r['priority']} (score {r['score']:.0f}/100) for "
                                 f"{h['buyer_name']} - {h['tender_title']} ({engine.fmt_inr(h.get('estimated_value_inr'))}). "
                                 f"Please confirm or override in the Priority Review queue."),
                        "dedupe": f"prio:{tid}:c1:requested"})
        elif r["auto_close"]:
            at = _legacy_ts(h.get("bid_open_date"), now - dt.timedelta(days=1))
            review = {"status": "AUTO_CLOSED", "final_priority": "P4", "decided_by": "system:priority-rules",
                      "decided_role": None, "decided_at": at, "decision_reason": "; ".join(r["rules"]),
                      "requested_at": at}
            hist.append({"at": at, "actor": "system:priority-rules", "actor_role": None, "action": "PRIORITY_RECOMMENDED",
                         "entity_type": "PRIORITY", "entity_key": tid, "tender_id": tid, "field": "final_priority",
                         "old": None, "new": "P4", "reason": "; ".join(r["rules"]), "source": "SEED"})
        else:
            decided_at = _legacy_ts(h.get("legacy_finalized_on"), now - dt.timedelta(days=7))
            requested = decided_at - dt.timedelta(hours=20)
            final = legacy or r["priority"]
            by = h.get("legacy_finalized_by") or "Business Head (legacy sheet)"
            label = h.get("legacy_priority_label") or final
            if final == r["priority"]:
                status, action = "CONFIRMED", "PRIORITY_CONFIRMED"
                reason = f"Confirmed; matches the Finalized Tender Priority sheet ({label})."
            else:
                status, action = "OVERRIDDEN", "PRIORITY_OVERRIDDEN"
                reason = (f"Kept the legacy priority {final} ({label}) agreed over e-mail; migrated from the Finalized "
                          f"Tender Priority sheet.")
            review = {"status": status, "final_priority": final, "decided_by": by, "decided_role": "BUSINESS_HEAD",
                      "decided_at": decided_at, "decision_reason": reason, "requested_at": requested}
            hist.append({"at": decided_at, "actor": by, "actor_role": "BUSINESS_HEAD", "action": action,
                         "entity_type": "PRIORITY", "entity_key": tid, "tender_id": tid, "field": "final_priority",
                         "old": r["priority"], "new": final, "reason": reason, "source": "SEED"})
        reviews.append({"tender_id": tid, "cycle": 1, "recommended_priority": r["priority"], "score": r["score"],
                        "factors": r["factors"], "rules": r["rules"], "engine_version": r["engine_version"],
                        "recommended_at": review["requested_at"], "reminder_count": 0, "last_reminder_at": None,
                        "escalated_at": None, "version": 1, **review})
        recs.append({"tender_id": tid, "cycle": 1, "recommended_priority": r["priority"], "score": r["score"],
                     "factors": r["factors"], "rules": r["rules"], "engine_version": r["engine_version"],
                     "computed_at": review["requested_at"], "trigger": "SEED"})

    trace = gold["trace"]
    rishikesh = _find(trace, "TND-2026-0025", carrier="Delhivery")
    rml = _find(trace, "TND-2026-0022", shipment_status="AT_CUSTOMER_GRN_PENDING")
    esic_t2 = _find(trace, "TND-2026-0005", trace_status="SHIPPED_NOT_INVOICED")
    specs = [
        ("MU-0001", "POSITION", "TND-2026-0007:1", "TND-2026-0007", "fulfilled_qty", "30", "40",
         "10 ProCuity beds were delivered from the authorised dealer's consignment stock in Chennai; the JDE booking "
         "waits for the consignment transfer.", "Dealer delivery challan DC/2611/0457 + Apollo GRN 77120/14",
         "APPROVED", "Arjun Reddy", "PLANNING", 100, "Meera Krishnan", "BUSINESS_HEAD", 96,
         "Verified the GRN copy from Apollo stores."),
    ]
    if rishikesh:
        specs.append(("MU-0002", "SHIPMENT", str(rishikesh["shipment_no"]), "TND-2026-0025", "shipment_status",
                      "IN_TRANSIT", "DELIVERED",
                      "Delhivery has no POD integration with JDE; the POD was signed by AIIMS Rishikesh stores on 01-Dec.",
                      f"Delhivery POD for AWB {rishikesh.get('awb_no')} (e-mailed by the carrier on 02-Dec)",
                      "PENDING", "Kavita Rao", "TENDER_OPS", 40, None, None, None, None))
    if rml:
        specs.append(("MU-0003", "SHIPMENT", str(rml["shipment_no"]), "TND-2026-0022", "delivered_date", None,
                      "2026-12-05", "Blue Dart delivered on 01-Dec; RML stores completed the GRN on 05-Dec (copy received).",
                      "RML GRN 4410/88", "PENDING", "Kavita Rao", "TENDER_OPS", 5, None, None, None, None))
    if esic_t2:
        specs.append(("MU-0004", "ORDER_LINE", str(esic_t2["trace_id"]), "TND-2026-0005", "invoice_no", None, "26119042",
                      "Manual invoice raised by the Faridabad branch on 01-Dec for the 80 T2 nails (JDE invoice run failed).",
                      None, "REJECTED", "Kavita Rao", "TENDER_OPS", 70, "Suresh Pillai", "BUSINESS_HEAD", 60,
                      "No such invoice in the GST e-invoice portal; raise the invoice in JDE (print invoice run) instead."))
    for (rid, et, ek, tid, field, cur, new, reason, ev, status, maker, mrole, mh, checker, crole, ch, comment) in specs:
        req_at = now - dt.timedelta(hours=mh)
        rev_at = now - dt.timedelta(hours=ch) if ch is not None else None
        manual.append({"request_id": rid, "entity_type": et, "entity_key": ek, "tender_id": tid, "field": field,
                       "current_value": cur, "new_value": new, "reason": reason, "evidence_ref": ev, "status": status,
                       "requested_by": maker, "requested_role": mrole, "requested_at": req_at, "reviewed_by": checker,
                       "reviewed_role": crole, "reviewed_at": rev_at, "review_comment": comment, "reminder_count": 0,
                       "last_reminder_at": None, "escalated_at": None, "version": 1 if status == "PENDING" else 2})
        hist.append({"at": req_at, "actor": maker, "actor_role": mrole, "action": "MANUAL_UPDATE_REQUESTED",
                     "entity_type": et, "entity_key": ek, "tender_id": tid, "field": field, "old": cur, "new": new,
                     "reason": reason, "source": "SEED"})
        if status == "PENDING":
            out.append({"kind": "APPROVAL_REQUESTED", "channel": "EMAIL", "role": "BUSINESS_HEAD", "at": req_at,
                        "tender_id": tid, "entity_type": et, "entity_key": ek,
                        "subject": f"[Approval needed] {rid} {field} on {tid}",
                        "body": f"{maker} ({mrole}) requests {field}: {cur or '-'} -> {new}. Reason: {reason}",
                        "dedupe": f"mu:{rid}:requested"})
        else:
            act = "MANUAL_UPDATE_APPROVED" if status == "APPROVED" else "MANUAL_UPDATE_REJECTED"
            hist.append({"at": rev_at, "actor": checker, "actor_role": crole, "action": act, "entity_type": et,
                         "entity_key": ek, "tender_id": tid, "field": field, "old": cur, "new": new,
                         "reason": comment, "source": "SEED"})
            if status == "APPROVED":
                hist.append({"at": rev_at, "actor": checker, "actor_role": crole, "action": "FIELD_UPDATED",
                             "entity_type": et, "entity_key": ek, "tender_id": tid, "field": field, "old": cur,
                             "new": new, "reason": f"{rid} approved: {reason}", "source": "SEED"})
            out.append({"kind": "APPROVAL_DECIDED", "channel": "EMAIL", "role": mrole, "at": rev_at, "tender_id": tid,
                        "entity_type": et, "entity_key": ek,
                        "subject": f"[{status.title()}] {rid} {field} on {tid}",
                        "body": f"{checker} ({crole}) {status.lower()} {rid}: {comment}", "dedupe": f"mu:{rid}:decided"})
    for tid, author, role, h_ago, body in NOTES:
        at = now - dt.timedelta(hours=h_ago)
        notes.append({"tender_id": tid, "author": author, "author_role": role, "body": body, "created_at": at})
        hist.append({"at": at, "actor": author, "actor_role": role, "action": "NOTE_ADDED", "entity_type": "TENDER",
                     "entity_key": tid, "tender_id": tid, "field": None, "old": None, "new": None, "reason": body[:120],
                     "source": "SEED"})
    policies = [{"policy_key": k, "label": lbl, "reminder_after_hours": float(r), "escalate_after_hours": float(e),
                 "escalate_to_role": role, "updated_by": "system:install", "updated_at": now} for k, lbl, r, e, role in POLICIES]
    return {"reviews": reviews, "recommendations": recs, "manual": manual, "history": sorted(hist, key=lambda x: x["at"]),
            "outbox": sorted(out, key=lambda x: x["at"]), "notes": notes, "policies": policies}


def _no_user(role: str) -> str:
    return f"role:{role} (no user assigned)"


def build_state(gold: dict, now: dt.datetime | None = None) -> dict[str, list[dict]]:
    """The seed as an in-memory workflow state (same shape as ``store.load_state``) — the synthetic read tier."""
    now = now or utcnow()
    rows = build_rows(gold, now)
    state: dict[str, list[dict]] = {k: [] for k in ("reviews", "recommendations", "manual", "history", "outbox",
                                                    "policies", "notes", "grants", "role_audit", "refreshes")}
    for r in rows["reviews"]:
        state["reviews"].append({**r, "recommended_at": iso(r["recommended_at"]), "requested_at": iso(r["requested_at"]),
                                 "decided_at": iso(r["decided_at"]), "updated_at": iso(now)})
    for i, r in enumerate(rows["recommendations"], start=1):
        state["recommendations"].append({**r, "rec_id": i, "computed_at": iso(r["computed_at"])})
    for m in rows["manual"]:
        state["manual"].append({**m, "requested_at": iso(m["requested_at"]), "reviewed_at": iso(m["reviewed_at"])})
    for i, h in enumerate(rows["history"], start=1):
        state["history"].append({"history_id": i, "at": iso(h["at"]), "actor": h["actor"], "actor_role": h["actor_role"],
                                 "action": h["action"], "entity_type": h["entity_type"], "entity_key": h["entity_key"],
                                 "tender_id": h["tender_id"], "field": h["field"], "old_value": h["old"],
                                 "new_value": h["new"], "reason": h["reason"], "source": h["source"]})
    state["history"].reverse()
    for i, o in enumerate(rows["outbox"], start=1):
        state["outbox"].append({"message_id": i, "created_at": iso(o["at"]), "kind": o["kind"], "channel": o["channel"],
                                "recipients": _no_user(o["role"]), "recipient_role": o["role"], "subject": o["subject"],
                                "body": o["body"], "tender_id": o["tender_id"], "entity_type": o["entity_type"],
                                "entity_key": o["entity_key"], "dedupe_key": o["dedupe"], "status": "SIMULATED",
                                "adapter_note": "synthetic view - Lakebase unavailable", "attempts": 0, "sent_at": None})
    state["outbox"].reverse()
    for i, n in enumerate(rows["notes"], start=1):
        state["notes"].append({**n, "note_id": i, "created_at": iso(n["created_at"])})
    state["notes"].reverse()
    state["policies"] = [{**p, "updated_at": iso(p["updated_at"])} for p in rows["policies"]]
    return state


def install(conn: psycopg.Connection, gold: dict, now: dt.datetime | None = None,
            recipients=None) -> dict[str, int]:
    """Write the seed (caller holds a transaction). ``recipients(role) -> str`` resolves outbox recipients."""
    now = now or utcnow()
    rows = build_rows(gold, now)
    resolve = recipients or _no_user
    for p in rows["policies"]:
        conn.execute(sql.SQL("INSERT INTO {} (policy_key, label, reminder_after_hours, escalate_after_hours, escalate_to_role, "
                             "updated_by, updated_at) VALUES (%s, %s, %s, %s, %s, %s, %s) ON CONFLICT (policy_key) DO NOTHING")
                     .format(ident("sla_policy")),
                     (p["policy_key"], p["label"], p["reminder_after_hours"], p["escalate_after_hours"],
                      p["escalate_to_role"], p["updated_by"], p["updated_at"]))
    for r in rows["reviews"]:
        conn.execute(sql.SQL("INSERT INTO {} (tender_id, cycle, status, recommended_priority, score, factors, rules, "
                             "engine_version, recommended_at, final_priority, decided_by, decided_role, decided_at, "
                             "decision_reason, requested_at, reminder_count, version) VALUES (%s, 1, %s, %s, %s, %s, %s, %s, "
                             "%s, %s, %s, %s, %s, %s, %s, 0, 1)").format(ident("priority_review")),
                     (r["tender_id"], r["status"], r["recommended_priority"], r["score"], json.dumps(r["factors"]),
                      json.dumps(r["rules"]), r["engine_version"], r["recommended_at"], r["final_priority"],
                      r["decided_by"], r["decided_role"], r["decided_at"], r["decision_reason"], r["requested_at"]))
    for r in rows["recommendations"]:
        conn.execute(sql.SQL("INSERT INTO {} (tender_id, cycle, recommended_priority, score, factors, rules, engine_version, "
                             "computed_at, trigger) VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s)").format(ident("priority_recommendation")),
                     (r["tender_id"], r["cycle"], r["recommended_priority"], r["score"], json.dumps(r["factors"]),
                      json.dumps(r["rules"]), r["engine_version"], r["computed_at"], r["trigger"]))
    for m in rows["manual"]:
        cols = list(m.keys())
        conn.execute(sql.SQL("INSERT INTO {} ({}) VALUES ({})").format(
            ident("manual_update"), sql.SQL(", ").join(map(sql.Identifier, cols)),
            sql.SQL(", ").join(sql.Placeholder() * len(cols))), [m[c] for c in cols])
    conn.execute("SELECT setval(%s::regclass, %s)", (_seq_name(), max(len(rows["manual"]), 1)))
    for h in rows["history"]:
        history(conn, actor=h["actor"], actor_role=h["actor_role"], action=h["action"], entity_type=h["entity_type"],
                entity_key=h["entity_key"], tender_id=h["tender_id"], field=h["field"], old=h["old"], new=h["new"],
                reason=h["reason"], source=h["source"], at=h["at"])
    for o in rows["outbox"]:
        outbox(conn, kind=o["kind"], channel=o["channel"], recipients=resolve(o["role"]), recipient_role=o["role"],
               subject=o["subject"], body=o["body"], tender_id=o["tender_id"], entity_type=o["entity_type"],
               entity_key=o["entity_key"], dedupe_key=o["dedupe"], at=o["at"])
    for n in rows["notes"]:
        conn.execute(sql.SQL("INSERT INTO {} (tender_id, author, author_role, body, created_at) VALUES (%s, %s, %s, %s, %s)")
                     .format(ident("tender_note")), (n["tender_id"], n["author"], n["author_role"], n["body"], n["created_at"]))
    return {"reviews": len(rows["reviews"]), "manual": len(rows["manual"]), "history": len(rows["history"]),
            "outbox": len(rows["outbox"]), "notes": len(rows["notes"])}


def _seq_name() -> str:
    from backend.core.config import get_settings

    return f'"{get_settings().app_schema}".manual_update_seq'


def status() -> dict:
    with _state_lock:
        return dict(_status)


def set_status(**kw: Any) -> None:
    with _state_lock:
        _status.update(kw)
