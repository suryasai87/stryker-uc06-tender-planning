"""In-app roles: ADMIN, PLANNING, TENDER_OPS, SALES, BUSINESS_HEAD.

Effective roles of a user = active grants in ``<pg schema>.app_user_role`` ∪ {ADMIN} for bootstrap admins.
Bootstrap admins = ``BOOTSTRAP_ADMINS`` (the bundle sets it at deploy time from the CLI's current user — the deployer)
∪ the app's creator (``w.apps.get(<app>).creator``, looked up once). No email is ever written in code.

The grant map is cached for 10 s and invalidated on every grant / revoke. When the store is down, bootstrap admins
still work (the app stays administrable).
"""
from __future__ import annotations

import logging
import threading
import time

from psycopg import sql

from backend.core.config import get_settings

log = logging.getLogger("tp.roles")

ROLES: tuple[str, ...] = ("ADMIN", "PLANNING", "TENDER_OPS", "SALES", "BUSINESS_HEAD")
ROLES_TTL_S = 10.0

_lock = threading.Lock()
_cache: dict = {"at": 0.0, "grants": {}, "ok": False, "error": None}
_creator: dict = {"looked_up": False, "email": None}


def app_creator() -> str | None:
    """The Databricks App's creator (a bootstrap admin). Looked up once; None off Apps or on failure."""
    with _lock:
        if _creator["looked_up"]:
            return _creator["email"]
    email = None
    s = get_settings()
    if s.on_databricks_apps or s.profile:
        try:
            from backend.core.config import workspace_client

            app = workspace_client().apps.get(s.app_name)
            email = (getattr(app, "creator", None) or "").strip().lower() or None
        except Exception as exc:  # noqa: BLE001 — never fail identity on a lookup
            log.info("app creator lookup failed: %s", exc)
    with _lock:
        _creator.update(looked_up=True, email=email if email and "@" in email else None)
        return _creator["email"]


def bootstrap_admins() -> list[tuple[str, str]]:
    """``[(email, source)]`` — source ``deployer`` (first BOOTSTRAP_ADMINS entry), ``bootstrap`` or ``app_creator``."""
    s = get_settings()
    out: list[tuple[str, str]] = []
    for i, e in enumerate(s.bootstrap_admins):
        out.append((e, "deployer" if i == 0 else "bootstrap"))
    creator = app_creator()
    if creator and creator not in [e for e, _ in out]:
        out.append((creator, "app_creator"))
    return out


def bootstrap_emails() -> set[str]:
    return {e for e, _ in bootstrap_admins()}


def _load_grants() -> dict[str, set[str]]:
    from backend.core import lakebase

    with lakebase.connection(timeout=5.0) as conn:
        rows = conn.execute(sql.SQL("SELECT email, role FROM {}.app_user_role WHERE revoked_at IS NULL")
                            .format(sql.Identifier(get_settings().app_schema))).fetchall()
    out: dict[str, set[str]] = {}
    for email, role in rows:
        out.setdefault(str(email).lower(), set()).add(str(role))
    return out


def grants() -> dict[str, set[str]]:
    """Active grants ``{email: {roles}}`` (TTL-cached; {} while the store is unreachable)."""
    with _lock:
        if time.time() - _cache["at"] < ROLES_TTL_S:
            return {k: set(v) for k, v in _cache["grants"].items()}
    try:
        loaded, ok, err = _load_grants(), True, None
    except Exception as exc:  # noqa: BLE001 — store down: bootstrap admins still work
        loaded, ok, err = {}, False, f"{type(exc).__name__}: {str(getattr(exc, 'detail', exc))[:200]}"
        log.info("role store unavailable: %s", err)
    with _lock:
        _cache.update(at=time.time(), grants=loaded, ok=ok, error=err)
    return {k: set(v) for k, v in loaded.items()}


def invalidate() -> None:
    with _lock:
        _cache.update(at=0.0)


def reset_for_tests() -> None:
    with _lock:
        _cache.update(at=0.0, grants={}, ok=False, error=None)
        _creator.update(looked_up=False, email=None)


def roles_of(email: str) -> set[str]:
    e = (email or "").strip().lower()
    out = set(grants().get(e, set()))
    if e and e in bootstrap_emails():
        out.add("ADMIN")
    return out


def holders(role: str) -> list[str]:
    """Emails holding a role (grants; plus bootstrap admins for ADMIN), sorted."""
    out = {e for e, r in grants().items() if role in r}
    if role == "ADMIN":
        out |= bootstrap_emails()
    return sorted(out)


def effective_admins() -> set[str]:
    return set(holders("ADMIN"))


def admin_source(email: str) -> str | None:
    e = (email or "").strip().lower()
    for b, src in bootstrap_admins():
        if b == e:
            return src if src != "app_creator" else "bootstrap"
    if "ADMIN" in grants().get(e, set()):
        return "granted"
    return None
