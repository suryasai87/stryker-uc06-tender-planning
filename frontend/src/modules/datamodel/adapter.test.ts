import { describe, expect, it } from "vitest";
import fixture from "./__fixtures__/data-model.json";
import { baseName, humanize, inferPrimaryKey, laneOf, parseEnd, toErModel } from "./adapter";

const S = "stryker_uc06_tender_planning";

/** The payload without the additive ER fields (what an older backend returns). */
function v1Payload(): unknown {
  const d = JSON.parse(JSON.stringify(fixture)) as Record<string, unknown>;
  delete d.domains;
  delete d.relationships;
  delete d.architecture;
  delete d.primary_keys;
  for (const t of d.tables as Record<string, unknown>[]) {
    delete t.primary_key;
    delete t.domain;
    for (const c of t.columns as Record<string, unknown>[]) { delete c.pk; delete c.fk; }
  }
  return d;
}

const MINIMAL = {
  tables: [
    { name: "gold_tender_header", layer: "gold", columns: [{ name: "tender_id", type: "STRING" }, { name: "buyer_name", type: "STRING" }] },
    { name: "bronze_jde_f4101_item_master", layer: "bronze", columns: [{ name: "IMITM", type: "BIGINT" }, { name: "IMLITM", type: "STRING" }] },
    { name: "manual_update", layer: "lakebase_app", columns: [{ name: "request_id", type: "TEXT" }, { name: "tender_id", type: "TEXT" }] },
  ],
};

const ID = {
  header: `${S}.gold_tender_header`,
  headerSrv: `${S}.srv_gold_tender_header`,
  trace: `${S}.gold_order_trace`,
  soLine: `${S}.silver_sales_order_line`,
  f4101: `${S}.bronze_jde_f4101_item_master`,
  review: `${S}.priority_review`,
  manual: `${S}.manual_update`,
};

describe("toErModel — full payload (UC medallion + Lakebase serving copies + workflow tables)", () => {
  const m = toErModel(fixture);

  it("reads every Unity Catalog and Lakebase table into its lane, with keys and plain names", () => {
    expect(m.tables).toHaveLength(40);
    expect(m.tables.filter((t) => t.store === "lakebase")).toHaveLength(16);
    expect(m.lanes.map((l) => l.id)).toEqual(["bronze", "silver", "gold", "lakebase_serving", "lakebase_app"]);
    expect(m.tables.find((t) => t.id === ID.header)).toMatchObject({
      name: "gold_tender_header", label: "Tender header", lane: "gold", store: "uc", domain: "tenders-boq",
      primaryKey: ["tender_id"], pkSource: "declared", fullName: `serverless_stable_bico5u_catalog.${S}.gold_tender_header`,
    });
    expect(m.tables.find((t) => t.id === ID.headerSrv)).toMatchObject({
      name: "srv_gold_tender_header", label: "Tender header (serving copy)", lane: "lakebase_serving", store: "lakebase", domain: "tenders-boq",
    });
    expect(m.tables.find((t) => t.id === `${S}.app_user_role`)!.primaryKey).toEqual(["email", "role"]);
    expect(m.tables.find((t) => t.id === `${S}.role_audit`)!.columns[0]).toMatchObject({ name: "audit_id", pk: true });
    expect(m.tables.find((t) => t.id === `${S}.srv_silver_inventory`)!.primaryKey).toEqual(["sku", "branch", "location", "lot"]);
  });

  it("keeps the two same-named schemas apart: UC lanes show the catalog, Lakebase lanes keep their own meaning", () => {
    expect(m.lanes.find((l) => l.id === "gold")!.storage).toBe(`serverless_stable_bico5u_catalog.${S}`);
    expect(m.lanes.find((l) => l.id === "lakebase_serving")).toMatchObject({ storage: `Lakebase · ${S}`, title: "Lakebase serving" });
    // one Postgres schema holds both Lakebase lanes, so its comment describes neither on its own
    expect(m.lanes.find((l) => l.id === "lakebase_app")!.meaning).toMatch(/^Priority reviews, manual updates/);
  });

  it("takes the declared domains, relationships and architecture as-is (nothing derived)", () => {
    expect(m.derived).toEqual({ domains: false, relationships: false, architecture: false, primaryKeys: false });
    expect(m.domains.map((d) => d.id)).toEqual(["tenders-boq", "l1-bids", "priority-decisions", "inventory-allocation", "fulfilment",
      "orders-invoices-shipments", "sla-notifications", "roles-audit"]);
    expect(m.domains[0]).toMatchObject({ name: "Tenders & BOQ" });
    expect(m.domains[0].summary).toMatch(/^Tender headers and bill-of-quantity lines/);
    const all = m.domains.flatMap((d) => d.tables);
    expect(all).toHaveLength(40);
    expect(new Set(all).size).toBe(40);
    expect(m.relationships).toHaveLength(49);
  });

  it("composite keys stay one relationship (column-level fk never splits them); enforced keys are flagged", () => {
    const fromTrace = m.relationships.filter((r) => r.from.table === ID.trace);
    expect(fromTrace).toHaveLength(2);
    expect(fromTrace.find((r) => r.label === "one per SO line")).toMatchObject({
      from: { columns: ["order_no", "order_type", "line_id"] }, to: { table: ID.soLine, columns: ["order_no", "order_type", "line_id"] },
    });
    expect(m.relationships.find((r) => r.label === "triggered by policy")).toMatchObject({ enforced: true, kind: "lakebase" });
    expect(m.relationships.find((r) => r.label === "review of tender")).toMatchObject({
      from: { table: ID.review }, to: { table: ID.headerSrv }, enforced: false,
    });
    expect(m.relationships.filter((r) => r.kind === "sync")).toHaveLength(6);
    expect(m.relationships.find((r) => r.from.table === ID.headerSrv)).toMatchObject({ to: { table: ID.header, columns: ["tender_id"] } });
  });

  it("places the architecture: Excel trackers + JDE outside, UC → serving → app on one row, workflow tables + adapters below", () => {
    const at = (id: string) => m.architecture.nodes.find((n) => n.id === id)!;
    expect(m.architecture.nodes.map((n) => n.id)).toEqual(["xl_base_tender", "xl_l1_bids", "xl_priority", "xl_workbook", "xl_tracker", "jde",
      "uc_bronze", "uc_silver", "uc_gold", "lb_serving", "app", "lb_app", "notify"]);
    expect(at("jde")).toMatchObject({ zone: "outside", kind: "external", col: 0, row: 5, label: "JD Edwards E1", sub: "ERP · stock · orders · AR" });
    expect(at("jde").targets).toEqual(["bronze_jde_f4101_item_master", "bronze_jde_f41021_item_location", "bronze_jde_f4211_sales_order_detail",
      "bronze_jde_f03b11_customer_ledger", "bronze_jde_f4215_shipment_header"].map((n) => `${S}.${n}`));
    expect(at("jde").facts.find((f) => f.label === "Write-back")!.value).toBe("None");
    expect(at("jde").facts.find((f) => f.label === "In the lakehouse")!.value).toBe("Referenced, never copied back");
    expect(at("xl_base_tender").targets).toEqual([`${S}.bronze_base_tender_header`, `${S}.bronze_base_tender_lines`]);
    expect(at("xl_tracker").targets).toEqual([`${S}.bronze_tender_fulfilment_tracker`]);
    expect(["uc_bronze", "uc_silver", "uc_gold", "lb_serving", "app"].map((id) => [at(id).col, at(id).row])).toEqual([[1, 0], [2, 0], [3, 0], [4, 0], [5, 0]]);
    expect([at("lb_app").col, at("lb_app").row]).toEqual([5, 1]);
    expect([at("notify").col, at("notify").row]).toEqual([6, 1]);
    expect(at("uc_bronze")).toMatchObject({ lane: "bronze", kind: "layer", tables: 11, products: ["unity-catalog", "delta-lake"] });
    expect(at("lb_serving")).toMatchObject({ lane: "lakebase_serving", kind: "store", tables: 6 });
    expect(at("lb_app")).toMatchObject({ lane: "lakebase_app", kind: "store", tables: 10 });
    expect(at("app")).toMatchObject({ kind: "service", lane: null, products: ["databricks-apps"] });
    expect(m.architecture.edges).toHaveLength(13);
    expect(m.architecture.edges.find((e) => e.to === "lb_app")!.kind).toBe("write");
    expect(m.architecture.edges.find((e) => e.to === "lb_serving")!.kind).toBe("publish");
  });

  it("a generic \"lakebase\" lane on the architecture nodes still drills into the right Lakebase lane", () => {
    const d = JSON.parse(JSON.stringify(fixture)) as { architecture: { nodes: { id: string; lane: string | null }[] } };
    for (const n of d.architecture.nodes) if (n.id === "lb_serving" || n.id === "lb_app") n.lane = "lakebase";
    const g = toErModel(d);
    expect(g.architecture.nodes.find((n) => n.id === "lb_serving")!.lane).toBe("lakebase_serving");
    expect(g.architecture.nodes.find((n) => n.id === "lb_app")!.lane).toBe("lakebase_app");
  });
});

describe("toErModel — degraded payloads never crash", () => {
  it("v1 payload (no domains / relationships / architecture / keys): derives them and says so", () => {
    const m = toErModel(v1Payload());
    expect(m.tables).toHaveLength(40);
    expect(m.derived).toEqual({ domains: true, relationships: true, architecture: true, primaryKeys: true });
    expect(m.domains.map((d) => d.id)).toEqual(["layer:bronze", "layer:silver", "layer:gold", "layer:lakebase_serving", "layer:lakebase_app"]);
    expect(m.domains.flatMap((d) => d.tables).sort()).toEqual(m.tables.map((t) => t.id).sort());
    expect(m.tables.find((t) => t.id === ID.manual)!.primaryKey).toEqual(["request_id"]);
    expect(m.relationships.some((r) => r.from.table === ID.manual && r.to.table === ID.headerSrv)).toBe(true);
    // a serving copy links to its original once, never back
    expect(m.relationships.filter((r) => [r.from.table, r.to.table].sort().join() === [ID.header, ID.headerSrv].sort().join()))
      .toEqual([expect.objectContaining({ from: { table: ID.headerSrv, columns: ["tender_id"] }, to: { table: ID.header, columns: ["tender_id"] } })]);
    expect(m.architecture.nodes.map((n) => n.id)).toEqual(["xl_base_tender", "xl_l1_bids", "xl_priority", "xl_workbook", "xl_tracker", "jde",
      "bronze", "silver", "gold", "lakebase_serving", "lakebase_app", "app"]);
    expect(m.architecture.edges.map((e) => `${e.from}>${e.to}`)).toEqual(["xl_base_tender>bronze", "xl_l1_bids>bronze", "xl_priority>bronze",
      "xl_workbook>bronze", "xl_tracker>bronze", "jde>bronze", "bronze>silver", "silver>gold", "gold>lakebase_serving", "lakebase_serving>app",
      "app>lakebase_app"]);
  });

  it("tables that name their own domain are grouped by it when the payload has no domain list", () => {
    const d = JSON.parse(JSON.stringify(fixture)) as Record<string, unknown>;
    delete d.domains;
    const m = toErModel(d);
    expect(m.derived.domains).toBe(false);
    // first appearance in table order (bronze first)
    expect(m.domains.map((x) => x.name)).toEqual(["Tenders & BOQ", "L1 bids", "Priority decisions", "Fulfilment", "Inventory & allocation",
      "Orders, invoices & shipments", "Roles & audit", "SLA & notifications"]);
    expect(m.domains.flatMap((x) => x.tables)).toHaveLength(40);
  });

  it("minimal payload (no schema field): default schemas, lanes, inferred keys, derived FKs and per-layer domains", () => {
    const m = toErModel(MINIMAL);
    expect(m.tables.map((t) => t.id)).toEqual([ID.header, ID.f4101, ID.manual]);
    expect(m.lanes.map((l) => l.id)).toEqual(["bronze", "gold", "lakebase_app"]);
    expect(m.tables.find((t) => t.id === ID.header)!.primaryKey).toEqual(["tender_id"]);
    expect(m.tables.find((t) => t.id === ID.f4101)!.primaryKey).toEqual([]);
    expect(m.relationships.map((r) => `${r.from.table}.${r.from.columns} → ${r.to.table}`)).toEqual([`${ID.manual}.tender_id → ${ID.header}`]);
    expect(m.domains.map((d) => d.name)).toEqual([`Gold · ${S}`, `Bronze · ${S}`, `Lakebase workflow · ${S}`]);
    // only the systems whose landing tables exist are drawn outside the boundary
    expect(m.architecture.nodes.filter((n) => n.zone === "outside").map((n) => n.id)).toEqual(["jde"]);
  });

  it("garbage, envelopes, column-level FKs and bad relationships", () => {
    for (const bad of [null, undefined, "x", 42, [], { schemas: 5 }, { tables: "nope" }, { lakebase: "nope" }]) {
      const m = toErModel(bad);
      expect(m.tables).toEqual([]);
      expect(m.domains).toEqual([]);
    }
    expect(toErModel({ data: MINIMAL, source: "synthetic" }).tables).toHaveLength(3);
    const withFk = toErModel({ tables: [MINIMAL.tables[0], { ...MINIMAL.tables[2], columns: [{ name: "request_id", type: "TEXT" },
      { name: "tender_id", type: "TEXT", fk: "gold_tender_header.tender_id" }] }] });
    expect(withFk.derived.relationships).toBe(false);
    expect(withFk.relationships).toEqual([expect.objectContaining({ from: { table: ID.manual, columns: ["tender_id"] }, to: { table: ID.header, columns: ["tender_id"] } })]);
    // relationships naming unknown tables or columns are dropped, not drawn
    const r = toErModel({ ...MINIMAL, relationships: [{ from: "manual_update.nope", to: "gold_tender_header.tender_id", label: "x" },
      ["manual_update.request_id", "missing.table.id", "y"]] });
    expect(r.relationships).toEqual([]);
    expect(r.derived.relationships).toBe(false);
  });
});

describe("adapter helpers", () => {
  it("parses ends, maps layers to lanes, infers keys and humanizes names", () => {
    expect(parseEnd(`${S}.role_audit.(email, role)`)).toEqual({ table: `${S}.role_audit`, columns: ["email", "role"] });
    expect(parseEnd("manual_update.request_id", new Set([ID.manual]))).toEqual({ table: ID.manual, columns: ["request_id"] });
    expect(laneOf("lakebase_serving")).toBe("lakebase_serving");
    expect(laneOf("Lakebase app")).toBe("lakebase_app");
    expect(laneOf("", S, "srv_gold_order_trace", "lakebase")).toBe("lakebase_serving");
    expect(laneOf("", S, "priority_review", "lakebase")).toBe("lakebase_app");
    expect(laneOf("", S, "silver_inventory")).toBe("silver");
    expect(inferPrimaryKey([{ name: "note_id" }, { name: "body" }])).toEqual(["note_id"]);
    expect(inferPrimaryKey([{ name: "IMITM" }, { name: "tender_id" }])).toEqual([]);
    expect(humanize("srv_gold_order_trace")).toBe("Order trace");
    expect(humanize("notification_outbox")).toBe("Notification outbox");
    expect(baseName("srv_silver_inventory")).toBe("silver_inventory");
  });
});
