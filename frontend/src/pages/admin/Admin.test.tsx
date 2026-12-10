import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { env, renderWithApp, stubFetch } from "../../test/render";
import { meFor, REFERENCE } from "../how-it-works/__fixtures__/app";
import { ADMIN_VIEW } from "./__fixtures__/admin";
import Admin from "./Admin";

type Routes = Record<string, unknown>;

function setup(over: Routes = {}, me = meFor(["ADMIN"])) {
  const stub = stubFetch({
    "/api/me": me,
    "/api/reference": REFERENCE,
    "/api/admin": env(ADMIN_VIEW),
    "/api/admin/roles": ADMIN_VIEW.grants,
    "/api/admin/roles/revoke": ADMIN_VIEW.grants.slice(1),
    "/api/admin/sla-policies": { ...ADMIN_VIEW.policies[0], reminder_after_hours: 8, escalate_after_hours: 36 },
    "/api/admin/serving/refresh": { ...ADMIN_VIEW.serving.last_refresh, refresh_id: 13, triggered_by: "ADMIN" },
    "/api/admin/jobs/build/run": { run_id: 99120399, url: "https://fe-vm-hls-amer.cloud.databricks.com/jobs/684123907715542/runs/99120399" },
    "/api/admin/reset-demo": { reset: true, counts: { priority_review: 30, manual_update: 3, change_history: 41 } },
    ...over,
  });
  renderWithApp(<Admin />);
  /** The JSON body of the (last) request to an exact /api path. */
  const bodyOf = (method: string, url: string) => {
    const hit = [...stub.fn.mock.calls].reverse().find(([u, init]) => String(u) === url && (init?.method ?? "GET") === method);
    return hit ? JSON.parse(String(hit[1]?.body)) : undefined;
  };
  return { ...stub, bodyOf, user: userEvent.setup() };
}

describe("Admin & Roles", () => {
  it("shows grants, bootstrap admins, the audit log, SLA policies, the serving copies and the build job", async () => {
    setup();
    const grants = await screen.findByTestId("grants-table");
    expect(screen.getByTestId("source-pill")).toHaveAttribute("data-source", "lakebase");
    expect(within(grants).getAllByTestId("data-row")).toHaveLength(5);
    expect(grants).toHaveTextContent("Business Head for North and East government tenders");
    expect(screen.getByTestId("bootstrap-list")).toHaveTextContent("priya.nair@stryker-demo.in");
    expect(screen.getByTestId("bootstrap-list")).toHaveTextContent("Deployer (set at deploy time)");
    expect(within(screen.getByTestId("audit-table")).getAllByTestId("data-row")[0]).toHaveTextContent("REVOKE");
    expect(screen.getAllByTestId("policy-row")).toHaveLength(5);
    expect(screen.getByTestId("serving-tables")).toHaveTextContent("srv_silver_inventory43");
    expect(screen.getByTestId("serving-tables")).toHaveTextContent("Total310");
    const job = screen.getByTestId("job-link");
    expect(job).toHaveAttribute("target", "_blank");
    expect(job).toHaveAttribute("rel", "noreferrer");
    expect(screen.getByTestId("job-last-run")).toHaveTextContent("SUCCESS");
    expect(screen.getByTestId("view-as-card")).toHaveTextContent("X-View-As-Role");
  });

  it("grant posts {email, role, reason} and reloads the view", async () => {
    const { user, calls, bodyOf } = setup();
    await screen.findByTestId("grants-table");
    const form = screen.getByTestId("grant-form");
    const submit = within(form).getByTestId("grant-submit");
    await user.type(within(form).getByRole("textbox", { name: "User email" }), "Asha.Verma@stryker-demo.in");
    await user.selectOptions(within(form).getByRole("combobox", { name: "Role" }), "TENDER_OPS");
    await user.type(within(form).getByRole("textbox", { name: /Reason/ }), "short");
    expect(submit).toBeDisabled();
    await user.type(within(form).getByRole("textbox", { name: /Reason/ }), " cover for the defence portal bids");
    expect(submit).toBeEnabled();
    await user.click(submit);
    await waitFor(() => expect(bodyOf("POST", "/api/admin/roles")).toEqual({
      email: "asha.verma@stryker-demo.in", role: "TENDER_OPS", reason: "short cover for the defence portal bids",
    }));
    expect(await screen.findByTestId("admin-note")).toHaveTextContent("Granted Tender Operations to asha.verma@stryker-demo.in.");
    await waitFor(() => expect(calls.filter((c) => c === "GET /api/admin")).toHaveLength(2));
    expect(within(form).getByRole("textbox", { name: "User email" })).toHaveValue("");
  });

  it("revoke requires a reason and posts {email, role, reason}", async () => {
    const { user, bodyOf } = setup();
    await screen.findByTestId("grants-table");
    await user.click(screen.getByRole("button", { name: "Revoke Sales from arjun.singh@stryker-demo.in" }));
    const dialog = await screen.findByTestId("revoke-dialog");
    const submit = within(dialog).getByTestId("revoke-dialog-submit");
    expect(submit).toBeDisabled();
    await user.type(within(dialog).getByTestId("revoke-dialog-text"), "moved");
    expect(submit).toBeDisabled();
    await user.type(within(dialog).getByTestId("revoke-dialog-text"), " to the export team");
    expect(submit).toBeEnabled();
    await user.click(submit);
    await waitFor(() => expect(bodyOf("POST", "/api/admin/roles/revoke")).toEqual({ email: "arjun.singh@stryker-demo.in", role: "SALES", reason: "moved to the export team" }));
    await waitFor(() => expect(screen.queryByTestId("revoke-dialog")).not.toBeInTheDocument());
    expect(screen.getByTestId("admin-note")).toHaveTextContent("Revoked Sales from arjun.singh@stryker-demo.in.");
  });

  it("a 409 last-admin guard is shown in the dialog via WriteError", async () => {
    const { user } = setup({ "/api/admin/roles/revoke": { __status: 409, __body: { detail: "Cannot revoke the last admin", code: "last_admin" } } });
    await screen.findByTestId("grants-table");
    await user.click(screen.getByRole("button", { name: "Revoke Admin from meera.iyer@stryker-demo.in" }));
    const dialog = await screen.findByTestId("revoke-dialog");
    await user.type(within(dialog).getByTestId("revoke-dialog-text"), "leaving the programme");
    await user.click(within(dialog).getByTestId("revoke-dialog-submit"));
    expect(await within(dialog).findByTestId("write-error")).toHaveTextContent("409 · Cannot revoke the last admin");
    expect(screen.getByTestId("revoke-dialog")).toBeInTheDocument();
  });

  it("edits an SLA policy with a reason (PUT), refusing an escalation earlier than the reminder", async () => {
    const { user, bodyOf } = setup();
    await screen.findByTestId("policies-table");
    await user.click(screen.getByRole("button", { name: "Edit P1 decision" }));
    const dialog = await screen.findByTestId("policy-dialog");
    const remind = within(dialog).getByRole("spinbutton", { name: "Remind after (hours)" });
    const escalate = within(dialog).getByRole("spinbutton", { name: "Escalate after (hours)" });
    expect(remind).toHaveValue(12);
    await user.clear(escalate);
    await user.type(escalate, "6");
    expect(within(dialog).getByTestId("policy-problem")).toHaveTextContent("later than the reminder");
    await user.type(within(dialog).getByTestId("policy-dialog-text"), "AIIMS bid week needs faster decisions");
    await user.click(within(dialog).getByTestId("policy-dialog-submit"));
    expect(await within(dialog).findByTestId("write-error")).toHaveTextContent("later than the reminder");
    await user.clear(remind);
    await user.type(remind, "8");
    await user.clear(escalate);
    await user.type(escalate, "36");
    await user.click(within(dialog).getByTestId("policy-dialog-submit"));
    await waitFor(() => expect(bodyOf("PUT", "/api/admin/sla-policies/PRIORITY_P1")).toEqual({
      reminder_after_hours: 8, escalate_after_hours: 36, reason: "AIIMS bid week needs faster decisions",
    }));
    expect(await screen.findByTestId("admin-note")).toHaveTextContent("Saved P1 decision: remind after 8 h, escalate after 36 h.");
  });

  it("refreshes the serving copies, starts the build (run link in a new tab) and resets the demo with a reason", async () => {
    const { user, bodyOf } = setup();
    await screen.findByTestId("serving-card");
    await user.click(screen.getByTestId("serving-refresh"));
    await waitFor(() => expect(bodyOf("POST", "/api/admin/serving/refresh")).toEqual({}));
    expect(await within(screen.getByTestId("serving-card")).findByTestId("admin-note")).toHaveTextContent("310 rows in 6 tables");

    await user.click(screen.getByTestId("job-run"));
    await waitFor(() => expect(bodyOf("POST", "/api/admin/jobs/build/run")).toEqual({}));
    const run = await screen.findByTestId("job-run-link");
    expect(run).toHaveAttribute("href", expect.stringContaining("/runs/99120399"));
    expect(run).toHaveAttribute("target", "_blank");

    await user.click(screen.getByTestId("reset-open"));
    const dialog = await screen.findByTestId("reset-dialog");
    expect(within(dialog).getByTestId("reset-dialog-submit")).toBeDisabled();
    await user.type(within(dialog).getByTestId("reset-dialog-text"), "fresh run for the Stryker demo");
    await user.click(within(dialog).getByTestId("reset-dialog-submit"));
    await waitFor(() => expect(bodyOf("POST", "/api/admin/reset-demo")).toEqual({ reason: "fresh run for the Stryker demo" }));
    expect(await screen.findByTestId("reset-result")).toHaveTextContent("manual_update3");
  });

  it("a non-admin gets a 403 explained, never a crash", async () => {
    setup({ "/api/admin": { __status: 403, __body: { detail: "Admin only.", code: "forbidden" } } }, meFor(["SALES"]));
    const state = await screen.findByTestId("admin-forbidden");
    expect(state).toHaveTextContent("Admin only");
    await waitFor(() => expect(state).toHaveTextContent("rahul.mehta@stryker-demo.in with Sales"));
    expect(screen.queryByTestId("grant-form")).not.toBeInTheDocument();
  });

  it("kiosk mode disables every change and says why", async () => {
    setup({}, meFor(["ADMIN"], { kiosk: true }));
    await screen.findByTestId("grants-table");
    await waitFor(() => expect(screen.getByTestId("reset-open")).toBeDisabled());
    expect(screen.getByTestId("serving-refresh")).toBeDisabled();
    expect(screen.getAllByText(/Kiosk mode/).length).toBeGreaterThan(0);
  });
});
