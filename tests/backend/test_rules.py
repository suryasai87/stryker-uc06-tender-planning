"""Pure business rules on the real (snapshot) gold rows: priority engine, SLA states, overlay, allocation, insights."""
from __future__ import annotations

import datetime as dt

import pytest

from backend.core import reader
from backend.domain import engine, rules, seed
from backend.domain.views import Model

TODAY = dt.date(2026, 12, 9)
NOW = dt.datetime(2026, 12, 9, 6, 0, 0)


@pytest.fixture(scope="module")
def gold():
    reader.reset()
    return {k: reader.read_table(t).rows for k, t in {
        "headers": "gold_tender_header", "positions": "gold_tender_sku_position", "inventory": "gold_sku_branch_inventory",
        "trace": "gold_order_trace", "bids": "gold_tender_bids", "lots": "silver_inventory"}.items()}


def _h(gold, tid):
    return next(h for h in gold["headers"] if h["tender_id"] == tid)


def test_snapshot_tier_has_every_table(gold):
    assert len(gold["headers"]) == 30 and len(gold["positions"]) == 64 and gold["lots"]


@pytest.mark.parametrize("tid,priority", [
    ("TND-2026-0001", "P1"),   # strategic central autonomous, high value
    ("TND-2026-0003", "P1"),   # strategic PGIMER
    ("TND-2026-0016", "P1"),   # HITES strategic central rate contract (legacy says P3)
    ("TND-2026-0011", "P2"),   # JIPMER, not strategic
    ("TND-2026-0002", "P4"),   # L1 lost -> R2
    ("TND-2026-0028", "P4"),   # cancelled -> R2
    ("TND-2026-0027", "P4"),   # small private bid
])
def test_engine_priorities(gold, tid, priority):
    assert engine.recommend(_h(gold, tid), TODAY)["priority"] == priority


def test_engine_is_explainable_and_bounded(gold):
    for h in gold["headers"]:
        r = engine.recommend(h, TODAY)
        assert 0 <= r["score"] <= 100
        assert {f["key"] for f in r["factors"]} == {"value", "govt_class", "strategic", "size", "urgency", "contract"}
        assert all(0 <= f["points"] <= f["max_points"] and f["explanation"] for f in r["factors"])
        assert sum(f["points"] for f in r["factors"]) >= r["score"]


def test_strategic_government_floor_rule():
    h = {"estimated_value_inr": 1e6, "govt_class": "STATE_GOVT", "is_government": True, "is_strategic": True,
         "line_count": 1, "total_requested_qty": 5, "stage": "BID_SUBMITTED", "contract_type": "ONE_TIME", "l1_status": "NOT_OPENED"}
    r = engine.recommend(h, TODAY)
    assert r["priority"] == "P1" and r["score"] < 70 and r["rules"][0].startswith("R1")
    private = dict(h, govt_class="PRIVATE", is_government=False)
    assert engine.recommend(private, TODAY)["priority"] != "P1"


def test_lost_rule_auto_closes(gold):
    r = engine.recommend(_h(gold, "TND-2026-0010"), TODAY)   # RMSCL lost despite high value
    assert r["priority"] == "P4" and r["auto_close"] and r["rules"][0].startswith("R2")


def test_sla_states():
    pol = {"policy_key": "PRIORITY_P1", "reminder_after_hours": 12, "escalate_after_hours": 48}
    f = lambda h, rc=0, esc=None, pending=True: rules.sla_info(pending=pending, requested_at=NOW - dt.timedelta(hours=h),  # noqa: E731
                                                              policy=pol, reminder_count=rc, escalated_at=esc, now=NOW)
    assert f(2)["state"] == "ON_TRACK"
    assert f(13)["state"] == "REMINDER_DUE"
    assert f(13, rc=1)["state"] == "REMINDED"
    assert f(49)["state"] == "ESCALATED" and f(49)["overdue_hours"] == pytest.approx(37, abs=0.2)
    assert f(49, pending=False)["state"] == "DECIDED"
    assert rules.sla_info(pending=False, requested_at=NOW, policy=pol, reminder_count=0, escalated_at=None, now=NOW,
                          not_applicable=True)["state"] == "NOT_APPLICABLE"


def test_priority_aware_allocation_and_transfers(gold):
    m = Model(gold, seed.build_state(gold, NOW), NOW)
    pos = {p["position_id"]: p for p in m.positions}
    aiims, max_ = pos["TND-2026-0001:2"], pos["TND-2026-0023:1"]         # femoral #5 at IN10: P1 vs P3
    assert aiims["allocated_qty"] == 50 and aiims["priority_short_qty"] == 70 and aiims["allocation_rank"] == 1
    assert max_["allocated_qty"] == 0 and max_["priority_short_qty"] == 40
    assert aiims["transfer_suggestion"] == {"from_branch": "IN20", "qty": 45}
    pgimer, fortis = pos["TND-2026-0003:1"], pos["TND-2026-0014:1"]       # Mojave at IN10: P1 strategic vs P3 private
    assert pgimer["allocated_qty"] == 20 and fortis["allocated_qty"] == 0
    assert fortis["shortage_qty"] == 0 and fortis["priority_short_qty"] == 10   # naive gold said "no shortage"
    inv = {(i["sku"], i["branch"]): i for i in m.inventory}
    assert inv[("6541-4-605", "IN10")]["allocated_to_tenders"] == 50
    assert any(t["from_branch"] == "IN20" and t["to_branch"] == "IN10" and t["sku"] == "6541-4-605" for t in m.transfers)


def test_manual_overlay_changes_fulfilment(gold):
    m = Model(gold, seed.build_state(gold, NOW), NOW)
    apollo = next(p for p in m.positions if p["position_id"] == "TND-2026-0007:1")
    assert apollo["jde_fulfilled_qty"] == 30 and apollo["fulfilled_qty"] == 40 and apollo["fulfilled_source"] == "MANUAL"
    assert apollo["pending_qty"] == 0 and apollo["position_status"] == "FULFILLED"
    # pending (not approved) updates change nothing: the Rishikesh Delhivery shipment is still in transit + late
    rk = next(s for s in m.shipments if s["tender_id"] == "TND-2026-0025" and s["carrier"] == "Delhivery")
    assert rk["status"] == "IN_TRANSIT" and rk["delayed"] and rk["pending_request_id"] == "MU-0002"


def test_shipment_overlay_when_approved(gold):
    state = seed.build_state(gold, NOW)
    mu = next(x for x in state["manual"] if x["request_id"] == "MU-0002")
    mu.update(status="APPROVED", reviewed_by="checker@example.com", reviewed_at="2026-12-09T05:00:00Z")
    m = Model(gold, state, NOW)
    rk = next(s for s in m.shipments if s["tender_id"] == "TND-2026-0025" and s["carrier"] == "Delhivery")
    assert rk["status"] == "DELIVERED" and rk["status_source"] == "MANUAL" and not rk["delayed"]
    tr = [t for t in m.trace if t["shipment_no"] == rk["shipment_no"]]
    assert all(t["trace_status"] == "DELIVERED" and "MANUAL_OVERRIDE" in t["flags"] for t in tr)


def test_insights_cover_every_planted_scenario(gold):
    m = Model(gold, seed.build_state(gold, NOW), NOW)
    from backend.domain.insights import insights

    got = insights(m)
    kinds = {(i["kind"], i["tender_id"]) for i in got}
    assert ("SHORTAGE", "TND-2026-0001") in kinds                      # S1
    assert ("LOST_TENDER_RELEASE", "TND-2026-0002") in kinds           # S2
    assert ("INVOICE_PENDING", "TND-2026-0005") in kinds               # S3
    assert ("DELAYED_SHIPMENT", "TND-2026-0004") in kinds              # S4
    assert ("ESCALATED_DECISION", "TND-2026-0003") in kinds            # S5
    assert ("TRACKER_DRIFT", "TND-2026-0006") in kinds                 # S6
    assert ("LEGACY_PRIORITY_MISMATCH", "TND-2026-0016") in kinds      # S7
    assert ("APPROVAL_PENDING", "TND-2026-0025") in kinds              # S8
    sev = [i["severity"] for i in got]
    assert sev == sorted(sev, key=lambda s: ["critical", "high", "medium", "info"].index(s))


def test_seed_state_shape(gold):
    st = seed.build_state(gold, NOW)
    assert len(st["reviews"]) == 30
    pend = {r["tender_id"] for r in st["reviews"] if r["status"] == "PENDING_REVIEW"}
    assert pend == set(seed.PENDING_HOURS)
    assert {r["tender_id"] for r in st["reviews"] if r["status"] == "AUTO_CLOSED"} == {
        "TND-2026-0002", "TND-2026-0010", "TND-2026-0019", "TND-2026-0028"}
    assert {m["request_id"]: m["status"] for m in st["manual"]} == {
        "MU-0001": "APPROVED", "MU-0002": "PENDING", "MU-0003": "PENDING", "MU-0004": "REJECTED"}
    assert all("@" not in (r.get("decided_by") or "") for r in st["reviews"])      # no emails seeded
    assert all(len(v) <= 100 for v in st.values())
