# UC06 Tender Planning & Tracking — build contract

Single source of truth for the parallel build. **`frontend/src/lib/types.ts` is the API contract** (every response
shape); this file explains behaviour, ownership and acceptance. Backend answers exactly those shapes.

## 1. Product in one paragraph
Stryker India GLO replaces Excel trackers (Base Tender Data, L1 Bids, Finalized Tender Priority, Demand Team
Fulfilment Workbook, Summarized Tender Fulfilment Tracker) + JDE (on-hand F41021, sales orders F4211, invoices F03B11,
shipments F4215) with one app: tender pipeline, **explainable priority recommendation** (value/size + government
classification; strategic government tenders forced to P1) that a **Business Head confirms or overrides (reason
required)**, SLA **reminders and escalations** via a notification outbox, **inventory planning** (SKU x branch on-hand
vs committed vs tender demand with priority-aware allocation and transfer suggestions), **fulfilment & shipment
tracking** (requested vs fulfilled vs pending, SO / invoice / shipment trace), **controlled manual updates** with
maker-checker approval, and a **complete change history**. Roles: Planning, Tender Operations, Sales, Business Head,
Admin. Currency INR shown as ₹ lakh / crore (`inr()` in `lib/format.ts`).

## 2. Architecture
- UC `serverless_stable_bico5u_catalog.stryker_uc06_tender_planning`: 11 bronze (source extracts), 8 silver, 5 gold
  (`app/backend/model/lakehouse.yml`). Built by `src/setup/build_lakehouse.py` (warehouse SQL).
- Lakebase project `stryker-demo`, branch `production`, Postgres schema `stryker_uc06_tender_planning` (owned by the
  app SP): workflow tables + `srv_*` serving copies of the 5 gold tables and `silver_inventory`.
- Gold reads: Lakebase `srv_*` → SQL warehouse → shipped snapshot (`app/backend/data/snapshot/*.json`, labelled
  synthetic). Workflow reads: Lakebase → labelled synthetic (seed state computed in memory). **Reads never 5xx.**
- Writes: 400 validation → 503 store down / kiosk → 403 role / SoD → 409 stale version / duplicate. Body `{detail, code}`.
- Identity: `X-Forwarded-Email`. Admin "view as": header `X-View-As-Role: <Role>` (localStorage `tp-view-as-role`,
  set by the Navbar; `lib/api.ts` sends it on every request). Non-admins: header ignored.

## 3. Roles → screens / actions (server is authoritative; UI hides what `me.screens` / `me.actions` lack)
| Screen | Who sees it |
|---|---|
| how-it-works, dashboard, tenders, data-model | everyone signed in (no role = read-only viewer) |
| priority | BUSINESS_HEAD, PLANNING, ADMIN |
| inventory | PLANNING, TENDER_OPS, BUSINESS_HEAD, ADMIN |
| fulfilment | PLANNING, TENDER_OPS, SALES, BUSINESS_HEAD, ADMIN |
| approvals | PLANNING, TENDER_OPS, BUSINESS_HEAD, ADMIN |
| notifications | any role |
| admin | ADMIN |

| Action | Roles |
|---|---|
| priority.decide (confirm / override) | BUSINESS_HEAD |
| priority.recompute | PLANNING, ADMIN |
| manual.request (maker) | PLANNING (fulfilled_qty, planned_branch), TENDER_OPS (shipment_status, delivered_date, invoice_no) |
| manual.approve (checker) | BUSINESS_HEAD, PLANNING — never the maker (403 `segregation_of_duties`) |
| note.add | PLANNING, TENDER_OPS, SALES, BUSINESS_HEAD, ADMIN |
| sla.sweep | ADMIN, BUSINESS_HEAD, PLANNING |
| admin.manage | ADMIN |

Use `useAppState().can(action)` / `.sees(screen)`; disable or hide buttons the identity cannot use and show why.

## 4. Business rules (implemented in the backend; the UI explains them)
- **Priority score (0–100)** = value band (≤35) + government class (≤30) + strategic (15) + size (≤10) + urgency
  (≤10) + rate contract (5), capped at 100. Rules: R1 strategic government tender → P1 floor; R2 L1 lost / cancelled →
  P4 and AUTO_CLOSED (no decision needed). Bands: ≥70 P1, ≥50 P2, ≥30 P3, else P4. Factors returned with points and
  explanations (`FactorBreakdown` component renders them).
- **Review lifecycle**: PENDING_REVIEW → CONFIRMED (final = recommended) or OVERRIDDEN (final = chosen, reason ≥ 10
  chars). Decided reviews can be re-prioritised with an override. Recompute: a changed recommended priority opens a new
  `cycle` → PENDING_REVIEW. Confirm/override send `cycle`; a stale cycle → 409.
- **SLA** (`sla_policy`, admin-editable): P1 remind 12 h / escalate 48 h, P2 24/72, P3 48/120, P4 72/168, manual
  updates 24/72. State from real timestamps: ON_TRACK → REMINDER_DUE (past reminder, sweep not yet run) → REMINDED →
  ESCALATED. The sweep (background every 5 min + "Run SLA check now") writes outbox REMINDER / ESCALATION rows once
  per cycle (dedupe key) and change-history rows.
- **Notifications**: outbox rows per channel (EMAIL; TEAMS for escalations). Adapters send only when configured
  (`SMTP_HOST`, `TEAMS_WEBHOOK_URL`), otherwise status SIMULATED with `adapter_note`. Recipients = users holding the
  target role, else `role:<ROLE> (no user assigned)`.
- **Priority-aware allocation** (inventory + positions): per SKU x branch, free available stock is allocated to
  uncovered tender demand in order effective priority (P1 first) → required-by date → tender id. `priority_short_qty`
  is the real shortage; surplus at other branches becomes `transfer_suggestion`s.
- **Manual updates (maker-checker)**: fields POSITION.fulfilled_qty / planned_branch, SHIPMENT.shipment_status /
  delivered_date, ORDER_LINE.invoice_no. One PENDING request per entity+field (409 duplicate). Approve applies the
  value as an overlay (provenance `MANUAL`, `ManualTag`), writes FIELD_UPDATED + MANUAL_UPDATE_APPROVED history. Reject
  needs a comment. Maker may withdraw.
- **Insights** (dashboard): SHORTAGE, TRANSFER, OVERDUE_DECISION, ESCALATED_DECISION, DELAYED_SHIPMENT,
  INVOICE_PENDING, TRACKER_DRIFT, LOST_TENDER_RELEASE, BID_DUE_SOON, LEGACY_PRIORITY_MISMATCH, APPROVAL_PENDING,
  QUALITY_HOLD — each with a severity, a sentence and a deep link.

## 5. Endpoints (all under /api; GET data endpoints return `Envelope<T>`)
| Method + path | Response (types.ts) |
|---|---|
| GET /health | Health (no envelope) |
| GET /me | Me (no envelope) |
| GET /reference | Reference (no envelope) |
| GET /platform/resources | PlatformResources (no envelope) |
| GET /dashboard | Envelope<DashboardView> |
| GET /tenders?stage=&govt_class=&priority=&franchise=&q= | Envelope<TenderSummary[]> |
| GET /tenders/{id} | Envelope<TenderDetail> (404 unknown id) |
| POST /tenders/{id}/notes {body} | Note |
| GET /priority/queue?status=pending\|decided\|all | Envelope<PriorityQueue> |
| POST /priority/{id}/confirm {cycle, comment?} | PriorityReview |
| POST /priority/{id}/override {cycle, priority, reason} | PriorityReview |
| POST /priority/recompute {reason?} | RecomputeResult |
| GET /inventory?sku=&branch=&status= | Envelope<InventoryView> |
| GET /fulfilment | Envelope<FulfilmentView> |
| GET /approvals?status=&mine= | Envelope<ApprovalsView> |
| POST /approvals | ManualUpdate (201) |
| POST /approvals/{id}/approve {comment?} · /reject {comment} · /withdraw {comment?} | ManualUpdate |
| GET /history?tender_id=&entity_type=&limit= | Envelope<HistoryEntry[]> |
| GET /notifications | Envelope<NotificationsView> |
| POST /notifications/sweep | SweepResult |
| GET /data-model | Envelope<data-model payload> (see `modules/datamodel/adapter.ts`) |
| GET /admin | Envelope<AdminView> (403 non-admin) |
| POST /admin/roles · /admin/roles/revoke · PUT /admin/sla-policies/{key} · POST /admin/serving/refresh · /admin/jobs/build/run · /admin/reset-demo | see types.ts comments |

## 6. Demo data facts (use them in fixtures; the UI should make them obvious)
- 30 tenders, 64 BOQ lines, 22 SKUs, 6 branches (IN10 Gurugram Central DC, IN20 Bhiwandi DC, IN30 Chennai, IN40
  Kolkata, IN50 Bengaluru, IN60 Hyderabad). Data as of 2026-12-09.
- TND-2026-0001 AIIMS New Delhi (Mako + knee, ₹4.80 Cr, strategic, P1): femoral #5 short 70 at IN10, 45 free at IN20.
- TND-2026-0002 TNMSC: L1 lost to Meril (+8.3 %); reservation order still soft-commits 200 Gamma3 nails at IN30.
- TND-2026-0003 PGIMER spine (strategic, P1 rec.): decision overdue → ESCALATED. Mojave cages contended with
  TND-2026-0014 Fortis (P3): priority allocation gives PGIMER the 20 units.
- TND-2026-0004 Army Hospital R&R: Safexpress shipment promised 28-Nov still IN_TRANSIT (delayed).
- TND-2026-0005 ESIC Faridabad: line 1 invoiced, line 2 shipped NOT invoiced, line 3 backordered.
- TND-2026-0006 Safdarjung: legacy tracker 100 % vs JDE 90 % (drift 10 pts); Trident shells on quality hold.
- TND-2026-0016 HITES rate contract: legacy sheet P3 vs engine P1 (strategic central govt).
- TND-2026-0025 AIIMS Rishikesh: Delhivery (no carrier integration) shipment; pending manual "delivered" update MU-0002.
- TND-2026-0007 Apollo: approved manual fulfilled_qty (dealer consignment) → MANUAL provenance.

## 7. Frontend ownership (parallel tracks — stay in your files)
| Path | Owner |
|---|---|
| `src/lib/*`, `src/components/*` (existing), `src/shell/*`, `src/context/*`, `src/hooks/*`, `src/test/*`, `src/routes.tsx`, `src/App.tsx`, `src/index.css`, `package.json`, `vite.config.ts` | lead — do NOT edit; write requests to `frontend/REQUESTS.md` |
| `src/pages/dashboard/`, `src/pages/tenders/` | FE-A |
| `src/pages/priority/`, `src/pages/approvals/`, `src/pages/notifications/`, `src/pages/fulfilment/` | FE-B |
| `src/pages/how-it-works/`, `src/pages/inventory/`, `src/pages/data-model/`, `src/pages/admin/`, `src/modules/datamodel/` | FE-C |
Tracks may ADD new files under their own page folders (page-local components, fixtures, tests).

Shared building blocks (import, don't copy): `PageHeader` (title + why + SourcePill), `Card`, `KpiTile`, `DataTable`
(`Column<T>`, formats incl. `inr`, `qty`, `pctRaw`), `StatusChip`, `Tooltip`, `EmptyState`, `ErrorState`, `Skeleton*`,
`ui` (`Button`, `Segmented`, `FilterChip`), `domain` (PriorityBadge, StageBadge, ReviewBadge, GovtBadge, StrategicStar,
L1Badge, SlaBadge, CoverBadge, PositionBadge, ShipmentBadge, TraceBadge, Inr, ManualTag, Alert, label maps),
`Dialog` / `ReasonDialog` / `WriteError` / `FIELD` / `LABEL`, `ManualUpdateDialog`, `HistoryList`, `FactorBreakdown`,
`FlowDiagram`, `chartTheme` (AXIS, GRID, TOOLTIP, SERIES), `useApi(path, deps)` → `{data, source, as_of,
degraded_reason, loading, error, reload}`, `apiPost/apiPut/ApiError`, `useAppState()` → `{me, reference, can, sees,
identityKey, theme}`. Formatting only via `lib/format.ts` (`inr`, `qty`, `pctRaw`, `date`, `dateTime`, `ago`, `humanize`).

## 8. Page rules
- Every page: `PageHeader` with `meta={mainRead}` (source pill), loading skeleton, `ErrorState` with retry on read
  failure, empty states. Add `identityKey` to `useApi` deps for role-dependent reads.
- After a write: show the result, `reload()` the affected reads; show `WriteError` for 400/403/409/503.
- Charts: recharts with `chartTheme`; accessible labels; no chart library besides recharts.
- `useEffect(() => { ... })` with a block body (never `useEffect(() => el.scrollIntoView())`).
- No `TODO`, `FIXME`, the word "mock", stubs or placeholder data in app code. Tests use `stubFetch` + `env()` +
  `renderWithApp` from `src/test/render.tsx`.

## 9. Acceptance per track (run, paste the evidence)
`cd frontend && npx tsc -p tsconfig.json --noEmit` (0 errors) · `npx vitest run src/pages/<yours>` (all green, ≥ 2
tests per page: renders real fixture data + one interaction/role gate/error path) · `grep -rnE "TODO|FIXME|mock"
src/pages/<yours> --exclude=*.test.*` empty.
