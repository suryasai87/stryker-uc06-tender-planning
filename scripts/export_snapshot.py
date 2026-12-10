"""Export the served lakehouse tables to app/backend/data/snapshot/<table>.json (the labelled synthetic read tier and
the offline test fixtures). Run after src/setup/build_lakehouse.py:

    uv run --no-project --python 3.11 --with databricks-sdk --with pyyaml python scripts/export_snapshot.py \
        --profile fevm-serverless-stable-bico5u --catalog serverless_stable_bico5u_catalog \
        --schema stryker_uc06_tender_planning --warehouse-id caa78c73ee203340
"""
from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "src" / "setup"))
from build_lakehouse import Sql  # noqa: E402


def main() -> int:
    import yaml

    ap = argparse.ArgumentParser()
    ap.add_argument("--profile", required=True)
    ap.add_argument("--catalog", required=True)
    ap.add_argument("--schema", required=True)
    ap.add_argument("--warehouse-id", required=True)
    a = ap.parse_args()
    model = yaml.safe_load((ROOT / "app/backend/model/lakehouse.yml").read_text())
    out = ROOT / "app/backend/data/snapshot"
    out.mkdir(parents=True, exist_ok=True)
    sql = Sql(a.profile, a.warehouse_id)
    for layer in ("silver", "gold"):
        for name, spec in model[layer].items():
            if not spec.get("serve"):
                continue
            cols = [c[0] for c in spec["columns"]]
            rows = sql.run(f"SELECT `{'`, `'.join(cols)}` FROM `{a.catalog}`.`{a.schema}`.`{name}` ORDER BY 1")
            data = [dict(zip(cols, r)) for r in rows]
            (out / f"{name}.json").write_text(json.dumps({"table": name, "as_of": model["as_of"], "rows": data}, indent=1))
            print(f"{name:32s} {len(data):4d} rows")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
