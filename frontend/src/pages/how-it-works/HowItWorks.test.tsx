import { screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { DashboardView, PlatformResources } from "../../lib/types";
import { env, renderWithApp, stubFetch } from "../../test/render";
import { meFor, REFERENCE } from "./__fixtures__/app";
import HowItWorks from "./HowItWorks";

const DASHBOARD: DashboardView = {
  kpis: {
    pipeline_value_inr: 312_500_000, awarded_value_inr: 186_400_000, win_rate_pct: 62.5, fulfilment_pct: 71.4, fulfilment_value_pct: 68.2,
    shortage_lines: 5, short_qty: 164, overdue_decisions: 3, escalated_decisions: 1, delayed_shipments: 1, uninvoiced_lines: 1,
    pending_approvals: 2, active_tenders: 14,
  },
  by_stage: [], by_govt_class: [], priority_mix: [], fulfilment_by_tender: [], insights: [],
};

const RESOURCES: PlatformResources = {
  groups: [
    { title: "Lakebase", items: [
      { label: "Project", value: "stryker-demo", url: "https://fe-vm-hls-amer.cloud.databricks.com/lakebase/projects/stryker-demo" },
      { label: "Branch · endpoint", value: "production · primary", url: null },
      { label: "Schema", value: "stryker_uc06_tender_planning", url: null },
    ] },
    { title: "Unity Catalog", items: [
      { label: "Schema", value: "serverless_stable_bico5u_catalog.stryker_uc06_tender_planning",
        url: "https://fe-vm-hls-amer.cloud.databricks.com/explore/data/serverless_stable_bico5u_catalog/stryker_uc06_tender_planning" },
    ] },
    { title: "Jobs", items: [] },
  ],
};

function routes(over: Record<string, unknown> = {}) {
  return {
    "/api/me": meFor(["PLANNING"]),
    "/api/reference": REFERENCE,
    "/api/dashboard": env(DASHBOARD),
    "/api/platform/resources": RESOURCES,
    ...over,
  };
}

describe("How It Works", () => {
  it("draws the flow from the sources to the people, the steps, roles, formula and the live numbers", async () => {
    const { calls } = stubFetch(routes());
    renderWithApp(<HowItWorks />);
    const flow = await screen.findByTestId("flow-diagram");
    expect(within(flow).getAllByTestId("flow-lane").map((l) => l.textContent)).toEqual([
      expect.stringContaining("Outside the boundary"), expect.stringContaining("Unity Catalog"), expect.stringContaining("Lakebase"),
      expect.stringContaining("The app"), expect.stringContaining("People & channels"),
    ]);
    const node = (id: string) => within(flow).getAllByTestId("flow-node").find((n) => n.getAttribute("data-node") === id)!;
    expect(node("excel")).toHaveTextContent("Summarized Tender Fulfilment Tracker");
    expect(node("jde")).toHaveTextContent("F41021 on-hand by lot");
    expect(node("workflow")).toHaveTextContent("notification_outbox");
    expect(node("notify")).toHaveTextContent("SIMULATED");
    expect(within(flow).getAllByTestId("flow-edge").length).toBeGreaterThanOrEqual(12);
    expect(within(flow).getAllByTestId("flow-step").map((s) => s.textContent)).toEqual(expect.arrayContaining(["1", "6", "10", "12"]));
    expect(screen.getAllByTestId("step-card")).toHaveLength(6);

    // the page's live read drives the source pill and today's numbers
    await waitFor(() => expect(screen.getByTestId("source-pill")).toHaveAttribute("data-source", "lakebase"));
    const today = screen.getByTestId("today-strip");
    expect(today).toHaveTextContent("Active tenders");
    expect(today).toHaveTextContent("14");
    expect(within(today).getByRole("link", { name: "Shortage lines" })).toHaveAttribute("href", "/inventory");
    expect(calls).toContain("GET /api/dashboard");

    // roles: the signed-in role is marked, the formula and SLAs come from the contract + reference data
    const planning = screen.getAllByTestId("role-card").find((c) => c.getAttribute("data-role") === "PLANNING")!;
    expect(planning).toHaveTextContent("you");
    expect(screen.getAllByTestId("formula-factor")).toHaveLength(6);
    expect(await screen.findByTestId("govt-points")).toHaveTextContent("Central autonomous (AIIMS / INI) 30");
    expect(screen.getByTestId("priority-formula")).toHaveTextContent("capped at 100");
    expect(within(screen.getByTestId("sla-policies")).getByRole("table", { name: "SLA policies" })).toHaveTextContent("P1 decision12 h2.0 d");
  });

  it("Where it runs: links open in a new tab, values without a url are plain mono text, empty groups are dropped", async () => {
    stubFetch(routes());
    renderWithApp(<HowItWorks />);
    const panel = await screen.findByTestId("where-it-runs");
    expect(panel).toHaveTextContent("opening one uses your own permissions");
    expect(within(panel).getAllByTestId("resource-group")).toHaveLength(2);
    const links = within(panel).getAllByTestId("resource-link");
    expect(links).toHaveLength(2);
    for (const a of links) {
      expect(a).toHaveAttribute("target", "_blank");
      expect(a).toHaveAttribute("rel", "noreferrer");
    }
    expect(within(panel).getByRole("link", { name: /Project: stryker-demo/ })).toHaveAttribute("href", expect.stringContaining("/lakebase/projects/stryker-demo"));
    expect(within(panel).getAllByTestId("resource-value").map((v) => v.textContent)).toEqual(["production · primary", "stryker_uc06_tender_planning"]);
  });

  it("renders without the panel when the resources lookup fails, and without the strip when the dashboard is unavailable", async () => {
    stubFetch(routes({ "/api/platform/resources": { __status: 500, __body: { detail: "boom", code: "error" } }, "/api/dashboard": { __status: 403, __body: { detail: "no", code: "forbidden" } } }));
    renderWithApp(<HowItWorks />);
    expect(await screen.findByTestId("flow-diagram")).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByTestId("skeleton")).not.toBeInTheDocument());
    expect(screen.queryByTestId("where-it-runs")).not.toBeInTheDocument();
    expect(screen.queryByTestId("today-strip")).not.toBeInTheDocument();
    expect(screen.queryByTestId("error-state")).not.toBeInTheDocument();
    expect(screen.getByTestId("role-guide")).toBeInTheDocument();
  });

  it("an empty resource list renders nothing", async () => {
    stubFetch(routes({ "/api/platform/resources": { groups: [] } }));
    renderWithApp(<HowItWorks />);
    await screen.findByTestId("today-strip");
    expect(screen.queryByTestId("where-it-runs")).not.toBeInTheDocument();
  });
});
