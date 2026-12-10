"""Lakebase serving copies (``srv_<table>``) of the served UC tables, refreshed by the app (as its service principal)
from the SQL warehouse — the first read tier. Chosen over synced tables so the shared Lakebase project gets no extra
pipelines and the SP owns every table it reads (documented in docs/PROJECT_DOCUMENTATION.md).

Refresh = per table, in ONE transaction: read the UC table through the warehouse, DELETE the copy, INSERT the rows,
log a ``serving_refresh`` row. A warehouse failure leaves the previous copy untouched and logs FAILED.
"""
from __future__ import annotations

import json
import logging
import threading

from psycopg import sql

from backend.core import catalog, lakebase, reader, warehouse
from backend.core.config import get_settings
from backend.core.jsonutil import coerce, parse_date
from backend.domain.store import ident, rows

log = logging.getLogger("tp.serving")
_lock = threading.Lock()


def _value(v, t: str):
    if v is None:
        return None
    if t == "DATE":
        return parse_date(v)
    return coerce(v, t)


def refresh(triggered_by: str) -> dict:
    with _lock:
        s = get_settings()
        with lakebase.connection() as conn:
            rid = conn.execute(sql.SQL("INSERT INTO {} (status, source, triggered_by) VALUES ('RUNNING', 'warehouse', %s) "
                                       "RETURNING refresh_id").format(ident("serving_refresh")), (triggered_by,)).fetchone()[0]
        counts: dict[str, int] = {}
        error = None
        try:
            data = {}
            for name in catalog.serving_tables():
                spec = catalog.spec(name)
                cols = list(spec.columns)
                data[name] = warehouse.query(f"SELECT `{'`, `'.join(cols)}` FROM {s.uc_table(name)}", timeout_s=120)
            with lakebase.connection() as conn:
                with conn.transaction():
                    for name, got in data.items():
                        spec = catalog.spec(name)
                        cols = list(spec.columns)
                        conn.execute(sql.SQL("DELETE FROM {}").format(ident(f"srv_{name}")))
                        if got:
                            stmt = sql.SQL("INSERT INTO {} ({}) VALUES ({})").format(
                                ident(f"srv_{name}"), sql.SQL(", ").join(map(sql.Identifier, cols)),
                                sql.SQL(", ").join(sql.Placeholder() * len(cols)))
                            with conn.cursor() as cur:
                                cur.executemany(stmt, [[_value(r.get(c), spec.columns[c]) for c in cols] for r in got])
                        counts[f"srv_{name}"] = len(got)
            status = "SUCCEEDED"
        except Exception as exc:  # noqa: BLE001 — the previous copy stays; the log says why
            status, error = "FAILED", f"{type(exc).__name__}: {str(getattr(exc, 'detail', exc))[:400]}"
            log.warning("serving refresh failed: %s", error)
        with lakebase.connection() as conn:
            conn.execute(sql.SQL("UPDATE {} SET status = %s, finished_at = now(), rows = %s, error = %s WHERE refresh_id = %s")
                         .format(ident("serving_refresh")), (status, json.dumps(counts), error, rid))
            out = rows(conn, sql.SQL("SELECT * FROM {} WHERE refresh_id = %s").format(ident("serving_refresh")), (rid,))[0]
        reader.invalidate()
        return out


def needs_refresh() -> bool:
    with lakebase.connection() as conn:
        for name in catalog.serving_tables():
            n = conn.execute(sql.SQL("SELECT count(*) FROM {}").format(ident(f"srv_{name}"))).fetchone()[0]
            if not n:
                return True
    return False


def table_counts() -> list[dict]:
    with lakebase.connection() as conn:
        return [{"table": f"srv_{n}", "rows": int(conn.execute(sql.SQL("SELECT count(*) FROM {}").format(ident(f"srv_{n}"))).fetchone()[0])}
                for n in catalog.serving_tables()]
