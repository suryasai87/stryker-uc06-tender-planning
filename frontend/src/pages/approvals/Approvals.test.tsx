import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { env, renderWithApp, stubFetch } from "../../test/render";
import { BUSINESS_HEAD, identityRoutes, PLANNING, TENDER_OPS } from "../priority/__fixtures__/identity";
import { MU_0002_APPROVED, MU_0002_REJECTED, MU_0004_WITHDRAWN, SOD_WHY_NOT, VIEW_BUSINESS_HEAD, VIEW_PLANNING } from "./__fixtures__/approvals";
import Approvals from "./Approvals";

const card = (id: string) => screen.getAllByTestId("approval-item").find((el) => el.getAttribute("data-request") === id)!;
const postBody = (fn: ReturnType<typeof stubFetch>["fn"], urlPart: string) => {
  const call = fn.mock.calls.find(([u, init]) => String(u).includes(urlPart) && init?.method === "POST");
  return call ? JSON.parse(String(call[1]!.body)) : undefined;
};

describe("Approvals page", () => {
  it("renders the pending requests with the value change, maker, evidence and the overdue highlight", async () => {
    const { calls } = stubFetch({ ...identityRoutes(BUSINESS_HEAD), "/api/approvals": env(VIEW_BUSINESS_HEAD) });
    renderWithApp(<Approvals />);
    await screen.findAllByTestId("approval-item");
    expect(calls).toContain("GET /api/approvals?status=PENDING");
    expect(screen.getByTestId("source-pill")).toHaveAttribute("data-source", "lakebase");
    // pending only on the Pending tab; the overdue Delhivery request sorts first
    expect(screen.getAllByTestId("approval-item").map((e) => e.getAttribute("data-request"))).toEqual(["MU-0002", "MU-0004"]);

    const mu2 = card("MU-0002");
    expect(mu2).toHaveAttribute("data-overdue", "true");
    expect(mu2).toHaveTextContent("Shipment #5033117 · Delivered date");
    expect(within(mu2).getByTestId("current-value")).toHaveTextContent("—");
    expect(within(mu2).getByTestId("new-value")).toHaveTextContent("2026-12-02");
    expect(within(mu2).getByTestId("maker")).toHaveTextContent("kavya.iyer@stryker.com (Tender Operations)");
    expect(within(mu2).getByTestId("evidence")).toHaveTextContent("POD DLV1209988731");
    expect(within(mu2).getByTestId("sla-badge")).toHaveAttribute("data-state", "REMINDED");
    expect(within(mu2).getByTestId("tender-link")).toHaveAttribute("href", "/tenders/TND-2026-0025");
    expect(card("MU-0004")).toHaveTextContent("Tender line 2 · Fulfilled quantity");
    expect(screen.getByTestId("overdue-count")).toHaveTextContent("1 overdue");
    expect(screen.getByRole("radio", { name: "Pending 2" })).toBeChecked();

    // explainer + the field list (who can request)
    const explainer = screen.getByTestId("approvals-explainer");
    expect(explainer).toHaveTextContent("segregation of duties");
    expect(explainer).toHaveTextContent("reminded after 24 h");
    expect(within(screen.getByTestId("fields-table")).getAllByTestId("data-row")).toHaveLength(5);
    expect(screen.getByTestId("fields-table")).toHaveTextContent("Tender Operations");
  });

  it("the checker approves with an optional comment and the queue reloads", async () => {
    const { fn } = stubFetch({ ...identityRoutes(BUSINESS_HEAD), "/api/approvals/MU-0002/approve": MU_0002_APPROVED, "/api/approvals": env(VIEW_BUSINESS_HEAD) });
    renderWithApp(<Approvals />);
    await screen.findAllByTestId("approval-item");
    fireEvent.click(within(card("MU-0002")).getByTestId("approve-btn"));
    const dialog = await screen.findByTestId("approve-dialog");
    expect(dialog).toHaveTextContent("MU-0002 · Shipment #5033117 · Delivered date");
    fireEvent.change(within(dialog).getByTestId("approve-dialog-text"), { target: { value: "POD checked against the AWB." } });
    fireEvent.click(within(dialog).getByTestId("approve-dialog-submit"));
    const res = await screen.findByTestId("approval-result");
    expect(res).toHaveTextContent("MU-0002 approved — Delivered date is now 2026-12-02 on TND-2026-0025");
    expect(postBody(fn, "/api/approvals/MU-0002/approve")).toEqual({ comment: "POD checked against the AWB." });
    await waitFor(() => expect(fn.mock.calls.filter(([u, i]) => String(u).startsWith("/api/approvals?") && !i?.method).length).toBeGreaterThanOrEqual(2));
  });

  it("reject requires a comment of at least 10 characters", async () => {
    const { fn } = stubFetch({ ...identityRoutes(BUSINESS_HEAD), "/api/approvals/MU-0002/reject": MU_0002_REJECTED, "/api/approvals": env(VIEW_BUSINESS_HEAD) });
    renderWithApp(<Approvals />);
    await screen.findAllByTestId("approval-item");
    fireEvent.click(within(card("MU-0002")).getByTestId("reject-btn"));
    const dialog = await screen.findByTestId("reject-dialog");
    const submit = within(dialog).getByTestId("reject-dialog-submit");
    expect(submit).toBeDisabled();
    fireEvent.change(within(dialog).getByTestId("reject-dialog-text"), { target: { value: "wrong" } });
    expect(submit).toBeDisabled();
    fireEvent.change(within(dialog).getByTestId("reject-dialog-text"), { target: { value: "POD is for a different AWB — ask Delhivery for the right one." } });
    expect(submit).toBeEnabled();
    fireEvent.click(submit);
    expect(await screen.findByTestId("approval-result")).toHaveTextContent("MU-0002 rejected — the system value stays");
    expect(postBody(fn, "/api/approvals/MU-0002/reject")).toEqual({ comment: "POD is for a different AWB — ask Delhivery for the right one." });
  });

  it("the maker cannot approve their own request: why_not is shown and they may withdraw", async () => {
    const { fn } = stubFetch({ ...identityRoutes(PLANNING), "/api/approvals/MU-0004/withdraw": MU_0004_WITHDRAWN, "/api/approvals": env(VIEW_PLANNING) });
    renderWithApp(<Approvals />);
    await screen.findAllByTestId("approval-item");
    const own = card("MU-0004");
    expect(within(own).queryByTestId("approve-btn")).toBeNull();
    expect(within(own).getByTestId("why-not")).toHaveTextContent(SOD_WHY_NOT);
    // Planning is still the checker of the Tender Ops request
    expect(within(card("MU-0002")).getByTestId("approve-btn")).toBeInTheDocument();

    fireEvent.click(within(own).getByTestId("withdraw-btn"));
    const dialog = await screen.findByTestId("withdraw-dialog");
    fireEvent.click(within(dialog).getByTestId("withdraw-dialog-submit"));
    expect(await screen.findByTestId("approval-result")).toHaveTextContent("MU-0004 withdrawn");
    expect(postBody(fn, "/api/approvals/MU-0004/withdraw")).toEqual({ comment: null });
  });

  it("status tabs and the Mine toggle re-query the server; a 403 on approve shows the write error", async () => {
    const { calls } = stubFetch({
      ...identityRoutes(TENDER_OPS), "/api/approvals": env({ ...VIEW_BUSINESS_HEAD, items: VIEW_BUSINESS_HEAD.items.map((i) => ({ ...i, can_approve: i.status === "PENDING" })) }),
      "/api/approvals/MU-0004/approve": { __status: 403, __body: { detail: "Tender Operations cannot approve manual updates.", code: "forbidden_role" } },
    });
    renderWithApp(<Approvals />);
    await screen.findAllByTestId("approval-item");
    expect(await screen.findByTestId("not-checker")).toBeInTheDocument();

    fireEvent.click(within(card("MU-0004")).getByTestId("approve-btn"));
    const dialog = await screen.findByTestId("approve-dialog");
    fireEvent.click(within(dialog).getByTestId("approve-dialog-submit"));
    const err = await within(dialog).findByTestId("write-error");
    expect(err).toHaveTextContent("403");
    expect(err).toHaveTextContent("cannot approve");
    fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));

    fireEvent.click(screen.getByRole("radio", { name: /Approved/ }));
    await waitFor(() => expect(calls).toContain("GET /api/approvals?status=APPROVED"));
    await waitFor(() => expect(screen.getAllByTestId("approval-item").map((e) => e.getAttribute("data-request"))).toEqual(["MU-0001"]));
    expect(within(card("MU-0001")).getByTestId("checker")).toHaveTextContent("Approved by rajesh.menon@stryker.com (Business Head)");

    fireEvent.click(screen.getByTestId("mine-toggle"));
    await waitFor(() => expect(calls).toContain("GET /api/approvals?status=APPROVED&mine=true"));
  });

  it("an empty pending queue says so", async () => {
    stubFetch({ ...identityRoutes(BUSINESS_HEAD), "/api/approvals": env({ ...VIEW_BUSINESS_HEAD, items: [], counts: { pending: 0, approved: 0, rejected: 0, withdrawn: 0, overdue: 0 } }) });
    renderWithApp(<Approvals />);
    expect(await screen.findByTestId("empty-state")).toHaveTextContent("Nothing waiting for a checker");
  });
});
