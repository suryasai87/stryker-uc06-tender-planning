import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import fixture from "./__fixtures__/data-model.json";
import { fakeRaster } from "./__fixtures__/raster";
import { toErModel } from "./adapter";
import { ErExplorer } from "./ErExplorer";

const model = toErModel(fixture);
const SLOW = { timeout: 8000 };
/** The React Flow canvas mounts per level; under a parallel run a multi-level walk needs more than the 5 s default. */
const CANVAS_TEST_MS = 20_000;
const PREFIX = "stryker-uc06-data-model";
const S = "stryker_uc06_tender_planning";

async function canvasAt(level: string) {
  await waitFor(() => expect(screen.getByTestId("erd-canvas")).toHaveAttribute("data-level", level), SLOW);
  return screen.getByTestId("erd-canvas");
}

/** A canvas node; waits because a level change cross-fades the old canvas out before the new nodes mount. */
const node = (id: string) => screen.findByTestId(id, {}, SLOW);

function setup() {
  render(<ErExplorer model={model} filePrefix={PREFIX} sourceSlot={<span data-testid="src">Lakebase</span>} />);
  return userEvent.setup();
}

describe("ErExplorer — zoom levels", { timeout: CANVAS_TEST_MS }, () => {
  it("switches between the four levels with the segmented control", async () => {
    const user = setup();
    let c = await canvasAt("architecture");
    expect(c).toHaveAttribute("data-arch", String(model.architecture.nodes.length));
    expect(await node("erd-arch-jde")).toHaveTextContent("JD Edwards E1");
    expect(await node("erd-arch-xl_base_tender")).toHaveTextContent("Base Tender Data");
    expect(await node("erd-arch-xl_tracker")).toHaveTextContent("Fulfilment Tracker");
    expect(await node("erd-arch-lb_app")).toHaveTextContent("Lakebase workflow");
    expect(await node("erd-arch-notify")).toHaveTextContent("Notifications");
    expect(screen.getByTestId("src")).toBeInTheDocument();
    expect(screen.getByTestId("erd-zoom-out")).toBeDisabled();

    await user.click(screen.getByRole("radio", { name: "Domains" }));
    c = await canvasAt("domain");
    expect(c).toHaveAttribute("data-domains", "8");
    expect(await node("erd-domain-inventory-allocation")).toHaveTextContent("Inventory & allocation");
    expect(await node("erd-domain-orders-invoices-shipments")).toHaveTextContent("Orders, invoices & shipments");
    for (const l of ["bronze", "silver", "gold", "lakebase_serving", "lakebase_app"]) expect(await node(`erd-lane-${l}`)).toBeInTheDocument();
    expect(screen.getAllByTestId("erd-logo-lakebase").length).toBeGreaterThan(0);
    expect(await node("erd-ext-jde")).toBeInTheDocument();
    expect(await node("erd-ext-xl_workbook")).toBeInTheDocument();

    await user.click(screen.getByRole("radio", { name: "Entities" }));
    c = await canvasAt("entity");
    expect(c).toHaveAttribute("data-tables", "40");
    const pos = (await node(`erd-table-${S}.gold_tender_sku_position`));
    expect(pos).toHaveTextContent("Tender × SKU positions");
    expect(pos).not.toHaveTextContent("priority_short_qty");
    expect(pos).not.toHaveTextContent("uncovered_qty");
    expect(await node(`erd-table-${S}.srv_gold_tender_sku_position`)).toHaveTextContent("Tender × SKU positions (serving copy)");

    await user.click(screen.getByRole("radio", { name: "Columns" }));
    c = await canvasAt("column");
    expect(within(await node(`erd-table-${S}.gold_tender_sku_position`)).getByText("uncovered_qty")).toBeInTheDocument();
    expect(screen.getByTestId("erd-edges")).toHaveAttribute("data-count", c.getAttribute("data-edges"));
    expect(screen.getByTestId("erd-legend")).toHaveTextContent("Logical foreign key");
  });

  it("clicking zooms in (layer → domains → entities → columns) and the breadcrumb / Zoom out go back up", async () => {
    setup();
    await canvasAt("architecture");
    fireEvent.click(await node("erd-arch-uc_gold"));
    await canvasAt("domain");
    expect(screen.getByTestId("erd")).toHaveAttribute("data-focus", "gold");
    expect(screen.getByTestId("erd-breadcrumb")).toHaveTextContent("ArchitectureDomainsGold layer");

    fireEvent.click(await node("erd-domain-inventory-allocation"));
    await canvasAt("entity");
    expect(screen.getByTestId("erd")).toHaveAttribute("data-focus", "inventory-allocation");
    expect(screen.getByTestId("erd-breadcrumb")).toHaveTextContent("Inventory & allocation");
    expect(screen.getByTestId("erd-focus-summary")).toHaveTextContent("SKU x branch cover against tender demand");

    fireEvent.click(await node(`erd-table-${S}.gold_sku_branch_inventory`));
    await canvasAt("column");
    expect(screen.getByTestId("erd")).toHaveAttribute("data-focus", `inventory-allocation › ${S}.gold_sku_branch_inventory`);
    expect(screen.getByTestId("erd-breadcrumb")).toHaveTextContent("SKU × branch inventory");

    // breadcrumb: back to the domain's entities
    fireEvent.click(within(screen.getByTestId("erd-breadcrumb")).getByRole("button", { name: "Inventory & allocation" }));
    await canvasAt("entity");
    expect(screen.getByTestId("erd")).toHaveAttribute("data-focus", "inventory-allocation");
    // Zoom out: entities → domains (the domain stays highlighted) → architecture
    fireEvent.click(screen.getByTestId("erd-zoom-out"));
    await canvasAt("domain");
    expect(screen.getByTestId("erd")).toHaveAttribute("data-focus", "inventory-allocation");
    fireEvent.click(within(screen.getByTestId("erd-breadcrumb")).getByRole("button", { name: "Domains" }));
    await waitFor(() => expect(screen.getByTestId("erd")).toHaveAttribute("data-focus", ""));
    fireEvent.click(screen.getByTestId("erd-zoom-out"));
    await canvasAt("architecture");
    fireEvent.click(screen.getByTestId("erd-fit"));
    expect(screen.getByTestId("erd-canvas")).toBeInTheDocument();
  });

  it("a table at the Columns level opens the drawer with columns, types, keys, comments and relationships", async () => {
    setup();
    await canvasAt("architecture");
    fireEvent.click(screen.getByRole("radio", { name: "Columns" }));
    await canvasAt("column");
    fireEvent.click(await node(`erd-table-${S}.priority_review`));
    const dialog = await screen.findByTestId("erd-table-drawer");
    const cols = within(dialog).getByRole("table", { name: "Columns of priority_review" });
    expect(cols).toHaveTextContent("decision_reason");
    expect(cols).toHaveTextContent("TIMESTAMPTZ");
    expect(cols).toHaveTextContent(`FK → ${S}.srv_gold_tender_header.tender_id`);
    expect(dialog).toHaveTextContent("tender_id (declared)");
    const rels = within(dialog).getByTestId("erd-drawer-relationships");
    expect(rels).toHaveTextContent("review of tender");
    expect(rels).toHaveTextContent("recommendation cycle of review");
    expect(within(rels).getByTestId("erd-enforced")).toBeInTheDocument();
    expect(dialog).toHaveTextContent("the ones marked enforced are Postgres constraints");
    // follow a relationship to the other table
    fireEvent.click(within(dialog).getAllByRole("button", { name: "srv_gold_tender_header.tender_id" })[0]);
    expect(await screen.findByRole("table", { name: "Columns of srv_gold_tender_header" })).toBeInTheDocument();
    fireEvent.keyDown(document, { key: "Escape" });
    await waitFor(() => expect(screen.queryByTestId("erd-table-drawer")).not.toBeInTheDocument());
  });

  it("an outside system opens its details (what the app reads, write-back, where it lands)", async () => {
    setup();
    await canvasAt("architecture");
    fireEvent.click(await node("erd-arch-jde"));
    const dialog = await screen.findByTestId("erd-arch-drawer");
    expect(dialog).toHaveTextContent("JD Edwards EnterpriseOne");
    expect(dialog).toHaveTextContent("outside the boundary");
    expect(dialog).toHaveTextContent("Write-back");
    expect(dialog).toHaveTextContent("Referenced, never copied back");
    expect(dialog).toHaveTextContent(`${S}.bronze_jde_f41021_item_location`);
    expect(await canvasAt("architecture")).toBeInTheDocument(); // details, not a zoom
  });
});

describe("ErExplorer — export", { timeout: CANVAS_TEST_MS }, () => {
  it("Export SVG and Download PNG save the current level", async () => {
    fakeRaster();
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("offline"); }));
    const saved: { name: string; blob: Blob }[] = [];
    let last: Blob | null = null;
    Object.assign(URL, { createObjectURL: vi.fn((b: Blob) => { last = b; return "blob:x"; }), revokeObjectURL: vi.fn() });
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) { saved.push({ name: this.download, blob: last! }); });
    const user = setup();
    await canvasAt("architecture");
    await user.click(screen.getByRole("radio", { name: "Entities" }));
    await canvasAt("entity");

    await user.click(screen.getByTestId("erd-export-svg"));
    await waitFor(() => expect(screen.getByTestId("erd-export-status")).toHaveTextContent(`Downloaded ${PREFIX}-entities.svg`), SLOW);
    const svg = await saved[0].blob.text();
    expect(saved[0].name).toBe(`${PREFIX}-entities.svg`);
    for (const t of ["gold_tender_sku_position", "priority_review", "notification_outbox", "bronze_jde_f41021_item_location", "srv_silver_inventory"]) expect(svg).toContain(t);

    await user.click(screen.getByTestId("erd-export-png"));
    await waitFor(() => expect(screen.getByTestId("erd-export-status")).toHaveTextContent(`Downloaded ${PREFIX}-entities.png`), SLOW);
    expect(saved[1].name).toBe(`${PREFIX}-entities.png`);
    expect(saved[1].blob.type).toBe("image/png");
  });

  it("a failing export says so and the explorer keeps working", async () => {
    vi.stubGlobal("Image", class { onerror: (() => void) | null = null; set src(_v: string) { setTimeout(() => this.onerror?.(), 0); } });
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("offline"); }));
    Object.assign(URL, { createObjectURL: vi.fn(() => "blob:x"), revokeObjectURL: vi.fn() });
    const user = setup();
    await canvasAt("architecture");
    await user.click(screen.getByTestId("erd-export-png"));
    await waitFor(() => expect(screen.getByTestId("erd-export-status")).toHaveTextContent("Export failed: The SVG could not be rasterised"), SLOW);
    expect(screen.getByTestId("erd-export-png")).not.toBeDisabled();
  });
});
