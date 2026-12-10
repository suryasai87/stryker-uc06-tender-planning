// Tender Planning & Tracking adapter: GET /api/data-model (Envelope data, CONTRACT §5) → ErModel.
//
//   {schemas:[{name, store, full_name, comment}],
//    tables:[{id, name, schema, layer, store, full_name, domain, comment, primary_key, columns:[{name, type, comment, pk, fk}]}],
//    domains:[{name, description, tables:[ids]}],
//    relationships:[{id, from, to, label, from_table, from_columns, to_table, to_columns, kind, enforced}],
//    primary_keys:{id:[cols]}, architecture:{nodes:[{id, label, kind, lane, sublabel}], edges:[{from, to, label}]}}
//
// Layers: bronze · silver · gold (Unity Catalog) · lakebase_serving (the srv_* copies the app refreshes from the
// warehouse) · lakebase_app (the workflow tables). The Unity Catalog schema and the Postgres schema share one name, so
// schema metadata is keyed by store as well as name; serving copies carry an `srv_` prefix and link to their gold
// (or silver) original. Outside the boundary: the five Excel trackers and JD Edwards E1, referenced, never copied back.
// Tolerant by design: an older or partial payload still produces a model, with the missing parts derived
// client-side and flagged in `derived` so the UI can say so. Never throws.
import { LANE_ORDER, MEDALLION_LANES, fallbackLane } from "./config";
import type {
  ErArchEdge, ErArchNode, ErColumn, ErDomain, ErEnd, ErFact, ErLane, ErModel, ErRelationship, ErTable,
} from "./types";

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj => (v && typeof v === "object" && !Array.isArray(v) ? (v as Obj) : {});
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const str = (v: unknown, d = ""): string => (typeof v === "string" ? v : typeof v === "number" && Number.isFinite(v) ? String(v) : d);
const num = (v: unknown): number | null => {
  if (typeof v === "number" && Number.isFinite(v)) return v;
  if (typeof v === "string" && v.trim() && Number.isFinite(Number(v))) return Number(v);
  return null;
};

/** Plain-language names for the entity view (everything else is humanized). */
export const TABLE_LABELS: Record<string, string> = {
  bronze_base_tender_header: "Base tender header (Excel)",
  bronze_base_tender_lines: "BOQ lines (Excel)",
  bronze_l1_bids: "L1 bids (Excel)",
  bronze_finalized_tender_priority: "Finalized priority (Excel)",
  bronze_demand_fulfilment_workbook: "Demand fulfilment workbook",
  bronze_tender_fulfilment_tracker: "Fulfilment tracker (Excel)",
  bronze_jde_f4101_item_master: "JDE F4101 item master",
  bronze_jde_f41021_item_location: "JDE F41021 item location",
  bronze_jde_f4211_sales_order_detail: "JDE F4211 sales orders",
  bronze_jde_f03b11_customer_ledger: "JDE F03B11 invoices",
  bronze_jde_f4215_shipment_header: "JDE F4215 shipments",
  silver_tender: "Tenders",
  silver_tender_line: "Tender lines",
  silver_bid: "Bids",
  silver_item: "SKU master",
  silver_inventory: "Stock by lot",
  silver_sales_order_line: "Sales-order lines",
  silver_invoice: "Invoices",
  silver_shipment: "Shipments",
  gold_tender_header: "Tender header",
  gold_tender_sku_position: "Tender × SKU positions",
  gold_sku_branch_inventory: "SKU × branch inventory",
  gold_order_trace: "Order-to-delivery trace",
  gold_tender_bids: "Bid board",
  app_user_role: "Role grants",
  role_audit: "Role audit log",
  priority_review: "Priority reviews",
  priority_recommendation: "Priority recommendations",
  manual_update: "Manual updates (maker-checker)",
  change_history: "Change history",
  notification_outbox: "Notification outbox",
  sla_policy: "SLA policies",
  tender_note: "Tender notes",
  serving_refresh: "Serving refresh runs",
};

/** "srv_gold_tender_header" → "gold_tender_header" (the table a serving copy mirrors). */
export const baseName = (name: string) => name.replace(/^srv_/, "");

export function humanize(name: string): string {
  const s = baseName(name).replace(/^(bronze|silver|gold)_/, "").replace(/_/g, " ").trim();
  return s ? s.charAt(0).toUpperCase() + s.slice(1) : name;
}

/** Lane of a table from its layer, else its store / schema / name prefix (srv_* = serving copy). */
export function laneOf(layer: string, schema = "", name = "", store = ""): string {
  const l = layer.toLowerCase().replace(/[\s-]+/g, "_");
  if (LANE_ORDER.includes(l)) return l;
  const hint = `${l} ${schema.toLowerCase()}`;
  if (/serving|synced/.test(hint) || (name.startsWith("srv_") && (store === "lakebase" || /lakebase|postgres/.test(hint)))) return "lakebase_serving";
  if (/lakebase|postgres|app_schema|workflow/.test(hint) || store === "lakebase") return "lakebase_app";
  for (const id of ["bronze", "silver", "gold"]) if (hint.includes(id) || name.startsWith(`${id}_`)) return id;
  return l || "other";
}

/** Lane an architecture node drills into: a generic "lakebase" lane is the serving copies when the node says so. */
function archLane(raw: string, hint: string): string {
  if (!raw) return "";
  const l = laneOf(raw);
  if (l === "lakebase_app" && !/app|workflow/i.test(raw) && /serv|sync|srv_/i.test(hint)) return "lakebase_serving";
  return l;
}

const isLakebase = (lane: string) => lane.startsWith("lakebase");

const firstSentence = (s: string) => {
  const m = /^(.+?[.;])(\s|$)/.exec(s.trim());
  return (m ? m[1] : s).trim();
};

const slug = (s: string) => s.toLowerCase().replace(/&/g, " ").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");

/** `*_id` leading column → key (the same rule as the backend's PK inference). */
export function inferPrimaryKey(columns: { name: string }[]): string[] {
  const c = columns[0]?.name ?? "";
  return /^[a-z0-9_]*_id$/.test(c) ? [c] : [];
}

/** "schema.table.col" | "schema.table.(a,b)" | "table.col" → end (table resolved against the known ids). */
export function parseEnd(s: string, known?: Set<string>): ErEnd {
  const raw = String(s ?? "").trim();
  let table: string;
  let columns: string[];
  const m = /^(.+)\.\(([^)]*)\)$/.exec(raw);
  if (m) {
    table = m[1];
    columns = m[2].split(",").map((c) => c.trim()).filter(Boolean);
  } else {
    const i = raw.lastIndexOf(".");
    table = i > 0 ? raw.slice(0, i) : raw;
    columns = i > 0 ? [raw.slice(i + 1)] : [];
  }
  if (known && !known.has(table)) {
    const hit = [...known].filter((k) => k.endsWith(`.${table}`));
    if (hit.length === 1) table = hit[0];
  }
  return { table, columns };
}

// ── tables ──────────────────────────────────────────────────────────────────────────────────────────────────
interface RawTable { o: Obj; schema: string; layer: string; store: string }
interface SchemaInfo { comment: string; full: string; store: string }

/** One schema in Unity Catalog and one in Lakebase Postgres (CONTRACT §2), both stryker_uc06_tender_planning. */
const DEFAULT_SCHEMA: Record<string, string> = {
  bronze: "stryker_uc06_tender_planning", silver: "stryker_uc06_tender_planning", gold: "stryker_uc06_tender_planning",
  lakebase_serving: "stryker_uc06_tender_planning", lakebase_app: "stryker_uc06_tender_planning",
};

const storeOf = (v: unknown): string => (v === "uc" || v === "lakebase" ? v : "");
const schemaKey = (store: string, name: string) => `${store}|${name}`;

/** Schema metadata by store + name (the two stores share a schema name), falling back to the name alone. */
function schemaInfo(schemas: Map<string, SchemaInfo>, store: string, name: string): SchemaInfo | undefined {
  return schemas.get(schemaKey(store, name)) ?? schemas.get(schemaKey("", name));
}

function collectTables(p: Obj): { raw: RawTable[]; schemas: Map<string, SchemaInfo> } {
  const raw: RawTable[] = [];
  const schemas = new Map<string, SchemaInfo>();
  const putSchema = (name: string, info: SchemaInfo) => {
    if (info.store) schemas.set(schemaKey(info.store, name), info);
    if (!schemas.has(schemaKey("", name))) schemas.set(schemaKey("", name), info);
  };
  const s = p.schemas;
  if (Array.isArray(s)) {
    for (const x of s) {
      const so = obj(x);
      const name = typeof x === "string" ? x : str(so.name) || str(so.schema);
      if (!name) continue;
      const store = storeOf(so.store) || (/lakebase/.test(str(so.layer)) ? "lakebase" : "");
      putSchema(name, { comment: str(so.comment), full: str(so.full_name), store });
      for (const t of arr(so.tables)) raw.push({ o: obj(t), schema: name, layer: str(obj(t).layer) || str(so.layer), store: storeOf(obj(t).store) || store });
    }
  } else if (s && typeof s === "object") {
    for (const [k, v] of Object.entries(s as Obj)) putSchema(k, { comment: typeof v === "string" ? v : str(obj(v).comment), full: str(obj(v).full_name), store: storeOf(obj(v).store) });
  }
  const flat: [string | undefined, unknown][] = Array.isArray(p.tables) ? p.tables.map((t) => [undefined, t]) : Object.entries(obj(p.tables));
  for (const [key, t] of flat) {
    const o = obj(t);
    const ref = str(o.name) || str(o.table) || key || "";
    const parts = ref.split(".");
    const schema = str(o.schema) || (parts.length > 1 ? parts[parts.length - 2] : "");
    raw.push({ o: { ...o, name: parts[parts.length - 1] }, schema, layer: str(o.layer), store: storeOf(o.store) });
  }
  const lb = obj(p.lakebase);
  for (const t of arr(lb.tables)) raw.push({ o: obj(t), schema: str(lb.schema), layer: str(obj(t).layer) || "lakebase_app", store: "lakebase" });
  return { raw, schemas };
}

/** The id a raw table gets: the payload's own `id`, else `<schema>.<table>`. */
function rawId(r: RawTable): { id: string; name: string; lane: string; schema: string } | null {
  let name = str(r.o.name) || str(r.o.table);
  if (name.includes(".")) name = name.split(".").pop()!;
  if (!name) return null;
  const lane = laneOf(r.layer, r.schema, name, r.store);
  const schema = r.schema || DEFAULT_SCHEMA[lane] || lane;
  return { id: str(r.o.id) || `${schema}.${name}`, name, lane, schema };
}

function toTable(r: RawTable, pkMap: Obj, derivedPk: { v: boolean }): ErTable | null {
  const o = r.o;
  const ref = rawId(r);
  if (!ref) return null;
  const { id, name, lane, schema } = ref;
  const columns: ErColumn[] = arr(o.columns).map((c) => {
    const co = obj(c);
    return { name: str(co.name) || str(co.column), type: str(co.type) || str(co.data_type) || "?", comment: str(co.comment),
      pk: co.pk === true || co.primary_key === true, nullable: typeof co.nullable === "boolean" ? co.nullable : null };
  }).filter((c) => c.name);
  const has = (c: string) => columns.some((x) => x.name === c);
  const declared = [arr(o.primary_key), arr(pkMap[id]), arr(pkMap[name])].map((a) => a.map(String).filter(has)).find((a) => a.length) ?? [];
  let pk = declared;
  let pkSource: ErTable["pkSource"] = null;
  if (pk.length) pkSource = o.primary_key_source === "inferred" ? "inferred" : "declared";
  else if (columns.some((c) => c.pk)) { pk = columns.filter((c) => c.pk).map((c) => c.name); pkSource = "api"; }
  else { pk = inferPrimaryKey(columns); pkSource = pk.length ? "derived" : null; if (pk.length) derivedPk.v = true; }
  for (const c of columns) c.pk = pk.includes(c.name);
  const base = TABLE_LABELS[name] ?? TABLE_LABELS[baseName(name)] ?? humanize(name);
  return {
    id, name, label: lane === "lakebase_serving" ? `${base} (serving copy)` : base, schema, fullName: str(o.full_name) || id,
    lane, domain: str(o.domain), store: (storeOf(o.store) || (isLakebase(lane) ? "lakebase" : "uc")) as ErTable["store"], comment: str(o.comment),
    rowCount: num(o.row_count) ?? num(o.rows), primaryKey: pk, pkSource, producer: str(o.producer) || null, columns,
  };
}

/** "table", "schema.table" or "catalog.schema.table" → every table it may name (a bare gold name has two copies). */
function makeResolver(tables: ErTable[]) {
  const byId = new Map(tables.map((t) => [t.id, t]));
  const byName = new Map<string, ErTable[]>();
  for (const t of tables) byName.set(t.name, [...(byName.get(t.name) ?? []), t]);
  return (ref: string): ErTable[] => {
    const parts = ref.trim().split(".").filter(Boolean);
    for (let i = 0; i < parts.length - 1; i++) {
      const hit = byId.get(parts.slice(i).join("."));
      if (hit) return [hit];
    }
    return parts.length ? byName.get(parts[parts.length - 1]) ?? [] : [];
  };
}

/** Split "x.y.col" / "x.y.(a,b)" into the table reference and its columns (no resolution). */
function splitEnd(s: string): { ref: string; columns: string[] } {
  const e = parseEnd(s);
  return { ref: e.table, columns: e.columns };
}

/** Pick the pair of candidate tables for a relationship: same store first, then the Unity Catalog originals. */
function pickPair(fc: ErTable[], tc: ErTable[]): [ErTable, ErTable] | null {
  let best: [ErTable, ErTable] | null = null;
  let score = Infinity;
  for (const a of fc) for (const b of tc) {
    const s = (a.store === b.store ? 0 : 2) + (a.store === "uc" ? 0 : 1) + (b.store === "uc" ? 0 : 1);
    if (s < score) { score = s; best = [a, b]; }
  }
  return best;
}

// ── architecture ────────────────────────────────────────────────────────────────────────────────────────────
interface SystemDefaults { match: RegExp; summary: string; targets: string[]; facts: ErFact[] }
/** What each system of record outside the boundary feeds (CONTRACT §1 / model/lakehouse.yml). First match wins. */
const REFERENCED: ErFact = { label: "In the lakehouse", value: "Referenced, never copied back" };
const NO_WRITE_BACK: ErFact = { label: "Write-back", value: "None" };
const SYSTEMS: SystemDefaults[] = [
  { match: /base tender/i, summary: "Base Tender Data workbook: the tender header and BOQ sheets Tender Operations maintained in Excel",
    targets: ["bronze_base_tender_header", "bronze_base_tender_lines"],
    facts: [{ label: "App reads", value: "One row per tender and one per BOQ line (synthetic extract)" }, { label: "Replaced by", value: "Tenders page + priority engine" }, REFERENCED, NO_WRITE_BACK] },
  { match: /\bl1\b|bids?\b/i, summary: "L1 Bids workbook: bid-opening statements with bidders, ranks and quoted totals",
    targets: ["bronze_l1_bids"],
    facts: [{ label: "App reads", value: "Every bidder per tender with rank and quoted total" }, { label: "Replaced by", value: "Bid board on the tender page" }, REFERENCED, NO_WRITE_BACK] },
  { match: /priority/i, summary: "Finalized Tender Priority workbook: the legacy manual priority Business Heads agreed over email",
    targets: ["bronze_finalized_tender_priority"],
    facts: [{ label: "App reads", value: "Legacy priority per tender, kept for comparison with the engine" }, { label: "Replaced by", value: "Priority Review (confirm / override with reason)" }, REFERENCED, NO_WRITE_BACK] },
  { match: /workbook|demand team/i, summary: "Demand Team Fulfilment Workbook: the planners' plan per tender × SKU (source branch, quantity, import ETA)",
    targets: ["bronze_demand_fulfilment_workbook"],
    facts: [{ label: "App reads", value: "Planned branch, quantity, status and import ETA" }, { label: "Replaced by", value: "Inventory Planning (priority-aware allocation)" }, REFERENCED, NO_WRITE_BACK] },
  { match: /tracker|summari[sz]ed/i, summary: "Summarized Tender Fulfilment Tracker: Tender Ops' manual roll-up of supplied vs requested (drifts from JDE)",
    targets: ["bronze_tender_fulfilment_tracker"],
    facts: [{ label: "App reads", value: "Supplied % per tender, shown next to the JDE-based figure as drift" }, { label: "Replaced by", value: "Fulfilment & Shipments" }, REFERENCED, NO_WRITE_BACK] },
  { match: /jde|jd edwards|\be1\b|erp/i, summary: "JD Edwards EnterpriseOne: item master, stock by lot, sales orders, invoices, shipments",
    targets: ["bronze_jde_f4101_item_master", "bronze_jde_f41021_item_location", "bronze_jde_f4211_sales_order_detail",
      "bronze_jde_f03b11_customer_ledger", "bronze_jde_f4215_shipment_header"],
    facts: [{ label: "App reads", value: "F4101, F41021, F4211, F03B11 and F4215 extracts (synthetic)" },
      { label: "App writes", value: "Nothing: fields without an integration change through approved manual updates in the app" }, REFERENCED, NO_WRITE_BACK] },
];
/** Short labels so they fit the boxes; the drawer carries the full sheet names. */
const DEFAULT_SYSTEMS = [
  { id: "xl_base_tender", label: "Base Tender Data", sub: "Excel · header + BOQ" },
  { id: "xl_l1_bids", label: "L1 Bids", sub: "Excel · bid openings" },
  { id: "xl_priority", label: "Finalized Priority", sub: "Excel · legacy priority" },
  { id: "xl_workbook", label: "Fulfilment Workbook", sub: "Excel · demand team plan" },
  { id: "xl_tracker", label: "Fulfilment Tracker", sub: "Excel · supply roll-up" },
  { id: "jde", label: "JD Edwards E1", sub: "ERP · stock · orders · AR" },
];

const KIND_MAP: Record<string, ErArchNode["kind"]> = {
  external: "external", uc: "layer", layer: "layer", ml: "layer", lakebase: "store", store: "store", app: "service", service: "service", consumer: "consumer",
};
const KIND_PRODUCTS: Record<string, string[]> = {
  uc: ["unity-catalog", "delta-lake"], layer: ["unity-catalog", "delta-lake"], ml: ["unity-catalog", "mlflow"], lakebase: ["lakebase"],
  store: ["lakebase"], app: ["databricks-apps"], service: ["databricks-apps"],
};

const monoOf = (label: string) => label.replace(/[^A-Za-z ]/g, " ").split(/\s+/).filter(Boolean).map((w) => w[0]).join("").slice(0, 2).toUpperCase();
const edgeKind = (label: string, kind: string) => kind || (/write/i.test(label) ? "write" : /sync|publish/i.test(label) ? "publish" : "flow");

/** Grid positions for nodes the payload did not place: UC lanes then serving on row 0, the app after them, its schema
 *  (and any further services) below. */
function place(nodes: ErArchNode[], explicit: Set<string>) {
  const taken = new Set(nodes.filter((n) => explicit.has(n.id)).map((n) => `${n.col},${n.row}`));
  const free = (row: number, from = 1) => { let c = from; while (taken.has(`${c},${row}`)) c += 1; return c; };
  const put = (n: ErArchNode, col: number, row: number) => { n.col = col; n.row = row; taken.add(`${col},${row}`); };
  const todo = nodes.filter((n) => n.zone === "inside" && !explicit.has(n.id));
  const rank = (n: ErArchNode) => (n.lane ? LANE_ORDER.indexOf(n.lane) : -1);
  const flow = todo.filter((n) => rank(n) >= 0 && n.lane !== "lakebase_app").sort((a, b) => rank(a) - rank(b));
  for (const n of flow) put(n, free(0), 0);
  // the app ends the top row; its workflow schema sits under it and further services (e.g. the notification
  // adapters the outbox feeds) continue that second row
  const apps = todo.filter((n) => n.kind === "service" || n.kind === "consumer");
  if (apps[0]) put(apps[0], free(0), 0);
  const appCol = apps[0]?.col;
  for (const n of todo.filter((x) => x.lane === "lakebase_app")) put(n, appCol !== undefined ? free(1, appCol) : free(0), appCol !== undefined ? 1 : 0);
  for (const n of apps.slice(1)) put(n, appCol !== undefined ? free(1, appCol) : free(0), appCol !== undefined ? 1 : 0);
  for (const n of todo.filter((x) => !flow.includes(x) && !apps.includes(x) && x.lane !== "lakebase_app")) put(n, free(1), 1);
  let row = 0;
  for (const n of nodes.filter((x) => x.zone === "outside" && !explicit.has(x.id))) { n.col = 0; n.row = row++; }
}

function deriveArchitecture(tables: ErTable[], lanes: ErLane[], resolveUc: (n: string) => string | null): { nodes: ErArchNode[]; edges: ErArchEdge[] } {
  const nodes: ErArchNode[] = [];
  for (const s of DEFAULT_SYSTEMS) {
    const d = SYSTEMS.find((x) => x.match.test(s.label))!;
    const targets = d.targets.map(resolveUc).filter((t): t is string => !!t);
    if (!targets.length) continue;
    nodes.push({ id: s.id, label: s.label, sub: s.sub, kind: "external", zone: "outside", col: 0, row: nodes.length, lane: null, products: [],
      logo: null, mono: monoOf(s.label), summary: d.summary, facts: d.facts, items: [], tables: null, rows: null, targets });
  }
  for (const l of lanes) {
    const ts = tables.filter((t) => t.lane === l.id);
    nodes.push({ id: l.id, label: l.title, sub: l.tag, kind: isLakebase(l.id) ? "store" : "layer", zone: "inside", col: 0, row: 0, lane: l.id,
      products: l.products, logo: null, mono: l.title.slice(0, 2), summary: l.meaning, facts: [{ label: "Tables", value: String(ts.length) }], items: [],
      tables: ts.length, rows: ts.every((t) => t.rowCount !== null) ? ts.reduce((n, t) => n + (t.rowCount ?? 0), 0) : null, targets: [] });
  }
  nodes.push({ id: "app", label: "Tender Planning app", sub: "Databricks App · stryker-uc06-tender-planning", kind: "service", zone: "inside", col: 0, row: 0, lane: null,
    products: ["databricks-apps"], logo: null, mono: "TP", summary: "Reads governed data, writes only its own workflow tables", facts: [], items: [],
    tables: null, rows: null, targets: [] });
  place(nodes, new Set());
  const ids = new Set(nodes.map((n) => n.id));
  const edges: ErArchEdge[] = [];
  const add = (from: string, to: string, label: string, kind: string) => {
    if (ids.has(from) && ids.has(to)) edges.push({ id: `darch-${from}-${to}`, from, to, label, kind });
  };
  for (const n of nodes.filter((x) => x.zone === "outside")) add(n.id, lanes.find((l) => !isLakebase(l.id))?.id ?? "", "extract", "flow");
  const flow = lanes.filter((l) => l.id !== "lakebase_app").map((l) => l.id);
  flow.slice(1).forEach((id, i) => add(flow[i], id, id === "lakebase_serving" ? "srv_* refresh" : "feeds", id === "lakebase_serving" ? "publish" : "flow"));
  if (flow.length) add(flow[flow.length - 1], "app", "reads", "flow");
  add("app", "lakebase_app", "governed writes", "write");
  return { nodes, edges };
}

// ── model ───────────────────────────────────────────────────────────────────────────────────────────────────
/** Normalise the /api/data-model payload (envelope `data`, or the envelope itself) into the generic ErModel. */
export function toErModel(payload: unknown): ErModel {
  let p = obj(payload);
  if (!("schemas" in p) && !("tables" in p) && "data" in p) p = obj(p.data);
  const { raw, schemas } = collectTables(p);
  const pkMap = obj(p.primary_keys);
  const derivedPk = { v: false };
  const seen = new Set<string>();
  const tables: ErTable[] = [];
  for (const r of raw) {
    const t = toTable(r, pkMap, derivedPk);
    if (t && !seen.has(t.id)) { seen.add(t.id); tables.push(t); }
  }
  const byId = new Map(tables.map((t) => [t.id, t]));
  const resolve = makeResolver(tables);
  const resolveUc = (ref: string): string | null => {
    const c = resolve(ref);
    return (c.find((t) => t.store === "uc") ?? c[0])?.id ?? null;
  };

  // lanes (bronze → silver → gold → Lakebase serving → Lakebase app, then anything unknown)
  const laneIds = [...new Set(tables.map((t) => t.lane))].sort((a, b) => {
    const ia = LANE_ORDER.indexOf(a), ib = LANE_ORDER.indexOf(b);
    return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib) || a.localeCompare(b);
  });
  const lanes: ErLane[] = laneIds.map((id) => {
    const base = MEDALLION_LANES.find((l) => l.id === id) ?? fallbackLane(id);
    const first = tables.find((t) => t.lane === id);
    const schema = first?.schema ?? "";
    const store = first?.store ?? "";
    const info = schemaInfo(schemas, store, schema);
    const storage = isLakebase(id) ? `Lakebase · ${schema}` : info?.full || schema || base.storage;
    // one UC schema holds bronze, silver and gold (and one Postgres schema both Lakebase lanes), so a schema comment
    // describes a lane only when every table of that schema in that store sits in it
    const own = info?.comment && tables.every((t) => t.schema !== schema || t.store !== store || t.lane === id);
    return { ...base, meaning: own ? firstSentence(info!.comment) : base.meaning, storage };
  });

  // domains: declared by the payload ({name, description, tables}), else the tables' own `domain`, else one per layer
  let derivedDomains = false;
  let domains: ErDomain[] = [];
  const placed = new Set<string>();
  for (const d of arr(p.domains)) {
    const o = obj(d);
    const name = str(o.name) || str(o.id);
    const id = str(o.id) || slug(name);
    if (!id || domains.some((x) => x.id === id)) continue;
    const ts: string[] = [];
    for (const ref of arr(o.tables).map(String)) for (const t of resolve(ref)) if (!placed.has(t.id)) { placed.add(t.id); ts.push(t.id); }
    domains.push({ id, name, summary: str(o.description) || str(o.summary) || str(o.comment), tables: ts });
  }
  for (const t of tables) {
    if (placed.has(t.id)) continue;
    let d = t.domain ? domains.find((x) => x.id === t.domain || x.name === t.domain || x.id === slug(t.domain)) : undefined;
    if (!d && t.domain && slug(t.domain)) {
      // the table names its own business domain (the payload carried no domain list)
      d = { id: slug(t.domain), name: t.domain, summary: "", tables: [] };
      domains.push(d);
    }
    if (!d) {
      derivedDomains = true;
      const lane = lanes.find((l) => l.id === t.lane)!;
      const id = `layer:${t.lane}`;
      d = domains.find((x) => x.id === id);
      if (!d) {
        d = { id, name: `${lane.title} · ${t.schema}`, summary: lane.meaning, tables: [] };
        domains.push(d);
      }
    }
    d.tables.push(t.id);
    placed.add(t.id);
  }
  domains = domains.filter((d) => d.tables.length > 0);
  for (const d of domains) for (const t of d.tables) byId.get(t)!.domain = d.id;

  // relationships: declared (+ column-level fk), else derived by key names
  const cols = new Map(tables.map((t) => [t.id, new Set(t.columns.map((c) => c.name))]));
  const okEnd = (e: ErEnd) => byId.has(e.table) && e.columns.length > 0 && e.columns.every((c) => cols.get(e.table)!.has(c));
  const rels: ErRelationship[] = [];
  const relKeys = new Set<string>();
  const addRel = (from: { ref: string; columns: string[] }, to: { ref: string; columns: string[] }, label: string, kind: string, id?: string, enforced?: boolean) => {
    const pair = pickPair(resolve(from.ref), resolve(to.ref));
    if (!pair) return;
    const r: ErRelationship = { id: id || `rel-${rels.length + 1}`, from: { table: pair[0].id, columns: from.columns }, to: { table: pair[1].id, columns: to.columns }, label, kind,
      ...(typeof enforced === "boolean" ? { enforced } : {}) };
    const key = `${r.from.table}.${r.from.columns.join(",")}>${r.to.table}.${r.to.columns.join(",")}`;
    if (!okEnd(r.from) || !okEnd(r.to) || relKeys.has(key)) return;
    relKeys.add(key);
    rels.push(r);
  };
  for (const x of arr(p.relationships)) {
    if (Array.isArray(x)) {
      const [f, t, label] = x.map((v) => str(v));
      addRel(splitEnd(f), splitEnd(t), label, "");
      continue;
    }
    const o = obj(x);
    const from = str(o.from_table) ? { ref: str(o.from_table), columns: arr(o.from_columns).map(String) } : splitEnd(str(o.from));
    const to = str(o.to_table) ? { ref: str(o.to_table), columns: arr(o.to_columns).map(String) } : splitEnd(str(o.to));
    addRel(from, to, str(o.label), str(o.kind), str(o.id), typeof o.enforced === "boolean" ? o.enforced : undefined);
  }
  // column-level `fk` adds only links the declared list does not already cover (a composite key's columns each
  // carry an fk, which must not become extra single-column relationships)
  const covered = new Set(rels.flatMap((r) => r.from.columns.map((c) => `${r.from.table}.${c}`)));
  let columnFks = 0;
  for (const r of raw) {
    const ref = rawId(r);
    if (!ref) continue;
    for (const c of arr(r.o.columns)) {
      const co = obj(c);
      const fk = typeof co.fk === "string" ? co.fk : str(obj(co.fk).table) ? `${str(obj(co.fk).table)}.${str(obj(co.fk).column)}` : "";
      if (!fk) continue;
      columnFks += 1;
      if (covered.has(`${ref.id}.${str(co.name)}`)) continue;
      addRel({ ref: ref.id, columns: [str(co.name)] }, splitEnd(fk), str(co.name), "column");
    }
  }
  const derivedRels = !Array.isArray(p.relationships) && columnFks === 0;
  const relationships = derivedRels ? deriveRelationships(tables) : rels;

  // architecture: declared (positions derived when the payload omits them), else derived from the lanes
  const a = obj(p.architecture);
  const explicit = new Set<string>();
  let extRow = 0;
  let nodes: ErArchNode[] = arr(a.nodes).map((n): ErArchNode | null => {
    const o = obj(n);
    const id = str(o.id);
    if (!id) return null;
    const rawKind = str(o.kind);
    const kind = KIND_MAP[rawKind] ?? "service";
    const zone = str(o.zone) === "outside" || kind === "external" ? "outside" : "inside";
    const label = str(o.label) || id;
    const sys = zone === "outside" ? SYSTEMS.find((s) => s.match.test(label)) ?? SYSTEMS.find((s) => s.match.test(`${label} ${str(o.sublabel)}`)) : undefined;
    const lane = archLane(str(o.lane), `${id} ${label}`);
    const laneObj = lanes.find((l) => l.id === lane);
    const ts = laneObj ? tables.filter((t) => t.lane === lane) : [];
    const facts: ErFact[] = arr(o.facts).map((f) => ({ label: str(obj(f).label), value: str(obj(f).value) })).filter((f) => f.label && f.value);
    const col = num(o.col), row = num(o.row);
    if (col !== null && row !== null) explicit.add(id);
    const declaredTargets = arr(o.targets).map(String);
    return {
      id, label, sub: str(o.sublabel) || str(o.vendor) || str(o.sub), kind, zone,
      col: col ?? 0, row: row ?? (zone === "outside" ? extRow++ : 0), lane: laneObj ? lane : null,
      products: arr(o.products).length ? arr(o.products).map(String) : KIND_PRODUCTS[rawKind] ?? [], logo: str(o.logo) || null,
      mono: str(o.mono) || monoOf(label),
      summary: str(o.summary) || str(o.description) || sys?.summary || laneObj?.meaning || "",
      facts: facts.length ? facts : sys?.facts ?? (laneObj ? [{ label: "Tables", value: String(ts.length) }] : []),
      items: arr(o.items).map((v) => str(v)).filter(Boolean),
      tables: num(o.tables) ?? (laneObj ? ts.length : null),
      rows: num(o.rows) ?? (laneObj && ts.length && ts.every((t) => t.rowCount !== null) ? ts.reduce((s, t) => s + (t.rowCount ?? 0), 0) : null),
      targets: (declaredTargets.length ? declaredTargets : sys?.targets ?? []).map(resolveUc).filter((t): t is string => !!t),
    };
  }).filter((n): n is ErArchNode => !!n);
  const nodeIds = new Set(nodes.map((n) => n.id));
  const edgeIds = new Set<string>();
  let edges: ErArchEdge[] = arr(a.edges).map((e, i) => {
    const o = obj(e);
    const label = str(o.label);
    let id = str(o.id) || `arch-${str(o.from)}-${str(o.to)}`;
    if (edgeIds.has(id)) id = `${id}-${i}`;
    edgeIds.add(id);
    return { id, from: str(o.from), to: str(o.to), label, kind: edgeKind(label, str(o.kind)) };
  }).filter((e) => nodeIds.has(e.from) && nodeIds.has(e.to) && e.from !== e.to);
  const derivedArch = nodes.length === 0;
  if (derivedArch) ({ nodes, edges } = deriveArchitecture(tables, lanes, resolveUc));
  else place(nodes, explicit);

  return {
    title: str(a.title) || "Tender Planning & Tracking — data model",
    boundary: str(a.boundary) || "Databricks",
    boundaryNote: "Unity Catalog governs every analytical layer · the app writes only its own Lakebase workflow tables",
    tables, domains, relationships, lanes, architecture: { nodes, edges },
    derived: { domains: derivedDomains, relationships: derivedRels, architecture: derivedArch, primaryKeys: derivedPk.v },
    footnote: "Synthetic data (Stryker India GLO) · the Excel trackers and JDE E1 are referenced, never copied back · logical foreign keys are documented",
  };
}

/** FKs by key names (fallback only): a `*_id` column points at the single table that leads with that key; a serving
 *  copy's own key points at the Unity Catalog table it mirrors (srv_<name> → <name>), never back. */
function deriveRelationships(tables: ErTable[]): ErRelationship[] {
  const owners = new Map<string, ErTable[]>();
  for (const t of tables) if (t.primaryKey.length === 1) owners.set(t.primaryKey[0], [...(owners.get(t.primaryKey[0]) ?? []), t]);
  const out: ErRelationship[] = [];
  const push = (t: ErTable, owner: ErTable, col: string) =>
    out.push({ id: `drel-${out.length + 1}`, from: { table: t.id, columns: [col] }, to: { table: owner.id, columns: [col] }, label: col, kind: "derived" });
  for (const t of tables) {
    for (const c of t.columns) {
      if (!/_id$/.test(c.name)) continue;
      if (t.primaryKey.length === 1 && t.primaryKey[0] === c.name) {
        const original = t.lane === "lakebase_serving"
          ? tables.find((o) => o.store === "uc" && o.name === baseName(t.name) && o.primaryKey.length === 1 && o.primaryKey[0] === c.name)
          : undefined;
        if (original) push(t, original, c.name);
        continue;
      }
      const list = (owners.get(c.name) ?? []).filter((o) => o.id !== t.id);
      const owner = list.find((o) => o.store === t.store) ?? (list.length === 1 ? list[0] : undefined);
      if (owner) push(t, owner, c.name);
    }
  }
  return out;
}
