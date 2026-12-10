"""Explainable tender priority recommendation (pure; no I/O).

score (0..100, capped) = value band (<=35) + government class (<=30) + strategic (15) + size (<=10)
                         + urgency (<=10) + rate contract (5)
rules:  R1  strategic government tender  -> P1 floor (the business asked for strategic government tenders first)
        R2  L1 lost or tender cancelled  -> P4, auto-closed (nothing to fulfil, no decision needed)
bands:  score >= 70 -> P1 · >= 50 -> P2 · >= 30 -> P3 · else P4

Every factor is returned with its points, maximum and a sentence, so the Business Head sees exactly why.
"""
from __future__ import annotations

import datetime as dt
from typing import Any

ENGINE_VERSION = "tp-priority-v1.0"

VALUE_BANDS: list[tuple[float, int, str]] = [   # (min INR, points, label)
    (10e7, 35, ">= ₹10 Cr"), (5e7, 30, "₹5-10 Cr"), (2e7, 24, "₹2-5 Cr"), (1e7, 18, "₹1-2 Cr"),
    (5e6, 12, "₹50 L-1 Cr"), (0.0, 6, "< ₹50 L"),
]
GOVT_POINTS: dict[str, int] = {"CENTRAL_AUTONOMOUS": 30, "CENTRAL_GOVT": 28, "DEFENCE": 28, "ESIC": 22,
                               "STATE_GOVT": 20, "PSU": 16, "PRIVATE": 6}
GOVT_LABEL: dict[str, str] = {"CENTRAL_AUTONOMOUS": "Central autonomous (AIIMS / INI)", "CENTRAL_GOVT": "Central government",
                              "DEFENCE": "Defence (AFMS)", "ESIC": "ESIC", "STATE_GOVT": "State government",
                              "PSU": "Public sector undertaking", "PRIVATE": "Private hospital"}
STRATEGIC_POINTS = 15
CONTRACT_POINTS = 5
BANDS: list[tuple[int, str]] = [(70, "P1"), (50, "P2"), (30, "P3"), (0, "P4")]
PRE_AWARD_WAITING = ("BID_SUBMITTED", "TECH_EVAL", "FIN_EVAL")
ACTIVE = ("AWARDED", "IN_FULFILMENT")
RANK = {"P1": 1, "P2": 2, "P3": 3, "P4": 4}


def fmt_inr(v: float | None) -> str:
    if v is None:
        return "—"
    a = abs(float(v))
    if a >= 1e7:
        return f"₹{a / 1e7:.2f} Cr"
    if a >= 1e5:
        return f"₹{a / 1e5:.1f} L"
    return f"₹{a:,.0f}"


def _date(v: Any) -> dt.date | None:
    if v is None or v == "":
        return None
    if isinstance(v, dt.datetime):
        return v.date()
    if isinstance(v, dt.date):
        return v
    try:
        return dt.date.fromisoformat(str(v)[:10])
    except ValueError:
        return None


def band(score: float) -> str:
    for floor, p in BANDS:
        if score >= floor:
            return p
    return "P4"


def recommend(h: dict, today: dt.date) -> dict:
    """``h`` = a gold_tender_header row. Returns {priority, score, factors, rules, engine_version, auto_close}."""
    factors: list[dict] = []
    value = float(h.get("estimated_value_inr") or 0.0)
    vpts, vlabel = next((p, lbl) for floor, p, lbl in VALUE_BANDS if value >= floor)
    factors.append({"key": "value", "label": "Tender value", "value": fmt_inr(value), "points": vpts, "max_points": 35,
                    "explanation": f"Value band {vlabel}: bigger tenders carry more revenue and penalty exposure."})

    gc = str(h.get("govt_class") or "PRIVATE")
    gpts = GOVT_POINTS.get(gc, 6)
    factors.append({"key": "govt_class", "label": "Government classification", "value": GOVT_LABEL.get(gc, gc),
                    "points": gpts, "max_points": 30,
                    "explanation": "Central and defence institutions rank highest, then ESIC and state bodies, PSUs, "
                                   "private chains last."})

    strategic = bool(h.get("is_strategic"))
    factors.append({"key": "strategic", "label": "Strategic importance", "value": "Yes" if strategic else "No",
                    "points": STRATEGIC_POINTS if strategic else 0, "max_points": STRATEGIC_POINTS,
                    "explanation": (h.get("strategic_reason") or "Marked strategic by Sales / GLO") if strategic
                    else "Not marked strategic in Base Tender Data."})

    lines = int(h.get("line_count") or 0)
    qty = int(h.get("total_requested_qty") or 0)
    spts = 10 if (lines >= 4 or qty >= 500) else 6 if (lines >= 2 or qty >= 100) else 3
    factors.append({"key": "size", "label": "Tender size", "value": f"{lines} lines · {qty:,} units", "points": spts,
                    "max_points": 10, "explanation": "Multi-SKU, high-volume tenders need earlier inventory planning."})

    stage = str(h.get("stage") or "")
    if stage == "IDENTIFIED":
        due = _date(h.get("bid_due_date"))
        milestone = "bid submission"
    elif stage in ACTIVE:
        due = _date(h.get("required_by_date"))
        milestone = "PO delivery"
    else:
        due, milestone = None, None
    if due is not None:
        days = (due - today).days
        upts = 10 if days <= 7 else 7 if days <= 21 else 4 if days <= 45 else 1
        uval = f"{milestone} {'overdue by ' + str(-days) + ' d' if days < 0 else 'in ' + str(days) + ' d'}"
        uexp = "The nearer (or more overdue) the next commitment, the higher the urgency."
    else:
        upts = 0 if stage in ("COMPLETED", "LOST", "CANCELLED") else 1
        uval = "awaiting buyer evaluation" if stage in PRE_AWARD_WAITING else "no open commitment"
        uexp = "No dated commitment on Stryker's side right now."
    factors.append({"key": "urgency", "label": "Urgency", "value": uval, "points": upts, "max_points": 10,
                    "explanation": uexp})

    contract = str(h.get("contract_type") or "")
    cpts = CONTRACT_POINTS if contract.startswith("RATE_CONTRACT") else 0
    factors.append({"key": "contract", "label": "Contract type", "value": contract.replace("_", " ").title(),
                    "points": cpts, "max_points": CONTRACT_POINTS,
                    "explanation": "Rate contracts bring repeat call-offs and set reference prices." if cpts
                    else "One-time supply."})

    score = float(min(100, sum(f["points"] for f in factors)))
    priority = band(score)
    rules: list[str] = []
    auto_close = False
    is_gov = bool(h.get("is_government"))
    l1 = str(h.get("l1_status") or "")
    if stage in ("LOST", "CANCELLED") or l1 == "LOST":
        priority = "P4"
        auto_close = True
        rules.append("R2 L1 lost / tender cancelled -> P4, auto-closed (nothing to fulfil)" if stage != "CANCELLED"
                     else "R2 tender cancelled by the buyer -> P4, auto-closed")
    elif strategic and is_gov and RANK[priority] > 1:
        rules.append(f"R1 strategic government tender -> P1 floor (score band was {priority})")
        priority = "P1"
    elif strategic and is_gov:
        rules.append("R1 strategic government tender -> P1 floor (already P1 by score)")
    return {"priority": priority, "score": score, "factors": factors, "rules": rules, "engine_version": ENGINE_VERSION,
            "auto_close": auto_close}
