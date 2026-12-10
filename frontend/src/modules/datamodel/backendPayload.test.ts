import { describe, expect, it } from "vitest";
import payload from "./__fixtures__/backend-payload.json";
import { toErModel } from "./adapter";

// The REAL backend payload (app/backend/governance/data_model.py, exported by the lead) through the adapter:
// nothing may be derived or dropped — the backend declares domains, keys, relationships and architecture.
describe("adapter on the real backend /api/data-model payload", () => {
  const model = toErModel(payload.data);

  it("keeps every table, domain and declared relationship", () => {
    expect(model.tables.length).toBe(payload.data.tables.length);
    expect(model.domains.length).toBe(payload.data.domains.length);
    expect(model.relationships.length).toBeGreaterThanOrEqual(payload.data.relationships.length);
    const ids = new Set(model.tables.map((t) => t.id));
    for (const r of model.relationships) {
      expect(ids.has(r.from.table)).toBe(true);
      expect(ids.has(r.to.table)).toBe(true);
    }
  });

  it("places tables in the medallion and Lakebase lanes and keeps the sources outside", () => {
    const lanes = new Set(model.tables.map((t) => t.lane));
    expect(lanes.size).toBeGreaterThanOrEqual(4);
    expect(model.architecture.nodes.some((n) => n.zone === "outside")).toBe(true);
    expect(model.tables.every((t) => t.columns.length > 0 && t.comment.length > 0)).toBe(true);
  });

  it("needed nothing derived client-side", () => {
    expect(model.derived).toEqual({ domains: false, relationships: false, architecture: false, primaryKeys: false });
  });
});
