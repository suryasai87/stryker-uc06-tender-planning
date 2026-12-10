import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { ManualUpdate, PriorityReview } from "../../lib/types";
import { env, renderWithApp, stubFetch } from "../../test/render";
import { appRoutes, ME_ADMIN, ME_BH, ME_PLANNING, ME_TENDER_OPS, ME_VIEWER } from "./__fixtures__/app";
import { DETAIL_0001, DETAIL_0003, DETAIL_0004, DETAIL_0007 } from "./__fixtures__/detail";
import TenderDetail from "./TenderDetail";

const open = (id: string) => renderWithApp(<TenderDetail />, { route: `/tenders/${id}`, path: "/tenders/:tenderId" });

/** JSON body of the n-th POST to a path. */
function postBody(fn: { mock: { calls: unknown[][] } }, path: string): unknown {
  const call = fn.mock.calls.find(([url, init]) => String(url) === path && (init as RequestInit | undefined)?.method === "POST");
  return call ? JSON.parse(String((call[1] as RequestInit).body)) : undefined;
}
const gets = (calls: string[], path: string) => calls.filter((c) => c === `GET ${path}`).length;

const confirmed = (over: Partial<PriorityReview>): PriorityReview => ({
  ...DETAIL_0003.review!, status: "CONFIRMED", final_priority: "P1", effective_priority: "P1", decided_by: "anil.mehta@stryker.com", decided_role: "BUSINESS_HEAD",
  decided_at: "2026-12-09T08:00:00Z", sla: { ...DETAIL_0003.review!.sla, state: "DECIDED" }, version: 4, ...over,
});

describe("Tender detail", () => {
  it("renders the header and every tab from GET /api/tenders/{id}", async () => {
    const { calls } = stubFetch({ ...appRoutes(ME_ADMIN), "/api/tenders/TND-2026-0001": env(DETAIL_0001) });
    open("TND-2026-0001");
    const header = await screen.findByTestId("tender-header");
    expect(calls).toContain("GET /api/tenders/TND-2026-0001");
    expect(screen.getByTestId("source-pill")).toHaveAttribute("data-source", "lakebase");
    expect(header).toHaveTextContent("Mako robotic system and total knee implants (2-year rate contract)");
    expect(header).toHaveTextContent("AIIMS New Delhi");
    expect(header).toHaveTextContent("₹4.80 Cr");
    expect(header).toHaveTextContent("AIIMS/PROC/2026/4471");
    expect(header).toHaveTextContent("Rohit Malhotra");
    expect(header).toHaveTextContent("Kavita Rao");
    expect(screen.getByTestId("strategic-reason")).toHaveTextContent("National apex institute - Mako reference site for North India");
    expect(screen.queryByTestId("drift-warning")).not.toBeInTheDocument();

    // overview: explainable priority + open issues
    expect(within(screen.getByTestId("factor-breakdown")).getAllByTestId("factor-row")).toHaveLength(6);
    expect(screen.getByTestId("factor-score")).toHaveTextContent("100");
    expect(screen.getByTestId("factor-rules")).toHaveTextContent("R1 strategic government floor -> P1");
    expect(screen.getByTestId("decision-status")).toHaveTextContent("Confirmed by anil.mehta@stryker.com (Business Head)");
    expect(screen.getByTestId("open-issues")).toHaveTextContent("Line 2 6541-4-605 is 70 short at IN10 after allocation.");
    expect(screen.getByTestId("open-issues")).toHaveTextContent("Transfer 45 free units of 6541-4-605 from IN20.");

    fireEvent.click(screen.getByTestId("tab-lines"));
    const lines = within(screen.getByTestId("lines-table")).getAllByTestId("data-row");
    expect(lines).toHaveLength(4);
    expect(lines[1]).toHaveTextContent("Triathlon CR Femoral Component #5 Left");
    expect(lines[1]).toHaveTextContent("70");
    expect(within(lines[1]).getByTestId("transfer-suggestion")).toHaveTextContent("45 from IN20");
    expect(lines[1]).toHaveTextContent("28 Dec 2026");
    // admin is not a maker → no request buttons, and the page says who can
    expect(screen.queryByTestId("request-update-2")).not.toBeInTheDocument();
    expect(screen.getByTestId("request-locked")).toBeInTheDocument();

    fireEvent.click(screen.getByTestId("tab-bids"));
    const bids = screen.getAllByTestId("bid-row");
    expect(bids).toHaveLength(3);
    expect(bids[0]).toHaveAttribute("data-stryker", "true");
    expect(bids[0]).toHaveTextContent("Stryker India");
    expect(bids[1]).toHaveTextContent("Zimmer Biomet India");
    expect(bids[1]).toHaveTextContent("+6.4%");

    fireEvent.click(screen.getByTestId("tab-inventory"));
    const inv = within(screen.getByTestId("inventory-table")).getAllByTestId("data-row");
    expect(inv).toHaveLength(DETAIL_0001.inventory.length);
    const femoralIn20 = inv.find((r) => r.textContent?.includes("6541-4-605") && r.textContent.includes("IN20"))!;
    expect(femoralIn20).toHaveTextContent("Bhiwandi DC (Mumbai)");
    expect(femoralIn20).toHaveTextContent("EXCESS");

    fireEvent.click(screen.getByTestId("tab-trace"));
    const trace = within(screen.getByTestId("trace-table")).getAllByTestId("data-row");
    expect(trace).toHaveLength(7);
    expect(trace.find((r) => r.textContent?.includes("2.001"))!).toHaveTextContent("Backordered");

    fireEvent.click(screen.getByTestId("tab-history"));
    expect(screen.getAllByTestId("history-row")).toHaveLength(3);
    fireEvent.click(screen.getByTestId("tab-notes"));
    expect(screen.getByTestId("note-row")).toHaveTextContent("Femoral #5 call-off 2 pending");
    fireEvent.click(screen.getByTestId("tab-approvals"));
    expect(screen.getByText("No manual updates")).toBeInTheDocument();
  });

  it("a Business Head confirms a pending recommendation with the current cycle", async () => {
    const { fn, calls } = stubFetch({
      ...appRoutes(ME_BH), "/api/tenders/TND-2026-0003": env(DETAIL_0003),
      "/api/priority/TND-2026-0003/confirm": confirmed({}),
    });
    open("TND-2026-0003");
    expect(await screen.findByTestId("sla-badge", {}, { timeout: 2000 })).toBeInTheDocument();
    expect(screen.getByTestId("decision-status")).toHaveTextContent("Waiting for the Business Head");
    expect(screen.getByTestId("decision-status")).toHaveTextContent("Escalated");

    fireEvent.click(screen.getByTestId("confirm-priority"));
    const dialog = await screen.findByTestId("confirm-dialog");
    fireEvent.change(within(dialog).getByTestId("confirm-dialog-text"), { target: { value: "Apex referral institute — supply ahead of Fortis" } });
    fireEvent.click(within(dialog).getByTestId("confirm-dialog-submit"));

    await waitFor(() => expect(postBody(fn, "/api/priority/TND-2026-0003/confirm")).toEqual({ cycle: 1, comment: "Apex referral institute — supply ahead of Fortis" }));
    expect(await screen.findByTestId("write-result")).toHaveTextContent("Priority P1 confirmed (cycle 1).");
    await waitFor(() => expect(gets(calls, "/api/tenders/TND-2026-0003")).toBe(2));
    await waitFor(() => expect(screen.queryByTestId("confirm-dialog")).not.toBeInTheDocument());
  });

  it("override needs a priority and a reason of at least 10 characters", async () => {
    const { fn } = stubFetch({
      ...appRoutes(ME_BH), "/api/tenders/TND-2026-0003": env(DETAIL_0003),
      "/api/priority/TND-2026-0003/override": confirmed({ status: "OVERRIDDEN", final_priority: "P2", effective_priority: "P2" }),
    });
    open("TND-2026-0003");
    fireEvent.click(await screen.findByTestId("override-priority"));
    const dialog = await screen.findByTestId("override-dialog");
    const select = within(dialog).getByTestId("override-priority-select");
    expect(within(select).queryByRole("option", { name: "P1 Critical" })).not.toBeInTheDocument();
    fireEvent.change(select, { target: { value: "P2" } });
    const submit = within(dialog).getByTestId("override-dialog-submit");
    expect(submit).toBeDisabled();
    fireEvent.change(within(dialog).getByTestId("override-dialog-text"), { target: { value: "too short" } });
    expect(submit).toBeDisabled();
    fireEvent.change(within(dialog).getByTestId("override-dialog-text"), { target: { value: "Fortis surgery dates moved up; PGIMER can wait for the 22 Dec import" } });
    expect(submit).toBeEnabled();
    expect(submit).toHaveTextContent("Override to P2");
    fireEvent.click(submit);
    await waitFor(() => expect(postBody(fn, "/api/priority/TND-2026-0003/override")).toEqual({
      cycle: 1, priority: "P2", reason: "Fortis surgery dates moved up; PGIMER can wait for the 22 Dec import",
    }));
    expect(await screen.findByTestId("write-result")).toHaveTextContent("Priority overridden to P2 (cycle 1).");
  });

  it("a stale cycle (409) shows the server's error and reloads the tender", async () => {
    const { calls } = stubFetch({
      ...appRoutes(ME_BH), "/api/tenders/TND-2026-0003": env(DETAIL_0003),
      "/api/priority/TND-2026-0003/confirm": { __status: 409, __body: { detail: "The recommendation was recomputed (now cycle 2) — review it again.", code: "stale_cycle" } },
    });
    open("TND-2026-0003");
    fireEvent.click(await screen.findByTestId("confirm-priority"));
    const dialog = await screen.findByTestId("confirm-dialog");
    fireEvent.click(within(dialog).getByTestId("confirm-dialog-submit"));
    const err = await within(dialog).findByTestId("write-error");
    expect(err).toHaveTextContent("409 · The recommendation was recomputed (now cycle 2) — review it again.");
    await waitFor(() => expect(gets(calls, "/api/tenders/TND-2026-0003")).toBe(2));
    expect(screen.queryByTestId("write-result")).not.toBeInTheDocument();
  });

  it("identities without priority.decide see the reasoning but no decide buttons", async () => {
    stubFetch({ ...appRoutes(ME_PLANNING), "/api/tenders/TND-2026-0003": env(DETAIL_0003) });
    const { unmount } = open("TND-2026-0003");
    expect(await screen.findByTestId("factor-breakdown")).toBeInTheDocument();
    expect(screen.queryByTestId("confirm-priority")).not.toBeInTheDocument();
    expect(screen.queryByTestId("override-priority")).not.toBeInTheDocument();
    expect(screen.getByTestId("decide-locked")).toHaveTextContent("Only the Business Head confirms or overrides");
    unmount();

    stubFetch({ ...appRoutes(ME_ADMIN), "/api/tenders/TND-2026-0003": env(DETAIL_0003) });
    open("TND-2026-0003");
    expect(await screen.findByTestId("decide-locked")).toBeInTheDocument();
    expect(screen.queryByTestId("confirm-priority")).not.toBeInTheDocument();
  });

  it("an unknown tender id shows a friendly not-found state", async () => {
    stubFetch({ ...appRoutes(ME_ADMIN), "/api/tenders/TND-2026-9999": { __status: 404, __body: { detail: "Tender TND-2026-9999 not found", code: "not_found" } } });
    open("TND-2026-9999");
    const nf = await screen.findByTestId("tender-not-found");
    expect(nf).toHaveTextContent("No tender “TND-2026-9999”");
    expect(within(nf).getByRole("link", { name: "Search the tender list" })).toHaveAttribute("href", "/tenders?q=TND-2026-9999");
    expect(screen.queryByTestId("error-state")).not.toBeInTheDocument();
  });

  it("Planning requests a maker-checker update of a SKU line and the tender reloads", async () => {
    const created: ManualUpdate = {
      request_id: "MU-0003", entity_type: "POSITION", entity_key: "TND-2026-0001:2", tender_id: "TND-2026-0001", field: "fulfilled_qty", field_label: "Fulfilled quantity",
      current_value: "60", new_value: "75", reason: "15 units issued from the AIIMS loan set on 6 Dec", evidence_ref: null, status: "PENDING",
      requested_by: "suresh.iyer@stryker.com", requested_role: "PLANNING", requested_at: "2026-12-09T09:00:00Z", reviewed_by: null, reviewed_role: null, reviewed_at: null,
      review_comment: null, age_hours: 0, sla: { state: "ON_TRACK", policy_key: "MANUAL_UPDATE", reminder_due_at: "2026-12-10T09:00:00Z", escalate_due_at: "2026-12-12T09:00:00Z", age_hours: 0, overdue_hours: 0 },
      can_approve: false, can_withdraw: true, why_not: "You requested this update (segregation of duties)",
    };
    const { fn, calls } = stubFetch({ ...appRoutes(ME_PLANNING), "/api/tenders/TND-2026-0001": env(DETAIL_0001), "/api/approvals": created });
    renderWithApp(<TenderDetail />, { route: "/tenders/TND-2026-0001?tab=lines", path: "/tenders/:tenderId" });
    fireEvent.click(await screen.findByTestId("request-update-2"));
    const dialog = await screen.findByTestId("manual-update-dialog");
    expect(within(dialog).getByTestId("manual-update-current")).toHaveTextContent("60");
    fireEvent.change(within(dialog).getByTestId("manual-update-value"), { target: { value: "75" } });
    fireEvent.change(within(dialog).getByTestId("manual-update-reason"), { target: { value: "15 units issued from the AIIMS loan set on 6 Dec" } });
    fireEvent.click(within(dialog).getByTestId("manual-update-submit"));
    await waitFor(() => expect(postBody(fn, "/api/approvals")).toEqual({
      entity_type: "POSITION", entity_key: "TND-2026-0001:2", field: "fulfilled_qty", new_value: "75", reason: "15 units issued from the AIIMS loan set on 6 Dec", evidence_ref: null,
    }));
    expect(await screen.findByTestId("write-result")).toHaveTextContent("MU-0003 submitted for approval");
    await waitFor(() => expect(gets(calls, "/api/tenders/TND-2026-0001")).toBe(2));
  });

  it("Tender Ops requests a delivered date for a late shipment from the order trace", async () => {
    const { fn } = stubFetch({ ...appRoutes(ME_TENDER_OPS), "/api/tenders/TND-2026-0004": env(DETAIL_0004), "/api/approvals": { __status: 409, __body: { detail: "A pending request already exists for this field (MU-0005)", code: "duplicate" } } });
    renderWithApp(<TenderDetail />, { route: "/tenders/TND-2026-0004?tab=trace", path: "/tenders/:tenderId" });
    const trace = await screen.findByTestId("trace-table");
    const first = within(trace).getAllByTestId("data-row")[0];
    expect(within(first).getByTestId("trace-flags")).toHaveTextContent("11 d late");
    expect(first).toHaveTextContent("In transit · late");
    fireEvent.click(within(first).getByTestId("request-shipment-712430-SO-1000"));
    const dialog = await screen.findByTestId("manual-update-dialog");
    fireEvent.change(within(dialog).getByTestId("manual-update-field"), { target: { value: "delivered_date" } });
    fireEvent.change(within(dialog).getByTestId("manual-update-value"), { target: { value: "2026-12-08" } });
    fireEvent.change(within(dialog).getByTestId("manual-update-reason"), { target: { value: "POD signed by Army Hospital stores, scan received" } });
    fireEvent.click(within(dialog).getByTestId("manual-update-submit"));
    expect(await within(dialog).findByTestId("write-error")).toHaveTextContent("409 · A pending request already exists for this field (MU-0005)");
    expect(postBody(fn, "/api/approvals")).toMatchObject({ entity_type: "SHIPMENT", entity_key: "5033103", field: "delivered_date", new_value: "2026-12-08" });
  });

  it("an approved manual fulfilled qty shows the manual provenance tag and its approval", async () => {
    stubFetch({ ...appRoutes(ME_VIEWER), "/api/tenders/TND-2026-0007": env(DETAIL_0007) });
    renderWithApp(<TenderDetail />, { route: "/tenders/TND-2026-0007?tab=lines", path: "/tenders/:tenderId" });
    const lines = within(await screen.findByTestId("lines-table")).getAllByTestId("data-row");
    expect(within(lines[0]).getByTestId("manual-tag")).toBeInTheDocument();
    expect(lines[0]).toHaveTextContent("40");
    expect(within(lines[1]).queryByTestId("manual-tag")).not.toBeInTheDocument();
    fireEvent.click(screen.getByTestId("tab-approvals"));
    const row = screen.getByTestId("approval-row");
    expect(row).toHaveTextContent("MU-0001");
    expect(row).toHaveTextContent("APPROVED");
    expect(row).toHaveTextContent("Dealer consignment stock issued against the PO");
    fireEvent.click(screen.getByTestId("tab-overview"));
    expect(screen.getByText("No priority review yet")).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("tab-notes"));
    expect(screen.getByTestId("note-locked")).toBeInTheDocument();
  });

  it("adds a note and reloads", async () => {
    const { fn, calls } = stubFetch({
      ...appRoutes(ME_BH), "/api/tenders/TND-2026-0001": env(DETAIL_0001),
      "/api/tenders/TND-2026-0001/notes": { note_id: 32, tender_id: "TND-2026-0001", author: "anil.mehta@stryker.com", author_role: "BUSINESS_HEAD", body: "Approve the IN20 transfer today.", created_at: "2026-12-09T09:30:00Z" },
    });
    renderWithApp(<TenderDetail />, { route: "/tenders/TND-2026-0001?tab=notes", path: "/tenders/:tenderId" });
    const body = await screen.findByTestId("note-body");
    expect(screen.getByTestId("note-submit")).toBeDisabled();
    fireEvent.change(body, { target: { value: "Approve the IN20 transfer today." } });
    fireEvent.click(screen.getByTestId("note-submit"));
    await waitFor(() => expect(postBody(fn, "/api/tenders/TND-2026-0001/notes")).toEqual({ body: "Approve the IN20 transfer today." }));
    expect(await screen.findByTestId("write-result")).toHaveTextContent("Note added by anil.mehta@stryker.com.");
    await waitFor(() => expect(gets(calls, "/api/tenders/TND-2026-0001")).toBe(2));
  });
});
