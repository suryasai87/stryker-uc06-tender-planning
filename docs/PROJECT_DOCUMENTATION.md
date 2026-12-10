# UC06 Tender Planning & Tracking — project documentation

Stryker India GLO (Global Logistics & Operations) asked for one application covering the tender lifecycle —
identification, bid tracking, priority assessment, inventory planning, order fulfilment, invoicing and shipment
visibility — replacing fragmented Excel trackers, with intelligent priority recommendations (value/size + government
classification, strategic government tenders highest), Business Head confirmation with reminders and escalation,
controlled manual updates with approval, complete change history and role-based access (Planning, Tender Operations,
Sales, Business Heads). This document describes what was built, how it works and how to run it.

- App: https://stryker-uc06-tender-planning-7474646946702553.aws.databricksapps.com
- Workspace: https://fevm-serverless-stable-bico5u.cloud.databricks.com · UC `serverless_stable_bico5u_catalog.stryker_uc06_tender_planning`
  · Lakebase `projects/stryker-demo/branches/production` database `databricks_postgres` schema `stryker_uc06_tender_planning`

## 1. Architecture

```
 Excel trackers (5)  ─┐                                                     ┌─► Planning / Tender Ops / Sales / Business Head
 JDE E1 extracts (5) ─┼─► UC bronze (11) ─► silver (8) ─► gold (5) ─┬─► Lakebase srv_* copies ─► FastAPI + React app
 Portal references   ─┘        (build job / laptop, warehouse SQL)   └─► SQL warehouse (tier 2) ─┘      │
                                                                                   Lakebase workflow ◄─┘ (governed writes)
                                                                                   tables + outbox ──► email / Teams adapters
```

| Layer | Implementation |
|---|---|
| Sources (outside the boundary, "referenced, never copied back") | Base Tender Data (header + BOQ), L1 Bids, Finalized Tender Priority, Demand Team Fulfilment Workbook, Summarized Tender Fulfilment Tracker; JDE F4101, F41021, F4211, F03B11, F4215 |
| Bronze | 11 Delta tables, raw as delivered (Excel text dates, INR lakh, JDE Julian CYYDDD dates, 12-char right-justified MCU) |
| Silver | 8 conformed tables (parsed dates, INR, standardised government class, decoded JDE statuses, available = on hand − hard − soft for approved lots) |
| Gold | `gold_tender_header`, `gold_tender_sku_position`, `gold_sku_branch_inventory`, `gold_order_trace`, `gold_tender_bids` |
| Lakebase | app-owned schema: 10 workflow tables + 6 `srv_*` serving copies (5 gold + `silver_inventory`) |
| App | FastAPI monolith (`app/app.py`) serving `/api/*` and the built React UI; Databricks App with SP auth |
| Jobs | `stryker-uc06-tender-planning-build` (serverless, env v3): build_lakehouse → grant_app; schedule defined, PAUSED; Admin can trigger it |

**Read path (one choke point, `backend/core/reader.py`)**: Lakebase `srv_*` → SQL warehouse (UC gold) → shipped
snapshot (`app/backend/data/snapshot/*.json`, labelled synthetic). Workflow reads: Lakebase → the deterministic seed
state computed in memory (labelled synthetic). Reads never return 5xx; every page shows a **source pill** (green
Lakebase, blue warehouse, amber synthetic with the reason). Each tier has a circuit breaker (2 failures → 30 s open).

**Write path**: 400 validation → 503 store / kiosk → 403 role or segregation of duties → 404 → 409 stale / duplicate /
wrong state; one transaction with `SELECT … FOR UPDATE`, change-history and outbox rows written in the same transaction.

**Lakebase ownership**: the app service principal runs the idempotent migrations at startup (`CREATE SCHEMA IF NOT
EXISTS`) and therefore owns the schema; the `postgres` app resource (`CAN_CONNECT_AND_CREATE`) created its
`LAKEBASE_OAUTH_V1` role. Startup sequence: migrations (retry 0/15/60/180 s) → bootstrap-admin sync → seed if empty →
serving refresh if any `srv_*` copy is empty → SLA sweep, then the sweep every 5 minutes.

**Design decision — serving copies instead of synced tables**: the shared `stryker-demo` project is used by eight
apps; Lakebase synced tables would add a pipeline per table and tables owned by another identity inside the app's
schema. The app (as its SP) instead copies the six served tables from the warehouse into `srv_*` tables in one
transaction (`backend/domain/serving.py`, Admin → "Refresh serving copies"), logged in `serving_refresh`.

## 2. Data model

### Unity Catalog (24 tables, all ≤ 100 rows, every table and column commented)
| Table | Rows | Grain / purpose |
|---|---|---|
| bronze_base_tender_header | 30 | Base Tender Data header (buyer, buyer type text, portal ref, value in lakh, stage, PO, owners) |
| bronze_base_tender_lines | 64 | BOQ line → Stryker SKU, requested qty, quoted price |
| bronze_l1_bids | 61 | bidders, quoted totals, L1/L2/L3 rank, technical outcome |
| bronze_finalized_tender_priority | 23 | legacy Critical/High/Medium/Low priority finalized over e-mail |
| bronze_demand_fulfilment_workbook | 57 | demand planners' plan: planned branch, qty, status, import ETA |
| bronze_tender_fulfilment_tracker | 18 | Tender Ops' manual supplied-vs-requested roll-up |
| bronze_jde_f4101_item_master | 22 | IMITM / IMLITM / IMDSC1 / IMSRP1 … |
| bronze_jde_f41021_item_location | 43 | LIITM / LILITM / LIMCU / LILOCN / LILOTN / LIPBIN / LILOTS / LIPQOH / LIHCOM / LIPCOM / LIPREQ / LIQTIN / LILRCJ … |
| bronze_jde_f4211_sales_order_detail | 61 | SDDOCO / SDDCTO / SDLNID / SDITM / SDUORG / SDSOQS / SDSOBK / SDNXTR / SDLTTR / SDDOC / SDSHPN / SDVR01 (tender id) … |
| bronze_jde_f03b11_customer_ledger | 18 | RPDOC / RPDIVJ / RPAG / RPAAP / RPPST / RPSDOC … |
| bronze_jde_f4215_shipment_header | 19 | XHSHPN / XHSSTS / XHCARS / XHMOT / XHVR01 (AWB) / XHPDDJ / XHDLDJ … |
| silver_tender / _tender_line / _bid / _item / _inventory / _sales_order_line / _invoice / _shipment | 30 / 64 / 61 / 22 / 43 / 61 / 18 / 19 | conformed |
| gold_tender_header | 30 | value, govt class, L1 status, legacy priority, fulfilment / invoice / shipment roll-ups, tracker drift |
| gold_tender_sku_position | 64 | requested / ordered / fulfilled / pending / committed / uncovered, availability at branch + network, shortage, SO / invoice / shipment refs |
| gold_sku_branch_inventory | 51 | on hand, hard / soft committed, available, held, on PO, uncovered tender demand, pipeline, lost-tender planned, net, cover status |
| gold_order_trace | 61 | SO line → invoice → shipment with trace status |
| gold_tender_bids | 61 | bid board with gap to L1 |

### Lakebase (schema `stryker_uc06_tender_planning`, owned by the app SP)
| Table | Purpose |
|---|---|
| priority_review | current decision per tender: recommendation (score, factors, rules), status, final priority, decider, reason, SLA clock, reminders, escalation, version |
| priority_recommendation | every recommendation per tender and cycle (history) |
| manual_update | maker-checker requests; approved rows overlay the JDE value (partial unique index: one PENDING per entity+field; CHECK reviewer ≠ maker) |
| change_history | append-only (trigger) who / when / old → new / reason for every decision, update, reminder, escalation, note, role and policy change |
| notification_outbox | per-channel messages with dedupe key (one reminder / escalation per cycle), status PENDING / SENT / SIMULATED / FAILED |
| sla_policy | reminder / escalation hours per priority and for approvals (admin-editable) |
| tender_note | cross-functional notes |
| app_user_role, role_audit | in-app roles and the append-only grant / revoke audit |
| serving_refresh | log of serving-copy refreshes |
| srv_gold_* (5), srv_silver_inventory | serving copies (first read tier) |

The ER explorer (Data Model page, `GET /api/data-model`) shows Architecture → Domains → Entities → Columns with
medallion + Lakebase swimlanes, the sources outside the boundary, 43 declared logical relationships (validated by
tests against real tables and columns), primary keys, a table drawer and SVG / PNG export.

### Planted scenarios (asserted by the build gates and tests)
| # | Tender | What the app shows |
|---|---|---|
| S1 | TND-2026-0001 AIIMS New Delhi (₹4.80 Cr, strategic) | femoral #5 short 70 at Gurugram after priority allocation; transfer 45 from Bhiwandi suggested; Max Saket (P3) gets nothing |
| S2 | TND-2026-0002 TNMSC | L1 lost to Meril (+8.3 %); reservation order S5 still soft-commits 200 Gamma3 nails → "release" insight; auto-closed P4 |
| S3 | TND-2026-0005 ESIC Faridabad | line 1 invoiced, line 2 shipped but not invoiced (days counted live), line 3 backordered |
| S4 | TND-2026-0004 Army Hospital R&R | Safexpress shipment promised 28-Nov still in transit → delayed |
| S5 | TND-2026-0003 PGIMER | review requested 120 h ago, P1 policy 12 h / 48 h → the SLA sweep sends a reminder and escalates (email + Teams) |
| S6 | TND-2026-0006 Safdarjung | legacy tracker 100 % vs system 90 %; Trident shells on quality hold |
| S7 | TND-2026-0016 HITES | legacy sheet "Medium" (P3) vs engine P1 (strategic central rate contract) |
| S8 | TND-2026-0025 AIIMS Rishikesh | Delhivery has no POD integration; manual "delivered" update awaits a checker |

## 3. Business rules

**Priority recommendation** (`backend/domain/engine.py`, version `tp-priority-v1.0`): score = value band (≤ 35: ≥ ₹10 Cr
35, ₹5–10 Cr 30, ₹2–5 Cr 24, ₹1–2 Cr 18, ₹50 L–1 Cr 12, else 6) + government class (≤ 30: central autonomous 30,
central / defence 28, ESIC 22, state 20, PSU 16, private 6) + strategic 15 + size (≤ 10) + urgency (≤ 10: days to the
bid due date or PO delivery date) + rate contract 5, capped at 100. Bands ≥ 70 P1, ≥ 50 P2, ≥ 30 P3, else P4.
**R1** strategic government tender → P1 floor. **R2** L1 lost / cancelled → P4, auto-closed. Every factor is returned
with points, maximum and a sentence (shown as bars in the UI).

**Review**: PENDING_REVIEW → CONFIRMED / OVERRIDDEN (reason ≥ 10 chars) by a Business Head; decided tenders can be
re-prioritised by override. Recompute (Planning / Admin) opens a new cycle only when the recommended priority changes.
Decisions carry the cycle; a stale cycle answers 409. Seeded legacy decisions are migrated from the Finalized Tender
Priority sheet (CONFIRMED when it matches the engine, OVERRIDDEN with the migration reason otherwise).

**SLA** (real timestamps): P1 12 h / 48 h, P2 24 / 72, P3 48 / 120, P4 72 / 168, manual updates 24 / 72 (reminder /
escalation). The sweep (startup, every 5 min, "Run SLA check now") writes REMINDER to Business Heads and ESCALATION
(email + Teams) to the escalation role once per cycle (dedupe keys) and a RULE history row.

**Priority-aware allocation**: per SKU × planned branch, free stock (available after JDE commitments) goes to
uncovered tender demand in order effective priority → required-by date → tender; leftover free stock at branches
without competing demand becomes transfer suggestions (P1 shortages first). Naive gold shortage vs priority shortage
are both kept (e.g. Fortis looks fine naively but is short 10 once PGIMER takes the cages).

**Maker-checker**: Planning requests fulfilled qty / planned branch; Tender Ops requests shipment status / delivered
date / invoice number. Checkers are Business Head or Planning and never the maker (403 `segregation_of_duties`, also a
CHECK constraint). Values are validated (qty within requested, branch codes, date not in the future and after
shipping, 8-digit invoice only on un-invoiced ship-confirmed lines). Approval overlays the value (provenance MANUAL).

**Roles**: screens and actions per CONTRACT.md §3, enforced server-side. The deployer is the bootstrap admin
(`BOOTSTRAP_ADMINS` from the bundle's `${workspace.current_user.userName}`, plus the app creator); admins grant /
revoke roles in-app (audited; bootstrap admins and the last admin cannot be revoked). Admins can "View as" any role.

**Notifications**: outbox + adapters (SMTP when `SMTP_HOST` is set, Teams Adaptive Card when `TEAMS_WEBHOOK_URL` is
set); otherwise SIMULATED with a note. Recipients are the users holding the target role at enqueue time.

## 4. Redeploy
```bash
scripts/test.sh          # offline tests
scripts/deploy.sh        # npm run build -> bundle deploy -> grant_app -> bundle run tp_app -> verify RUNNING + 200
# rebuild the lakehouse: Admin -> "Run lakehouse build" (or databricks jobs run-now <job id>), then Admin -> "Refresh serving copies"
# refresh the snapshot tier after changing the generator: scripts/export_snapshot.py
```
Configuration lives in `databricks.yml` variables and `resources/app.yml` env; nothing workspace-specific is in code.

## 5. Test results (2026-12-09)
| Suite | Command | Result |
|---|---|---|
| Backend + data (pytest) | `scripts/test.sh` (real local PostgreSQL 16 via pgserver + snapshot tier) | **60 passed**: engine priorities per planted tender, SLA states, priority-aware allocation + transfers, manual overlay, insights for S1–S8, every GET returns an envelope (and 200 synthetic with Lakebase down), write order 400 → 403 → 409 / 503, end-to-end confirm → history row, override reason + stale cycle, maker-checker incl. segregation of duties and duplicate pending, reject needs a comment, notes, role grant / revoke / bootstrap guard, SLA policy edit, kiosk 503, demo reset, append-only history, ER domains / relationships / DDL parity, generator row limits + JDE conventions + scenarios |
| Frontend (vitest) | `cd frontend && npx tsc --noEmit && npx vitest run` | **tsc 0 errors · 105 passed (17 files)**: every page (fixtures from the real snapshot), role gates, writes and error paths, ER explorer levels / exports / adapter — including the adapter on the real backend payload — and the shell (role-filtered sidebar, admin-only View as) |
| Live API | `python tests/ui/live_api.py --url <app>` | **all checks passed**: GET / 200 HTML; 15 `/api/*` endpoints 200, every data envelope `source=lakebase`; health ok with all 6 `srv_*` copies; confirm PGIMER (escalated) → CONFIRMED + `PRIORITY_CONFIRMED` history row; second confirm 409; short reason 400 before 403 for Sales; checker approves seeded MU-0003 → APPROVED + `FIELD_UPDATED` row |
| Playwright smoke | `tests/ui/smoke.py --url <app> --shots docs/screenshots` | **11 pages passed** with no app console errors, no ErrorBoundary, every source pill Lakebase; ER levels switched; UI workflow: Business Head confirms PGIMER in the Priority Review page → history row verified in Lakebase. Screenshots: `docs/screenshots/01..13*.png` |
| Row counts | `scripts/row_counts.py --profile fevm-serverless-stable-bico5u` | 24 UC tables and 17 Postgres tables (incl. `schema_migrations`), all 1–100 rows; Postgres schema owner = the app SP |
| Job | Admin → Run lakehouse build (app SP, CAN_MANAGE_RUN) | `stryker-uc06-tender-planning-build`: build_lakehouse + grant_app SUCCESS |

## 6. Found and fixed
| # | Found | Fix |
|---|---|---|
| 1 | Spark SQL silently drops a doubled single quote in string literals | generator literals escape with backslashes; no apostrophes in data |
| 2 | An empty `srv_*` copy (before the first refresh) answered "Lakebase, 0 rows" | the reader treats an empty unfiltered serving table as "not refreshed" and falls through to the warehouse |
| 3 | A shipment at the customer gate (GRN pending) was counted as "late in transit" | days-late counts only CREATED / PACKED / IN_TRANSIT past the promised date |
| 4 | Admin "view as" + maker-checker would let one person approve their own request | segregation of duties compares the real signed-in email (and a CHECK constraint backs it) |
| 5 | TypeScript 7.0.x is not on the npm proxy | pinned 7.1.0-dev.20261202.1 (proven in a sibling app) |
| 6 | `grant_app` job task failed: `__file__` is undefined in a serverless spark_python_task | scripts take `--root ${workspace.file_path}` (as build_lakehouse already did) |
| 7 | Right after switching "View as", the previous `/me` answer (no view_as yet) made the UI drop the choice | the UI drops a persisted view-as only when the server says the user is not an admin (caught by the shell vitest) |
| 8 | Seed / reset could exceed the 100-row limit through repeated reminders | reminders and escalations are deduplicated per review cycle (unique dedupe key) and the e2e starts from "Reset demo" |

## 7. Known limitations and simulated parts
- **Notifications are SIMULATED**: no SMTP server or Teams webhook exists in the demo workspace. The adapters are real
  (SMTP with STARTTLS, Teams Adaptive Card POST) and switch on when `SMTP_HOST` / `TEAMS_WEBHOOK_URL` are set in
  `resources/app.yml`; until then every message is recorded in the outbox with status SIMULATED and a note.
- **Sources are synthetic extracts**, not live Excel / JDE connections: the generator writes the bronze tables in the
  shape the trackers and JDE tables have (F41021 / F4211 / F03B11 / F4215 aliases with UC column comments).
- **Seeded people are names, not users** (legacy Business Heads, makers of seeded manual updates). Real users get
  roles in Admin; the deployer is the bootstrap admin and can "View as" any role. Segregation of duties uses the real
  signed-in email, so one person cannot approve their own manual update even while viewing as another role.
- **Dates are anchored on 2026-12-09** (data as of); SLA ages, days late and days un-invoiced are computed live from
  real timestamps, so they keep growing after the demo date. "Reset demo" (Admin) re-seeds the workflow relative to now.
- **No AI agent / Genie**: the recommendation is a transparent rules engine by design (every factor explained); no
  LLM endpoint or Genie space was needed, so the agentic-layer rules did not apply.
- TypeScript is 7.1.0-dev (7.0.x is not served by the npm proxy).
