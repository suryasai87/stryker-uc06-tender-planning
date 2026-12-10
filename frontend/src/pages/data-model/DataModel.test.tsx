import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import fixture from "../../modules/datamodel/__fixtures__/data-model.json";
import { env, renderWithApp, stubFetch } from "../../test/render";
import DataModel from "./DataModel";

const SLOW = { timeout: 8000 };
/** The React Flow canvas mounts per level; under a parallel run a multi-level walk needs more than the 5 s default. */
const CANVAS_TEST_MS = 20_000;

describe("Data Model page", { timeout: CANVAS_TEST_MS }, () => {
  it("mounts the ER explorer and the per-domain table list from GET /api/data-model", async () => {
    const { calls } = stubFetch({ "/api/data-model": env(fixture) });
    renderWithApp(<DataModel />);
    await waitFor(() => expect(screen.getByTestId("erd-canvas")).toHaveAttribute("data-level", "architecture"), SLOW);
    expect(calls).toContain("GET /api/data-model");
    expect(screen.getByTestId("source-pill")).toHaveAttribute("data-source", "lakebase");
    expect(screen.getByTestId("er-counts")).toHaveTextContent("40 tables · 8 domains · 49 relationships");
    for (const l of ["Architecture", "Domains", "Entities", "Columns"]) expect(screen.getByRole("radio", { name: l })).toBeInTheDocument();
    expect(screen.getByTestId("erd-export-svg")).toBeInTheDocument();

    const list = screen.getByTestId("table-list");
    const inventory = within(list).getByTestId("domain-inventory-allocation");
    expect(inventory).toHaveTextContent("Inventory & allocation");
    const lots = within(inventory).getAllByTestId("table-row").find((r) => r.textContent?.includes("bronze_jde_f41021_item_location"))!;
    expect(lots).toHaveTextContent("Bronze");
    expect(within(lots).getByTestId("column-count")).toHaveTextContent("20 cols");
    expect(lots).toHaveTextContent("JDE E1 F41021 Item Location extract");
    // the serving copy sits in the same domain as its gold original
    expect(inventory).toHaveTextContent("srv_gold_sku_branch_inventory");
    expect(inventory).toHaveTextContent("Lakebase serving");
    expect(within(list).getByTestId("domain-roles-audit")).toHaveTextContent("Lakebase workflow");
  });

  it("filters the list and opens the table drawer from a row", async () => {
    stubFetch({ "/api/data-model": env(fixture) });
    renderWithApp(<DataModel />);
    const list = await screen.findByTestId("table-list", {}, SLOW);
    fireEvent.change(within(list).getByRole("searchbox", { name: "Filter tables and columns" }), { target: { value: "escalate_after_hours" } });
    const rows = within(list).getAllByTestId("table-row");
    expect(rows).toHaveLength(1);
    expect(rows[0]).toHaveTextContent("sla_policy");
    fireEvent.click(rows[0]);
    const drawer = await screen.findByTestId("erd-table-drawer");
    expect(within(drawer).getByRole("table", { name: "Columns of sla_policy" })).toHaveTextContent("escalate_after_hours");
    fireEvent.change(within(list).getByRole("searchbox", { name: "Filter tables and columns" }), { target: { value: "zzz-nothing" } });
    expect(within(list).getByTestId("empty-state")).toHaveTextContent("No table matches");
  });

  it("a synthetic envelope shows the amber source pill", async () => {
    stubFetch({ "/api/data-model": env(fixture, "synthetic", "Lakebase unreachable") });
    renderWithApp(<DataModel />);
    await screen.findByTestId("table-list", {}, SLOW);
    expect(screen.getByTestId("source-pill")).toHaveAttribute("data-source", "synthetic");
  });

  it("a minimal payload (no domains, relationships, architecture) still draws and says what was derived", async () => {
    stubFetch({ "/api/data-model": { tables: [
      { name: "manual_update", layer: "lakebase_app", columns: [{ name: "request_id", type: "TEXT" }, { name: "note_id", type: "BIGINT" }] },
      { name: "tender_note", layer: "lakebase_app", columns: [{ name: "note_id", type: "BIGINT" }] },
    ] } });
    renderWithApp(<DataModel />);
    await waitFor(() => expect(screen.getByTestId("erd-canvas")).toBeInTheDocument(), SLOW);
    expect(screen.getByTestId("erd-derived")).toHaveTextContent("domains (one per layer)");
    expect(screen.queryByTestId("source-pill")).not.toBeInTheDocument();
    expect(screen.getByTestId("table-list")).toHaveTextContent("Lakebase workflow · stryker_uc06_tender_planning");
  });

  it("an empty payload shows an empty state and a network failure an error with retry — never a crash", async () => {
    stubFetch({ "/api/data-model": env({}) });
    const { unmount } = renderWithApp(<DataModel />);
    expect(await screen.findByText("No tables in the data model")).toBeInTheDocument();
    unmount();
    stubFetch({ "/api/data-model": { __reject: true } });
    renderWithApp(<DataModel />);
    expect(await screen.findByText("The data model could not load")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /retry/i })).toBeInTheDocument();
  });
});
