"""Row counts of every table this app created: UC (through the warehouse) and Lakebase (as the CLI user, read-only).

    uv run --no-project --python 3.11 --with databricks-sdk==0.73.0 --with "psycopg[binary]==3.2.13" --with pyyaml \
        python scripts/row_counts.py --profile fevm-serverless-stable-bico5u
Exits 1 when any table has 0 or more than 100 rows.
"""
from __future__ import annotations

import argparse
import json
import shutil
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "src" / "setup"))
from build_lakehouse import Sql  # noqa: E402

EP = "projects/stryker-demo/branches/production/endpoints/primary"


def main() -> int:
    import psycopg

    ap = argparse.ArgumentParser()
    ap.add_argument("--profile", required=True)
    ap.add_argument("--catalog", default="serverless_stable_bico5u_catalog")
    ap.add_argument("--schema", default="stryker_uc06_tender_planning")
    ap.add_argument("--pg-schema", default="stryker_uc06_tender_planning")
    ap.add_argument("--warehouse-id", default="caa78c73ee203340")
    a = ap.parse_args()
    bad = []
    sql = Sql(a.profile, a.warehouse_id)
    tables = [r[1] for r in sql.run(f"SHOW TABLES IN `{a.catalog}`.`{a.schema}`")]   # (database, tableName, isTemporary)
    union = " UNION ALL ".join(f"SELECT '{t}', count(*) FROM `{a.catalog}`.`{a.schema}`.`{t}`" for t in sorted(tables))
    print(f"Unity Catalog {a.catalog}.{a.schema}: {len(tables)} tables")
    for t, n in sql.run(union + " ORDER BY 1"):
        flag = "" if 1 <= int(n) <= 100 else "  <-- OUT OF RANGE"
        bad += [t] if flag else []
        print(f"  {t:42s} {int(n):4d}{flag}")
    ep = json.loads(subprocess.run(["databricks", "postgres", "get-endpoint", EP, "--profile", a.profile, "-o", "json"],
                                   capture_output=True, text=True, check=True).stdout)
    host = ep["status"]["hosts"]["host"]
    tok = json.loads(subprocess.run(["databricks", "postgres", "generate-database-credential", EP, "--profile", a.profile,
                                     "-o", "json"], capture_output=True, text=True, check=True).stdout)["token"]
    user = sql.w.current_user.me().user_name
    extra = {}
    if shutil.which("dig"):
        ip = subprocess.run(["dig", "+short", host], capture_output=True, text=True).stdout.split()
        ip = [x for x in ip if x.count(".") == 3 and x.replace(".", "").isdigit()]
        if ip:
            extra["hostaddr"] = ip[0]
    with psycopg.connect(host=host, dbname="databricks_postgres", user=user, password=tok, sslmode="require", **extra) as c:
        names = [r[0] for r in c.execute("SELECT table_name FROM information_schema.tables WHERE table_schema = %s "
                                         "AND table_type = 'BASE TABLE' ORDER BY 1", (a.pg_schema,)).fetchall()]
        owner = c.execute("SELECT nspowner::regrole::text FROM pg_namespace WHERE nspname = %s", (a.pg_schema,)).fetchone()
        print(f"Lakebase databricks_postgres.{a.pg_schema} (owner {owner[0] if owner else '?'}): {len(names)} tables")
        for t in names:
            n = c.execute(f'SELECT count(*) FROM "{a.pg_schema}"."{t}"').fetchone()[0]
            flag = "" if 1 <= n <= 100 else "  <-- OUT OF RANGE"
            bad += [t] if flag else []
            print(f"  {t:42s} {n:4d}{flag}")
    if bad:
        print(f"OUT OF RANGE: {bad}")
        return 1
    print("ALL TABLES 1..100 ROWS")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
