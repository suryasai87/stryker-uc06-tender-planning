"""Runtime settings — every value comes from the environment the bundle injects (``resources/app.yml``).

Nothing workspace-specific is hard-coded: another workspace gets its own catalog, Lakebase project, warehouse and
admins from its own deployment. Locally ``scripts/run_local.sh`` sets the same variables.

| env                       | meaning                                                                          |
|---------------------------|----------------------------------------------------------------------------------|
| TP_APP_NAME               | app name (titles, Where-it-runs links, app-creator lookup)                       |
| TP_CATALOG / TP_SCHEMA    | UC catalog + schema of the bronze/silver/gold tables                             |
| TP_WAREHOUSE_ID           | SQL warehouse (warehouse read tier, serving refresh)                             |
| TP_LAKEBASE_PROJECT       | Lakebase project (shared ``stryker-demo``)                                       |
| TP_LAKEBASE_BRANCH        | branch id (``production``)                                                       |
| TP_LAKEBASE_ENDPOINT      | endpoint id (``primary``)                                                        |
| TP_LAKEBASE_DATABASE      | Postgres database (``databricks_postgres``)                                      |
| TP_PG_SCHEMA              | app-owned Postgres schema (workflow tables + srv_* serving copies)               |
| BOOTSTRAP_ADMINS          | deployer (set at deploy time from the CLI's current user) + optional extras      |
| TP_ALLOW_MUTATIONS        | ``false`` = kiosk mode, every write answers 503                                  |
| TP_VIEW_AS                | ``true`` (default) lets admins send ``X-View-As-Role`` to walk every persona     |
| TP_BUILD_JOB_ID           | id of the lakehouse build job (Where it runs, Admin "run build")                 |
| SMTP_HOST/PORT/USER/PASSWORD/FROM | email adapter (used only when SMTP_HOST is set)                          |
| TEAMS_WEBHOOK_URL         | Teams adapter (Adaptive Card POST, used only when set)                           |
| TP_SWEEP_EVERY_S          | SLA sweep interval (default 300 s)                                               |
| TP_FORCE_TIER             | ``lakebase`` / ``warehouse`` / ``synthetic`` — pin the gold read tier (dev/tests) |
| TP_PROFILE                | CLI profile for local runs (ignored on Apps, where the SP is injected)           |
| TP_LOCAL_USER             | identity used locally when no ``X-Forwarded-Email`` header is present            |
| TP_PORT                   | local port (Apps injects DATABRICKS_APP_PORT, which always wins)                 |
| TP_CACHE_TTL_S            | gold read cache TTL (default 30 s)                                               |
| TP_SNAPSHOT_DIR           | snapshot tier directory (default app/backend/data/snapshot)                      |
| TP_SKIP_MIGRATIONS / TP_SKIP_SEED | test/dev switches                                                        |
"""
from __future__ import annotations

import functools
import os
import threading
from dataclasses import dataclass, field
from pathlib import Path
from typing import TYPE_CHECKING

from backend import __version__

if TYPE_CHECKING:  # pragma: no cover
    from databricks.sdk import WorkspaceClient

BACKEND_DIR = Path(__file__).resolve().parents[1]
MODEL_DIR = BACKEND_DIR / "model"
DEFAULT_SNAPSHOT_DIR = BACKEND_DIR / "data" / "snapshot"
TIER_NAMES = ("lakebase", "warehouse", "synthetic")
DEPLOYED_PG_SCHEMA = "stryker_uc06_tender_planning"


def _env(name: str, default: str = "") -> str:
    value = os.environ.get(name)
    if value is None:
        return default
    value = value.strip()
    # Databricks Apps rejects empty env values, so bundles pass the sentinel "none" for "unset".
    return default if value.lower() in ("", "none", "null") else value


def _flag(name: str, default: bool) -> bool:
    raw = _env(name, "true" if default else "false").lower()
    return raw in ("1", "true", "yes", "on")


def _emails(raw: str) -> tuple[str, ...]:
    seen: list[str] = []
    for part in raw.replace(";", ",").split(","):
        email = part.strip().strip('"').strip("'").lower()
        if email and "@" in email and email not in seen:
            seen.append(email)
    return tuple(seen)


@dataclass(frozen=True, kw_only=True)
class Settings:
    app_name: str
    catalog: str
    schema: str
    warehouse_id: str
    lakebase_project: str
    lakebase_database: str = "databricks_postgres"
    app_schema: str = DEPLOYED_PG_SCHEMA
    bootstrap_admins: tuple[str, ...] = ()
    kiosk: bool = False
    view_as: bool = True
    build_job_id: str | None = None
    version: str = __version__
    lakebase_branch: str = "production"
    lakebase_endpoint: str = "primary"
    profile: str | None = None
    local_user: str | None = None
    force_tier: str | None = None
    snapshot_dir: Path = field(default=DEFAULT_SNAPSHOT_DIR)
    cache_ttl_s: float = 30.0
    sweep_every_s: float = 300.0
    smtp_host: str | None = None
    smtp_port: int = 587
    smtp_user: str | None = None
    smtp_password: str | None = None
    smtp_from: str | None = None
    teams_webhook_url: str | None = None
    on_databricks_apps: bool = False

    @property
    def serving_schema(self) -> str:
        """The srv_* serving copies live in the app schema itself (one schema owned by the app SP)."""
        return self.app_schema

    @property
    def deployer(self) -> str | None:
        return self.bootstrap_admins[0] if self.bootstrap_admins else None

    @property
    def uc_schema(self) -> str:
        return f"`{self.catalog}`.`{self.schema}`"

    def uc_table(self, table: str) -> str:
        return f"`{self.catalog}`.`{self.schema}`.`{table}`"

    def endpoint_path(self, branch_id: str | None = None, endpoint_id: str | None = None) -> str:
        branch = branch_id or self.lakebase_branch
        ep = endpoint_id or self.lakebase_endpoint
        return f"projects/{self.lakebase_project}/branches/{branch}/endpoints/{ep}"


def _load() -> Settings:
    force = _env("TP_FORCE_TIER").lower() or None
    if force is not None and force not in TIER_NAMES:
        force = None
    try:
        port = int(_env("SMTP_PORT", "587"))
    except ValueError:
        port = 587
    return Settings(
        app_name=_env("TP_APP_NAME", "stryker-uc06-tender-planning"),
        catalog=_env("TP_CATALOG"),
        schema=_env("TP_SCHEMA", "stryker_uc06_tender_planning"),
        warehouse_id=_env("TP_WAREHOUSE_ID") or _env("DATABRICKS_WAREHOUSE_ID"),
        lakebase_project=_env("TP_LAKEBASE_PROJECT"),
        lakebase_database=_env("TP_LAKEBASE_DATABASE") or _env("PGDATABASE", "databricks_postgres"),
        app_schema=_env("TP_PG_SCHEMA", DEPLOYED_PG_SCHEMA),
        bootstrap_admins=_emails(_env("BOOTSTRAP_ADMINS")),
        kiosk=not _flag("TP_ALLOW_MUTATIONS", True),
        view_as=_flag("TP_VIEW_AS", True),
        build_job_id=_env("TP_BUILD_JOB_ID") or None,
        lakebase_branch=_env("TP_LAKEBASE_BRANCH", "production"),
        lakebase_endpoint=_env("TP_LAKEBASE_ENDPOINT", "primary"),
        profile=_env("TP_PROFILE") or None,
        local_user=(_env("TP_LOCAL_USER").lower() or None),
        force_tier=force,
        snapshot_dir=Path(_env("TP_SNAPSHOT_DIR", str(DEFAULT_SNAPSHOT_DIR))),
        cache_ttl_s=float(_env("TP_CACHE_TTL_S", "30") or 30),
        sweep_every_s=float(_env("TP_SWEEP_EVERY_S", "300") or 300),
        smtp_host=_env("SMTP_HOST") or None,
        smtp_port=port,
        smtp_user=_env("SMTP_USER") or None,
        smtp_password=_env("SMTP_PASSWORD") or None,
        smtp_from=_env("SMTP_FROM") or None,
        teams_webhook_url=_env("TEAMS_WEBHOOK_URL") or None,
        on_databricks_apps=bool(os.environ.get("DATABRICKS_APP_NAME") or os.environ.get("DATABRICKS_APP_PORT")),
    )


@functools.lru_cache(maxsize=1)
def get_settings() -> Settings:
    return _load()


def reset_settings() -> None:
    """Re-read the environment (tests). Also drops the workspace client."""
    global _client
    get_settings.cache_clear()
    with _client_lock:
        _client = None


_client: "WorkspaceClient | None" = None
_client_lock = threading.Lock()


def workspace_client() -> "WorkspaceClient":
    """One WorkspaceClient per process. On Databricks Apps the SDK default chain picks up the injected app service
    principal (a profile must NOT be used there). Locally ``TP_PROFILE`` selects the CLI profile."""
    global _client
    with _client_lock:
        if _client is None:
            from databricks.sdk import WorkspaceClient

            profile = get_settings().profile
            if profile and not os.environ.get("DATABRICKS_CLIENT_ID"):
                _client = WorkspaceClient(profile=profile)
            else:
                _client = WorkspaceClient()
        return _client


def workspace_host() -> str:
    """``https://<workspace>`` (no trailing slash), or "" when it cannot be resolved."""
    host = os.environ.get("DATABRICKS_HOST", "")
    if not host:
        try:
            host = workspace_client().config.host or ""
        except Exception:  # noqa: BLE001 — link builders must never fail
            host = ""
    host = host.rstrip("/")
    if host and not host.startswith("http"):
        host = f"https://{host}"
    return host
