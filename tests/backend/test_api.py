"""API contract + governed workflows against a real local Postgres (see conftest)."""
from __future__ import annotations

import pytest

from conftest import ADMIN, BH, PLANNING, SALES, TENDER_OPS, VIEWER, q

READS = ["/api/dashboard", "/api/tenders", "/api/tenders/TND-2026-0001", "/api/priority/queue?status=all",
         "/api/inventory", "/api/fulfilment", "/api/approvals?status=ALL", "/api/notifications", "/api/history",
         "/api/data-model", "/api/admin"]


# --------------------------------------------------------------------------------------------- reads

@pytest.mark.parametrize("path", READS)
def test_reads_answer_envelopes(client, path):
    r = client.get(path, headers=ADMIN)
    assert r.status_code == 200, r.text[:300]
    body = r.json()
    assert set(body) >= {"source", "as_of", "degraded_reason", "data"} and body["data"] is not None


def test_plain_endpoints(client):
    assert client.get("/api/health").json()["status"] == "ok"
    me = client.get("/api/me", headers=ADMIN).json()
    assert me["is_admin"] and me["admin_source"] == "deployer" and "admin" in me["screens"]
    ref = client.get("/api/reference").json()
    assert len(ref["branches"]) == 6 and {p["policy_key"] for p in ref["sla_policies"]} >= {"PRIORITY_P1", "MANUAL_UPDATE"}
    assert client.get("/api/platform/resources").json()["groups"]


def test_view_as_changes_effective_roles_for_admins_only(client):
    bh = client.get("/api/me", headers=BH).json()
    assert bh["roles"] == ["BUSINESS_HEAD"] and bh["view_as"] == "BUSINESS_HEAD" and bh["is_admin"]
    assert "priority.decide" in bh["actions"] and "admin" not in bh["screens"]
    v = client.get("/api/me", headers={**VIEWER, "X-View-As-Role": "BUSINESS_HEAD"}).json()
    assert v["roles"] == [] and v["view_as"] is None and "priority" not in v["screens"]
    assert client.get("/api/admin", headers=VIEWER).status_code == 403


def test_tender_detail_and_404(client):
    d = client.get("/api/tenders/TND-2026-0001", headers=ADMIN).json()["data"]
    assert d["header"]["is_strategic"] and d["review"]["effective_priority"] == "P1"
    assert {l["sku"] for l in d["lines"]} >= {"6541-4-605", "MAKO-TKA-SYS"} and d["bids"] and d["trace"] and d["notes"]
    assert client.get("/api/tenders/TND-9999-0000", headers=ADMIN).status_code == 404


def test_tender_filters(client):
    rows = client.get("/api/tenders?stage=LOST", headers=ADMIN).json()["data"]
    assert {r["tender_id"] for r in rows} == {"TND-2026-0002", "TND-2026-0010", "TND-2026-0019"}
    assert all(r["priority"]["effective"] == "P1" for r in client.get("/api/tenders?priority=P1", headers=ADMIN).json()["data"])
    assert [r["tender_id"] for r in client.get("/api/tenders?q=pgimer", headers=ADMIN).json()["data"]] == ["TND-2026-0003"]


def test_offline_reads_never_500_and_writes_503(offline_client):
    for path in READS[:-1]:
        r = offline_client.get(path, headers=ADMIN)
        assert r.status_code == 200, (path, r.text[:300])
        assert r.json()["source"] == "synthetic"
    queue = offline_client.get("/api/priority/queue?status=pending", headers=ADMIN).json()["data"]
    assert queue["counts"]["pending"] == 8                                   # seed state computed in memory
    r = offline_client.post("/api/priority/TND-2026-0003/confirm", json={"cycle": 1}, headers=BH)
    assert r.status_code == 503 and r.json()["code"] in ("store_unavailable", "not_provisioned")


# --------------------------------------------------------------------------------------------- SLA + outbox

def test_startup_sweep_escalated_pgimer_once(client, pg):
    rows = q(pg, "SELECT kind, channel, status FROM tp_test.notification_outbox WHERE tender_id = 'TND-2026-0003' ORDER BY message_id")
    kinds = [r[0] for r in rows]
    assert kinds.count("ESCALATION") == 2 and kinds.count("REMINDER") == 1     # EMAIL + TEAMS escalation
    assert all(r[2] == "SIMULATED" for r in rows)                            # no SMTP / webhook configured
    again = client.post("/api/notifications/sweep", headers=ADMIN).json()
    assert again["reminders"] == 0 and again["escalations"] == 0               # idempotent per cycle
    esc = q(pg, "SELECT escalated_at IS NOT NULL FROM tp_test.priority_review WHERE tender_id = 'TND-2026-0003'")
    assert esc == [(True,)]
    hist = q(pg, "SELECT action FROM tp_test.change_history WHERE tender_id = 'TND-2026-0003' AND source = 'RULE'")
    assert {h[0] for h in hist} == {"REMINDER_SENT", "ESCALATED"}


def test_sweep_requires_role(client):
    assert client.post("/api/notifications/sweep", headers=SALES).status_code == 403


# --------------------------------------------------------------------------------------------- priority workflow

def test_business_head_confirms_escalated_review_end_to_end(client, pg):
    queue = client.get("/api/priority/queue?status=pending", headers=BH).json()["data"]
    item = next(i for i in queue["items"] if i["tender_id"] == "TND-2026-0003")
    assert item["sla"]["state"] == "ESCALATED" and item["recommended_priority"] == "P1"
    r = client.post("/api/priority/TND-2026-0003/confirm", json={"cycle": item["cycle"], "comment": "Approved for PGIMER"}, headers=BH)
    assert r.status_code == 200, r.text
    rv = r.json()
    assert rv["status"] == "CONFIRMED" and rv["final_priority"] == "P1" and rv["decided_by"] == "admin@example.com"
    hist = q(pg, "SELECT actor, actor_role, old_value, new_value FROM tp_test.change_history "
                 "WHERE tender_id = 'TND-2026-0003' AND action = 'PRIORITY_CONFIRMED'")
    assert hist == [("admin@example.com", "BUSINESS_HEAD", "P1", "P1")]
    assert q(pg, "SELECT count(*) FROM tp_test.notification_outbox WHERE tender_id = 'TND-2026-0003' AND kind = 'DECISION_RECORDED'") == [(1,)]
    again = client.post("/api/priority/TND-2026-0003/confirm", json={"cycle": item["cycle"]}, headers=BH)
    assert again.status_code == 409 and again.json()["code"] == "already_decided"


def test_override_needs_reason_and_role_in_that_order(client, pg):
    bad = client.post("/api/priority/TND-2026-0016/override", json={"cycle": 1, "priority": "P2", "reason": "short"}, headers=SALES)
    assert bad.status_code == 400                                             # validation before authorisation
    forb = client.post("/api/priority/TND-2026-0016/override",
                       json={"cycle": 1, "priority": "P2", "reason": "Price risk on a 3-year contract"}, headers=PLANNING)
    assert forb.status_code == 403
    stale = client.post("/api/priority/TND-2026-0016/override",
                        json={"cycle": 7, "priority": "P2", "reason": "Price risk on a 3-year contract"}, headers=BH)
    assert stale.status_code == 409 and stale.json()["code"] == "stale_cycle"
    same = client.post("/api/priority/TND-2026-0016/override", json={"cycle": 1, "priority": "P1", "reason": "Same as engine value"}, headers=BH)
    assert same.status_code == 400 and same.json()["code"] == "use_confirm"
    ok = client.post("/api/priority/TND-2026-0016/override",
                     json={"cycle": 1, "priority": "P2", "reason": "Price risk on a 3-year contract; bid is still unopened"}, headers=BH)
    assert ok.status_code == 200 and ok.json()["status"] == "OVERRIDDEN" and ok.json()["effective_priority"] == "P2"
    assert q(pg, "SELECT old_value, new_value FROM tp_test.change_history WHERE tender_id = 'TND-2026-0016' "
                 "AND action = 'PRIORITY_OVERRIDDEN'") == [("P1", "P2")]


def test_override_auto_closed_is_conflict(client):
    r = client.post("/api/priority/TND-2026-0002/override", json={"cycle": 1, "priority": "P1", "reason": "Re-bid expected soon"}, headers=BH)
    assert r.status_code == 409 and r.json()["code"] == "auto_closed"


def test_recompute_is_planning_only_and_stable(client):
    assert client.post("/api/priority/recompute", json={}, headers=SALES).status_code == 403
    res = client.post("/api/priority/recompute", json={"reason": "daily check"}, headers=PLANNING).json()
    assert res["evaluated"] == 30 and res["changed"] + res["unchanged"] == 30


# --------------------------------------------------------------------------------------------- maker-checker

def test_checker_approves_seeded_request_and_overlay_applies(client, pg):
    before = client.get("/api/fulfilment", headers=BH).json()["data"]
    shp = next(s for s in before["shipments"] if s["pending_request_id"] == "MU-0002")
    assert shp["status"] == "IN_TRANSIT" and shp["delayed"]
    r = client.post("/api/approvals/MU-0002/approve", json={"comment": "POD scan verified"}, headers=BH)
    assert r.status_code == 200, r.text
    assert r.json()["status"] == "APPROVED" and r.json()["reviewed_by"] == "admin@example.com"
    after = client.get("/api/fulfilment", headers=BH).json()["data"]
    shp2 = next(s for s in after["shipments"] if s["shipment_no"] == shp["shipment_no"])
    assert shp2["status"] == "DELIVERED" and shp2["status_source"] == "MANUAL" and not shp2["delayed"]
    acts = [a for (a,) in q(pg, "SELECT action FROM tp_test.change_history WHERE entity_key = %s ORDER BY history_id",
                             (str(shp["shipment_no"]),))]
    assert acts[-2:] == ["MANUAL_UPDATE_APPROVED", "FIELD_UPDATED"]


def test_maker_cannot_check_own_request(client):
    body = {"entity_type": "ORDER_LINE", "entity_key": _uninvoiced_trace_id(client), "field": "invoice_no",
            "new_value": "26119100", "reason": "Manual GST invoice raised by the Faridabad branch"}
    created = client.post("/api/approvals", json=body, headers=TENDER_OPS)
    assert created.status_code == 201, created.text
    mu = created.json()
    assert mu["status"] == "PENDING" and mu["can_withdraw"] and not mu["can_approve"]
    # same real person, now as Business Head: segregation of duties still applies
    sod = client.post(f"/api/approvals/{mu['request_id']}/approve", json={}, headers=BH)
    assert sod.status_code == 403 and sod.json()["code"] == "segregation_of_duties"
    dup = client.post("/api/approvals", json=body, headers=TENDER_OPS)
    assert dup.status_code == 409 and dup.json()["code"] == "duplicate_pending"
    wd = client.post(f"/api/approvals/{mu['request_id']}/withdraw", json={}, headers=TENDER_OPS)
    assert wd.status_code == 200 and wd.json()["status"] == "WITHDRAWN"


def _uninvoiced_trace_id(client) -> str:
    tr = client.get("/api/fulfilment", headers=ADMIN).json()["data"]["trace"]
    return next(t["trace_id"] for t in tr if t["trace_status"] == "SHIPPED_NOT_INVOICED")


def test_manual_request_validation_and_field_roles(client):
    base = {"entity_type": "POSITION", "entity_key": "TND-2026-0005:3", "field": "fulfilled_qty",
            "reason": "Supplied from the Faridabad hospital consignment stock"}
    assert client.post("/api/approvals", json={**base, "new_value": "999"}, headers=PLANNING).status_code == 400
    assert client.post("/api/approvals", json={**base, "new_value": "10", "reason": "short"}, headers=PLANNING).status_code == 400
    assert client.post("/api/approvals", json={**base, "new_value": "10"}, headers=TENDER_OPS).status_code == 403
    assert client.post("/api/approvals", json={**base, "entity_key": "TND-0:9", "new_value": "1"}, headers=PLANNING).status_code == 404
    ok = client.post("/api/approvals", json={**base, "new_value": "10"}, headers=PLANNING)
    assert ok.status_code == 201 and ok.json()["current_value"] == "0"


def test_reject_needs_a_comment(client):
    assert client.post("/api/approvals/MU-0003/reject", json={}, headers=BH).status_code == 400
    r = client.post("/api/approvals/MU-0003/reject", json={"comment": "GRN copy not attached"}, headers=BH)
    assert r.status_code == 200 and r.json()["status"] == "REJECTED"
    assert client.post("/api/approvals/MU-0003/approve", json={}, headers=BH).status_code == 409


# --------------------------------------------------------------------------------------------- notes + admin

def test_notes(client, pg):
    assert client.post("/api/tenders/TND-2026-0001/notes", json={"body": "  "}, headers=SALES).status_code == 400
    assert client.post("/api/tenders/TND-2026-0001/notes", json={"body": "x"}, headers=VIEWER).status_code == 403
    r = client.post("/api/tenders/TND-2026-0001/notes", json={"body": "Customer asked for a delivery schedule"}, headers=SALES)
    assert r.status_code == 201 and r.json()["author_role"] == "SALES"
    assert q(pg, "SELECT count(*) FROM tp_test.change_history WHERE action = 'NOTE_ADDED' AND actor = 'admin@example.com'") == [(1,)]


def test_role_admin_grant_revoke_audit_and_guards(client, pg):
    body = {"email": "planner@example.com", "role": "PLANNING", "reason": "Joins the North demand team"}
    assert client.post("/api/admin/roles", json=body, headers=PLANNING).status_code == 403
    assert client.post("/api/admin/roles", json={**body, "email": "nope"}, headers=ADMIN).status_code == 400
    grants = client.post("/api/admin/roles", json=body, headers=ADMIN).json()
    assert {"email": "planner@example.com", "role": "PLANNING"}.items() <= next(g for g in grants if g["email"] == "planner@example.com").items()
    assert client.post("/api/admin/roles", json=body, headers=ADMIN).status_code == 409
    me = client.get("/api/me", headers={"X-Forwarded-Email": "planner@example.com"}).json()
    assert me["roles"] == ["PLANNING"] and "inventory" in me["screens"]
    client.post("/api/admin/roles/revoke", json=body, headers=ADMIN)
    assert client.get("/api/me", headers={"X-Forwarded-Email": "planner@example.com"}).json()["roles"] == []
    assert q(pg, "SELECT action FROM tp_test.role_audit WHERE email = 'planner@example.com' ORDER BY audit_id") == [("GRANT",), ("REVOKE",)]
    boot = client.post("/api/admin/roles/revoke", json={"email": "admin@example.com", "role": "ADMIN",
                                                       "reason": "trying to remove the deployer"}, headers=ADMIN)
    assert boot.status_code == 409 and boot.json()["code"] == "bootstrap_admin"


def test_sla_policy_update_and_kiosk(client, monkeypatch):
    bad = client.put("/api/admin/sla-policies/PRIORITY_P1", json={"reminder_after_hours": 50, "escalate_after_hours": 10,
                                                                  "reason": "invalid order of hours"}, headers=ADMIN)
    assert bad.status_code == 400
    ok = client.put("/api/admin/sla-policies/PRIORITY_P1", json={"reminder_after_hours": 6, "escalate_after_hours": 24,
                                                                 "reason": "Tighter SLA for P1 tenders this quarter"}, headers=ADMIN)
    assert ok.status_code == 200 and ok.json()["reminder_after_hours"] == 6
    from backend.core import config

    monkeypatch.setenv("TP_ALLOW_MUTATIONS", "false")
    config.reset_settings()
    r = client.post("/api/priority/TND-2026-0011/confirm", json={"cycle": 1}, headers=BH)
    assert r.status_code == 503 and r.json()["code"] == "kiosk"


def test_reset_demo_reseeds(client, pg):
    client.post("/api/priority/TND-2026-0011/confirm", json={"cycle": 1}, headers=BH)
    r = client.post("/api/admin/reset-demo", json={"reason": "Fresh demo for the GLO review"}, headers=ADMIN)
    assert r.status_code == 200 and r.json()["counts"]["reviews"] == 30
    assert q(pg, "SELECT status FROM tp_test.priority_review WHERE tender_id = 'TND-2026-0011'") == [("PENDING_REVIEW",)]
    assert q(pg, "SELECT count(*) FROM tp_test.change_history WHERE action = 'DEMO_RESET'") == [(1,)]


def test_append_only_history(pg):
    import psycopg

    with pytest.raises(psycopg.Error):
        q(pg, "UPDATE tp_test.change_history SET actor = 'x'")


def test_every_table_within_row_limit(client, pg):
    from backend.domain.schema import WORKFLOW_TABLES

    for t in WORKFLOW_TABLES:
        (n,), = q(pg, f"SELECT count(*) FROM tp_test.{t}")
        assert n <= 100, (t, n)
