#!/usr/bin/env bash
# Offline tests: pytest (real local Postgres via pgserver + snapshot tier) and vitest. Exit code = failures.
set -euo pipefail
cd "$(dirname "$0")/.."
uv run --no-project --python 3.11 --index-url https://pypi-proxy.dev.databricks.com/simple/ \
  --with-requirements app/requirements.txt --with pytest --with httpx2 --with pgserver python -m pytest tests/backend tests/data -q -p no:warnings
(cd frontend && npx tsc -p tsconfig.json --noEmit && npx vitest run)
