"""HTTP API (``/api/*``) — every endpoint of CONTRACT.md §5 / ``frontend/src/lib/types.ts``.

Reads: ``safe_read`` turns any failure into a 200 envelope (source synthetic + reason) — reads never 5xx.
Writes: typed errors from ``core.errors`` (400 / 403 / 404 / 409 / 503) mapped by ``app.py``.
"""
from __future__ import annotations

import logging
import threading
import time
from typing import Any, Callable

from fastapi import APIRouter, Body, Depends, Query
from fastapi.responses import JSONResponse

from backend.core import lakebase, migrations, reader
from backend.core import roles as roles_mod
from backend.core.config import get_settings, workspace_client, workspace_host
from backend.core.errors import Forbidden, NotFound, StoreUnavailable
from backend.core.identity import Actor, current_actor
from backend.core.reader import ReadResult, envelope
from backend.domain import notify, perms, reference, seed, serving, views, workflow
from backend.domain.schema import REQUIRED_OBJECTS
from backend.domain.store import counts as store_counts
from backend.governance import data_model, resources

log = logging.getLogger("tp.api")
router = APIRouter(prefix="/api")


def safe_read(build: Callable[[], tuple[Any, ReadResult]], empty: Any) -> dict:
    try:
        data, res = build()
        return envelope(res, data)
    except (NotFound, Forbidden):
        raise
    except Exception as exc:  # noqa: BLE001 — reads never 5xx
        log.exception("read failed")
        return {"source": "synthetic", "as_of": None, "data": empty,
                "degraded_reason": f"read failed: {type(exc).__name__}: {str(getattr(exc, 'detail', exc))[:200]}"}


# --------------------------------------------------------------------------------------------- platform

_wh_lock = threading.Lock()
_wh: dict[str, Any] = {"at": 0.0, "ok": False, "error": "not checked yet", "running": False}


def _check_warehouse() -> None:
    from backend.core import warehouse

    try:
        warehouse.ping()
        ok, err = True, None
    except Exception as exc:  # noqa: BLE001
        ok, err = False, f"{type(exc).__name__}: {str(exc)[:160]}"
    with _wh_lock:
        _wh.update(at=time.time(), ok=ok, error=err, running=False)


def warehouse_status() -> dict:
    if not get_settings().warehouse_id:
        return {"ok": False, "error": "TP_WAREHOUSE_ID not configured"}
    with _wh_lock:
        if time.time() - _wh["at"] > 300 and not _wh["running"]:
            _wh["running"] = True
            threading.Thread(target=_check_warehouse, name="tp-wh-check", daemon=True).start()
        return {"ok": bool(_wh["ok"]), "error": _wh["error"]}


@router.get("/health")
def health() -> dict:
    s = get_settings()
    lb: dict[str, Any] = {"ok": False, "latency_ms": None, "error": None}
    out: dict[str, Any] = {"status": "degraded", "version": s.version, "app_name": s.app_name, "lakebase": lb,
                           "warehouse": {"ok": False, "error": None}, "kiosk": s.kiosk,
                           "migrations": {"status": "unknown", "applied": [], "error": None},
                           "seed": {"status": "unknown", "counts": {}}, "serving": {"status": "unknown", "rows": {}}}
    try:
        try:
            lb.update(ok=True, latency_ms=round(lakebase.ping(), 1))
        except Exception as exc:  # noqa: BLE001
            lb["error"] = getattr(exc, "detail", None) or f"{type(exc).__name__}: {str(exc)[:160]}"
        mig = migrations.state()
        status, error = str(mig.get("status")), mig.get("error")
        counts: dict[str, int] = {}
        if lb["ok"] and status == "ok":
            missing = migrations.self_check(REQUIRED_OBJECTS)
            if missing:
                status, error = "incomplete", f"missing database objects: {', '.join(missing)}"
            with lakebase.connection() as conn:
                counts = store_counts(conn)
        out.update(warehouse=warehouse_status(),
                   migrations={"status": status, "applied": migrations.registered() if status == "ok" else mig.get("applied", []),
                               "error": error},
                   seed={"status": seed.status().get("status"), "counts": {k: v for k, v in counts.items() if not k.startswith("srv_")}},
                   serving={"status": "ready" if counts and all(v for k, v in counts.items() if k.startswith("srv_")) else "pending",
                            "rows": {k: v for k, v in counts.items() if k.startswith("srv_")}})
        out["status"] = "ok" if (lb["ok"] and status == "ok") else "degraded"
    except Exception as exc:  # noqa: BLE001 — health always answers 200
        log.info("health detail failed: %s", exc)
    return out


@router.get("/me")
def me(actor: Actor = Depends(current_actor)) -> dict:
    return {"email": actor.email, "display_name": actor.email.split("@")[0].replace(".", " ").title() if not actor.anonymous else None,
            "authenticated": not actor.anonymous, "roles": sorted(actor.roles), "real_roles": sorted(actor.real_roles),
            "is_admin": actor.is_admin, "view_as": actor.view_as, "admin_source": roles_mod.admin_source(actor.email),
            "screens": perms.screens(actor), "actions": perms.actions(actor), "manual_fields": perms.manual_fields(actor),
            "kiosk": get_settings().kiosk}


@router.get("/reference")
def get_reference() -> dict:
    try:
        gold, _ = workflow.load_gold()
        state, _ = workflow.load_workflow(gold)
        return reference.payload(state["policies"])
    except Exception:  # noqa: BLE001
        log.exception("reference failed")
        return reference.payload([])


@router.get("/platform/resources")
def platform_resources() -> dict:
    try:
        return resources.groups()
    except Exception as exc:  # noqa: BLE001 — Where-it-runs never fails the page
        log.warning("resources failed: %s", exc)
        return {"groups": []}


@router.get("/data-model")
def get_data_model() -> dict:
    def build():
        res = ReadResult([], "lakebase", None, None, "data_model", "lakebase")
        try:
            lakebase.ping()
        except Exception as exc:  # noqa: BLE001
            res = ReadResult([], "synthetic", None, f"Lakebase unreachable - documented from the shipped contracts "
                                                    f"({getattr(exc, 'detail', exc)})", "data_model", "lakebase")
        return data_model.payload(), res

    return safe_read(build, {"schemas": [], "tables": [], "domains": [], "relationships": [], "primary_keys": {},
                             "architecture": {"nodes": [], "edges": []}})


# --------------------------------------------------------------------------------------------- tenders + dashboard

@router.get("/dashboard")
def dashboard(actor: Actor = Depends(current_actor)) -> dict:
    def build():
        m, res = workflow.load_context(actor)
        return views.dashboard(m), res

    return safe_read(build, {"kpis": {}, "by_stage": [], "by_govt_class": [], "priority_mix": [],
                             "fulfilment_by_tender": [], "insights": []})


@router.get("/tenders")
def list_tenders(stage: str | None = None, govt_class: str | None = None, priority: str | None = None,
                 franchise: str | None = None, q: str | None = None, actor: Actor = Depends(current_actor)) -> dict:
    def build():
        m, res = workflow.load_context(actor)
        return views.tenders(m, stage=stage, govt_class=govt_class, priority=priority, franchise=franchise, q=q), res

    return safe_read(build, [])


@router.get("/tenders/{tender_id}")
def get_tender(tender_id: str, actor: Actor = Depends(current_actor)) -> dict:
    def build():
        m, res = workflow.load_context(actor)
        d = views.tender_detail(m, tender_id)
        if d is None:
            raise NotFound(f"no tender {tender_id}")
        return d, res

    return safe_read(build, None)


@router.post("/tenders/{tender_id}/notes", status_code=201)
def post_note(tender_id: str, body: dict = Body(...), actor: Actor = Depends(current_actor)) -> dict:
    return workflow.add_note(actor, tender_id, body.get("body"))


@router.get("/history")
def get_history(tender_id: str | None = None, entity_type: str | None = None, limit: int = Query(100, ge=1, le=500),
                actor: Actor = Depends(current_actor)) -> dict:
    def build():
        m, res = workflow.load_context(actor)
        return views.history(m, tender_id=tender_id, entity_type=entity_type, limit=limit), res

    return safe_read(build, [])


# --------------------------------------------------------------------------------------------- priority

@router.get("/priority/queue")
def priority_queue(status: str = Query("pending", pattern="^(pending|decided|all)$"), actor: Actor = Depends(current_actor)) -> dict:
    def build():
        m, res = workflow.load_context(actor)
        return views.priority_queue(m, status), res

    return safe_read(build, {"items": [], "counts": {"pending": 0, "reminder_due": 0, "escalated": 0, "decided": 0,
                                                     "auto_closed": 0}, "policies": []})


@router.post("/priority/recompute")
def priority_recompute(body: dict = Body(default={}), actor: Actor = Depends(current_actor)) -> dict:
    return workflow.recompute(actor, (body or {}).get("reason"))


@router.post("/priority/{tender_id}/confirm")
def priority_confirm(tender_id: str, body: dict = Body(...), actor: Actor = Depends(current_actor)) -> dict:
    return workflow.confirm(actor, tender_id, body.get("cycle"), body.get("comment"))


@router.post("/priority/{tender_id}/override")
def priority_override(tender_id: str, body: dict = Body(...), actor: Actor = Depends(current_actor)) -> dict:
    return workflow.override(actor, tender_id, body.get("cycle"), body.get("priority"), body.get("reason"))


# --------------------------------------------------------------------------------------------- operations

@router.get("/inventory")
def get_inventory(sku: str | None = None, branch: str | None = None, status: str | None = None,
                  actor: Actor = Depends(current_actor)) -> dict:
    def build():
        m, res = workflow.load_context(actor)
        return views.inventory(m, sku=sku, branch=branch, status=status), res

    return safe_read(build, {"rows": [], "lots": [], "demand": [], "transfers": [],
                             "totals": {"on_hand": 0, "available": 0, "uncovered_demand": 0, "short_rows": 0, "held_qty": 0,
                                        "on_po": 0, "free_after_allocation": 0}})


@router.get("/fulfilment")
def get_fulfilment(actor: Actor = Depends(current_actor)) -> dict:
    def build():
        m, res = workflow.load_context(actor)
        return views.fulfilment(m), res

    return safe_read(build, {"positions": [], "trace": [], "shipments": [], "totals": {}})


@router.get("/approvals")
def get_approvals(status: str | None = "PENDING", mine: bool = False, actor: Actor = Depends(current_actor)) -> dict:
    def build():
        m, res = workflow.load_context(actor)
        return views.approvals(m, reference.BRANCHES, status=status, mine=mine), res

    return safe_read(build, {"items": [], "counts": {"pending": 0, "approved": 0, "rejected": 0, "withdrawn": 0, "overdue": 0},
                             "fields": views.manual_field_specs(reference.BRANCHES)})


@router.post("/approvals", status_code=201)
def post_approval(body: dict = Body(...), actor: Actor = Depends(current_actor)) -> dict:
    return workflow.create_manual(actor, body)


@router.post("/approvals/{request_id}/approve")
def approve(request_id: str, body: dict = Body(default={}), actor: Actor = Depends(current_actor)) -> dict:
    return workflow.approve_manual(actor, request_id, (body or {}).get("comment"))


@router.post("/approvals/{request_id}/reject")
def reject(request_id: str, body: dict = Body(default={}), actor: Actor = Depends(current_actor)) -> dict:
    return workflow.reject_manual(actor, request_id, (body or {}).get("comment"))


@router.post("/approvals/{request_id}/withdraw")
def withdraw(request_id: str, body: dict = Body(default={}), actor: Actor = Depends(current_actor)) -> dict:
    return workflow.withdraw_manual(actor, request_id, (body or {}).get("comment"))


@router.get("/notifications")
def get_notifications(actor: Actor = Depends(current_actor)) -> dict:
    def build():
        m, res = workflow.load_context(actor)
        msgs = m.state["outbox"]
        return {"messages": msgs, "policies": m.state["policies"], "channels": notify.channels(),
                "last_sweep": workflow.last_sweep(),
                "counts": {"total": len(msgs), "simulated": sum(1 for x in msgs if x["status"] == "SIMULATED"),
                           "sent": sum(1 for x in msgs if x["status"] == "SENT"),
                           "failed": sum(1 for x in msgs if x["status"] == "FAILED"),
                           "pending": sum(1 for x in msgs if x["status"] == "PENDING"),
                           "reminders": sum(1 for x in msgs if x["kind"] in ("REMINDER", "APPROVAL_REMINDER")),
                           "escalations": sum(1 for x in msgs if x["kind"] in ("ESCALATION", "APPROVAL_ESCALATION"))}}, res

    return safe_read(build, {"messages": [], "policies": [], "channels": notify.channels(), "last_sweep": None,
                             "counts": {"total": 0, "simulated": 0, "sent": 0, "failed": 0, "pending": 0, "reminders": 0,
                                        "escalations": 0}})


@router.post("/notifications/sweep")
def post_sweep(actor: Actor = Depends(current_actor)) -> dict:
    return workflow.run_sweep(actor)


# --------------------------------------------------------------------------------------------- admin

def _job_info() -> dict | None:
    s = get_settings()
    if not s.build_job_id:
        return None
    host = workspace_host()
    info: dict[str, Any] = {"job_id": s.build_job_id, "name": f"{s.app_name}-build",
                            "url": f"{host}/jobs/{s.build_job_id}" if host else None, "last_run": None}
    try:
        w = workspace_client()
        job = w.jobs.get(int(s.build_job_id))
        info["name"] = (job.settings.name if job.settings else None) or info["name"]
        for run in w.jobs.list_runs(job_id=int(s.build_job_id), limit=1):
            st = run.state
            info["last_run"] = {"run_id": run.run_id, "state": getattr(getattr(st, "life_cycle_state", None), "value", None),
                                "result_state": getattr(getattr(st, "result_state", None), "value", None),
                                "start_time": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime(run.start_time / 1000)) if run.start_time else None,
                                "url": run.run_page_url}
            break
    except Exception as exc:  # noqa: BLE001
        log.info("job lookup failed: %s", exc)
    return info


@router.get("/admin")
def get_admin(actor: Actor = Depends(current_actor)) -> Any:
    if not perms.can(actor, "admin.manage"):
        return JSONResponse({"detail": "the Admin page requires the ADMIN role", "code": "forbidden"}, status_code=403)

    def build():
        m, res = workflow.load_context(actor)
        try:
            tables = serving.table_counts()
        except Exception:  # noqa: BLE001
            tables = []
        grants = [{k: g[k] for k in ("email", "role", "granted_by", "granted_at", "reason")}
                  for g in m.state["grants"] if not g.get("revoked_at")]
        return {"grants": grants, "bootstrap_admins": [{"email": e, "source": src} for e, src in roles_mod.bootstrap_admins()],
                "audit": m.state["role_audit"], "policies": m.state["policies"],
                "serving": {"last_refresh": (m.state["refreshes"] or [None])[0], "tables": tables}, "job": _job_info()}, res

    return safe_read(build, {"grants": [], "bootstrap_admins": [], "audit": [], "policies": [],
                             "serving": {"last_refresh": None, "tables": []}, "job": None})


def _grants_now() -> list[dict]:
    gold, _ = workflow.load_gold()
    state, _ = workflow.load_workflow(gold)
    return [{k: g[k] for k in ("email", "role", "granted_by", "granted_at", "reason")} for g in state["grants"]
            if not g.get("revoked_at")]


@router.post("/admin/roles")
def admin_grant(body: dict = Body(...), actor: Actor = Depends(current_actor)) -> list:
    workflow.grant_role(actor, body.get("email"), body.get("role"), body.get("reason"))
    return _grants_now()


@router.post("/admin/roles/revoke")
def admin_revoke(body: dict = Body(...), actor: Actor = Depends(current_actor)) -> list:
    workflow.revoke_role(actor, body.get("email"), body.get("role"), body.get("reason"))
    return _grants_now()


@router.put("/admin/sla-policies/{policy_key}")
def admin_policy(policy_key: str, body: dict = Body(...), actor: Actor = Depends(current_actor)) -> dict:
    return workflow.update_policy(actor, policy_key, body.get("reminder_after_hours"), body.get("escalate_after_hours"),
                                  body.get("reason"))


@router.post("/admin/serving/refresh")
def admin_refresh(actor: Actor = Depends(current_actor)) -> dict:
    perms.require_writable()
    migrations.ensure()
    perms.require(actor, "admin.manage")
    out = serving.refresh(f"admin {actor.email}")
    return {k: (v.isoformat().replace("+00:00", "Z") if hasattr(v, "isoformat") else v) for k, v in out.items()}


@router.post("/admin/jobs/build/run")
def admin_run_job(actor: Actor = Depends(current_actor)) -> dict:
    perms.require_writable()
    perms.require(actor, "admin.manage")
    s = get_settings()
    if not s.build_job_id:
        raise StoreUnavailable("the lakehouse build job is not configured (TP_BUILD_JOB_ID)", code="not_configured")
    try:
        run = workspace_client().jobs.run_now(job_id=int(s.build_job_id))
    except Exception as exc:  # noqa: BLE001
        raise StoreUnavailable(f"could not start the build job: {type(exc).__name__}: {str(exc)[:200]}") from exc
    host = workspace_host()
    return {"run_id": run.run_id, "url": f"{host}/jobs/{s.build_job_id}/runs/{run.run_id}" if host else None}


@router.post("/admin/reset-demo")
def admin_reset(body: dict = Body(...), actor: Actor = Depends(current_actor)) -> dict:
    return workflow.reset_demo(actor, body.get("reason"))
