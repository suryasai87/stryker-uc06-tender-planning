#!/usr/bin/env bash
# Build the UI, deploy the bundle (job + app), grant the app SP, deploy/start the app, verify RUNNING + 200.
#   scripts/deploy.sh [--skip-frontend]
set -euo pipefail
cd "$(dirname "$0")/.."
PROFILE="${PROFILE:-fevm-serverless-stable-bico5u}"
OAUTH_PROFILE="${OAUTH_PROFILE:-fevm-serverless-stable-bico5u-oauth}"
APP="stryker-uc06-tender-planning"
PY=(uv run --no-project --python 3.11 --index-url https://pypi-proxy.dev.databricks.com/simple/ --with databricks-sdk==0.73.0 --with pyyaml python)

if [[ "${1:-}" != "--skip-frontend" ]]; then
  (cd frontend && npm run build)
fi
test -f app/static/index.html || { echo "app/static/index.html missing - build the frontend first"; exit 1; }

databricks bundle validate --profile "$PROFILE" >/dev/null
databricks bundle deploy --profile "$PROFILE"
"${PY[@]}" src/setup/grant_app.py --profile "$PROFILE" --catalog serverless_stable_bico5u_catalog \
  --schema stryker_uc06_tender_planning --warehouse-id caa78c73ee203340 --app-name "$APP" --root .
databricks bundle run tp_app --profile "$PROFILE" || echo "bundle run returned non-zero - polling the app state"

for i in $(seq 1 60); do
  STATE=$(databricks apps get "$APP" --profile "$PROFILE" -o json | python3 -c "import json,sys; d=json.load(sys.stdin); print((d.get('compute_status') or {}).get('state'), (d.get('active_deployment') or {}).get('status',{}).get('state'), (d.get('pending_deployment') or {}).get('status',{}).get('state'))")
  echo "app: $STATE"
  [[ "$STATE" == "ACTIVE SUCCEEDED None" ]] && break
  sleep 10
done
URL=$(databricks apps get "$APP" --profile "$PROFILE" -o json | python3 -c "import json,sys; print(json.load(sys.stdin)['url'])")
TOKEN=$(databricks auth token --profile "$OAUTH_PROFILE" | python3 -c "import json,sys; print(json.load(sys.stdin)['access_token'])")
CODE=$(curl -s -o /dev/null -w "%{http_code}" -H "Authorization: Bearer $TOKEN" "$URL/")
echo "GET $URL/ -> $CODE"
[[ "$CODE" == "200" ]]
