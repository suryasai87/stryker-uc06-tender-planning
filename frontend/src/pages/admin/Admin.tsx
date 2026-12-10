import {
  Database, ExternalLink, Eye, History, KeyRound, Lock, Pencil, Play, RefreshCw, RotateCcw, ShieldCheck, Timer, TriangleAlert, UserMinus, UserPlus,
} from "lucide-react";
import { FormEvent, ReactNode, useState } from "react";
import { Card } from "../../components/Card";
import { Column, DataTable } from "../../components/DataTable";
import { FIELD, LABEL, ReasonDialog, WriteError } from "../../components/Dialog";
import { ROLE_LABEL } from "../../components/domain";
import { EmptyState } from "../../components/EmptyState";
import { ErrorState } from "../../components/ErrorState";
import { PageHeader } from "../../components/PageHeader";
import { SkeletonCard } from "../../components/Skeleton";
import { StatusChip, Tone } from "../../components/StatusChip";
import { Button } from "../../components/ui";
import { useAppState } from "../../context/AppState";
import { useApi } from "../../hooks/useApi";
import { apiPost, apiPut } from "../../lib/api";
import { ago, dateTime, hours, qty } from "../../lib/format";
import type { AdminView, Role, RoleAudit, RoleGrant, ServingRefresh, SlaPolicy } from "../../lib/types";

const MIN_REASON = 10;
const ALL_ROLES: Role[] = ["ADMIN", "PLANNING", "TENDER_OPS", "SALES", "BUSINESS_HEAD"];
const BOOTSTRAP_LABEL: Record<AdminView["bootstrap_admins"][number]["source"], string> = {
  deployer: "Deployer (set at deploy time)",
  bootstrap: "BOOTSTRAP_ADMINS in the deployment",
  app_creator: "App creator",
};
const REFRESH_TONE: Record<ServingRefresh["status"], Tone> = { RUNNING: "info", SUCCEEDED: "success", FAILED: "danger" };
const RUN_TONE = (s: string | null | undefined): Tone =>
  !s ? "neutral" : /SUCCESS/.test(s) ? "success" : /FAIL|ERROR|CANCEL|TIMEDOUT/.test(s) ? "danger" : /RUN|PENDING|QUEUED/.test(s) ? "info" : "neutral";

function roleLabel(r: string): string {
  return ROLE_LABEL[r as Role] ?? r;
}

function Note({ children, tone = "success" }: { children: ReactNode; tone?: "success" | "warning" }) {
  return (
    <div role="status" data-testid="admin-note"
      className={`rounded-lg border px-3 py-2 text-ui-xs ${tone === "success" ? "border-success/40 bg-success/10 text-success" : "border-warning/40 bg-warning/10 text-warning"}`}>
      {children}
    </div>
  );
}

/** Grant form: email + role + reason (≥ 10 characters) → POST /api/admin/roles. */
function GrantForm({ roles, disabled, whyNot, onGranted }: {
  roles: { code: Role; label: string; description: string }[];
  disabled: boolean;
  whyNot: string | null;
  onGranted: (g: { email: string; role: Role }) => void;
}) {
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<Role | "">("");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const cleanEmail = email.trim().toLowerCase();
  const valid = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail) && !!role && reason.trim().length >= MIN_REASON;
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!valid || disabled || !role) return;
    setBusy(true);
    setError(null);
    try {
      await apiPost<RoleGrant[]>("/admin/roles", { email: cleanEmail, role, reason: reason.trim() });
      onGranted({ email: cleanEmail, role });
      setEmail("");
      setRole("");
      setReason("");
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  };
  const desc = roles.find((r) => r.code === role)?.description;
  return (
    <form onSubmit={submit} className="space-y-3 rounded-lg border border-border/80 bg-background/30 p-3" data-testid="grant-form" aria-label="Grant a role">
      <h3 className="flex items-center gap-1.5 text-ui-sm font-bold"><UserPlus size={14} className="text-primary" aria-hidden /> Grant a role</h3>
      <div className="grid gap-3 md:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
        <label className="block space-y-1">
          <span className={LABEL}>User email</span>
          <input type="email" name="email" autoComplete="off" required className={FIELD} value={email} placeholder="name@company.com"
            onChange={(e) => setEmail(e.target.value)} disabled={disabled} />
        </label>
        <label className="block space-y-1">
          <span className={LABEL}>Role</span>
          <select name="role" className={FIELD} value={role} onChange={(e) => setRole(e.target.value as Role | "")} disabled={disabled} required>
            <option value="">Choose a role…</option>
            {roles.map((r) => <option key={r.code} value={r.code}>{r.label}</option>)}
          </select>
        </label>
      </div>
      {desc && <p className="text-ui-xs text-muted-foreground">{desc}</p>}
      <label className="block space-y-1">
        <span className={LABEL}>Reason (required, min {MIN_REASON} characters)</span>
        <textarea name="reason" className={`${FIELD} min-h-[64px]`} value={reason} onChange={(e) => setReason(e.target.value)} disabled={disabled}
          placeholder="Why this person needs the role" />
      </label>
      <WriteError error={error} />
      <div className="flex flex-wrap items-center gap-2">
        <Button type="submit" variant="primary" icon={<UserPlus size={14} />} disabled={disabled || busy || !valid} data-testid="grant-submit">
          {busy ? "Granting…" : "Grant role"}
        </Button>
        {whyNot && <span className="text-ui-xs text-muted-foreground">{whyNot}</span>}
      </div>
    </form>
  );
}

/** Edit one SLA policy: the two thresholds as children of the reason dialog → PUT /api/admin/sla-policies/{key}. */
function PolicyDialog({ policy, onClose, onSaved }: { policy: SlaPolicy | null; onClose: () => void; onSaved: (p: SlaPolicy) => void }) {
  const [remind, setRemind] = useState("");
  const [escalate, setEscalate] = useState("");
  const [key, setKey] = useState<string | null>(null);
  if (policy && key !== policy.policy_key) {
    setKey(policy.policy_key);
    setRemind(String(policy.reminder_after_hours));
    setEscalate(String(policy.escalate_after_hours));
  }
  const r = Number(remind), e = Number(escalate);
  const problem = !Number.isInteger(r) || r < 1 ? "Remind after must be a whole number of hours (1 or more)."
    : !Number.isInteger(e) || e <= r ? "Escalate after must be a whole number of hours, later than the reminder." : null;
  return (
    <ReasonDialog open={!!policy} onClose={() => { setKey(null); onClose(); }} testId="policy-dialog" confirmLabel="Save policy"
      title={policy ? `Edit SLA policy · ${policy.label}` : ""} subtitle={policy ? <span className="font-mono">{policy.policy_key}</span> : undefined}
      placeholder="Why the threshold changes (recorded in the change history)"
      onSubmit={async (reason) => {
        if (!policy) return null;
        if (problem) throw new Error(problem);
        const saved = await apiPut<SlaPolicy>(`/admin/sla-policies/${encodeURIComponent(policy.policy_key)}`,
          { reminder_after_hours: r, escalate_after_hours: e, reason });
        onSaved(saved ?? { ...policy, reminder_after_hours: r, escalate_after_hours: e });
        return saved;
      }}>
      <div className="grid grid-cols-2 gap-3">
        <label className="block space-y-1">
          <span className={LABEL}>Remind after (hours)</span>
          <input type="number" min={1} step={1} name="reminder_after_hours" className={FIELD} value={remind} onChange={(ev) => setRemind(ev.target.value)} />
        </label>
        <label className="block space-y-1">
          <span className={LABEL}>Escalate after (hours)</span>
          <input type="number" min={1} step={1} name="escalate_after_hours" className={FIELD} value={escalate} onChange={(ev) => setEscalate(ev.target.value)} />
        </label>
      </div>
      {problem
        ? <p className="text-ui-xs text-warning" data-testid="policy-problem">{problem}</p>
        : <p className="text-ui-xs text-muted-foreground">Reminder after {hours(r)}, escalation to {policy ? roleLabel(policy.escalate_to_role) : "—"} after {hours(e)}.</p>}
    </ReasonDialog>
  );
}

function ServingCard({ serving, disabled, whyNot, onDone }: { serving: AdminView["serving"]; disabled: boolean; whyNot: string | null; onDone: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [result, setResult] = useState<ServingRefresh | null>(null);
  const last = result ?? serving.last_refresh;
  const run = async () => {
    setBusy(true);
    setError(null);
    try {
      const r = await apiPost<ServingRefresh>("/admin/serving/refresh", {});
      setResult(r);
      onDone();
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  };
  const total = serving.tables.reduce((n, t) => n + t.rows, 0);
  return (
    <Card title="Lakebase serving copies" icon={<Database size={16} />} delay={5} testId="serving-card"
      subtitle="The srv_* tables the app reads first, copied from the gold tables (and silver_inventory) through the SQL warehouse.">
      {last ? (
        <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-ui-xs" data-testid="serving-last">
          <div><dt className="text-muted-foreground">Last refresh</dt><dd className="mt-0.5"><StatusChip status={last.status} tone={REFRESH_TONE[last.status] ?? "neutral"} /></dd></div>
          <div><dt className="text-muted-foreground">Started</dt><dd className="mt-0.5 font-mono" title={dateTime(last.started_at)}>{ago(last.started_at)}</dd></div>
          <div><dt className="text-muted-foreground">Source</dt><dd className="mt-0.5 font-mono">{last.source}</dd></div>
          <div><dt className="text-muted-foreground">Triggered by</dt><dd className="mt-0.5 font-mono">{last.triggered_by}</dd></div>
          {last.error && <div className="col-span-2"><dt className="text-muted-foreground">Error</dt><dd className="mt-0.5 text-destructive">{last.error}</dd></div>}
        </dl>
      ) : (
        <p className="text-ui-xs text-muted-foreground">No refresh has run yet.</p>
      )}
      {serving.tables.length > 0 && (
        <table className="mt-3 w-full text-ui-xs" aria-label="Rows per serving table" data-testid="serving-tables">
          <tbody>
            {serving.tables.map((t) => (
              <tr key={t.table} className="border-t border-border/50"><td className="py-1 font-mono">{t.table}</td><td className="py-1 text-right font-mono">{qty(t.rows)}</td></tr>
            ))}
            <tr className="border-t border-border"><td className="py-1 font-semibold">Total</td><td className="py-1 text-right font-mono font-semibold">{qty(total)}</td></tr>
          </tbody>
        </table>
      )}
      <div className="mt-3 space-y-2">
        <Button icon={<RefreshCw size={14} className={busy ? "animate-spin" : ""} />} onClick={run} disabled={disabled || busy} data-testid="serving-refresh">
          {busy ? "Refreshing…" : "Refresh serving copies now"}
        </Button>
        {whyNot && <p className="text-ui-2xs text-muted-foreground">{whyNot}</p>}
        {result && <Note>Refresh {result.status.toLowerCase()}: {qty(Object.values(result.rows ?? {}).reduce((n, v) => n + v, 0))} rows in {Object.keys(result.rows ?? {}).length} tables.</Note>}
        <WriteError error={error} />
      </div>
    </Card>
  );
}

function JobCard({ job, disabled, whyNot, onDone }: { job: AdminView["job"]; disabled: boolean; whyNot: string | null; onDone: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [started, setStarted] = useState<{ run_id: number; url: string | null } | null>(null);
  const run = async () => {
    setBusy(true);
    setError(null);
    try {
      const r = await apiPost<{ run_id: number; url: string | null }>("/admin/jobs/build/run", {});
      setStarted(r);
      onDone();
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Card title="Lakehouse build job" icon={<Play size={16} />} delay={6} testId="job-card"
      subtitle="Rebuilds bronze → silver → gold in Unity Catalog on the SQL warehouse; refresh the serving copies afterwards.">
      {!job ? (
        <EmptyState compact title="No build job configured" message="The deployment did not set TP_BUILD_JOB_ID, so there is no job to link or run from here." />
      ) : (
        <div className="space-y-2 text-ui-xs">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-semibold">{job.name}</span>
            {job.url ? (
              <a href={job.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-mono text-primary hover:underline" data-testid="job-link"
                aria-label={`Open job ${job.name} (opens in a new tab)`}>job {job.job_id}<ExternalLink size={11} aria-hidden /></a>
            ) : <span className="font-mono text-muted-foreground">job {job.job_id}</span>}
          </div>
          {job.last_run ? (
            <div className="flex flex-wrap items-center gap-2" data-testid="job-last-run">
              <span className="text-muted-foreground">Last run</span>
              <StatusChip status={job.last_run.result_state ?? job.last_run.state} tone={RUN_TONE(job.last_run.result_state ?? job.last_run.state)} />
              {job.last_run.start_time && <span className="font-mono" title={dateTime(job.last_run.start_time)}>{ago(job.last_run.start_time)}</span>}
              {job.last_run.url && (
                <a href={job.last_run.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-primary hover:underline">
                  run {job.last_run.run_id}<ExternalLink size={11} aria-hidden />
                </a>
              )}
            </div>
          ) : <p className="text-muted-foreground">The job has not run yet.</p>}
          <p className="text-ui-2xs text-muted-foreground">Opening a link uses your own workspace permissions.</p>
        </div>
      )}
      <div className="mt-3 space-y-2">
        <Button icon={<Play size={14} />} onClick={run} disabled={!job || disabled || busy} data-testid="job-run">{busy ? "Starting…" : "Run the build now"}</Button>
        {whyNot && job && <p className="text-ui-2xs text-muted-foreground">{whyNot}</p>}
        {started && (
          <Note>
            Run {started.run_id} started.{" "}
            {started.url && <a href={started.url} target="_blank" rel="noreferrer" className="font-semibold underline" data-testid="job-run-link">Open the run</a>}
          </Note>
        )}
        <WriteError error={error} />
      </div>
    </Card>
  );
}

export default function Admin() {
  const { identityKey, me, reference, can, reloadMe } = useAppState();
  const admin = useApi<AdminView>("/admin", [identityKey]);
  const view = admin.data;
  const [revoke, setRevoke] = useState<RoleGrant | null>(null);
  const [policy, setPolicy] = useState<SlaPolicy | null>(null);
  const [resetOpen, setResetOpen] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [resetCounts, setResetCounts] = useState<Record<string, number> | null>(null);

  const roles = reference?.roles.length ? reference.roles : ALL_ROLES.map((r) => ({ code: r, label: ROLE_LABEL[r], description: "" }));
  const kiosk = !!me?.kiosk;
  const allowed = can("admin.manage");
  const disabled = !allowed || kiosk;
  const whyNot = kiosk ? "Kiosk mode: this deployment does not accept changes." : !allowed ? "Your effective role cannot manage the app (admin.manage)." : null;
  const after = (msg: string, refreshMe = false) => {
    setNote(msg);
    admin.reload();
    if (refreshMe) reloadMe();
  };

  const grantCols: Column<RoleGrant>[] = [
    { key: "email", header: "User", render: (g) => <span className="whitespace-nowrap font-mono">{g.email}</span> },
    { key: "role", header: "Role", render: (g) => <StatusChip status={g.role} tone={g.role === "ADMIN" ? "primary" : "info"} label={roleLabel(g.role)} /> },
    { key: "granted_by", header: "Granted by", render: (g) => <span className="whitespace-nowrap text-ui-xs">{g.granted_by}</span> },
    { key: "granted_at", header: "Granted", render: (g) => <span className="whitespace-nowrap text-ui-xs" title={dateTime(g.granted_at)}>{ago(g.granted_at)}</span> },
    { key: "reason", header: "Reason", sortable: false, render: (g) => <span className="line-clamp-2 text-ui-xs text-muted-foreground">{g.reason}</span> },
    { key: "actions", header: "", sortable: false, align: "right", render: (g) => (
      <Button size="sm" variant="ghost" icon={<UserMinus size={13} />} disabled={disabled} onClick={() => setRevoke(g)}
        aria-label={`Revoke ${roleLabel(g.role)} from ${g.email}`} title={whyNot ?? undefined}>Revoke</Button>
    ) },
  ];
  const auditCols: Column<RoleAudit>[] = [
    { key: "at", header: "When", render: (a) => <span className="whitespace-nowrap text-ui-xs" title={dateTime(a.at)}>{dateTime(a.at)}</span>, sortValue: (a) => a.at },
    { key: "actor", header: "By", render: (a) => <span className="text-ui-xs">{a.actor}</span> },
    { key: "action", header: "Action", render: (a) => <StatusChip status={a.action} tone={a.action === "GRANT" ? "success" : "danger"} /> },
    { key: "email", header: "User", mono: true },
    { key: "role", header: "Role", render: (a) => roleLabel(a.role) },
    { key: "reason", header: "Reason", sortable: false, render: (a) => <span className="line-clamp-2 text-ui-xs text-muted-foreground">{a.reason}</span> },
  ];

  let body: ReactNode;
  if (admin.error && !view) {
    body = admin.error.status === 403 ? (
      <div data-testid="admin-forbidden">
        <EmptyState icon={<Lock size={22} />} title="Admin only"
          message={<>
            {admin.error.detail || "This screen is for app admins."} You are signed in as <span className="font-mono">{me?.email ?? "an unknown user"}</span>
            {me?.roles.length ? ` with ${me.roles.map(roleLabel).join(", ")}` : " without a role"}.
            {me?.view_as ? ` You are viewing the app as ${roleLabel(me.view_as)}; switch the navbar back to “My roles” to manage it.` : " Ask an existing admin to grant you the Admin role."}
          </>} />
      </div>
    ) : <ErrorState error={admin.error} title="The admin view could not load" onRetry={admin.reload} />;
  } else if (!view) {
    body = (
      <div className="grid gap-4 xl:grid-cols-[2fr_1fr]" role="status" aria-label="Loading the admin view…">
        <SkeletonCard lines={8} /><SkeletonCard lines={5} /><SkeletonCard lines={6} /><SkeletonCard lines={4} />
      </div>
    );
  } else {
    body = (
      <div className="space-y-4">
        {kiosk && <Note tone="warning"><TriangleAlert size={13} className="mr-1 inline" aria-hidden />Kiosk mode: this deployment is read-only, so every change below answers 503.</Note>}
        {note && <Note>{note}</Note>}
        <div className="grid gap-4 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
          <Card title="Role grants" icon={<KeyRound size={16} />} delay={1} testId="grants-card"
            subtitle="In-app roles decide which screens and actions each user gets. Every grant and revoke needs a reason and lands in the audit log.">
            <div className="space-y-3">
              <DataTable columns={grantCols} rows={view.grants} rowKey={(g) => `${g.email}|${g.role}`} maxHeight={380} caption="Role grants" testId="grants-table"
                initialSort={{ key: "email", dir: "asc" }}
                empty={<EmptyState compact title="No in-app grants" message="Only the bootstrap admins have access until someone is granted a role." />} />
              <GrantForm roles={roles} disabled={disabled} whyNot={whyNot}
                onGranted={(g) => after(`Granted ${roleLabel(g.role)} to ${g.email}.`, g.email === me?.email?.toLowerCase())} />
            </div>
          </Card>
          <div className="space-y-4">
            <Card title="Bootstrap admins" icon={<ShieldCheck size={16} />} delay={2} testId="bootstrap-card"
              subtitle="Admins from the deployment itself. They are not stored in the role table and cannot be revoked here; change the deployment to remove one.">
              {view.bootstrap_admins.length === 0 ? (
                <p className="text-ui-xs text-muted-foreground">None configured.</p>
              ) : (
                <ul className="space-y-1.5" data-testid="bootstrap-list">
                  {view.bootstrap_admins.map((b) => (
                    <li key={`${b.email}-${b.source}`} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border/70 px-2.5 py-1.5">
                      <span className="font-mono text-ui-xs">{b.email}</span>
                      <span className="text-ui-2xs text-muted-foreground">{BOOTSTRAP_LABEL[b.source] ?? b.source}</span>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
            <Card title="View as role (demos)" icon={<Eye size={16} />} delay={3} testId="view-as-card">
              <p className="text-ui-xs leading-relaxed text-muted-foreground">
                Real admins get a <b className="text-foreground">View as</b> selector in the top bar. Picking a role re-renders the app with that
                role's screens and buttons, and the server applies it to every request (header <span className="font-mono">X-View-As-Role</span>),
                so you can walk through Planning, Tender Operations, Sales and Business Head in one demo. The header is ignored for anyone who
                is not an admin. Choose “My roles” to come back here.
              </p>
              <p className="mt-2 text-ui-xs">{me?.view_as ? <>Viewing as <b>{roleLabel(me.view_as)}</b> now.</> : "You are using your own roles."}</p>
            </Card>
          </div>
        </div>

        <Card title="Role audit log" icon={<History size={16} />} delay={4} testId="audit-card" subtitle="Append-only: every grant and revoke with who did it and why.">
          <DataTable columns={auditCols} rows={view.audit} rowKey={(a) => String(a.audit_id)} maxHeight={320} initialSort={{ key: "at", dir: "desc" }}
            caption="Role audit log" testId="audit-table" empty={<EmptyState compact title="No role changes yet" />} />
        </Card>

        <Card title="SLA policies" icon={<Timer size={16} />} delay={4} testId="policies-card"
          subtitle="When a pending priority decision or manual-update approval gets a reminder, and when it escalates. Changes apply from the next SLA sweep.">
          {view.policies.length === 0 ? <EmptyState compact title="No SLA policies" /> : (
            <div className="overflow-x-auto rounded-lg border border-border/80">
              <table className="w-full text-ui-sm" aria-label="SLA policies" data-testid="policies-table">
                <thead className="bg-card/95 text-left text-ui-2xs uppercase tracking-wide text-muted-foreground">
                  <tr>
                    <th className="px-3 py-2 font-bold">Policy</th><th className="px-3 py-2 text-right font-bold">Remind after</th>
                    <th className="px-3 py-2 text-right font-bold">Escalate after</th><th className="px-3 py-2 font-bold">Escalates to</th>
                    <th className="px-3 py-2 font-bold">Last changed</th><th className="px-3 py-2" />
                  </tr>
                </thead>
                <tbody>
                  {view.policies.map((p) => (
                    <tr key={p.policy_key} className="border-t border-border/60" data-testid="policy-row">
                      <td className="px-3 py-2"><span className="block font-semibold">{p.label}</span><span className="font-mono text-ui-2xs text-muted-foreground">{p.policy_key}</span></td>
                      <td className="px-3 py-2 text-right font-mono">{hours(p.reminder_after_hours)}</td>
                      <td className="px-3 py-2 text-right font-mono">{hours(p.escalate_after_hours)}</td>
                      <td className="px-3 py-2 text-ui-xs">{roleLabel(p.escalate_to_role)}</td>
                      <td className="px-3 py-2 text-ui-xs text-muted-foreground"><span title={dateTime(p.updated_at)}>{ago(p.updated_at)}</span> · {p.updated_by}</td>
                      <td className="px-3 py-2 text-right">
                        <Button size="sm" variant="ghost" icon={<Pencil size={13} />} disabled={disabled} onClick={() => setPolicy(p)} aria-label={`Edit ${p.label}`}>Edit</Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>

        <div className="grid gap-4 lg:grid-cols-3">
          <ServingCard serving={view.serving} disabled={disabled} whyNot={whyNot} onDone={() => admin.reload()} />
          <JobCard job={view.job} disabled={disabled} whyNot={whyNot} onDone={() => admin.reload()} />
          <Card title="Reset demo data" icon={<RotateCcw size={16} />} delay={7} testId="reset-card" className="border-destructive/35"
            subtitle="Puts the workflow tables back to the seeded demo state: decisions, manual updates, notes, notifications and in-app role grants made since are removed.">
            <Button variant="danger" icon={<RotateCcw size={14} />} disabled={disabled} onClick={() => setResetOpen(true)} data-testid="reset-open">Reset demo data</Button>
            {whyNot && <p className="mt-2 text-ui-2xs text-muted-foreground">{whyNot}</p>}
            {resetCounts && (
              <div className="mt-3" data-testid="reset-result">
                <Note>Demo data reset.</Note>
                <ul className="mt-2 grid grid-cols-2 gap-1 text-ui-xs">
                  {Object.entries(resetCounts).map(([k, v]) => <li key={k} className="flex justify-between gap-2"><span className="font-mono">{k}</span><span className="font-mono">{qty(v)}</span></li>)}
                </ul>
              </div>
            )}
          </Card>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4" data-testid="admin-page">
      <PageHeader title="Admin & Roles" icon={<ShieldCheck size={18} />} eyebrow="Govern" meta={admin}
        why="Who may do what, how fast decisions must happen, and keeping the serving copies and the lakehouse build fresh — every change here is recorded with a reason." />
      {body}

      <ReasonDialog open={!!revoke} onClose={() => setRevoke(null)} testId="revoke-dialog" variant="danger" confirmLabel="Revoke role"
        title={revoke ? `Revoke ${roleLabel(revoke.role)} from ${revoke.email}` : ""}
        subtitle="The user loses the role's screens and actions on their next request. The last admin cannot be removed."
        placeholder="Why the role is removed (recorded in the audit log)"
        onSubmit={async (reason) => {
          if (!revoke) return null;
          const out = await apiPost<RoleGrant[]>("/admin/roles/revoke", { email: revoke.email, role: revoke.role, reason });
          after(`Revoked ${roleLabel(revoke.role)} from ${revoke.email}.`, revoke.email === me?.email?.toLowerCase());
          return out;
        }} />

      <PolicyDialog policy={policy} onClose={() => setPolicy(null)} onSaved={(p) => after(`Saved ${p.label}: remind after ${hours(p.reminder_after_hours)}, escalate after ${hours(p.escalate_after_hours)}.`)} />

      <ReasonDialog open={resetOpen} onClose={() => setResetOpen(false)} testId="reset-dialog" variant="danger" confirmLabel="Reset demo data"
        title="Reset the demo data?"
        subtitle="Every decision, manual update, note, notification and role grant made in the app is replaced by the seeded demo state."
        placeholder="Why you are resetting (recorded in the change history)"
        onSubmit={async (reason) => {
          const out = await apiPost<{ reset: boolean; counts: Record<string, number> }>("/admin/reset-demo", { reason });
          setResetCounts(out?.counts ?? {});
          after("Demo data reset to the seeded state.", true);
          return out;
        }} />
    </div>
  );
}
