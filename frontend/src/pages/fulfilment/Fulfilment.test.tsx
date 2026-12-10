import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { env, renderWithApp, stubFetch } from "../../test/render";
import { identityRoutes, PLANNING, SALES, TENDER_OPS } from "../priority/__fixtures__/identity";
import { CREATED_POSITION_REQUEST, CREATED_SHIPMENT_REQUEST, VIEW } from "./__fixtures__/fulfilment";
import Fulfilment from "./Fulfilment";

const rowWith = (table: HTMLElement, text: string) => within(table).getAllByTestId("data-row").find((r) => r.textContent?.includes(text))!;
const approvalsPost = (fn: ReturnType<typeof stubFetch>["fn"]) => {
  const call = fn.mock.calls.find(([u, init]) => String(u) === "/api/approvals" && init?.method === "POST");
  return call ? JSON.parse(String(call[1]!.body)) : undefined;
};

describe("Fulfilment page", () => {
  it("renders the totals and the three tabs: positions, shipments and the order trace", async () => {
    const { calls } = stubFetch({ ...identityRoutes(SALES), "/api/fulfilment": env(VIEW) });
    renderWithApp(<Fulfilment />);
    const positions = await screen.findByTestId("positions-table");
    expect(calls).toContain("GET /api/fulfilment");
    expect(screen.getByTestId("source-pill")).toHaveAttribute("data-source", "lakebase");
    const kpis = within(screen.getByTestId("fulfilment-kpis")).getAllByTestId("kpi-value").map((e) => e.textContent);
    expect(kpis).toEqual(["560", "300", "260", "53.6%", "2", "1", "240", "2"]);

    // positions: AIIMS femoral #5 short 70 with 45 free at IN20, Apollo's manual quantity
    const femoral = rowWith(positions, "6541-4-605");
    expect(within(femoral).getByTestId("shortage-cell")).toHaveTextContent("short 70");
    expect(within(femoral).getByTestId("shortage-cell")).toHaveTextContent("45 free at IN20");
    expect(within(femoral).getByTestId("tender-link")).toHaveAttribute("href", "/tenders/TND-2026-0001");
    const apollo = rowWith(positions, "ProCuity ICU Bed");
    expect(within(apollo).getByTestId("manual-tag")).toBeInTheDocument();
    expect(within(apollo).getByTestId("fulfilled-cell")).toHaveTextContent("JDE 30");
    // Sales cannot request manual updates
    expect(screen.queryByTestId("request-update-btn")).toBeNull();

    fireEvent.click(screen.getByRole("radio", { name: /Shipments/ }));
    const shipments = await screen.findByTestId("shipments-table");
    const delhivery = rowWith(shipments, "Delhivery");
    expect(within(delhivery).getByTestId("no-integration")).toBeInTheDocument();
    expect(within(delhivery).getByTestId("pending-request")).toHaveTextContent("MU-0002 pending");
    expect(within(delhivery).getByTestId("pending-request")).toHaveAttribute("href", "/approvals");
    const safexpress = rowWith(shipments, "Safexpress");
    expect(within(safexpress).getByTestId("shipment-status")).toHaveTextContent("In transit · late");
    expect(within(safexpress).getByTestId("shipment-status")).toHaveTextContent("11 d late");
    expect(within(safexpress).queryByTestId("no-integration")).toBeNull();
    expect(within(rowWith(shipments, "Blue Dart")).getAllByTestId("manual-tag").length).toBeGreaterThan(0);

    fireEvent.click(screen.getByRole("radio", { name: /Order trace/ }));
    const trace = await screen.findByTestId("trace-table");
    const flags = within(trace).getAllByTestId("trace-flag").map((f) => f.getAttribute("data-flag"));
    expect(flags).toEqual(expect.arrayContaining(["DELAYED", "INVOICE_PENDING", "BACKORDER", "RESERVATION_ON_LOST_TENDER", "NO_CARRIER_INTEGRATION"]));
    const esic = rowWith(trace, "712436-SO-2000");
    expect(esic).toHaveTextContent("Shipped, not invoiced");
    expect(esic).toHaveTextContent("Not invoiced");
    expect(esic).toHaveTextContent("9 d");
    expect(rowWith(trace, "712428-S5-1000")).toHaveTextContent("Reservation on lost tender");
  });

  it("position filters narrow to shortages and manual values", async () => {
    stubFetch({ ...identityRoutes(SALES), "/api/fulfilment": env(VIEW) });
    renderWithApp(<Fulfilment />);
    const table = await screen.findByTestId("positions-table");
    expect(within(table).getAllByTestId("data-row")).toHaveLength(7);
    fireEvent.click(screen.getByRole("button", { name: /Only shortages/ }));
    expect(within(screen.getByTestId("positions-table")).getAllByTestId("data-row")).toHaveLength(4);
    fireEvent.click(screen.getByRole("button", { name: /Only shortages/ }));
    fireEvent.click(screen.getByRole("button", { name: /Only manual/ }));
    const manual = within(screen.getByTestId("positions-table")).getAllByTestId("data-row");
    expect(manual).toHaveLength(1);
    expect(manual[0]).toHaveTextContent("TND-2026-0007");
    fireEvent.click(screen.getByRole("button", { name: /Only open/ }));
    expect(screen.getByTestId("panel-positions")).toHaveTextContent("No tender lines match");
  });

  it("Planning requests a fulfilled-qty correction: POST /api/approvals with the position body, then a confirmation", async () => {
    const { fn, calls } = stubFetch({ ...identityRoutes(PLANNING), "/api/fulfilment": env(VIEW), "/api/approvals": CREATED_POSITION_REQUEST });
    renderWithApp(<Fulfilment />);
    const table = await screen.findByTestId("positions-table");
    const femoral = rowWith(table, "6541-4-605");
    fireEvent.click(await within(femoral).findByTestId("request-update-btn"));
    const dialog = await screen.findByTestId("manual-update-dialog");
    expect(dialog).toHaveTextContent("AIIMS New Delhi · line 2 · 6541-4-605");
    const fieldSelect = within(dialog).getByTestId("manual-update-field") as HTMLSelectElement;
    expect(Array.from(fieldSelect.options).map((o) => o.value)).toEqual(["fulfilled_qty", "planned_branch"]);
    expect(within(dialog).getByTestId("manual-update-current")).toHaveTextContent("60");
    fireEvent.change(within(dialog).getByTestId("manual-update-value"), { target: { value: "75" } });
    fireEvent.change(within(dialog).getByTestId("manual-update-reason"), { target: { value: "15 components issued from the AIIMS consignment cabinet on 6 Dec." } });
    fireEvent.change(within(dialog).getByTestId("manual-update-evidence"), { target: { value: "CU-AIIMS-1206" } });
    fireEvent.click(within(dialog).getByTestId("manual-update-submit"));

    const done = await screen.findByTestId("request-created");
    expect(done).toHaveTextContent("MU-0005 submitted for approval");
    expect(within(done).getByRole("link", { name: "Open approvals" })).toHaveAttribute("href", "/approvals");
    expect(approvalsPost(fn)).toEqual({
      entity_type: "POSITION", entity_key: "TND-2026-0001:2", field: "fulfilled_qty", new_value: "75",
      reason: "15 components issued from the AIIMS consignment cabinet on 6 Dec.", evidence_ref: "CU-AIIMS-1206",
    });
    await waitFor(() => expect(calls.filter((c) => c === "GET /api/fulfilment").length).toBeGreaterThanOrEqual(2));
    // Planning's fields are position fields only: no request buttons on shipments
    fireEvent.click(screen.getByRole("radio", { name: /Shipments/ }));
    expect(within(await screen.findByTestId("shipments-table")).queryByTestId("request-update-btn")).toBeNull();
  });

  it("Tender Operations requests a shipment status update keyed by the shipment number", async () => {
    const { fn } = stubFetch({ ...identityRoutes(TENDER_OPS), "/api/fulfilment": env(VIEW), "/api/approvals": CREATED_SHIPMENT_REQUEST });
    renderWithApp(<Fulfilment />);
    await screen.findByTestId("positions-table");
    expect(screen.queryByTestId("request-update-btn")).toBeNull();
    fireEvent.click(screen.getByRole("radio", { name: /Shipments/ }));
    const table = await screen.findByTestId("shipments-table");
    fireEvent.click(within(rowWith(table, "Safexpress")).getByTestId("request-update-btn"));
    const dialog = await screen.findByTestId("manual-update-dialog");
    expect(within(dialog).getByTestId("manual-update-current")).toHaveTextContent("IN_TRANSIT");
    fireEvent.change(within(dialog).getByTestId("manual-update-value"), { target: { value: "DELIVERED" } });
    fireEvent.change(within(dialog).getByTestId("manual-update-reason"), { target: { value: "Hospital stores confirmed receipt; Safexpress tracking not updated." } });
    fireEvent.click(within(dialog).getByTestId("manual-update-submit"));
    expect(await screen.findByTestId("request-created")).toHaveTextContent("MU-0006 submitted for approval");
    expect(approvalsPost(fn)).toEqual({
      entity_type: "SHIPMENT", entity_key: "5033103", field: "shipment_status", new_value: "DELIVERED",
      reason: "Hospital stores confirmed receipt; Safexpress tracking not updated.", evidence_ref: null,
    });

    // order lines take the invoice number from Tender Operations
    fireEvent.click(screen.getByRole("radio", { name: /Order trace/ }));
    const trace = await screen.findByTestId("trace-table");
    fireEvent.click(within(rowWith(trace, "712436-SO-2000")).getByTestId("request-update-btn"));
    const lineDialog = await screen.findByTestId("manual-update-dialog");
    expect(Array.from((within(lineDialog).getByTestId("manual-update-field") as HTMLSelectElement).options).map((o) => o.value)).toEqual(["invoice_no"]);
  });

  it("a duplicate request (409) stays in the dialog with the server's reason", async () => {
    stubFetch({
      ...identityRoutes(TENDER_OPS), "/api/fulfilment": env(VIEW),
      "/api/approvals": { __status: 409, __body: { detail: "MU-0002 is already pending for shipment 5033117 · delivered_date.", code: "duplicate_pending" } },
    });
    renderWithApp(<Fulfilment />);
    await screen.findByTestId("positions-table");
    fireEvent.click(screen.getByRole("radio", { name: /Shipments/ }));
    const table = await screen.findByTestId("shipments-table");
    fireEvent.click(within(rowWith(table, "Delhivery")).getByTestId("request-update-btn"));
    const dialog = await screen.findByTestId("manual-update-dialog");
    fireEvent.change(within(dialog).getByTestId("manual-update-field"), { target: { value: "delivered_date" } });
    fireEvent.change(within(dialog).getByTestId("manual-update-value"), { target: { value: "2026-12-02" } });
    fireEvent.change(within(dialog).getByTestId("manual-update-reason"), { target: { value: "Delhivery POD received by e-mail on 3 Dec." } });
    fireEvent.click(within(dialog).getByTestId("manual-update-submit"));
    const err = await within(dialog).findByTestId("write-error");
    expect(err).toHaveTextContent("409");
    expect(err).toHaveTextContent("already pending");
    expect(screen.queryByTestId("request-created")).toBeNull();
  });

  it("a failed read shows the error state with a retry", async () => {
    stubFetch({ ...identityRoutes(PLANNING), "/api/fulfilment": { __reject: true } });
    renderWithApp(<Fulfilment />);
    expect(await screen.findByTestId("error-state")).toHaveTextContent("Fulfilment could not load");
  });
});
