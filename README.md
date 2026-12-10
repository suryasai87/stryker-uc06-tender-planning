# UC06 Tender Planning & Tracking (Stryker India GLO)

A Databricks App that replaces the Excel tender trackers (Base Tender Data, L1 Bids, Finalized Tender Priority, Demand
Team Fulfilment Workbook, Summarized Tender Fulfilment Tracker) and JDE look-ups with one governed workflow: tender
pipeline, **explainable priority recommendation** that a **Business Head confirms or overrides**, **SLA reminders and
escalations**, **inventory planning** with priority-aware allocation, **fulfilment / SO / invoice / shipment trace**,
**maker-checker manual updates** and a **complete change history**, for Planning, Tender Operations, Sales and
Business Heads. All data is synthetic (realistic Indian public and private buyers, Stryker-style SKUs, JDE-style extracts).

- **App:** https://stryker-uc06-tender-planning-7474646946702553.aws.databricksapps.com
- **Full documentation:** [docs/PROJECT_DOCUMENTATION.md](docs/PROJECT_DOCUMENTATION.md) (architecture, data model,
  business rules, redeploy, test results, found-and-fixed)
- **Build contract:** [CONTRACT.md](CONTRACT.md) · API shapes: [frontend/src/lib/types.ts](frontend/src/lib/types.ts)
- **Workspace resources:** [CREATED_RESOURCES.md](CREATED_RESOURCES.md)

## Layout
| Path | What |
|---|---|
| `src/synth/generate.py` | deterministic generator of the 11 bronze tables (planted scenarios S1–S8) |
| `src/setup/build_lakehouse.py` | bronze → silver → gold in Unity Catalog through the SQL warehouse, with comments and gates |
| `src/setup/grant_app.py` | UC grants for the app service principal |
| `app/` | FastAPI monolith (`app.py`), backend (`backend/`), model contract (`backend/model/lakehouse.yml`), snapshot tier |
| `frontend/` | React 19 + Vite 8 + TypeScript + Tailwind v4, built into `app/static` |
| `databricks.yml`, `resources/` | bundle: app + serverless build job |
| `tests/` | pytest (real local Postgres), data tests, live API checks, Playwright smoke |

## Commands
```bash
scripts/test.sh                      # offline: pytest (pgserver Postgres 16 + snapshot tier) + tsc + vitest
scripts/deploy.sh                    # build UI -> bundle deploy -> UC grants -> deploy/start app -> verify 200
python tests/ui/live_api.py --url <app url>                       # live API checks + end-to-end workflow
uv run --no-project --python 3.11 --with playwright --index-url https://pypi-proxy.dev.databricks.com/simple/ \
  python tests/ui/smoke.py --url <app url> --shots docs/screenshots   # every page + UI workflow + screenshots
```
