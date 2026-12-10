"""'Where it runs' deep links (``GET /api/platform/resources``), built at request time from ``DATABRICKS_HOST`` + env.

Nothing is hard-coded: another workspace gets its own links. A failed lookup drops that item; the endpoint never fails.
"""
from __future__ import annotations

import logging
import os

from backend.core.config import get_settings, workspace_host

log = logging.getLogger("tp.resources")


def _item(label: str, value: str, path: str | None, host: str) -> dict:
    return {"label": label, "value": value, "url": f"{host}{path}" if (host and path) else None}


def groups() -> dict:
    s = get_settings()
    host = workspace_host()
    out = []
    app_name = os.environ.get("DATABRICKS_APP_NAME") or s.app_name
    compute = [_item("Databricks App", app_name, f"/apps/{app_name}", host)]
    if s.warehouse_id:
        compute.append(_item("SQL warehouse", s.warehouse_id, f"/sql/warehouses/{s.warehouse_id}", host))
    out.append({"title": "Compute", "items": compute})
    if s.catalog:
        out.append({"title": "Unity Catalog", "items": [
            _item("Schema (bronze / silver / gold)", f"{s.catalog}.{s.schema}", f"/explore/data/{s.catalog}/{s.schema}", host),
            _item("Gold tender header", f"{s.catalog}.{s.schema}.gold_tender_header",
                  f"/explore/data/{s.catalog}/{s.schema}/gold_tender_header", host),
            _item("JDE F41021 on hand (bronze)", f"{s.catalog}.{s.schema}.bronze_jde_f41021_item_location",
                  f"/explore/data/{s.catalog}/{s.schema}/bronze_jde_f41021_item_location", host)]})
    if s.lakebase_project:
        out.append({"title": "Lakebase", "items": [
            _item("Project", s.lakebase_project, f"/lakebase/projects/{s.lakebase_project}", host),
            _item("Branch · endpoint", f"{s.lakebase_branch} · {s.lakebase_endpoint}",
                  f"/lakebase/projects/{s.lakebase_project}/branches/{s.lakebase_branch}", host),
            _item("Database · schema", f"{s.lakebase_database} · {s.app_schema}", None, host)]})
    if s.build_job_id:
        name = f"{s.app_name}-build"
        try:
            from backend.core.config import workspace_client

            job = workspace_client().jobs.get(int(s.build_job_id))
            name = (job.settings.name if job.settings else None) or name
        except Exception as exc:  # noqa: BLE001 — keep the item with the default name
            log.info("job lookup failed: %s", exc)
        out.append({"title": "Jobs", "items": [_item("Lakehouse build job", name, f"/jobs/{s.build_job_id}", host)]})
    out.append({"title": "Notifications", "items": [
        {"label": "Email adapter", "value": "SMTP configured" if s.smtp_host else "not configured (SIMULATED)", "url": None},
        {"label": "Teams adapter", "value": "webhook configured" if s.teams_webhook_url else "not configured (SIMULATED)",
         "url": None}]})
    return {"groups": [g for g in out if g["items"]]}
