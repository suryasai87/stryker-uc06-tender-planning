# Data-model explorer (Architecture → Domains → Entities → Columns)

A zoomable ER explorer for a Databricks app's data page: systems of record outside the Databricks boundary,
Unity Catalog medallion layers + Lakebase as swimlanes, business domains, entities and columns with logical FKs.
Mouse-wheel / pinch zoom, pan, Fit to screen, click to zoom in, breadcrumb / Zoom out, hover traces relationships,
table drawer, **Export SVG** (vector, logos embedded) and **Download PNG** (2×) of the current level.

Ported from the IQVIA Knowledge app ERD (`iqvia-knowledge-orchestration/frontend/src/pages/data-model/`): the
curve / crow's-foot / anchor geometry, the SVG exporter and the xyflow overlay technique come from there.

## Files

| File | Role | App-specific? |
|---|---|---|
| `types.ts` | The generic `ErModel` (tables, domains, relationships, lanes, architecture) | no |
| `adapter.ts` | `toErModel(payload)` — this app's `/api/data-model` → `ErModel`; derives what a payload lacks | **yes** |
| `config.ts` | Databricks products + this app's lanes (bronze · silver · gold · Lakebase serving · Lakebase app schema) | **yes** |
| `layout.ts` | Deterministic layouts for the 4 levels (one shared lanes × domain-columns grid) | no |
| `ErExplorer.tsx` | Toolbar (the app's `Button` / `Segmented`), breadcrumb, animated level changes, drawers, export | no |
| `ErCanvas.tsx` | `@xyflow/react` canvas (lazy chunk) | no |
| `exportSvg.ts` | `renderErSvg`, `svgToPngBlob`, `exportLevel` (loaded on first export) | no |
| `Drawers.tsx`, `Legend.tsx`, `paint.tsx`, `relations.ts`, `ui.tsx`, `logos/` | details, colours, drawer + canvas boundary, logos | no |

The module depends only on `react`, `framer-motion`, `lucide-react` and `@xyflow/react@12.12.1`, plus the usual
design-token utility classes (`bg-card`, `border-border`, `text-muted-foreground`, `bg-primary`, `bg-muted`, …).

## Drop it into another app

1. `npm install --save-exact @xyflow/react@12.12.1 --registry https://npm-proxy.dev.databricks.com/`
2. Copy this folder to `frontend/src/modules/datamodel/` (no `index.tsx`, so a module-page glob won't pick it up).
3. Replace `adapter.ts` with one for your payload (or shape your endpoint like this app's — see below). Keep
   `TABLE_LABELS` for nicer entity names; set lanes in `config.ts` if your layers differ.
4. Mount it:
   ```tsx
   import { ErExplorer, toErModel } from "../../modules/datamodel";
   const model = useMemo(() => toErModel(data), [data]);
   <ErExplorer model={model} sourceSlot={<SourcePill />} filePrefix="stryker-uc06-data-model" dark={theme === "dark"} />
   ```
5. vitest: jsdom lacks `DOMMatrixReadOnly` (xyflow reads the zoom from it) — add the shim from
   `frontend/src/test/setup.ts`.

## Payload this app's adapter reads (`GET /api/data-model`, Envelope `data`)

`{schemas[{name, store, full_name, comment}], tables[{id, name, schema, layer: bronze|silver|gold|lakebase_serving|lakebase_app, store: uc|lakebase, full_name, domain, comment, primary_key, columns[{name, type, comment, pk, fk}]}], domains[{name, description, tables[ids]}], relationships[{id, from, to, label, from_table, from_columns, to_table, to_columns, kind, enforced}], primary_keys{id: [cols]}, architecture{nodes[{id, label, kind: external|uc|lakebase|app, lane, sublabel}], edges[{from, to, label}]}}`

Table ids are `<schema>.<table>`. The Unity Catalog schema (`serverless_stable_bico5u_catalog.stryker_uc06_tender_planning`)
and the Lakebase Postgres schema share the name `stryker_uc06_tender_planning`, so schema metadata is keyed by store as
well as name. The Lakebase schema holds both the `srv_*` serving copies (5 gold tables + `silver_inventory`, refreshed
from the warehouse; label "(serving copy)") and the workflow tables. Composite keys are one relationship
(`schema.table.(a,b)` or `from_columns`/`to_columns`); a column-level `fk` only adds links the declared list does not
already cover. `enforced: true` marks real Postgres constraints. Architecture nodes without `col`/`row` are placed by the
adapter: outside systems stacked on the left, bronze → silver → gold → Lakebase serving → app on one row, the workflow
tables and any further services (notification adapters) below the app; a generic `"lakebase"` lane resolves to the
serving or workflow lane from the node id / label. The six systems of record (the five Excel trackers and JD Edwards E1)
get their landing tables, summary and "referenced, never copied back" facts from the adapter when the payload does not
carry them.

Missing `domains` → the tables' own `domain`, else one domain per layer; missing `relationships` → column-level `fk`,
else derived from `*_id` columns that match another table's single-column key (a serving copy links to the table it
mirrors); missing `architecture` → one node per lane plus the app and the systems whose landing tables exist; missing
keys → leading `*_id` column. The UI says what was derived.

Test helper: `__fixtures__/raster.ts` → `fakeRaster()` (a decoding `Image` and a recording 2D canvas for the PNG export).
