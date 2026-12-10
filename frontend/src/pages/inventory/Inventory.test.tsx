import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { env, renderWithApp, stubFetch } from "../../test/render";
import { meFor, REFERENCE } from "../how-it-works/__fixtures__/app";
import { INVENTORY } from "./__fixtures__/inventory";
import Inventory from "./Inventory";

function setup(inventory: unknown = env(INVENTORY), route = "/inventory") {
  const stub = stubFetch({ "/api/me": meFor(["PLANNING"]), "/api/reference": REFERENCE, "/api/inventory": inventory });
  renderWithApp(<Inventory />, { route });
  return stub;
}

const cell = (key: string) => screen.getAllByTestId("matrix-cell").find((c) => c.getAttribute("data-cell") === key)!;

describe("Inventory Planning", () => {
  it("renders the totals, the SKU × branch matrix coloured by cover status and the suggested transfers", async () => {
    const { calls } = setup();
    const matrix = await screen.findByTestId("inventory-matrix");
    expect(calls).toContain("GET /api/inventory");
    expect(screen.getByTestId("source-pill")).toHaveAttribute("data-source", "lakebase");
    // the six branches from /api/reference are the columns
    await waitFor(() => expect(within(matrix).getAllByRole("columnheader")).toHaveLength(7));
    expect(within(matrix).getAllByTestId("matrix-row")).toHaveLength(4);
    const femoral = cell("6541-4-605|IN10");
    expect(femoral).toHaveAttribute("data-status", "SHORT");
    expect(femoral).toHaveTextContent("50need 160");
    expect(cell("6541-4-605|IN20")).toHaveAttribute("data-status", "EXCESS");
    expect(cell("502-11-52E|IN10")).toHaveTextContent("6need 20");
    expect(screen.getByTestId("allocation-note")).toHaveTextContent("P1 first");

    const totals = screen.getByTestId("inventory-totals");
    expect(within(totals).getAllByTestId("kpi-value").map((v) => v.textContent)).toEqual(["586", "322", "250", "3", "20", "50", "246"]);

    const transfers = within(screen.getByTestId("transfers-card")).getAllByTestId("transfer");
    expect(transfers).toHaveLength(2);
    expect(transfers[0]).toHaveTextContent("IN20IN1045 units");
    expect(transfers[0]).toHaveTextContent("Bhiwandi DC → Gurugram Central DC");
    expect(transfers[0]).toHaveTextContent("TND-2026-0001");
    expect(within(transfers[0]).getByRole("link", { name: "TND-2026-0001" })).toHaveAttribute("href", "/tenders/TND-2026-0001");
    expect(screen.getAllByTestId("data-row")).toHaveLength(8);
  });

  it("clicking a cell opens the panel with the JDE F41021 lots and the tender demand in allocation order", async () => {
    const user = userEvent.setup();
    setup();
    await screen.findByTestId("inventory-matrix");
    await user.click(cell("6541-4-605|IN10"));
    const panel = await screen.findByTestId("inventory-panel");
    expect(panel).toHaveTextContent("6541-4-605 at Gurugram Central DC");
    expect(within(panel).getByTestId("panel-facts")).toHaveTextContent("Uncovered tender160");
    const lots = within(panel).getByRole("table", { name: "JDE F41021 lots of 6541-4-605 at IN10" });
    expect(within(lots).getAllByTestId("lot-row").map((r) => r.textContent)).toEqual([
      expect.stringContaining("L24A101"), expect.stringContaining("L24A117"),
    ]);
    await user.click(within(panel).getByRole("radio", { name: "All branches" }));
    expect(within(within(panel).getByTestId("lot-table")).getAllByTestId("lot-row")).toHaveLength(5);

    const demand = within(within(panel).getByTestId("demand-table")).getAllByTestId("demand-row");
    expect(demand.map((r) => r.textContent)).toEqual([
      expect.stringContaining("TND-2026-0001"), expect.stringContaining("TND-2026-0023"), expect.stringContaining("TND-2026-0016"),
    ]);
    expect(within(demand[0]).getByTestId("priority-short")).toHaveTextContent("70");
    expect(demand[0]).toHaveTextContent("transfer 45 from IN20");
    expect(within(demand[1]).getByTestId("priority-short")).toHaveTextContent("40");
    expect(demand[2]).toHaveTextContent("pipeline");
    expect(within(demand[0]).getByRole("link", { name: "TND-2026-0001" })).toHaveAttribute("href", "/tenders/TND-2026-0001");
    // the SKU's own transfer suggestion is in the panel too
    expect(within(panel).getByTestId("transfer-list")).toHaveTextContent("45 units");

    fireEvent.keyDown(document, { key: "Escape" });
    await waitFor(() => expect(screen.queryByTestId("inventory-panel")).not.toBeInTheDocument());
  });

  it("a table row opens the same panel; a quality-hold lot is highlighted; Mojave goes to PGIMER (P1) before Fortis (P3)", async () => {
    const user = userEvent.setup();
    setup();
    await screen.findByTestId("inventory-table");
    const trident = screen.getAllByTestId("data-row").find((r) => r.textContent?.includes("502-11-52E"))!;
    await user.click(trident);
    let panel = await screen.findByTestId("inventory-panel");
    const hold = within(panel).getAllByTestId("lot-row").find((r) => r.getAttribute("data-status") === "HOLD")!;
    expect(hold).toHaveTextContent("L25H007");
    expect(hold).toHaveTextContent("Quality hold");
    expect(hold.className).toContain("bg-destructive");
    fireEvent.keyDown(document, { key: "Escape" });
    await waitFor(() => expect(screen.queryByTestId("inventory-panel")).not.toBeInTheDocument());

    await user.click(cell("48771010|IN10"));
    panel = await screen.findByTestId("inventory-panel");
    const rows = within(panel).getAllByTestId("demand-row");
    expect(rows[0]).toHaveTextContent("PGIMER Chandigarh");
    expect(rows[0]).toHaveTextContent("P1");
    expect(rows[1]).toHaveTextContent("Fortis Memorial Research Institute");
    expect(within(rows[1]).getByTestId("priority-short")).toHaveTextContent("10");
  });

  it("filters: branch and status go to the server, franchise and SKU search filter in the browser", async () => {
    const user = userEvent.setup();
    const { calls } = setup();
    await screen.findByTestId("inventory-matrix");
    await user.selectOptions(screen.getByRole("combobox", { name: "Branch" }), "IN20");
    await waitFor(() => expect(calls).toContain("GET /api/inventory?branch=IN20"));
    await waitFor(() => expect(screen.getAllByTestId("matrix-cell")).toHaveLength(2));
    expect(within(screen.getByTestId("inventory-matrix")).getAllByRole("columnheader")).toHaveLength(2);
    await user.click(screen.getByRole("button", { name: "Clear" }));

    await user.selectOptions(screen.getByRole("combobox", { name: "Franchise" }), "SPINE");
    await waitFor(() => expect(screen.getAllByTestId("matrix-row")).toHaveLength(1));
    expect(screen.getByTestId("inventory-totals")).toHaveTextContent("for the filtered rows");
    await user.selectOptions(screen.getByRole("combobox", { name: "Franchise" }), "");

    await user.type(screen.getByRole("searchbox", { name: "Search SKU" }), "trident");
    await waitFor(() => expect(screen.getAllByTestId("data-row")).toHaveLength(1));
    expect(screen.getByTestId("data-row")).toHaveTextContent("Trident II Acetabular Shell 52mm");

    await user.clear(screen.getByRole("searchbox", { name: "Search SKU" }));
    await user.type(screen.getByRole("searchbox", { name: "Search SKU" }), "zzz");
    expect(await screen.findAllByText("Nothing matches")).not.toHaveLength(0);
  });

  it("a deep link with sku + branch opens the panel", async () => {
    setup(env(INVENTORY), "/inventory?sku=6541-4-605&branch=IN10");
    expect(await screen.findByTestId("inventory-panel")).toHaveTextContent("6541-4-605 at Gurugram Central DC");
  });

  it("a failed read shows an error with retry; a 403 explains the role", async () => {
    setup({ __status: 500, __body: { detail: "backend down", code: "error" } });
    expect(await screen.findByText("Inventory could not load")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /retry/i })).toBeInTheDocument();
  });

  it("a 403 explains that the screen is not part of the role", async () => {
    setup({ __status: 403, __body: { detail: "Inventory planning needs Planning, Tender Operations or Business Head", code: "forbidden" } });
    expect(await screen.findByText("Inventory planning is not part of your role")).toBeInTheDocument();
  });
});
