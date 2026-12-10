import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { env, renderWithApp, stubFetch } from "../../test/render";
import { appRoutes, ME_ADMIN, ME_VIEWER } from "../tenders/__fixtures__/app";
import { DASHBOARD } from "./__fixtures__/dashboard";
import Dashboard from "./Dashboard";

const kpi = (id: string) => within(screen.getByTestId(`kpi-${id}`)).getByTestId("kpi-value");

describe("Management dashboard", () => {
  it("renders the KPI tiles, charts and ranked insights from GET /api/dashboard", async () => {
    const { calls } = stubFetch({ ...appRoutes(ME_ADMIN), "/api/dashboard": env(DASHBOARD) });
    renderWithApp(<Dashboard />);
    await screen.findByTestId("kpi-grid");
    expect(calls).toContain("GET /api/dashboard");
    expect(screen.getByTestId("source-pill")).toHaveAttribute("data-source", "lakebase");

    expect(kpi("pipeline-value")).toHaveTextContent("₹16.30 Cr");
    expect(kpi("awarded-value")).toHaveTextContent("₹24.43 Cr");
    expect(kpi("win-rate")).toHaveTextContent("85.7%");
    expect(kpi("fulfilment-qty")).toHaveTextContent("44.0%");
    expect(screen.getByTestId("kpi-fulfilment-qty")).toHaveTextContent("61.4% by value");
    expect(kpi("shortage-lines")).toHaveTextContent("11");
    expect(screen.getByTestId("kpi-shortage-lines")).toHaveTextContent("259 units short");
    expect(screen.getByTestId("kpi-overdue-decisions")).toHaveTextContent("1 escalated");
    expect(kpi("delayed-shipments")).toHaveTextContent("3");
    expect(kpi("pending-approvals")).toHaveTextContent("1");
    // tiles deep-link to the screen behind the number
    expect(within(screen.getByTestId("kpi-pipeline-value")).getByRole("link", { name: "Pipeline value" })).toHaveAttribute("href", "/tenders?group=pipeline");
    expect(within(screen.getByTestId("kpi-overdue-decisions")).getByRole("link")).toHaveAttribute("href", "/priority");
    expect(screen.getByTestId("dashboard-headline")).toHaveTextContent("15 active tenders · ₹24.43 Cr awarded · 44.0% supplied · 2 critical insights");

    for (const c of ["chart-stage", "chart-govt", "chart-priority", "chart-fulfilment"]) expect(screen.getByTestId(c)).toBeInTheDocument();
    expect(screen.getByRole("figure", { name: "Fulfilment by tender, coloured by effective priority" })).toHaveTextContent("PGIMER Chandigarh (P1): 0.0%");

    const items = within(screen.getByTestId("insight-list")).getAllByTestId("insight");
    expect(items).toHaveLength(10);
    // critical first
    expect(items[0]).toHaveAttribute("data-severity", "critical");
    expect(items[1]).toHaveAttribute("data-severity", "critical");
    expect(items[0]).toHaveTextContent("AIIMS New Delhi (P1) is 70 femoral #5 short at Gurugram");
    expect(items[9]).toHaveAttribute("data-severity", "info");
  });

  it("an insight's action button navigates to its deep link", async () => {
    stubFetch({ ...appRoutes(ME_ADMIN), "/api/dashboard": env(DASHBOARD) });
    renderWithApp(<Dashboard />, { route: "/dashboard", path: "/dashboard" });
    const btn = await screen.findByTestId("insight-action-INS-SHORTAGE-TND-2026-0001-6541-4-605");
    expect(btn).toHaveTextContent("Open tender");
    fireEvent.click(btn);
    expect(await screen.findByTestId("navigated-away")).toBeInTheDocument();
  });

  it("filters insights by severity and by kind", async () => {
    stubFetch({ ...appRoutes(ME_ADMIN), "/api/dashboard": env(DASHBOARD) });
    renderWithApp(<Dashboard />);
    const panel = await screen.findByTestId("insights-panel");
    fireEvent.click(within(panel).getByRole("radio", { name: "Critical 2" }));
    let items = within(panel).getAllByTestId("insight");
    expect(items).toHaveLength(2);
    expect(items.map((i) => i.getAttribute("data-kind"))).toEqual(["SHORTAGE", "ESCALATED_DECISION"]);

    fireEvent.click(within(panel).getByRole("radio", { name: "All 10" }));
    fireEvent.change(within(panel).getByTestId("insight-kind"), { target: { value: "TRANSFER" } });
    items = within(panel).getAllByTestId("insight");
    expect(items).toHaveLength(1);
    expect(items[0]).toHaveTextContent("Transfer 45 femoral #5 from Bhiwandi to Gurugram");

    fireEvent.click(within(panel).getByRole("radio", { name: "Info 1" }));
    expect(within(panel).getByTestId("empty-state")).toHaveTextContent("No insight matches");
  });

  it("a read-only viewer gets no deep links into screens their role cannot open", async () => {
    stubFetch({ ...appRoutes(ME_VIEWER), "/api/dashboard": env(DASHBOARD) });
    renderWithApp(<Dashboard />);
    await screen.findByTestId("kpi-grid");
    expect(within(screen.getByTestId("kpi-shortage-lines")).queryByRole("link")).not.toBeInTheDocument();
    expect(within(screen.getByTestId("kpi-overdue-decisions")).queryByRole("link")).not.toBeInTheDocument();
    expect(within(screen.getByTestId("kpi-pipeline-value")).getByRole("link")).toHaveAttribute("href", "/tenders?group=pipeline");
    expect(screen.getByTestId("insight-action-INS-ESCALATED-TND-2026-0003")).toBeDisabled();
    expect(screen.getByTestId("insight-action-INS-SHORTAGE-TND-2026-0001-6541-4-605")).toBeEnabled();
  });

  it("shows the amber pill on a synthetic read and an error state with retry when the backend is down", async () => {
    stubFetch({ ...appRoutes(ME_ADMIN), "/api/dashboard": env(DASHBOARD, "synthetic", "Lakebase unreachable") });
    const { unmount } = renderWithApp(<Dashboard />);
    await screen.findByTestId("kpi-grid");
    expect(screen.getByTestId("source-pill")).toHaveAttribute("data-source", "synthetic");
    unmount();

    const { calls } = stubFetch({ ...appRoutes(ME_ADMIN), "/api/dashboard": { __reject: true } });
    renderWithApp(<Dashboard />);
    expect(await screen.findByText("The dashboard could not load")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /retry/i }));
    await waitFor(() => expect(calls.filter((c) => c === "GET /api/dashboard")).toHaveLength(2));
  });
});
