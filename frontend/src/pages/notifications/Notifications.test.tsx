import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { env, renderWithApp, stubFetch } from "../../test/render";
import { BUSINESS_HEAD, identityRoutes, TENDER_OPS } from "../priority/__fixtures__/identity";
import { SWEEP, VIEW } from "./__fixtures__/notifications";
import Notifications from "./Notifications";

describe("Notifications page", () => {
  it("shows simulated channels, counts, the last sweep, the SLA policies and the outbox newest first", async () => {
    const { calls } = stubFetch({ ...identityRoutes(TENDER_OPS), "/api/notifications": env(VIEW) });
    renderWithApp(<Notifications />);
    await screen.findAllByTestId("message-row");
    expect(calls).toContain("GET /api/notifications");
    expect(screen.getByTestId("source-pill")).toHaveAttribute("data-source", "lakebase");

    const email = screen.getByTestId("channel-email");
    expect(email).toHaveTextContent("Simulated");
    expect(within(email).getByTestId("channel-detail")).toHaveTextContent("SMTP_HOST not set");
    expect(screen.getByTestId("channel-teams")).toHaveTextContent("TEAMS_WEBHOOK_URL not set");

    const kpis = within(screen.getByTestId("notification-kpis")).getAllByTestId("kpi-value").map((e) => e.textContent);
    expect(kpis).toEqual(["5", "4", "1", "0", "1", "2"]);
    expect(screen.getByTestId("last-sweep")).toHaveTextContent("evaluated 9");

    const rows = screen.getAllByTestId("message-row");
    expect(rows.map((r) => r.getAttribute("data-kind"))).toEqual(["REMINDER", "ESCALATION", "ESCALATION", "APPROVAL_REQUESTED", "DECISION_RECORDED"]);
    const teams = rows.find((r) => r.getAttribute("data-channel") === "TEAMS")!;
    expect(teams).toHaveAttribute("data-status", "SIMULATED");
    expect(within(teams).getByTestId("message-recipients")).toHaveTextContent("role:BUSINESS_HEAD (no user assigned)");
    expect(within(teams).getByTestId("adapter-note")).toHaveTextContent("TEAMS_WEBHOOK_URL is not configured");
    expect(within(teams).getByTestId("tender-link")).toHaveAttribute("href", "/tenders/TND-2026-0003");

    // body expands on demand
    expect(within(teams).queryByTestId("message-body")).toBeNull();
    fireEvent.click(within(teams).getByTestId("toggle-body"));
    expect(await within(teams).findByTestId("message-body")).toHaveTextContent("Mojave cages are contended with Fortis (P3)");

    expect(within(screen.getByTestId("policy-table")).getAllByTestId("data-row")).toHaveLength(5);
    // Tender Operations has no sla.sweep action
    expect(screen.queryByTestId("sweep-btn")).toBeNull();
  });

  it("filters by kind, status and channel", async () => {
    stubFetch({ ...identityRoutes(TENDER_OPS), "/api/notifications": env(VIEW) });
    renderWithApp(<Notifications />);
    await screen.findAllByTestId("message-row");
    fireEvent.change(screen.getByTestId("filter-kind"), { target: { value: "ESCALATION" } });
    expect(screen.getAllByTestId("message-row")).toHaveLength(2);
    fireEvent.change(screen.getByTestId("filter-channel"), { target: { value: "TEAMS" } });
    expect(screen.getAllByTestId("message-row")).toHaveLength(1);
    fireEvent.change(screen.getByTestId("filter-kind"), { target: { value: "" } });
    fireEvent.change(screen.getByTestId("filter-channel"), { target: { value: "" } });
    fireEvent.change(screen.getByTestId("filter-status"), { target: { value: "SENT" } });
    expect(screen.getAllByTestId("message-row").map((r) => r.getAttribute("data-kind"))).toEqual(["DECISION_RECORDED"]);
    fireEvent.change(screen.getByTestId("filter-status"), { target: { value: "FAILED" } });
    expect(within(screen.getByTestId("outbox")).getByTestId("empty-state")).toHaveTextContent("No messages match");
  });

  it("“Run SLA check now” posts the sweep, shows the result and re-reads the outbox", async () => {
    const { fn, calls } = stubFetch({ ...identityRoutes(BUSINESS_HEAD), "/api/notifications/sweep": SWEEP, "/api/notifications": env(VIEW) });
    renderWithApp(<Notifications />);
    await screen.findAllByTestId("message-row");
    fireEvent.click(await screen.findByTestId("sweep-btn"));
    const result = await screen.findByTestId("sweep-result");
    expect(result).toHaveTextContent("SLA check finished");
    expect(result).toHaveTextContent("reminders 1 · escalations 1 · dispatched 3");
    expect(calls).toContain("POST /api/notifications/sweep");
    expect(fn.mock.calls.find(([u]) => String(u) === "/api/notifications/sweep")?.[1]?.method).toBe("POST");
    await waitFor(() => expect(calls.filter((c) => c === "GET /api/notifications").length).toBeGreaterThanOrEqual(2));
  });

  it("a failed sweep (503 kiosk) shows the write error", async () => {
    stubFetch({
      ...identityRoutes(BUSINESS_HEAD), "/api/notifications": env(VIEW),
      "/api/notifications/sweep": { __status: 503, __body: { detail: "The app is in read-only kiosk mode — changes are disabled.", code: "kiosk" } },
    });
    renderWithApp(<Notifications />);
    fireEvent.click(await screen.findByTestId("sweep-btn"));
    const err = await screen.findByTestId("write-error");
    expect(err).toHaveTextContent("503");
    expect(err).toHaveTextContent("kiosk");
  });
});
