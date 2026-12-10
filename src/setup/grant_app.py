"""Unity Catalog grants for the app service principal (by its application / client id, in backticks):
USE CATALOG on the catalog, USE SCHEMA + SELECT on the app schema. Read-only: the app never writes Delta.

    python src/setup/grant_app.py --profile fevm-serverless-stable-bico5u --catalog serverless_stable_bico5u_catalog \
        --schema stryker_uc06_tender_planning --warehouse-id caa78c73ee203340 --app-name stryker-uc06-tender-planning

Prints a warning and succeeds when the app does not exist yet (first bundle deploy creates it after the job).
"""
from __future__ import annotations

import argparse
import os
import sys
from pathlib import Path


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--profile", default=os.environ.get("TP_PROFILE"))
    ap.add_argument("--catalog", required=True)
    ap.add_argument("--schema", required=True)
    ap.add_argument("--warehouse-id", required=True)
    ap.add_argument("--app-name", required=True)
    ap.add_argument("--root", default=None, help="bundle root (jobs: ${workspace.file_path}); __file__ is undefined there")
    a = ap.parse_args(argv)
    here = Path(a.root) / "src" / "setup" if a.root else Path(globals().get("__file__", "src/setup/grant_app.py")).resolve().parent
    sys.path.insert(0, str(here))
    from build_lakehouse import Sql

    sql = Sql(a.profile, a.warehouse_id)
    try:
        app = sql.w.apps.get(a.app_name)
    except Exception as exc:  # noqa: BLE001
        print(f"WARN app {a.app_name} not found ({type(exc).__name__}); run this again after the app exists")
        return 0
    sp = app.service_principal_client_id
    if not sp:
        print(f"WARN app {a.app_name} has no service principal yet")
        return 0
    for stmt in (f"GRANT USE CATALOG ON CATALOG `{a.catalog}` TO `{sp}`",
                 f"GRANT USE SCHEMA ON SCHEMA `{a.catalog}`.`{a.schema}` TO `{sp}`",
                 f"GRANT SELECT ON SCHEMA `{a.catalog}`.`{a.schema}` TO `{sp}`"):
        sql.run(stmt)
        print("OK", stmt)
    return 0


if __name__ == "__main__":
    rc = main()
    if rc:
        sys.exit(rc)
