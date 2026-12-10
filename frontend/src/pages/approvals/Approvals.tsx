import { AnimatePresence, motion } from "framer-motion";
import { ArrowRight, Check, CheckCircle2, ClipboardCheck, Hand, Lock, Paperclip, ShieldCheck, Undo2, X, XCircle } from "lucide-react";
import { ReactNode, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { Card } from "../../components/Card";
import { Column, DataTable } from "../../components/DataTable";
import { LABEL, ReasonDialog } from "../../components/Dialog";
import { ROLE_LABEL, SlaBadge } from "../../components/domain";
import { EmptyState } from "../../components/EmptyState";
import { ErrorState } from "../../components/ErrorState";
import { PageHeader } from "../../components/PageHeader";
import { SkeletonCard } from "../../components/Skeleton";
import { StatusChip } from "../../components/StatusChip";
import { Button, Segmented } from "../../components/ui";
import { useAppState } from "../../context/AppState";
import { useApi } from "../../hooks/useApi";
import { apiPost, withQuery } from "../../lib/api";
import { ago, dateTime, hours, humanize } from "../../lib/format";
import type { ApprovalsView, ManualEntity, ManualFieldSpec, ManualStatus, ManualUpdate, Role } from "../../lib/types";

type Tab = ManualStatus | "ALL";
type ActKind = "approve" | "reject" | "withdraw";

const ENTITY_LABEL: Record<ManualEntity, string> = { POSITION: "Tender line", SHIPMENT: "Shipment", ORDER_LINE: "Order line" };
const OVERDUE = new Set(["REMINDER_DUE", "REMINDED", "ESCALATED"]);
const STATUS_TONE = { PENDING: "warning", APPROVED: "success", REJECTED: "danger", WITHDRAWN: "neutral" } as const;
const VERB: Record<ManualStatus, string> = { PENDING: "Requested", APPROVED: "Approved", REJECTED: "Rejected", WITHDRAWN: "Withdrawn" };

const roleLabel = (r: string | null | undefined) => (r ? ROLE_LABEL[r as Role] ?? humanize(r) : "—");

/** "TND-2026-0001:2" → "Tender line 2", "5033117" → "Shipment #5033117", order lines → "Order line <trace id>". */
function entityText(mu: ManualUpdate): string {
  if (mu.entity_type === "POSITION") {
    const [, line] = mu.entity_key.split(":");
    return `${ENTITY_LABEL.POSITION} ${line ?? mu.entity_key}`;
  }
  if (mu.entity_type === "SHIPMENT") return `${ENTITY_LABEL.SHIPMENT} #${mu.entity_key}`;
  return `${ENTITY_LABEL.ORDER_LINE} ${mu.entity_key}`;
}

function RequestCard({ mu, index, onAct }: { mu: ManualUpdate; index: number; onAct: (kind: ActKind, mu: ManualUpdate) => void }) {
  const pending = mu.status === "PENDING";
  const overdue = pending && OVERDUE.has(mu.sla.state);
  return (
    <motion.li initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.4, ease: "easeOut", delay: Math.min(index, 8) * 0.04 }}
      className="glass relative overflow-hidden rounded-xl" data-testid="approval-item" data-request={mu.request_id} data-overdue={overdue ? "true" : undefined}>
      {overdue && <span aria-hidden className={`absolute inset-y-0 left-0 w-1 ${mu.sla.state === "ESCALATED" ? "bg-destructive" : "bg-warning"}`} />}
      <div className="space-y-2.5 p-4">
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1.5">
          <span className="font-mono text-ui-sm font-bold">{mu.request_id}</span>
          <StatusChip status={mu.status} tone={STATUS_TONE[mu.status]} />
          <span className="text-ui-sm font-semibold">{entityText(mu)} · {mu.field_label}</span>
          <Link to={`/tenders/${mu.tender_id}`} className="font-mono text-ui-xs font-semibold text-primary hover:underline" data-testid="tender-link">{mu.tender_id}</Link>
          <span className="ml-auto flex flex-wrap items-center gap-2">
            {pending && <SlaBadge state={mu.sla.state} dueAt={mu.sla.reminder_due_at} />}
            {overdue && (
              <span data-testid="overdue-chip" className="rounded-md border border-warning/45 bg-warning/12 px-1.5 py-px font-mono text-ui-2xs font-bold text-warning">
                {hours(mu.sla.overdue_hours)} past reminder
              </span>
            )}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-ui-sm" data-testid="value-change">
          <span className={LABEL}>Current (system)</span>
          <span className="rounded bg-muted px-2 py-0.5 font-mono" data-testid="current-value">{mu.current_value ?? "—"}</span>
          <ArrowRight size={14} className="text-muted-foreground" aria-label="changes to" />
          <span className="rounded bg-primary/12 px-2 py-0.5 font-mono font-semibold text-primary" data-testid="new-value">{mu.new_value}</span>
          <span className="font-mono text-ui-2xs text-muted-foreground">{mu.field}</span>
        </div>

        <p className="text-ui-xs leading-relaxed"><span className="font-semibold text-muted-foreground">Reason · </span>“{mu.reason}”</p>
        {mu.evidence_ref && (
          <p className="flex items-center gap-1.5 text-ui-xs text-muted-foreground" data-testid="evidence"><Paperclip size={12} /> Evidence: <span className="text-foreground">{mu.evidence_ref}</span></p>
        )}

        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-ui-xs text-muted-foreground">
          <span data-testid="maker">
            Requested by <span className="font-semibold text-foreground">{mu.requested_by}</span> ({roleLabel(mu.requested_role)}) ·{" "}
            <span title={dateTime(mu.requested_at)}>{ago(mu.requested_at)}</span>
          </span>
          {pending && <span className="font-mono">age {hours(mu.age_hours)}</span>}
          {mu.reviewed_by && mu.status !== "PENDING" && (
            <span data-testid="checker">
              {VERB[mu.status]} by <span className="font-semibold text-foreground">{mu.reviewed_by}</span> ({roleLabel(mu.reviewed_role)})
              {mu.reviewed_at && <> · <span title={dateTime(mu.reviewed_at)}>{ago(mu.reviewed_at)}</span></>}
              {mu.review_comment && <> — “{mu.review_comment}”</>}
            </span>
          )}
        </div>

        {(mu.can_approve || mu.can_withdraw || mu.why_not) && (
          <div className="flex flex-wrap items-center gap-2 pt-0.5">
            {mu.can_approve && (
              <>
                <Button size="sm" variant="primary" icon={<Check size={13} />} onClick={() => onAct("approve", mu)} data-testid="approve-btn">Approve</Button>
                <Button size="sm" variant="danger" icon={<XCircle size={13} />} onClick={() => onAct("reject", mu)} data-testid="reject-btn">Reject</Button>
              </>
            )}
            {mu.can_withdraw && <Button size="sm" icon={<Undo2 size={13} />} onClick={() => onAct("withdraw", mu)} data-testid="withdraw-btn">Withdraw</Button>}
            {!mu.can_approve && mu.why_not && (
              <span className="inline-flex items-start gap-1.5 text-ui-xs text-muted-foreground" data-testid="why-not"><Lock size={12} className="mt-0.5 shrink-0" />{mu.why_not}</span>
            )}
          </div>
        )}
      </div>
    </motion.li>
  );
}

function HowItWorksCard({ fields, reminder, escalate, escalateTo }: { fields: ManualFieldSpec[]; reminder?: number; escalate?: number; escalateTo?: Role }) {
  const steps: [ReactNode, string, ReactNode][] = [
    [<Hand size={14} />, "Maker requests", "Planning corrects a fulfilled quantity or planned branch; Tender Operations corrects a shipment status, delivered date or invoice number — only where the JDE or carrier integration is missing or late."],
    [<ShieldCheck size={14} />, "Checker decides", "A Business Head or Planning user approves, or rejects with a comment. Never the maker: segregation of duties is enforced by the server."],
    [<CheckCircle2 size={14} />, "Applied as an overlay", "The approved value shows with a “manual” tag. The JDE value stays underneath, and the change history records who, when, old → new and why."],
    [<ClipboardCheck size={14} />, "Measured against an SLA", reminder !== undefined && escalate !== undefined
      ? <>Pending requests are reminded after <span className="font-mono">{reminder} h</span> and escalated to {escalateTo ? ROLE_LABEL[escalateTo] : "the Business Head"} after <span className="font-mono">{escalate} h</span>.</>
      : "Pending requests are reminded and escalated by the SLA check."],
  ];
  const columns: Column<ManualFieldSpec>[] = [
    { key: "label", header: "Field", render: (f) => <span><span className="font-semibold">{f.label}</span> <span className="font-mono text-ui-2xs text-muted-foreground">{f.field}</span></span> },
    { key: "entity_type", header: "Record", render: (f) => ENTITY_LABEL[f.entity_type] },
    { key: "roles", header: "Who can request", sortable: false, render: (f) => f.roles.map((r) => ROLE_LABEL[r]).join(", ") },
    { key: "help", header: "When to use it", sortable: false, render: (f) => <span className="text-muted-foreground">{f.help}</span> },
  ];
  return (
    <Card title="How controlled manual updates work" icon={<ShieldCheck size={16} />} delay={2} testId="approvals-explainer"
      subtitle="Some facts never reach JDE on time (dealer consignments, carriers without integration, manual invoice books). Instead of editing a spreadsheet, a maker requests the correction and a different person approves it.">
      <ol className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
        {steps.map(([icon, title, text], i) => (
          <li key={title} className="rounded-lg border border-border/70 bg-card/40 p-3">
            <div className="flex items-center gap-2 text-ui-sm font-bold">
              <span className="grid h-6 w-6 place-items-center rounded-full bg-primary/12 font-mono text-ui-2xs text-primary">{i + 1}</span>
              <span className="text-primary">{icon}</span>{title}
            </div>
            <p className="mt-1.5 text-ui-xs leading-relaxed text-muted-foreground">{text}</p>
          </li>
        ))}
      </ol>
      {fields.length > 0 && (
        <div className="mt-4">
          <h3 className="mb-2 text-ui-xs font-bold uppercase tracking-wide text-muted-foreground">Fields that can be corrected · checker: Business Head or Planning, never the maker</h3>
          <DataTable columns={columns} rows={fields} rowKey={(f) => `${f.entity_type}:${f.field}`} dense caption="Manual-update fields" testId="fields-table" maxHeight="none" />
        </div>
      )}
    </Card>
  );
}

export default function Approvals() {
  const { me, reference, can, identityKey } = useAppState();
  const [tab, setTab] = useState<Tab>("PENDING");
  const [mine, setMine] = useState(false);
  const api = useApi<ApprovalsView>(withQuery("/approvals", { status: tab, mine: mine ? "true" : null }), [identityKey]);
  const [act, setAct] = useState<{ kind: ActKind; mu: ManualUpdate } | null>(null);
  const [open, setOpen] = useState(false);
  const [result, setResult] = useState<ManualUpdate | null>(null);

  const data = api.data;
  const counts = data?.counts;
  const items = useMemo(() => {
    if (!data) return [];
    const rows = tab === "ALL" ? data.items : data.items.filter((i) => i.status === tab);
    return [...rows].sort((a, b) => {
      const pa = a.status === "PENDING" ? 0 : 1, pb = b.status === "PENDING" ? 0 : 1;
      if (pa !== pb) return pa - pb;
      return pa === 0 ? b.sla.overdue_hours - a.sla.overdue_hours || b.age_hours - a.age_hours
        : String(b.reviewed_at ?? b.requested_at).localeCompare(String(a.reviewed_at ?? a.requested_at));
    });
  }, [data, tab]);
  const policy = reference?.sla_policies.find((p) => p.policy_key === "MANUAL_UPDATE");

  const startAct = (kind: ActKind, mu: ManualUpdate) => { setAct({ kind, mu }); setOpen(true); };
  const send = (kind: ActKind) => async (text: string) => {
    if (!act) return;
    const body = kind === "reject" ? { comment: text } : { comment: text || null };
    const mu = await apiPost<ManualUpdate>(`/approvals/${encodeURIComponent(act.mu.request_id)}/${kind}`, body);
    setResult(mu);
    api.reload();
  };

  const n = (v: number | undefined) => <>{" "}<span className="font-mono opacity-80">{v ?? 0}</span></>;
  const all = counts ? counts.pending + counts.approved + counts.rejected + counts.withdrawn : undefined;
  const options: { value: Tab; label: ReactNode }[] = [
    { value: "PENDING", label: <>Pending{n(counts?.pending)}</> },
    { value: "APPROVED", label: <>Approved{n(counts?.approved)}</> },
    { value: "REJECTED", label: <>Rejected{n(counts?.rejected)}</> },
    { value: "WITHDRAWN", label: <>Withdrawn{n(counts?.withdrawn)}</> },
    { value: "ALL", label: <>All{n(all)}</> },
  ];

  let body: ReactNode;
  if (api.error && !data) {
    body = <ErrorState error={api.error} title="The approvals queue could not load" onRetry={api.reload} />;
  } else if (!data || (api.loading && items.length === 0)) {
    body = <div className="space-y-3">{[0, 1].map((i) => <SkeletonCard key={i} lines={4} />)}</div>;
  } else if (items.length === 0) {
    body = (
      <EmptyState icon={<ClipboardCheck size={22} />}
        title={tab === "PENDING" ? "Nothing waiting for a checker" : `No ${tab === "ALL" ? "" : humanize(tab).toLowerCase() + " "}requests${mine ? " of yours" : ""}`}
        message={tab === "PENDING" ? "Manual updates requested from Fulfilment & Shipments land here for a second person to approve." : "Change the status tab or the Mine filter to see other requests."} />
    );
  } else {
    body = (
      <ul className={`space-y-3 transition-opacity ${api.loading ? "opacity-60" : ""}`} aria-busy={api.loading} data-testid="approvals-list">
        {items.map((mu, i) => <RequestCard key={mu.request_id} mu={mu} index={i} onAct={startAct} />)}
      </ul>
    );
  }

  const target = act?.mu;
  const ctx = target ? `${target.request_id} · ${entityText(target)} · ${target.field_label}` : "";
  const change = target && (
    <p className="text-ui-sm leading-relaxed">
      <span className="rounded bg-muted px-1.5 font-mono">{target.current_value ?? "—"}</span> → <span className="rounded bg-primary/12 px-1.5 font-mono text-primary">{target.new_value}</span>{" "}
      <span className="text-muted-foreground">requested by {target.requested_by} ({roleLabel(target.requested_role)})</span>
    </p>
  );

  return (
    <div>
      <PageHeader title="Approvals" eyebrow="Maker-checker" icon={<ClipboardCheck size={18} />} meta={api}
        why="Controlled manual updates for facts the integrations miss: a maker requests the correction with a reason and evidence, a different checker approves or rejects it, and every step lands in the change history." />

      <AnimatePresence>
        {result && (
          <motion.div key={`${result.request_id}:${result.status}`} initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.4, ease: "easeOut" }}
            role="status" data-testid="approval-result"
            className={`mb-4 flex items-start gap-2 rounded-lg border px-3 py-2 text-ui-sm ${result.status === "APPROVED" ? "border-success/40 bg-success/10" : "border-border bg-card/60"}`}>
            {result.status === "APPROVED" ? <CheckCircle2 size={16} className="mt-0.5 shrink-0 text-success" /> : <XCircle size={16} className="mt-0.5 shrink-0 text-muted-foreground" />}
            <div className="min-w-0 flex-1">
              <span className="font-semibold">{result.request_id} {VERB[result.status].toLowerCase()}</span>
              {result.status === "APPROVED" && <> — {result.field_label} is now <span className="font-mono">{result.new_value}</span> on {result.tender_id}, tagged as a manual value.</>}
              {result.status === "REJECTED" && <> — the system value stays; the maker sees your comment.</>}
              {result.status === "WITHDRAWN" && <> — the request is closed without a change.</>}
              {result.review_comment && <p className="mt-0.5 text-ui-xs text-muted-foreground">“{result.review_comment}”</p>}
            </div>
            <button type="button" onClick={() => setResult(null)} aria-label="Dismiss" className="rounded p-0.5 hover:bg-accent"><X size={14} /></button>
          </motion.div>
        )}
      </AnimatePresence>

      <div className="mb-3 flex flex-wrap items-center gap-3">
        <Segmented label="Request status" value={tab} options={options} onChange={setTab} />
        <label className="inline-flex items-center gap-2 text-ui-xs font-semibold">
          <input type="checkbox" name="mine" checked={mine} onChange={(e) => setMine(e.target.checked)} className="h-3.5 w-3.5 accent-[hsl(var(--primary))]" data-testid="mine-toggle" />
          Mine only
        </label>
        {!!counts?.overdue && (
          <span className="inline-flex items-center gap-1 rounded-full border border-warning/45 bg-warning/12 px-2.5 py-0.5 text-ui-xs font-semibold text-warning" data-testid="overdue-count">
            {counts.overdue} overdue
          </span>
        )}
        {me && !can("manual.approve") && (
          <span className="text-ui-xs text-muted-foreground" data-testid="not-checker">Your role can request updates but not approve them.</span>
        )}
      </div>

      <div className="space-y-5">
        {body}
        <HowItWorksCard fields={data?.fields ?? reference?.manual_fields ?? []}
          reminder={policy?.reminder_after_hours} escalate={policy?.escalate_after_hours} escalateTo={policy?.escalate_to_role} />
      </div>

      <ReasonDialog open={open && act?.kind === "approve"} onClose={() => setOpen(false)} testId="approve-dialog"
        title="Approve manual update" subtitle={ctx} label="Comment" required={false} confirmLabel="Approve" onSubmit={send("approve")}
        placeholder="Optional — e.g. POD checked against the AWB">
        {change}
        <p className="text-ui-xs text-muted-foreground">The new value is applied as an overlay with manual provenance; the JDE value is kept for audit.</p>
      </ReasonDialog>
      <ReasonDialog open={open && act?.kind === "reject"} onClose={() => setOpen(false)} testId="reject-dialog"
        title="Reject manual update" subtitle={ctx} label="Comment" required minLength={10} confirmLabel="Reject" variant="danger" onSubmit={send("reject")}
        placeholder="Tell the maker why — e.g. the POD is for a different AWB">
        {change}
      </ReasonDialog>
      <ReasonDialog open={open && act?.kind === "withdraw"} onClose={() => setOpen(false)} testId="withdraw-dialog"
        title="Withdraw your request" subtitle={ctx} label="Comment" required={false} confirmLabel="Withdraw request" variant="danger" onSubmit={send("withdraw")}>
        {change}
      </ReasonDialog>
    </div>
  );
}
