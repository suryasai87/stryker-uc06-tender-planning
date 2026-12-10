"""Actionable insights for the management dashboard — deterministic rules over the request Model.

Each insight says what is wrong, why it matters and what to do, with a deep link. Severity: critical (P1/P2 money
or patient-facing risk now), high (act this week), medium (hygiene / data quality), info.
"""
from __future__ import annotations

from typing import TYPE_CHECKING

from backend.core.jsonutil import parse_date
from backend.domain.engine import fmt_inr
from backend.domain.rules import ACTIVE, PRIORITY_RANK

if TYPE_CHECKING:  # pragma: no cover
    from backend.domain.views import Model

SEV_RANK = {"critical": 0, "high": 1, "medium": 2, "info": 3}


def _sku(m: "Model", sku: str) -> str:
    for p in m.gold["positions"]:
        if p["sku"] == sku:
            return str(p.get("sku_description") or sku)
    return sku


def insights(m: "Model") -> list[dict]:
    out: list[dict] = []
    add = out.append

    # shortages after priority allocation (+ transfer / import hint)
    for p in m.positions:
        if p["stage"] not in ACTIVE or p["priority_short_qty"] <= 0:
            continue
        pr = p.get("effective_priority") or "P3"
        hint = (f" Transfer {p['transfer_suggestion']['qty']} from {p['transfer_suggestion']['from_branch']}."
                if p.get("transfer_suggestion") else
                f" Import indent ETA {p['import_eta']}." if p.get("import_eta") else
                " No free stock elsewhere - expedite an import indent.")
        add({"insight_id": f"SHORT-{p['position_id']}", "severity": "critical" if PRIORITY_RANK.get(pr, 3) <= 2 else "high",
             "kind": "SHORTAGE",
             "title": f"{pr} {p['buyer_name']}: short {p['priority_short_qty']} x {p['sku_description']} at {p['planned_branch']}",
             "detail": (f"Needs {p['uncovered_qty']} more for {p['tender_id']} line {p['line_no']}; priority allocation gave it "
                        f"{p['allocated_qty']} of the free stock at {p['planned_branch']}.{hint}"),
             "tender_id": p["tender_id"], "sku": p["sku"], "action_label": "Open tender",
             "link": f"/tenders/{p['tender_id']}", "metric": float(p["priority_short_qty"])})

    for t in m.transfers:
        add({"insight_id": f"XFER-{t['sku']}-{t['from_branch']}-{t['to_branch']}-{t['for_tender_id']}",
             "severity": "high", "kind": "TRANSFER",
             "title": f"Transfer {t['qty']} x {t['sku_description']} {t['from_branch']} -> {t['to_branch']}",
             "detail": t["reason"], "tender_id": t["for_tender_id"], "sku": t["sku"], "action_label": "Plan transfer",
             "link": f"/inventory?sku={t['sku']}", "metric": float(t["qty"])})

    # decisions past SLA
    for r in m.reviews.values():
        if r["status"] != "PENDING_REVIEW":
            continue
        h = m.headers.get(r["tender_id"], {})
        st = r["sla"]["state"]
        if st == "ESCALATED":
            add({"insight_id": f"ESC-{r['tender_id']}", "severity": "critical", "kind": "ESCALATED_DECISION",
                 "title": f"Priority decision escalated: {r['tender_id']} {h.get('buyer_name', '')}",
                 "detail": (f"Recommended {r['recommended_priority']} (score {r['score']:.0f}) has waited "
                            f"{r['sla']['age_hours']:.0f} h for a Business Head decision; the escalation threshold passed."),
                 "tender_id": r["tender_id"], "sku": None, "action_label": "Review now", "link": "/priority",
                 "metric": r["sla"]["age_hours"]})
        elif st in ("REMINDER_DUE", "REMINDED"):
            add({"insight_id": f"OVERDUE-{r['tender_id']}", "severity": "high", "kind": "OVERDUE_DECISION",
                 "title": f"Priority decision overdue: {r['tender_id']} {h.get('buyer_name', '')}",
                 "detail": (f"Pending {r['sla']['age_hours']:.0f} h (reminder after "
                            f"{r['sla']['age_hours'] - r['sla']['overdue_hours']:.0f} h); "
                            f"{'reminder sent' if st == 'REMINDED' else 'reminder due at the next SLA check'}."),
                 "tender_id": r["tender_id"], "sku": None, "action_label": "Review", "link": "/priority",
                 "metric": r["sla"]["overdue_hours"]})
        legacy = r.get("legacy_priority")
        if legacy and legacy != r["recommended_priority"]:
            add({"insight_id": f"LEGACY-{r['tender_id']}", "severity": "medium", "kind": "LEGACY_PRIORITY_MISMATCH",
                 "title": f"Legacy sheet says {legacy}, engine recommends {r['recommended_priority']}: {r['tender_id']}",
                 "detail": (f"{h.get('buyer_name', '')} was finalized as {r.get('legacy_label')} in the Excel sheet; "
                            f"{'; '.join(r['rules']) or 'the score band differs'}."),
                 "tender_id": r["tender_id"], "sku": None, "action_label": "Compare factors", "link": "/priority",
                 "metric": None})

    # shipments late
    for s in m.shipments:
        if not s["delayed"]:
            continue
        pr = (m.reviews.get(s["tender_id"]) or {}).get("effective_priority") or "P3"
        no_int = "" if s["carrier_integrated"] else " The carrier has no POD integration - request a manual status update with the POD."
        add({"insight_id": f"LATE-{s['shipment_no']}", "severity": "critical" if (s["days_late"] or 0) >= 7 and PRIORITY_RANK.get(pr, 3) <= 2 else "high",
             "kind": "DELAYED_SHIPMENT",
             "title": f"{s['carrier']} shipment {s['shipment_no']} to {s['buyer_name']} is {s['days_late']} days late",
             "detail": f"Promised {s['promised_delivery_date']}, status {s['status']}; AWB {s['awb_no']}.{no_int}",
             "tender_id": s["tender_id"], "sku": None, "action_label": "Track shipment", "link": "/fulfilment",
             "metric": float(s["days_late"] or 0)})

    # shipped but not invoiced
    for t in m.trace:
        if t["trace_status"] != "SHIPPED_NOT_INVOICED":
            continue
        d = t.get("days_uninvoiced") or 0
        add({"insight_id": f"INV-{t['trace_id']}", "severity": "high" if d >= 3 else "medium", "kind": "INVOICE_PENDING",
             "title": f"{t['buyer_name']}: {t['shipped_qty']} x {t['sku_description']} shipped {d} days ago, not invoiced",
             "detail": (f"SO {t['order_no']} line {t['line_no']:g} is ship-confirmed (JDE {t['jde_status']}) but no tax invoice "
                        f"exists - {fmt_inr(t['extended_inr'])} of revenue and the buyer's payment clock are waiting."),
             "tender_id": t["tender_id"], "sku": t["sku"], "action_label": "Open tender",
             "link": f"/tenders/{t['tender_id']}", "metric": float(d)})

    # legacy tracker drift vs the system
    for h in m.headers.values():
        if h.get("tracker_supply_pct") is None:
            continue
        s = m.summary(h)
        drift = round(float(h["tracker_supply_pct"]) - s["fulfilment_pct"], 1)
        if abs(drift) >= 5:
            add({"insight_id": f"DRIFT-{h['tender_id']}", "severity": "medium", "kind": "TRACKER_DRIFT",
                 "title": f"Legacy tracker {h['tracker_supply_pct']:.0f}% vs system {s['fulfilment_pct']:.0f}%: {h['tender_id']}",
                 "detail": (f"The Summarized Tender Fulfilment Tracker for {h['buyer_name']} is "
                            f"{'ahead of' if drift > 0 else 'behind'} JDE + approved manual updates by {abs(drift):.1f} points."),
                 "tender_id": h["tender_id"], "sku": None, "action_label": "Reconcile",
                 "link": f"/tenders/{h['tender_id']}", "metric": drift})

    # reservation still held for a lost tender
    for t in m.trace:
        h = m.headers.get(t["tender_id"], {})
        if t["trace_status"] == "RESERVATION_OPEN" and h.get("stage") in ("LOST", "CANCELLED"):
            add({"insight_id": f"RELEASE-{t['trace_id']}", "severity": "high", "kind": "LOST_TENDER_RELEASE",
                 "title": f"Release {t['committed_qty'] or t['ordered_qty']} x {t['sku_description']} reserved for lost tender {t['tender_id']}",
                 "detail": (f"Reservation order {t['order_type']} {t['order_no']} still soft-commits stock at {t['branch']} "
                            f"for {h.get('buyer_name')} (L1 lost to {h.get('l1_bidder')}). Cancel it to free the stock."),
                 "tender_id": t["tender_id"], "sku": t["sku"], "action_label": "View inventory",
                 "link": f"/inventory?sku={t['sku']}", "metric": float(t["ordered_qty"] or 0)})

    # bids due soon
    for h in m.headers.values():
        if h.get("stage") != "IDENTIFIED":
            continue
        due = parse_date(h.get("bid_due_date"))
        if not due:
            continue
        days = (due - m.today).days
        if 0 <= days <= 14:
            r = m.reviews.get(h["tender_id"]) or {}
            add({"insight_id": f"BID-{h['tender_id']}", "severity": "high" if days <= 7 else "medium", "kind": "BID_DUE_SOON",
                 "title": f"Bid due in {days} days: {h['buyer_name']}",
                 "detail": (f"{h['tender_title']} ({fmt_inr(h.get('estimated_value_inr'))}); priority "
                            f"{r.get('effective_priority', '?')} is {str(r.get('status', 'unknown')).replace('_', ' ').lower()}."),
                 "tender_id": h["tender_id"], "sku": None, "action_label": "Open tender",
                 "link": f"/tenders/{h['tender_id']}", "metric": float(days)})

    # manual updates waiting for a checker
    for x in m.state["manual"]:
        if x["status"] != "PENDING":
            continue
        mo = m.manual_out(x)
        late = mo["sla"]["state"] in ("REMINDER_DUE", "REMINDED", "ESCALATED")
        add({"insight_id": f"MU-{x['request_id']}", "severity": "high" if late else "medium", "kind": "APPROVAL_PENDING",
             "title": f"{x['request_id']} awaiting a checker: {mo['field_label']} on {x['tender_id']}",
             "detail": f"{x['requested_by']} ({x['requested_role']}) asked {x['current_value'] or '-'} -> {x['new_value']} "
                       f"{mo['age_hours']:.0f} h ago.",
             "tender_id": x["tender_id"], "sku": None, "action_label": "Approve / reject", "link": "/approvals",
             "metric": mo["age_hours"]})

    # stock on quality hold while tenders wait
    for i in m.inventory:
        if (i.get("held_qty") or 0) > 0 and (i.get("tender_uncovered_demand") or 0) > 0:
            add({"insight_id": f"HOLD-{i['sku']}-{i['branch']}", "severity": "medium", "kind": "QUALITY_HOLD",
                 "title": f"{i['held_qty']} x {i['sku_description']} on quality hold at {i['branch']}",
                 "detail": (f"Tenders wait for {i['tender_uncovered_demand']} units at {i['branch_name']}; releasing the "
                            f"held lot would cover {min(i['held_qty'], i['tender_uncovered_demand'])} of them."),
                 "tender_id": None, "sku": i["sku"], "action_label": "View lots", "link": f"/inventory?sku={i['sku']}",
                 "metric": float(i["held_qty"])})

    out.sort(key=lambda x: (SEV_RANK[x["severity"]], -(x["metric"] or 0)))
    return out
