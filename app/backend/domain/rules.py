"""Pure business rules (no I/O): SLA state, manual-update overlay, live trace flags, priority-aware allocation.

* SLA — from real timestamps against ``sla_policy``: ON_TRACK -> REMINDER_DUE (past the reminder threshold, the
  sweep has not reminded yet) -> REMINDED -> ESCALATED (past the escalation threshold). Decided items -> DECIDED.
* Overlay — the latest APPROVED manual update per (entity, field) replaces the JDE value; provenance becomes MANUAL.
* Allocation — per SKU x planned branch, free available stock goes to uncovered tender demand in order
  effective priority (P1 first) -> required-by date -> tender id -> line; the rest is the real shortage. Free stock left
  at other branches (after their own allocation) becomes transfer suggestions for the shortest lines, P1 first.
"""
from __future__ import annotations

import datetime as dt
from typing import Any, Iterable

from backend.core.jsonutil import parse_date, parse_ts

PRIORITY_RANK = {"P1": 1, "P2": 2, "P3": 3, "P4": 4}
SHIP_RANK = {"CREATED": 1, "PACKED": 2, "IN_TRANSIT": 3, "AT_CUSTOMER_GRN_PENDING": 4, "DELIVERED": 5}
ACTIVE = ("AWARDED", "IN_FULFILMENT")
FULFILMENT_STAGES = ("AWARDED", "IN_FULFILMENT", "COMPLETED")


def utcnow() -> dt.datetime:
    return dt.datetime.now(dt.timezone.utc).replace(tzinfo=None)


def iso(t: dt.datetime | None) -> str | None:
    return t.replace(microsecond=0).isoformat() + "Z" if t else None


# --------------------------------------------------------------------------------------------- SLA

def policy_key_for_priority(priority: str | None) -> str:
    return f"PRIORITY_{priority or 'P3'}"


def sla_info(*, pending: bool, requested_at: Any, policy: dict | None, reminder_count: int, escalated_at: Any,
             now: dt.datetime, not_applicable: bool = False) -> dict:
    if not_applicable:
        return {"state": "NOT_APPLICABLE", "policy_key": None, "reminder_due_at": None, "escalate_due_at": None,
                "age_hours": 0.0, "overdue_hours": 0.0}
    req = parse_ts(requested_at) or now
    age_h = max(0.0, (now - req).total_seconds() / 3600.0)
    rem_h = float((policy or {}).get("reminder_after_hours") or 24)
    esc_h = float((policy or {}).get("escalate_after_hours") or 72)
    out = {"policy_key": (policy or {}).get("policy_key"),
           "reminder_due_at": iso(req + dt.timedelta(hours=rem_h)),
           "escalate_due_at": iso(req + dt.timedelta(hours=esc_h)),
           "age_hours": round(age_h, 1), "overdue_hours": round(max(0.0, age_h - rem_h), 1)}
    if not pending:
        out["state"] = "DECIDED"
        out["overdue_hours"] = 0.0
    elif escalated_at or age_h >= esc_h:
        out["state"] = "ESCALATED"
    elif age_h >= rem_h:
        out["state"] = "REMINDED" if reminder_count > 0 else "REMINDER_DUE"
    else:
        out["state"] = "ON_TRACK"
    return out


# --------------------------------------------------------------------------------------------- overlay

def effective_overrides(manual_rows: Iterable[dict]) -> dict[tuple[str, str, str], dict]:
    """Latest APPROVED manual update per (entity_type, entity_key, field)."""
    best: dict[tuple[str, str, str], dict] = {}
    for m in manual_rows:
        if m.get("status") != "APPROVED":
            continue
        key = (str(m["entity_type"]), str(m["entity_key"]), str(m["field"]))
        cur = best.get(key)
        if cur is None or str(m.get("reviewed_at") or "") > str(cur.get("reviewed_at") or ""):
            best[key] = m
    return best


def _ref(m: dict) -> dict:
    return {"request_id": m["request_id"], "field": m["field"], "value": m["new_value"],
            "approved_by": m.get("reviewed_by"), "approved_at": m.get("reviewed_at")}


def apply_trace_overlay(trace: list[dict], overrides: dict, today: dt.date) -> list[dict]:
    """TraceLine dicts with SHIPMENT / ORDER_LINE overrides applied and live flags / day counts."""
    out = []
    for t in trace:
        r = dict(t)
        r["invoice_source"] = "JDE" if r.get("invoice_no") else None
        r["shipment_status_source"] = "JDE" if r.get("shipment_status") else None
        r["manual_refs"] = []
        inv = overrides.get(("ORDER_LINE", str(r["trace_id"]), "invoice_no"))
        if inv and r.get("trace_status") == "SHIPPED_NOT_INVOICED":
            try:
                r["invoice_no"] = int(inv["new_value"])
            except (TypeError, ValueError):
                r["invoice_no"] = None
            r["invoice_source"] = "MANUAL"
            r["invoice_date"] = str(inv.get("reviewed_at") or "")[:10] or None
            r["trace_status"] = "DELIVERED" if r.get("shipment_status") == "DELIVERED" else "INVOICED_IN_TRANSIT"
            r["manual_refs"].append(_ref(inv))
        if r.get("shipment_no") is not None:
            key = str(r["shipment_no"])
            st = overrides.get(("SHIPMENT", key, "shipment_status"))
            dd = overrides.get(("SHIPMENT", key, "delivered_date"))
            if st:
                r["shipment_status"] = st["new_value"]
                r["shipment_status_source"] = "MANUAL"
                r["manual_refs"].append(_ref(st))
            if dd:
                r["delivered_date"] = str(dd["new_value"])[:10]
                r["shipment_status"] = "DELIVERED"
                r["shipment_status_source"] = "MANUAL"
                r["manual_refs"].append(_ref(dd))
            if r.get("shipment_status") == "DELIVERED" and r.get("trace_status") == "INVOICED_IN_TRANSIT":
                r["trace_status"] = "DELIVERED"
        promised = parse_date(r.get("promised_delivery_date"))
        # late = still on the road past the promised date (at the customer gate / GRN pending counts as arrived)
        on_road = r.get("shipment_status") in ("CREATED", "PACKED", "IN_TRANSIT")
        r["days_late"] = (today - promised).days if (r.get("shipment_no") is not None and promised and on_road
                                                     and today > promised) else None
        ship = parse_date(r.get("ship_date"))
        r["days_uninvoiced"] = (today - ship).days if (r.get("trace_status") == "SHIPPED_NOT_INVOICED" and ship) else None
        flags = []
        if r["days_late"]:
            flags.append("DELAYED")
        if r["days_uninvoiced"] is not None:
            flags.append("INVOICE_PENDING")
        if (r.get("backordered_qty") or 0) > 0:
            flags.append("BACKORDER")
        if r.get("shipment_no") is not None and r.get("carrier_integrated") is False:
            flags.append("NO_CARRIER_INTEGRATION")
        if r["manual_refs"]:
            flags.append("MANUAL_OVERRIDE")
        r["flags"] = flags
        out.append(r)
    return out


def apply_position_overlay(positions: list[dict], overrides: dict, trace: list[dict],
                           inventory_rows: list[dict]) -> list[dict]:
    """Position dicts with POSITION overrides (fulfilled_qty, planned_branch) and the overlaid trace's shipment
    status; pending / uncovered / availability are recomputed."""
    avail = {(str(i["sku"]), str(i["branch"])): int(i.get("available") or 0) for i in inventory_rows}
    worst: dict[tuple[str, str], int] = {}
    for t in trace:
        if t.get("shipment_status") in SHIP_RANK:
            k = (str(t["tender_id"]), str(t["sku"]))
            worst[k] = min(worst.get(k, 9), SHIP_RANK[t["shipment_status"]])
    rank_name = {v: k for k, v in SHIP_RANK.items()}
    out = []
    for p in positions:
        r = dict(p)
        r["jde_fulfilled_qty"] = int(r.get("fulfilled_qty") or 0)
        r["fulfilled_source"] = "JDE"
        r["manual_override"] = None
        fq = overrides.get(("POSITION", str(r["position_id"]), "fulfilled_qty"))
        if fq:
            try:
                r["fulfilled_qty"] = max(0, min(int(float(fq["new_value"])), int(r["requested_qty"])))
                r["fulfilled_source"] = "MANUAL"
                r["manual_override"] = _ref(fq)
            except (TypeError, ValueError):
                pass
        br = overrides.get(("POSITION", str(r["position_id"]), "planned_branch"))
        if br:
            r["planned_branch"] = br["new_value"]
            r["manual_override"] = r["manual_override"] or _ref(br)
        stage = r.get("stage")
        if stage in ACTIVE:
            r["pending_qty"] = max(int(r["requested_qty"]) - int(r["fulfilled_qty"]), 0)
        else:
            r["pending_qty"] = 0
        r["committed_qty"] = min(int(r.get("committed_qty") or 0), r["pending_qty"])
        r["uncovered_qty"] = max(r["pending_qty"] - r["committed_qty"], 0)
        r["available_at_branch"] = avail.get((str(r["sku"]), str(r.get("planned_branch"))), 0)
        r["shortage_qty"] = max(r["uncovered_qty"] - r["available_at_branch"], 0) if stage in ACTIVE else 0
        k = (str(r["tender_id"]), str(r["sku"]))
        r["shipment_status"] = rank_name.get(worst[k]) if k in worst else r.get("shipment_status")
        if stage in ACTIVE:
            r["position_status"] = ("FULFILLED" if r["pending_qty"] == 0 else
                                    "PARTIAL" if int(r["fulfilled_qty"]) > 0 else "OPEN")
        out.append(r)
    return out


# --------------------------------------------------------------------------------------------- allocation

def _req_key(p: dict) -> tuple:
    rb = str(p.get("required_by_date") or "9999-12-31")
    return (PRIORITY_RANK.get(str(p.get("effective_priority") or "P3"), 3), rb, str(p["tender_id"]), int(p["line_no"]))


def allocate(positions: list[dict], inventory_rows: list[dict]) -> tuple[list[dict], list[dict], list[dict]]:
    """Priority-aware allocation. Returns (positions with allocated_qty / priority_short_qty / allocation_rank /
    transfer_suggestion, inventory rows with allocated_to_tenders / free_after_allocation, transfer suggestions)."""
    free = {(str(i["sku"]), str(i["branch"])): int(i.get("available") or 0) for i in inventory_rows}
    allocated: dict[tuple[str, str], int] = {}
    pos = [dict(p, allocated_qty=0, priority_short_qty=0, allocation_rank=None, transfer_suggestion=None)
           for p in positions]
    demand = [p for p in pos if p.get("stage") in ACTIVE and int(p.get("uncovered_qty") or 0) > 0 and p.get("planned_branch")]
    groups: dict[tuple[str, str], list[dict]] = {}
    for p in demand:
        groups.setdefault((str(p["sku"]), str(p["planned_branch"])), []).append(p)
    for key, lines in groups.items():
        lines.sort(key=_req_key)
        for i, p in enumerate(lines, start=1):
            take = min(int(p["uncovered_qty"]), free.get(key, 0))
            free[key] = free.get(key, 0) - take
            allocated[key] = allocated.get(key, 0) + take
            p["allocated_qty"] = take
            p["priority_short_qty"] = int(p["uncovered_qty"]) - take
            p["allocation_rank"] = i
    # transfers: shortest lines first by priority, from the branch with the most free stock left
    short_branches = {(str(p["sku"]), str(p["planned_branch"])) for p in demand if p["priority_short_qty"] > 0}
    transfers: list[dict] = []
    for p in sorted([p for p in demand if p["priority_short_qty"] > 0], key=_req_key):
        sku = str(p["sku"])
        need = int(p["priority_short_qty"])
        while need > 0:
            donors = [(q, b) for (s_, b), q in free.items() if s_ == sku and b != p["planned_branch"] and q > 0
                      and (s_, b) not in short_branches]
            if not donors:
                break
            qty_free, branch = max(donors)
            qty = min(need, qty_free)
            free[(sku, branch)] -= qty
            need -= qty
            t = {"sku": sku, "sku_description": p.get("sku_description"), "from_branch": branch,
                 "to_branch": p["planned_branch"], "qty": qty, "for_tender_id": p["tender_id"],
                 "for_buyer": p.get("buyer_name"), "priority": p.get("effective_priority"),
                 "reason": (f"{p.get('effective_priority') or 'P?'} {p['tender_id']} is short {p['priority_short_qty']} at "
                            f"{p['planned_branch']} after priority allocation; {branch} has {qty_free} free with no "
                            f"competing tender demand.")}
            transfers.append(t)
            if p["transfer_suggestion"] is None:
                p["transfer_suggestion"] = {"from_branch": branch, "qty": qty}
    inv = []
    for i in inventory_rows:
        key = (str(i["sku"]), str(i["branch"]))
        a = allocated.get(key, 0)
        inv.append(dict(i, allocated_to_tenders=a, free_after_allocation=int(i.get("available") or 0) - a))
    return pos, inv, transfers
