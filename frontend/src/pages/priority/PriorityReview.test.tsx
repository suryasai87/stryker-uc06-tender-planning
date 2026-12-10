import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { env, renderWithApp, stubFetch } from "../../test/render";
import { BUSINESS_HEAD, identityRoutes, PLANNING } from "./__fixtures__/identity";
import { PGIMER_CONFIRMED, PGIMER_OVERRIDDEN, QUEUE } from "./__fixtures__/queue";
import PriorityReview from "./PriorityReview";

const item = (tenderId: string) => screen.getAllByTestId("queue-item").find((el) => el.getAttribute("data-tender") === tenderId)!;
const bodyOf = (fn: ReturnType<typeof stubFetch>["fn"], urlPart: string) => {
  const call = fn.mock.calls.find(([u, init]) => String(u).includes(urlPart) && init?.method === "POST");
  return call ? JSON.parse(String(call[1]!.body)) : undefined;
};

describe("Priority review page", () => {
  it("shows the escalated PGIMER decision first and flags the HITES legacy P3 vs engine P1 mismatch", async () => {
    const { calls } = stubFetch({ ...identityRoutes(BUSINESS_HEAD), "/api/priority/queue": env(QUEUE) });
    renderWithApp(<PriorityReview />);
    await screen.findAllByTestId("queue-item");
    expect(calls).toContain("GET /api/priority/queue?status=pending");
    expect(screen.getByTestId("source-pill")).toHaveAttribute("data-source", "lakebase");

    const rows = screen.getAllByTestId("queue-item");
    expect(rows.map((r) => r.getAttribute("data-tender"))).toEqual(["TND-2026-0003", "TND-2026-0016", "TND-2026-0014"]);

    const pgimer = item("TND-2026-0003");
    expect(pgimer).toHaveTextContent("PGIMER Chandigarh");
    expect(within(pgimer).getByTestId("sla-badge")).toHaveAttribute("data-state", "ESCALATED");
    expect(within(pgimer).getByTestId("strategic-star")).toBeInTheDocument();
    expect(within(pgimer).getByTestId("tender-link")).toHaveAttribute("href", "/tenders/TND-2026-0003");
    expect(pgimer).toHaveTextContent("₹1.75 Cr");
    expect(within(pgimer).getByTestId("sla-age")).toHaveTextContent("escalated");

    const hites = item("TND-2026-0016");
    expect(within(hites).getByTestId("legacy-mismatch")).toHaveTextContent("Legacy P3 vs engine P1 · 2 levels");
    expect(within(item("TND-2026-0014")).queryByTestId("legacy-mismatch")).toBeNull();

    // SLA policy strip
    expect(screen.getAllByTestId("sla-policy")).toHaveLength(4);
    expect(screen.getByTestId("sla-policy-strip")).toHaveTextContent("remind 12 h");

    // counts on the segmented filter
    expect(screen.getByRole("radio", { name: /Escalated 1/ })).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: /Decided 2/ })).toBeInTheDocument();

    // factor breakdown expands
    fireEvent.click(within(pgimer).getByTestId("toggle-factors"));
    const breakdown = await within(pgimer).findByTestId("factor-breakdown");
    expect(within(breakdown).getAllByTestId("factor-row")).toHaveLength(6);
    expect(within(breakdown).getByTestId("factor-rules")).toHaveTextContent("R1 strategic government tender");
  });

  it("filters to escalated and decided, and decided items show who decided and why", async () => {
    const { calls } = stubFetch({ ...identityRoutes(BUSINESS_HEAD), "/api/priority/queue": env(QUEUE) });
    renderWithApp(<PriorityReview />);
    await screen.findAllByTestId("queue-item");
    fireEvent.click(screen.getByRole("radio", { name: /Escalated/ }));
    expect(screen.getAllByTestId("queue-item").map((r) => r.getAttribute("data-tender"))).toEqual(["TND-2026-0003"]);

    fireEvent.click(screen.getByRole("radio", { name: /Decided/ }));
    await waitFor(() => expect(calls).toContain("GET /api/priority/queue?status=decided"));
    await waitFor(() => expect(screen.getAllByTestId("queue-item").map((r) => r.getAttribute("data-tender"))).toEqual(["TND-2026-0007", "TND-2026-0001"]));
    const apollo = item("TND-2026-0007");
    expect(within(apollo).getByTestId("decision")).toHaveTextContent("Overridden as P2 High by rajesh.menon@stryker.com (Business Head)");
    expect(within(apollo).getByTestId("decision")).toHaveTextContent("Critical-care tower opens 15 Jan");
    expect(within(apollo).getByTestId("reprioritise-btn")).toBeInTheDocument();
    expect(within(apollo).queryByTestId("confirm-btn")).toBeNull();

    fireEvent.click(screen.getByRole("radio", { name: /Auto-closed/ }));
    await waitFor(() => expect(screen.getAllByTestId("queue-item").map((r) => r.getAttribute("data-tender"))).toEqual(["TND-2026-0002"]));
    expect(screen.getByTestId("auto-closed-note")).toHaveTextContent("R2 L1 lost");
  });

  it("a Business Head confirms with {cycle, comment} and sees the decision", async () => {
    const { fn } = stubFetch({
      ...identityRoutes(BUSINESS_HEAD), "/api/priority/queue": env(QUEUE), "/api/priority/TND-2026-0003/confirm": PGIMER_CONFIRMED,
    });
    renderWithApp(<PriorityReview />);
    fireEvent.click(await within(await screen.findByTestId("priority-queue")).findAllByTestId("confirm-btn").then((b) => b[0]));
    const dialog = await screen.findByTestId("confirm-dialog");
    expect(dialog).toHaveTextContent("Confirm P1 for TND-2026-0003");
    fireEvent.change(within(dialog).getByTestId("confirm-dialog-text"), { target: { value: "Agreed — spine reference centre, cages go to PGIMER first." } });
    fireEvent.click(within(dialog).getByTestId("confirm-dialog-submit"));

    const banner = await screen.findByTestId("decision-banner");
    expect(banner).toHaveTextContent("TND-2026-0003 · PGIMER Chandigarh confirmed as");
    expect(banner).toHaveTextContent("P1 Critical");
    expect(bodyOf(fn, "/api/priority/TND-2026-0003/confirm")).toEqual({ cycle: 2, comment: "Agreed — spine reference centre, cages go to PGIMER first." });
    // the queue is re-read after the write
    await waitFor(() => expect(fn.mock.calls.filter(([u]) => String(u).startsWith("/api/priority/queue")).length).toBeGreaterThanOrEqual(2));
    await waitFor(() => expect(screen.queryByTestId("confirm-dialog")).toBeNull());
  });

  it("an override needs a priority different from the recommendation and a reason of 10+ characters", async () => {
    const { fn } = stubFetch({
      ...identityRoutes(BUSINESS_HEAD), "/api/priority/queue": env(QUEUE), "/api/priority/TND-2026-0003/override": PGIMER_OVERRIDDEN,
    });
    renderWithApp(<PriorityReview />);
    await screen.findAllByTestId("queue-item");
    fireEvent.click(within(item("TND-2026-0003")).getByTestId("override-btn"));
    const dialog = await screen.findByTestId("override-dialog");
    const submit = within(dialog).getByTestId("override-dialog-submit");
    const select = within(dialog).getByTestId("override-priority") as HTMLSelectElement;
    expect(within(select).getByRole("option", { name: /P1 Critical/ })).toBeDisabled();
    expect(submit).toBeDisabled();

    fireEvent.change(within(dialog).getByTestId("override-reason"), { target: { value: "Hospital deferred surgeries to February; keep cages for AIIMS first." } });
    expect(submit).toBeDisabled(); // no priority chosen yet
    fireEvent.change(select, { target: { value: "P1" } });
    expect(within(dialog).getByTestId("override-hint")).toHaveTextContent("engine's recommendation");
    expect(submit).toBeDisabled();
    fireEvent.change(select, { target: { value: "P2" } });
    fireEvent.change(within(dialog).getByTestId("override-reason"), { target: { value: "too short" } });
    expect(submit).toBeDisabled();
    fireEvent.change(within(dialog).getByTestId("override-reason"), { target: { value: "Hospital deferred surgeries to February; keep cages for AIIMS first." } });
    expect(submit).toBeEnabled();
    fireEvent.click(submit);

    const banner = await screen.findByTestId("decision-banner");
    expect(banner).toHaveTextContent("overridden to");
    expect(banner).toHaveTextContent("P2 High");
    expect(bodyOf(fn, "/api/priority/TND-2026-0003/override")).toEqual({
      cycle: 2, priority: "P2", reason: "Hospital deferred surgeries to February; keep cages for AIIMS first.",
    });
  });

  it("a stale cycle (409) shows the server's reason in the dialog", async () => {
    stubFetch({
      ...identityRoutes(BUSINESS_HEAD), "/api/priority/queue": env(QUEUE),
      "/api/priority/TND-2026-0003/confirm": { __status: 409, __body: { detail: "TND-2026-0003 moved to review cycle 3 after a recompute — reload and decide on the new recommendation.", code: "stale_cycle" } },
    });
    renderWithApp(<PriorityReview />);
    await screen.findAllByTestId("queue-item");
    fireEvent.click(await within(item("TND-2026-0003")).findByTestId("confirm-btn"));
    const dialog = await screen.findByTestId("confirm-dialog");
    fireEvent.click(within(dialog).getByTestId("confirm-dialog-submit"));
    const err = await within(dialog).findByTestId("write-error");
    expect(err).toHaveTextContent("409");
    expect(err).toHaveTextContent("moved to review cycle 3");
    expect(screen.queryByTestId("decision-banner")).toBeNull();
  });

  it("Planning sees the queue read-only (no decide buttons) and can recompute", async () => {
    const { fn } = stubFetch({
      ...identityRoutes(PLANNING), "/api/priority/queue": env(QUEUE),
      "/api/priority/recompute": { evaluated: 30, changed: 1, unchanged: 29, new_cycles: ["TND-2026-0016"] },
    });
    renderWithApp(<PriorityReview />);
    expect(await screen.findByTestId("readonly-note")).toHaveTextContent("Only a Business Head confirms or overrides");
    expect(screen.getAllByTestId("queue-item")).toHaveLength(3);
    expect(screen.queryByTestId("confirm-btn")).toBeNull();
    expect(screen.queryByTestId("override-btn")).toBeNull();

    fireEvent.click(screen.getByTestId("recompute-btn"));
    const dialog = await screen.findByTestId("recompute-dialog");
    fireEvent.change(within(dialog).getByTestId("recompute-dialog-text"), { target: { value: "HITES bid opening moved to 15 Dec" } });
    fireEvent.click(within(dialog).getByTestId("recompute-dialog-submit"));
    const result = await screen.findByTestId("recompute-result");
    expect(result).toHaveTextContent("evaluated 30");
    expect(result).toHaveTextContent("changed 1");
    expect(within(result).getByRole("link", { name: "TND-2026-0016" })).toHaveAttribute("href", "/tenders/TND-2026-0016");
    expect(bodyOf(fn, "/api/priority/recompute")).toEqual({ reason: "HITES bid opening moved to 15 Dec" });
  });

  it("a failed read shows the error state with a retry", async () => {
    stubFetch({ ...identityRoutes(BUSINESS_HEAD), "/api/priority/queue": { __reject: true } });
    renderWithApp(<PriorityReview />);
    const err = await screen.findByTestId("error-state");
    expect(err).toHaveTextContent("The priority queue could not load");
    expect(within(err).getByRole("button", { name: /Retry/ })).toBeInTheDocument();
  });
});
