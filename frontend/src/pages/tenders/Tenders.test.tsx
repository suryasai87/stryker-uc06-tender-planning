import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { env, renderWithApp, stubFetch } from "../../test/render";
import { appRoutes, ME_ADMIN } from "./__fixtures__/app";
import { TENDERS } from "./__fixtures__/tenders";
import Tenders from "./Tenders";

const rows = () => within(screen.getByTestId("tenders-table")).getAllByTestId("data-row");
const ids = () => rows().map((r) => r.querySelector("td")?.textContent ?? "");

describe("Tenders list", () => {
  it("renders every tender from GET /api/tenders with stage, L1, priority, fulfilment and flags", async () => {
    const { calls } = stubFetch({ ...appRoutes(ME_ADMIN), "/api/tenders": env(TENDERS) });
    renderWithApp(<Tenders />);
    await screen.findByTestId("tenders-table");
    expect(calls).toContain("GET /api/tenders");
    expect(screen.getByTestId("source-pill")).toHaveAttribute("data-source", "lakebase");
    expect(rows()).toHaveLength(30);
    expect(screen.getByTestId("tender-count")).toHaveTextContent("30 of 30 tenders");

    // summary strip: counts and value per stage group
    expect(screen.getByTestId("summary-all")).toHaveTextContent("30");
    expect(screen.getByTestId("summary-pipeline")).toHaveTextContent("8₹16.30 Cr");
    expect(screen.getByTestId("summary-active")).toHaveTextContent("15");
    expect(screen.getByTestId("summary-closed")).toHaveTextContent("7");

    // sorted by effective priority: AIIMS New Delhi (P1, score 100) first
    const first = rows()[0];
    expect(first).toHaveTextContent("TND-2026-0001");
    expect(first).toHaveTextContent("AIIMS New Delhi");
    expect(within(first).getByTestId("strategic-star")).toBeInTheDocument();
    expect(first).toHaveTextContent("₹4.80 Cr");
    expect(first).toHaveTextContent("33.5%");
    expect(first).toHaveTextContent("short 70");

    // PGIMER: P1 only recommended (dashed) and escalated
    const pgimer = rows().find((r) => r.textContent?.includes("TND-2026-0003"))!;
    expect(within(pgimer).getByTestId("priority-cell")).toHaveAttribute("data-recommended-only", "true");
    expect(within(pgimer).getByTestId("sla-badge")).toHaveAttribute("data-state", "ESCALATED");
    // TNMSC: L1 lost to Meril, auto-closed P4
    const tnmsc = rows().find((r) => r.textContent?.includes("TND-2026-0002"))!;
    expect(tnmsc).toHaveTextContent("L1 lost (+8.3%)");
    expect(tnmsc).toHaveTextContent("Auto-closed");
    // HITES: legacy sheet P3 vs engine P1
    const hites = rows().find((r) => r.textContent?.includes("TND-2026-0016"))!;
    expect(within(hites).getByTestId("legacy-mismatch")).toBeInTheDocument();
    // Army Hospital: delayed shipment flag
    expect(rows().find((r) => r.textContent?.includes("TND-2026-0004"))!).toHaveTextContent("1 late");
  });

  it("filters by search, stage group, government class, priority, franchise and attention", async () => {
    stubFetch({ ...appRoutes(ME_ADMIN), "/api/tenders": env(TENDERS) });
    renderWithApp(<Tenders />);
    await screen.findByTestId("tenders-table");

    fireEvent.change(screen.getByTestId("tender-search"), { target: { value: "AIIMS" } });
    expect(ids().sort()).toEqual(["TND-2026-0001", "TND-2026-0018", "TND-2026-0025"]);
    fireEvent.click(screen.getByTestId("clear-filters"));
    expect(rows()).toHaveLength(30);

    fireEvent.click(within(screen.getByRole("radiogroup", { name: "Stage group" })).getByRole("radio", { name: "Pipeline" }));
    expect(rows()).toHaveLength(8);
    fireEvent.click(within(screen.getByRole("radiogroup", { name: "Priority" })).getByRole("radio", { name: "P1" }));
    expect(ids()).toEqual(["TND-2026-0016"]);
    fireEvent.click(screen.getByTestId("clear-filters"));

    fireEvent.change(screen.getByTestId("govt-filter"), { target: { value: "DEFENCE" } });
    expect(ids().sort()).toEqual(["TND-2026-0004", "TND-2026-0009", "TND-2026-0021"]);
    fireEvent.click(screen.getByTestId("clear-filters"));

    fireEvent.click(within(screen.getByRole("group", { name: "Franchise" })).getByRole("button", { name: /Spine/ }));
    expect(ids().sort()).toEqual(["TND-2026-0003", "TND-2026-0014", "TND-2026-0019"]);
    fireEvent.click(screen.getByTestId("clear-filters"));

    fireEvent.click(screen.getByTestId("summary-attention"));
    const attention = ids();
    expect(attention).toContain("TND-2026-0001");
    expect(attention).toContain("TND-2026-0003");
    expect(attention).toContain("TND-2026-0005");
    expect(attention).not.toContain("TND-2026-0012");

    fireEvent.change(screen.getByTestId("tender-search"), { target: { value: "no such buyer" } });
    expect(screen.getByText("No tenders match")).toBeInTheDocument();
  });

  it("opens with the filters of a deep link (dashboard tile → /tenders?group=pipeline)", async () => {
    stubFetch({ ...appRoutes(ME_ADMIN), "/api/tenders": env(TENDERS) });
    renderWithApp(<Tenders />, { route: "/tenders?group=pipeline", path: "/tenders" });
    await screen.findByTestId("tenders-table");
    expect(rows()).toHaveLength(8);
    expect(within(screen.getByRole("radiogroup", { name: "Stage group" })).getByRole("radio", { name: "Pipeline" })).toHaveAttribute("aria-checked", "true");
    expect(screen.getByTestId("summary-pipeline")).toHaveAttribute("aria-pressed", "true");
  });

  it("a row click opens the tender detail", async () => {
    stubFetch({ ...appRoutes(ME_ADMIN), "/api/tenders": env(TENDERS) });
    renderWithApp(<Tenders />, { route: "/tenders", path: "/tenders" });
    await screen.findByTestId("tenders-table");
    fireEvent.click(rows()[0]);
    expect(await screen.findByTestId("navigated-away")).toBeInTheDocument();
  });

  it("shows an error with retry when the list cannot load, and an empty state when there are no tenders", async () => {
    const { calls } = stubFetch({ ...appRoutes(ME_ADMIN), "/api/tenders": { __reject: true } });
    const { unmount } = renderWithApp(<Tenders />);
    expect(await screen.findByText("The tender list could not load")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /retry/i }));
    await waitFor(() => expect(calls.filter((c) => c === "GET /api/tenders")).toHaveLength(2));
    unmount();

    stubFetch({ ...appRoutes(ME_ADMIN), "/api/tenders": env([]) });
    renderWithApp(<Tenders />);
    expect(await screen.findByText("No tenders yet")).toBeInTheDocument();
  });
});
