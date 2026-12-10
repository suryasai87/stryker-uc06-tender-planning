"""Every read view of the API as a pure function of (gold rows, workflow state, now, identity).

``Model`` is built once per request: approved manual updates are overlaid on the JDE trace and positions, effective
priorities (final ?? recommended) drive the priority-aware allocation, SLA states come from real timestamps. Views
return the exact shapes of ``frontend/src/lib/types.ts``.
"""
from __future__ import annotations

import datetime as dt
from typing import Any

from backend.core.identity import Actor
from backend.core.jsonutil import parse_date
from backend.domain import perms
from backend.domain.engine import fmt_inr
from backend.domain.rules import (ACTIVE, FULFILMENT_STAGES, PRIORITY_RANK, allocate, apply_position_overlay,
                                  apply_trace_overlay, effective_overrides, policy_key_for_priority, sla_info)

PRE_AWARD = ("IDENTIFIED", "BID_SUBMITTED", "TECH_EVAL", "FIN_EVAL")
STAGE_LABEL = {"IDENTIFIED": "Identified", "BID_SUBMITTED": "Bid submitted", "TECH_EVAL": "Technical evaluation",
               "FIN_EVAL": "Financial evaluation", "AWARDED": "Awarded", "IN_FULFILMENT": "In fulfilment",
               "COMPLETED": "Completed", "LOST": "Lost (L1)", "CANCELLED": "Cancelled"}
GOVT_LABEL = {"CENTRAL_AUTONOMOUS": "Central autonomous (AIIMS / INI)", "CENTRAL_GOVT": "Central government",
              "DEFENCE": "Defence (AFMS)", "ESIC": "ESIC", "STATE_GOVT": "State government", "PSU": "PSU",
              "PRIVATE": "Private"}
SUMMARY_KEYS = ("tender_id", "tender_ref_no", "portal", "buyer_name", "govt_class", "is_government", "is_strategic",
                "region", "buyer_state", "tender_title", "franchise_code", "franchise", "stage", "l1_status", "l1_bidder",
                "price_gap_pct", "estimated_value_inr", "bid_due_date", "required_by_date", "legacy_priority")
HEADER_KEYS = ("strategic_reason", "buyer_city", "contract_type", "publish_date", "bid_open_date", "po_number", "po_date",
               "line_count", "total_requested_qty", "stryker_rank", "l1_value_inr", "stryker_value_inr", "bidder_count",
               "legacy_priority_label", "legacy_finalized_by", "legacy_finalized_on", "invoiced_inr", "tracker_supply_pct",
               "sales_owner", "tender_ops_owner", "remarks")
REVIEW_KEYS = ("tender_id", "cycle", "status", "recommended_priority", "score", "factors", "rules", "engine_version",
               "recommended_at", "final_priority", "decided_by", "decided_role", "decided_at", "decision_reason",
               "requested_at", "reminder_count", "last_reminder_at", "escalated_at", "version")
MANUAL_KEYS = ("request_id", "entity_type", "entity_key", "tender_id", "field", "current_value", "new_value", "reason",
               "evidence_ref", "status", "requested_by", "requested_role", "requested_at", "reviewed_by", "reviewed_role",
               "reviewed_at", "review_comment")
POSITION_KEYS = ("position_id", "tender_id", "buyer_name", "line_no", "sku", "sku_description", "franchise_code", "stage",
                 "effective_priority", "requested_qty", "ordered_qty", "fulfilled_qty", "jde_fulfilled_qty",
                 "fulfilled_source", "backordered_qty", "committed_qty", "pending_qty", "uncovered_qty", "unit_price_inr",
                 "line_value_inr", "required_by_date", "planned_branch", "plan_status", "import_eta", "available_at_branch",
                 "available_network", "shortage_qty", "allocated_qty", "priority_short_qty", "allocation_rank",
                 "best_alt_branch", "best_alt_available", "transfer_suggestion", "so_refs", "invoice_refs", "shipment_refs",
                 "shipment_status", "position_status", "manual_override")
TRACE_KEYS = ("trace_id", "tender_id", "buyer_name", "order_no", "order_type", "line_id", "line_no", "sku",
              "sku_description", "branch", "ordered_qty", "shipped_qty", "backordered_qty", "committed_qty", "extended_inr",
              "order_date", "promised_date", "ship_date", "invoice_no", "invoice_source", "invoice_date",
              "invoice_gross_inr", "invoice_open_inr", "invoice_pay_status", "shipment_no", "carrier", "carrier_integrated",
              "awb_no", "shipment_status", "shipment_status_source", "promised_delivery_date", "delivered_date",
              "jde_status", "trace_status", "days_late", "days_uninvoiced", "flags")


def _pick(row: dict, keys: tuple[str, ...]) -> dict:
    return {k: row.get(k) for k in keys}


class Model:
    """Derived per request from gold + workflow state."""

    def __init__(self, gold: dict, state: dict, now: dt.datetime, actor: Actor | None = None) -> None:
        self.gold, self.state, self.now, self.actor = gold, state, now, actor
        self.today = now.date()
        self.headers = {h["tender_id"]: h for h in gold["headers"]}
        self.policies = {p["policy_key"]: p for p in state["policies"]}
        self.reviews = {r["tender_id"]: self._review(r) for r in state["reviews"]}
        self.overrides = effective_overrides(state["manual"])
        buyer = {t: h["buyer_name"] for t, h in self.headers.items()}
        trace_in = [dict(t, buyer_name=buyer.get(t["tender_id"], "")) for t in gold["trace"]]
        self.trace = apply_trace_overlay(trace_in, self.overrides, self.today)
        pos_in = [dict(p, buyer_name=buyer.get(p["tender_id"], ""),
                       effective_priority=(self.reviews.get(p["tender_id"]) or {}).get("effective_priority"))
                  for p in gold["positions"]]
        pos = apply_position_overlay(pos_in, self.overrides, self.trace, gold["inventory"])
        self.positions, self.inventory, self.transfers = allocate(pos, gold["inventory"])
        self.shipments = self._shipments()
        self.manual_by_id = {m["request_id"]: m for m in state["manual"]}

    # ----------------------------------------------------------------------------------------- building blocks
    def _review(self, r: dict) -> dict:
        h = self.headers.get(r["tender_id"], {})
        pending = r["status"] == "PENDING_REVIEW"
        pol = self.policies.get(policy_key_for_priority(r["recommended_priority"]))
        sla = sla_info(pending=pending, requested_at=r["requested_at"], policy=pol,
                       reminder_count=int(r.get("reminder_count") or 0), escalated_at=r.get("escalated_at"), now=self.now,
                       not_applicable=r["status"] == "AUTO_CLOSED")
        out = _pick(r, REVIEW_KEYS)
        out.update(score=float(r["score"]), effective_priority=r.get("final_priority") or r["recommended_priority"],
                   legacy_priority=h.get("legacy_priority"), legacy_label=h.get("legacy_priority_label"), sla=sla)
        return out

    def manual_out(self, m: dict) -> dict:
        actor = self.actor
        pending = m["status"] == "PENDING"
        sla = sla_info(pending=pending, requested_at=m["requested_at"], policy=self.policies.get("MANUAL_UPDATE"),
                       reminder_count=int(m.get("reminder_count") or 0), escalated_at=m.get("escalated_at"), now=self.now)
        spec = perms.field_spec(m["field"]) or {}
        out = _pick(m, MANUAL_KEYS)
        is_maker = bool(actor) and actor.email == m["requested_by"]
        can_role = bool(actor) and perms.can(actor, "manual.approve")
        why = None
        if pending and not can_role:
            why = "Only a Business Head or Planning checker can approve or reject manual updates."
        elif pending and is_maker:
            why = "You requested this update - a different checker must approve it (segregation of duties)."
        out.update(field_label=spec.get("label", m["field"]), age_hours=sla["age_hours"], sla=sla,
                   can_approve=pending and can_role and not is_maker, can_withdraw=pending and is_maker, why_not=why)
        return out

    def _shipments(self) -> list[dict]:
        pending = {(m["entity_key"]): m["request_id"] for m in self.state["manual"]
                   if m["status"] == "PENDING" and m["entity_type"] == "SHIPMENT"}
        by: dict[int, dict] = {}
        for t in self.trace:
            no = t.get("shipment_no")
            if no is None:
                continue
            s = by.get(no)
            if s is None:
                refs = [r for r in t.get("manual_refs", []) if r["field"] in ("shipment_status", "delivered_date")]
                s = by[no] = {"shipment_no": no, "tender_id": t["tender_id"], "buyer_name": t["buyer_name"],
                              "carrier": t.get("carrier"), "carrier_integrated": bool(t.get("carrier_integrated")),
                              "awb_no": t.get("awb_no"), "origin_branch": t.get("branch"), "ship_date": t.get("ship_date"),
                              "promised_delivery_date": t.get("promised_delivery_date"),
                              "delivered_date": t.get("delivered_date"), "status": t.get("shipment_status"),
                              "status_source": t.get("shipment_status_source") or "JDE", "days_late": t.get("days_late"),
                              "delayed": bool(t.get("days_late")), "lines": 0, "qty": 0, "value_inr": 0.0,
                              "manual_override": refs[0] if refs else None, "pending_request_id": pending.get(str(no))}
            s["lines"] += 1
            s["qty"] += int(t.get("shipped_qty") or 0)
            s["value_inr"] += float(t.get("extended_inr") or 0.0)
        return sorted(by.values(), key=lambda s: (not s["delayed"], str(s.get("ship_date") or "")), reverse=False)

    def positions_of(self, tender_id: str) -> list[dict]:
        return sorted([p for p in self.positions if p["tender_id"] == tender_id], key=lambda p: p["line_no"])

    def summary(self, h: dict) -> dict:
        tid = h["tender_id"]
        pos = self.positions_of(tid)
        req = sum(int(p["requested_qty"]) for p in pos)
        ful = sum(int(p["fulfilled_qty"]) for p in pos)
        stage = h.get("stage")
        fpct = round(100.0 * ful / req, 1) if (req and stage in FULFILMENT_STAGES) else 0.0
        tr = [t for t in self.trace if t["tender_id"] == tid]
        rv = self.reviews.get(tid)
        out = _pick(h, SUMMARY_KEYS)
        out.update(
            fulfilment_pct=fpct, pending_qty=sum(int(p["pending_qty"]) for p in pos),
            shortage_lines=sum(1 for p in pos if p["priority_short_qty"] > 0),
            short_qty=sum(int(p["priority_short_qty"]) for p in pos),
            uninvoiced_lines=sum(1 for t in tr if t["trace_status"] == "SHIPPED_NOT_INVOICED"),
            delayed_shipments=len({t["shipment_no"] for t in tr if t.get("days_late")}),
            priority=None if not rv else {"recommended": rv["recommended_priority"], "final": rv["final_priority"],
                                          "effective": rv["effective_priority"], "status": rv["status"],
                                          "sla_state": rv["sla"]["state"], "score": rv["score"]},
            manual_overrides=sum(1 for m in self.state["manual"] if m["tender_id"] == tid and m["status"] == "APPROVED"))
        return out

    def header(self, h: dict) -> dict:
        out = self.summary(h)
        out.update(_pick(h, HEADER_KEYS))
        tid = h["tender_id"]
        tr = [t for t in self.trace if t["tender_id"] == tid]
        out["fulfilled_qty"] = sum(int(p["fulfilled_qty"]) for p in self.positions_of(tid))
        out["open_shipments"] = len({t["shipment_no"] for t in tr if t.get("shipment_no") is not None
                                     and t.get("shipment_status") != "DELIVERED"})
        tsp = h.get("tracker_supply_pct")
        out["tracker_drift_pts"] = round(float(tsp) - out["fulfilment_pct"], 1) if tsp is not None else None
        return out

    def queue_item(self, rv: dict) -> dict:
        h = self.headers.get(rv["tender_id"], {})
        return {**rv, "buyer_name": h.get("buyer_name", ""), "tender_title": h.get("tender_title", ""),
                "govt_class": h.get("govt_class"), "is_strategic": bool(h.get("is_strategic")), "stage": h.get("stage"),
                "franchise": h.get("franchise"), "estimated_value_inr": h.get("estimated_value_inr") or 0.0,
                "l1_status": h.get("l1_status")}


# --------------------------------------------------------------------------------------------- views

def tenders(m: Model, *, stage: str | None = None, govt_class: str | None = None, priority: str | None = None,
            franchise: str | None = None, q: str | None = None) -> list[dict]:
    out = []
    needle = (q or "").strip().lower()
    for h in sorted(m.headers.values(), key=lambda x: x["tender_id"]):
        s = m.summary(h)
        if stage and s["stage"] not in stage.split(","):
            continue
        if govt_class and s["govt_class"] not in govt_class.split(","):
            continue
        if franchise and s["franchise_code"] not in franchise.split(","):
            continue
        if priority and (not s["priority"] or s["priority"]["effective"] not in priority.split(",")):
            continue
        if needle and needle not in " ".join(str(s.get(k) or "") for k in
                                             ("tender_id", "tender_ref_no", "buyer_name", "tender_title", "buyer_state")).lower():
            continue
        out.append(s)
    return out


def tender_detail(m: Model, tender_id: str) -> dict | None:
    h = m.headers.get(tender_id)
    if not h:
        return None
    skus = {p["sku"] for p in m.gold["positions"] if p["tender_id"] == tender_id}
    return {
        "header": m.header(h),
        "review": m.reviews.get(tender_id),
        "recommendation_history": sorted([{"cycle": r["cycle"], "priority": r["recommended_priority"], "score": float(r["score"]),
                                           "computed_at": r["computed_at"], "trigger": r["trigger"]}
                                          for r in m.state["recommendations"] if r["tender_id"] == tender_id],
                                         key=lambda x: x["cycle"]),
        "lines": [_pick(p, POSITION_KEYS) for p in m.positions_of(tender_id)],
        "bids": sorted([b for b in m.gold["bids"] if b["tender_id"] == tender_id],
                       key=lambda b: (b.get("rank_no") or 99, b["bid_id"])),
        "trace": [_pick(t, TRACE_KEYS) for t in m.trace if t["tender_id"] == tender_id],
        "inventory": sorted([i for i in m.inventory if i["sku"] in skus], key=lambda i: (i["sku"], i["branch"])),
        "history": [h_ for h_ in m.state["history"] if h_.get("tender_id") == tender_id],
        "notes": [n for n in m.state["notes"] if n["tender_id"] == tender_id],
        "approvals": [m.manual_out(x) for x in m.state["manual"] if x["tender_id"] == tender_id],
    }


def priority_queue(m: Model, status: str = "pending") -> dict:
    items = [m.queue_item(r) for r in m.reviews.values()]
    sev = {"ESCALATED": 0, "REMINDED": 1, "REMINDER_DUE": 2, "ON_TRACK": 3}
    counts = {"pending": sum(1 for i in items if i["status"] == "PENDING_REVIEW"),
              "reminder_due": sum(1 for i in items if i["sla"]["state"] in ("REMINDER_DUE", "REMINDED")),
              "escalated": sum(1 for i in items if i["sla"]["state"] == "ESCALATED"),
              "decided": sum(1 for i in items if i["status"] in ("CONFIRMED", "OVERRIDDEN")),
              "auto_closed": sum(1 for i in items if i["status"] == "AUTO_CLOSED")}
    if status == "pending":
        items = [i for i in items if i["status"] == "PENDING_REVIEW"]
    elif status == "decided":
        items = [i for i in items if i["status"] in ("CONFIRMED", "OVERRIDDEN", "AUTO_CLOSED")]
    pend = sorted([i for i in items if i["status"] == "PENDING_REVIEW"],
                  key=lambda i: (sev.get(i["sla"]["state"], 9), PRIORITY_RANK[i["recommended_priority"]], -i["sla"]["age_hours"]))
    done = sorted([i for i in items if i["status"] != "PENDING_REVIEW"], key=lambda i: str(i.get("decided_at") or ""),
                  reverse=True)
    return {"items": pend + done, "counts": counts, "policies": list(m.policies.values())}


def inventory(m: Model, *, sku: str | None = None, branch: str | None = None, status: str | None = None) -> dict:
    rows = m.inventory
    if sku:
        rows = [r for r in rows if r["sku"] == sku]
    if branch:
        rows = [r for r in rows if r["branch"] == branch]
    if status:
        rows = [r for r in rows if r["cover_status"] in status.split(",")]
    keys = {(r["sku"], r["branch"]) for r in rows}
    skus = {r["sku"] for r in rows}
    lots = [l for l in m.gold["lots"] if (l["sku"], l["branch"]) in keys]
    demand = [_pick(p, POSITION_KEYS) for p in m.positions if p["sku"] in skus and p.get("planned_branch")
              and ((p["stage"] in ACTIVE and p["uncovered_qty"] > 0) or p["position_status"] == "PIPELINE")]
    demand.sort(key=lambda p: (p["sku"], PRIORITY_RANK.get(str(p.get("effective_priority") or "P3"), 3),
                               str(p.get("required_by_date") or "9999")))
    transfers = [t for t in m.transfers if t["sku"] in skus]
    return {"rows": sorted(rows, key=lambda r: (r["franchise_code"] or "", r["sku"], r["branch"])), "lots": lots,
            "demand": demand, "transfers": transfers,
            "totals": {"on_hand": sum(r["on_hand"] for r in rows), "available": sum(r["available"] for r in rows),
                       "uncovered_demand": sum(r["tender_uncovered_demand"] for r in rows),
                       "short_rows": sum(1 for r in rows if r["cover_status"] == "SHORT"),
                       "held_qty": sum(r["held_qty"] for r in rows), "on_po": sum(r["on_po"] for r in rows),
                       "free_after_allocation": sum(max(0, r["free_after_allocation"]) for r in rows)}}


def fulfilment(m: Model) -> dict:
    pos = [_pick(p, POSITION_KEYS) for p in m.positions if p["stage"] in FULFILMENT_STAGES]
    act = [p for p in pos if p["stage"] in ACTIVE]
    req = sum(p["requested_qty"] for p in act)
    ful = sum(p["fulfilled_qty"] for p in act)
    trace = [_pick(t, TRACE_KEYS) for t in m.trace]
    return {"positions": pos, "trace": trace, "shipments": m.shipments,
            "totals": {"requested_qty": req, "fulfilled_qty": ful, "pending_qty": sum(p["pending_qty"] for p in act),
                       "fulfilment_pct": round(100.0 * ful / req, 1) if req else 0.0,
                       "delayed_shipments": sum(1 for s in m.shipments if s["delayed"]),
                       "uninvoiced_lines": sum(1 for t in trace if t["trace_status"] == "SHIPPED_NOT_INVOICED"),
                       "backordered_qty": sum(int(t["backordered_qty"] or 0) for t in trace if t["order_type"] != "S5"),
                       "manual_overrides": sum(1 for x in m.state["manual"] if x["status"] == "APPROVED")}}


def manual_field_specs(branches: list[dict]) -> list[dict]:
    out = []
    for f in perms.MANUAL_FIELDS:
        f = dict(f)
        if f["field"] == "planned_branch":
            f["options"] = [{"value": b["code"], "label": f"{b['code']} {b['name']}"} for b in branches]
        out.append(f)
    return out


def approvals(m: Model, branches: list[dict], *, status: str | None = "PENDING", mine: bool = False) -> dict:
    allm = [m.manual_out(x) for x in sorted(m.state["manual"], key=lambda x: str(x["requested_at"]), reverse=True)]
    counts = {k: sum(1 for x in allm if x["status"] == k.upper()) for k in ("pending", "approved", "rejected", "withdrawn")}
    counts["overdue"] = sum(1 for x in allm if x["status"] == "PENDING" and x["sla"]["state"] in ("REMINDER_DUE", "REMINDED", "ESCALATED"))
    items = allm
    if status and status.upper() != "ALL":
        items = [x for x in items if x["status"] == status.upper()]
    if mine and m.actor:
        items = [x for x in items if x["requested_by"] == m.actor.email]
    return {"items": items, "counts": counts, "fields": manual_field_specs(branches)}


def history(m: Model, *, tender_id: str | None = None, entity_type: str | None = None, limit: int = 100) -> list[dict]:
    rows = m.state["history"]
    if tender_id:
        rows = [r for r in rows if r.get("tender_id") == tender_id]
    if entity_type:
        rows = [r for r in rows if r.get("entity_type") == entity_type]
    return rows[: max(1, min(int(limit), 500))]


def dashboard(m: Model) -> dict:
    from backend.domain.insights import insights

    hs = list(m.headers.values())
    summaries = {h["tender_id"]: m.summary(h) for h in hs}
    act_pos = [p for p in m.positions if p["stage"] in ACTIVE]
    req = sum(int(p["requested_qty"]) for p in act_pos)
    ful = sum(int(p["fulfilled_qty"]) for p in act_pos)
    val = sum(float(p["line_value_inr"] or 0) for p in act_pos)
    fval = sum(int(p["fulfilled_qty"]) * float(p["unit_price_inr"] or 0) for p in act_pos)
    won = sum(1 for h in hs if h.get("l1_status") == "WON")
    lost = sum(1 for h in hs if h.get("l1_status") == "LOST")
    pend = [r for r in m.reviews.values() if r["status"] == "PENDING_REVIEW"]
    kpis = {
        "pipeline_value_inr": sum(float(h["estimated_value_inr"] or 0) for h in hs if h["stage"] in PRE_AWARD),
        "awarded_value_inr": sum(float(h["estimated_value_inr"] or 0) for h in hs if h["stage"] in FULFILMENT_STAGES),
        "win_rate_pct": round(100.0 * won / (won + lost), 1) if (won + lost) else 0.0,
        "fulfilment_pct": round(100.0 * ful / req, 1) if req else 0.0,
        "fulfilment_value_pct": round(100.0 * fval / val, 1) if val else 0.0,
        "shortage_lines": sum(1 for p in act_pos if p["priority_short_qty"] > 0),
        "short_qty": sum(int(p["priority_short_qty"]) for p in act_pos),
        "overdue_decisions": sum(1 for r in pend if r["sla"]["state"] in ("REMINDER_DUE", "REMINDED", "ESCALATED")),
        "escalated_decisions": sum(1 for r in pend if r["sla"]["state"] == "ESCALATED"),
        "delayed_shipments": sum(1 for s in m.shipments if s["delayed"]),
        "uninvoiced_lines": sum(1 for t in m.trace if t["trace_status"] == "SHIPPED_NOT_INVOICED"),
        "pending_approvals": sum(1 for x in m.state["manual"] if x["status"] == "PENDING"),
        "active_tenders": sum(1 for h in hs if h["stage"] in ACTIVE),
    }
    by_stage = []
    for st, label in STAGE_LABEL.items():
        rows = [h for h in hs if h["stage"] == st]
        by_stage.append({"stage": st, "label": label, "count": len(rows),
                         "value_inr": sum(float(h["estimated_value_inr"] or 0) for h in rows)})
    by_gc = []
    for gc, label in GOVT_LABEL.items():
        rows = [h for h in hs if h["govt_class"] == gc]
        if rows:
            by_gc.append({"govt_class": gc, "label": label, "count": len(rows),
                          "value_inr": sum(float(h["estimated_value_inr"] or 0) for h in rows),
                          "awarded_value_inr": sum(float(h["estimated_value_inr"] or 0) for h in rows
                                                   if h["stage"] in FULFILMENT_STAGES)})
    mix = []
    for p in ("P1", "P2", "P3", "P4"):
        mix.append({"priority": p,
                    "pending": sum(1 for r in m.reviews.values() if r["status"] == "PENDING_REVIEW" and r["effective_priority"] == p),
                    "decided": sum(1 for r in m.reviews.values() if r["status"] != "PENDING_REVIEW" and r["effective_priority"] == p)})
    fbt = []
    for h in hs:
        if h["stage"] not in ACTIVE:
            continue
        s = summaries[h["tender_id"]]
        pos = m.positions_of(h["tender_id"])
        fbt.append({"tender_id": h["tender_id"], "buyer_name": h["buyer_name"],
                    "requested_qty": sum(int(p["requested_qty"]) for p in pos),
                    "fulfilled_qty": sum(int(p["fulfilled_qty"]) for p in pos), "fulfilment_pct": s["fulfilment_pct"],
                    "effective_priority": (s["priority"] or {}).get("effective")})
    fbt.sort(key=lambda x: (PRIORITY_RANK.get(str(x["effective_priority"] or "P3"), 3), x["fulfilment_pct"]))
    return {"kpis": kpis, "by_stage": by_stage, "by_govt_class": by_gc, "priority_mix": mix,
            "fulfilment_by_tender": fbt[:12], "insights": insights(m)}


def value_text(v: Any) -> str:
    return fmt_inr(float(v or 0))


def days_between(a: Any, b: dt.date) -> int | None:
    d = parse_date(a)
    return (d - b).days if d else None
