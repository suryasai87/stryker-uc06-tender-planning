import { fireEvent, screen, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { renderWithApp, stubFetch } from "../test/render";
import type { Me } from "../lib/types";
import { Navbar } from "./Navbar";
import { RequireScreen } from "./RequireScreen";
import { Sidebar } from "./Sidebar";

const ALL = ["how-it-works", "dashboard", "tenders", "priority", "inventory", "fulfilment", "approvals", "notifications", "data-model", "admin"] as const;

function me(over: Partial<Me>): Me {
  return {
    email: "deployer@example.com", display_name: "Deployer", authenticated: true, roles: ["ADMIN"], real_roles: ["ADMIN"],
    is_admin: true, view_as: null, admin_source: "deployer", screens: [...ALL], actions: ["admin.manage"], manual_fields: [], kiosk: false,
    ...over,
  };
}

const empty = { source: "lakebase", as_of: null, degraded_reason: null };

describe("app shell", () => {
  it("hides screens the role cannot open and shows queue badges", async () => {
    stubFetch({
      "/api/me": me({ roles: ["SALES"], real_roles: ["SALES"], is_admin: false, admin_source: null,
        screens: ["how-it-works", "dashboard", "tenders", "fulfilment", "notifications", "data-model"] }),
      "/api/reference": { company: "Stryker India GLO", manual_fields: [], branches: [] },
    });
    renderWithApp(<Sidebar mobileOpen={false} onClose={() => {}} />);
    await waitFor(() => expect(screen.getByTestId("nav-fulfilment")).toBeInTheDocument());
    expect(screen.queryByTestId("nav-admin")).not.toBeInTheDocument();
    expect(screen.queryByTestId("nav-priority")).not.toBeInTheDocument();
    expect(screen.getByTestId("nav-how-it-works")).toBeInTheDocument();
  });

  it("shows pending badges for a business head", async () => {
    stubFetch({
      "/api/me": me({ roles: ["BUSINESS_HEAD"], view_as: "BUSINESS_HEAD", screens: ["how-it-works", "dashboard", "tenders", "priority", "approvals", "notifications", "data-model"] }),
      "/api/reference": { company: "Stryker India GLO", manual_fields: [], branches: [] },
      "/api/priority/queue": { ...empty, data: { items: [], counts: { pending: 8, reminder_due: 2, escalated: 1, decided: 18, auto_closed: 4 }, policies: [] } },
      "/api/approvals": { ...empty, data: { items: [], counts: { pending: 2, approved: 1, rejected: 1, withdrawn: 0, overdue: 1 }, fields: [] } },
    });
    renderWithApp(<Sidebar mobileOpen={false} onClose={() => {}} />);
    await waitFor(() => expect(screen.getByTestId("badge-priority")).toHaveTextContent("8"));
    expect(screen.getByTestId("badge-approvals")).toHaveTextContent("2");
  });

  it("offers View as only to admins and persists the choice", async () => {
    const { calls } = stubFetch({ "/api/me": me({}), "/api/reference": { company: "Stryker India GLO", manual_fields: [], branches: [] } });
    renderWithApp(<Navbar onMenu={() => {}} />);
    const select = await screen.findByTestId("view-as-select");
    fireEvent.change(select, { target: { value: "BUSINESS_HEAD" } });
    expect(localStorage.getItem("tp-view-as-role")).toBe("BUSINESS_HEAD");
    await waitFor(() => expect(calls.filter((c) => c.includes("/api/me")).length).toBeGreaterThan(1));
  });

  it("does not show View as for a non-admin", async () => {
    stubFetch({ "/api/me": me({ roles: ["PLANNING"], real_roles: ["PLANNING"], is_admin: false, admin_source: null }),
      "/api/reference": { company: "Stryker India GLO", manual_fields: [], branches: [] } });
    renderWithApp(<Navbar onMenu={() => {}} />);
    await screen.findByTestId("user-chip");
    expect(screen.queryByTestId("view-as")).not.toBeInTheDocument();
  });

  it("gates a screen the role cannot open", async () => {
    stubFetch({ "/api/me": me({ roles: ["SALES"], real_roles: ["SALES"], is_admin: false, screens: ["how-it-works"] }),
      "/api/reference": { company: "Stryker India GLO", manual_fields: [], branches: [] } });
    renderWithApp(<RequireScreen screen="admin"><div data-testid="secret">admin</div></RequireScreen>);
    expect(await screen.findByTestId("screen-forbidden")).toBeInTheDocument();
    expect(screen.queryByTestId("secret")).not.toBeInTheDocument();
  });
});
