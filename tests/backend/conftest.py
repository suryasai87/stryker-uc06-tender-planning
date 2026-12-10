"""Offline backend test harness.

* Gold reads: the shipped snapshot tier (``TP_FORCE_TIER=synthetic``) — the same rows the warehouse returns.
* Lakebase: a REAL local PostgreSQL 16 (``pgserver``) stands in for the app schema; ``core.lakebase.connection`` is
  re-pointed at it, so migrations, constraints, triggers, FOR UPDATE transactions and the seed run exactly as on
  Lakebase. Each test gets a freshly migrated + seeded schema.
* Identities are fake test users on example.com; admins come from BOOTSTRAP_ADMINS like in production.
"""
from __future__ import annotations

import os
import sys
import tempfile
from contextlib import contextmanager
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "app"))

os.environ.update({
    "TP_SKIP_MIGRATIONS": "1", "TP_FORCE_TIER": "synthetic", "TP_PG_SCHEMA": "tp_test",
    "TP_CATALOG": "test_catalog", "TP_SCHEMA": "stryker_uc06_tender_planning", "TP_LAKEBASE_PROJECT": "test-project",
    "TP_WAREHOUSE_ID": "test-warehouse", "BOOTSTRAP_ADMINS": "admin@example.com", "TP_CACHE_TTL_S": "0",
    "TP_APP_NAME": "stryker-uc06-tender-planning",
})
for k in ("SMTP_HOST", "TEAMS_WEBHOOK_URL", "DATABRICKS_APP_PORT", "DATABRICKS_APP_NAME", "TP_PROFILE"):
    os.environ.pop(k, None)

ADMIN = {"X-Forwarded-Email": "admin@example.com"}
BH = {"X-Forwarded-Email": "admin@example.com", "X-View-As-Role": "BUSINESS_HEAD"}
PLANNING = {"X-Forwarded-Email": "admin@example.com", "X-View-As-Role": "PLANNING"}
TENDER_OPS = {"X-Forwarded-Email": "admin@example.com", "X-View-As-Role": "TENDER_OPS"}
SALES = {"X-Forwarded-Email": "admin@example.com", "X-View-As-Role": "SALES"}
VIEWER = {"X-Forwarded-Email": "viewer@example.com"}


@pytest.fixture(scope="session")
def pg_uri():
    import pgserver

    d = tempfile.mkdtemp(prefix="tp-pg-")
    srv = pgserver.get_server(d, cleanup_mode="stop")
    yield srv.get_uri()


@pytest.fixture()
def pg(pg_uri, monkeypatch):
    """Fresh tp_test schema on the local Postgres; lakebase.connection() points at it."""
    import psycopg

    from backend.core import config, lakebase, migrations, reader
    from backend.core import roles as roles_mod

    config.reset_settings()
    reader.reset()
    roles_mod.reset_for_tests()
    monkeypatch.setattr(roles_mod, "app_creator", lambda: None)
    with psycopg.connect(pg_uri, autocommit=True) as c:
        c.execute("DROP SCHEMA IF EXISTS tp_test CASCADE")

    @contextmanager
    def connection(branch_id: str = "production", timeout: float | None = None):
        conn = psycopg.connect(pg_uri, autocommit=True, options="-c search_path=tp_test,public")
        try:
            yield conn
        finally:
            conn.close()

    monkeypatch.setattr(lakebase, "connection", connection)
    monkeypatch.setattr(lakebase, "ping", lambda branch_id="production": 1.0)
    migrations._state.update(status="pending", error=None)
    from backend.domain import schema  # noqa: F401 — registers migrations

    res = migrations.run_all()
    assert res["status"] == "ok", res
    from backend.domain import workflow

    workflow.sync_bootstrap_admins()
    st = workflow.seed_if_empty()
    assert st["status"] == "seeded", st
    workflow.sweep("test")
    yield connection


@pytest.fixture()
def client(pg):
    from fastapi.testclient import TestClient

    import app as app_module

    with TestClient(app_module.create_app()) as c:
        yield c


@pytest.fixture()
def offline_client(monkeypatch):
    """No Lakebase at all (connection refused) — every read must still answer 200 from the synthetic tiers."""
    from fastapi.testclient import TestClient

    from backend.core import config, lakebase, migrations, reader
    from backend.core import roles as roles_mod
    from backend.core.errors import StoreUnavailable

    config.reset_settings()
    reader.reset()
    roles_mod.reset_for_tests()
    monkeypatch.setattr(roles_mod, "app_creator", lambda: None)

    @contextmanager
    def down(branch_id: str = "production", timeout: float | None = None):
        raise StoreUnavailable("Lakebase unreachable (test)")
        yield  # pragma: no cover

    def ping(branch_id: str = "production") -> float:
        raise StoreUnavailable("Lakebase unreachable (test)")

    monkeypatch.setattr(lakebase, "connection", down)
    monkeypatch.setattr(lakebase, "ping", ping)
    migrations._state.update(status="failed", error="Lakebase unreachable (test)")
    monkeypatch.setattr(migrations, "_last_attempt", 1e18)
    import app as app_module

    with TestClient(app_module.create_app()) as c:
        yield c


def q(conn_factory, sql_text: str, params=None) -> list[tuple]:
    with conn_factory() as conn:
        cur = conn.execute(sql_text, params)
        return cur.fetchall() if cur.description else []
