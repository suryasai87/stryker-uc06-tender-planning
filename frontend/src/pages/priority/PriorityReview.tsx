import { AnimatePresence, motion } from "framer-motion";
import { CheckCircle2, ChevronDown, ChevronRight, Gavel, ListOrdered, Lock, RefreshCw, Timer, TriangleAlert, X } from "lucide-react";
import { ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { Dialog, FIELD, LABEL, ReasonDialog, WriteError } from "../../components/Dialog";
import {
  GovtBadge, Inr, L1Badge, PRIORITY_LABEL, PriorityBadge, ReviewBadge, ROLE_LABEL, SlaBadge, StageBadge, StrategicStar,
} from "../../components/domain";
import { EmptyState } from "../../components/EmptyState";
import { ErrorState } from "../../components/ErrorState";
import { FactorBreakdown } from "../../components/FactorBreakdown";
import { PageHeader } from "../../components/PageHeader";
import { SkeletonCard } from "../../components/Skeleton";
import { Button, Segmented } from "../../components/ui";
import { useAppState } from "../../context/AppState";
import { useApi } from "../../hooks/useApi";
import { apiPost } from "../../lib/api";
import { ago, dateTime, hours, qty, until } from "../../lib/format";
import type { Priority, PriorityQueue, PriorityQueueItem, PriorityReview as ReviewResult, RecomputeResult, SlaPolicy } from "../../lib/types";

type Filter = "pending" | "reminder_due" | "escalated" | "decided" | "auto_closed" | "all";

/** The queue endpoint filters pending / decided / all; the finer tabs narrow the pending or full list client-side. */
const FILTER_API: Record<Filter, "pending" | "decided" | "all"> = {
  pending: "pending", reminder_due: "pending", escalated: "pending", decided: "decided", auto_closed: "all", all: "all",
};
const PRIORITIES: Priority[] = ["P1", "P2", "P3", "P4"];
const LEVEL: Record<Priority, number> = { P1: 1, P2: 2, P3: 3, P4: 4 };
const SLA_RANK: Record<string, number> = { ESCALATED: 0, REMINDED: 1, REMINDER_DUE: 2, ON_TRACK: 3, DECIDED: 4, NOT_APPLICABLE: 5 };

const EMPTY_TEXT: Record<Filter, [string, string]> = {
  pending: ["Nothing waiting for a decision", "Every current recommendation has a Business Head decision."],
  reminder_due: ["No decision is past its reminder", "Every pending review is inside its reminder window."],
  escalated: ["No escalated decisions", "No pending review has passed its escalation threshold."],
  decided: ["No decisions yet", "Confirmed and overridden priorities appear here with who decided, when and why."],
  auto_closed: ["No auto-closed reviews", "Tenders lost at L1 or cancelled close automatically at P4 (rule R2)."],
  all: ["The queue is empty", "No tender has a priority recommendation yet. Recompute to score the pipeline."],
};

function matchesFilter(i: PriorityQueueItem, f: Filter): boolean {
  switch (f) {
    case "pending": return i.status === "PENDING_REVIEW";
    case "reminder_due": return i.status === "PENDING_REVIEW" && (i.sla.state === "REMINDER_DUE" || i.sla.state === "REMINDED");
    case "escalated": return i.status === "PENDING_REVIEW" && i.sla.state === "ESCALATED";
    case "decided": return i.status === "CONFIRMED" || i.status === "OVERRIDDEN";
    case "auto_closed": return i.status === "AUTO_CLOSED";
    default: return true;
  }
}

/** Pending first (most overdue SLA, then priority, then value); decided ones newest decision first. */
function sortItems(items: PriorityQueueItem[]): PriorityQueueItem[] {
  return [...items].sort((a, b) => {
    const pa = a.status === "PENDING_REVIEW" ? 0 : 1;
    const pb = b.status === "PENDING_REVIEW" ? 0 : 1;
    if (pa !== pb) return pa - pb;
    if (pa === 0) {
      return (SLA_RANK[a.sla.state] ?? 9) - (SLA_RANK[b.sla.state] ?? 9)
        || b.sla.overdue_hours - a.sla.overdue_hours
        || LEVEL[a.recommended_priority] - LEVEL[b.recommended_priority]
        || b.estimated_value_inr - a.estimated_value_inr;
    }
    return String(b.decided_at ?? b.recommended_at).localeCompare(String(a.decided_at ?? a.recommended_at));
  });
}

const isDecided = (i: PriorityQueueItem) => i.status === "CONFIRMED" || i.status === "OVERRIDDEN";
const policyPriority = (key: string): Priority | null => {
  const p = key.replace("PRIORITY_", "");
  return (PRIORITIES as string[]).includes(p) ? (p as Priority) : null;
};

function Count({ n }: { n: number | undefined }) {
  return <>{" "}<span className="font-mono opacity-80">{n ?? 0}</span></>;
}

/** SLA thresholds the queue is measured against (admin-editable in Admin → SLA policies). */
function PolicyStrip({ policies }: { policies: SlaPolicy[] }) {
  const priority = policies.filter((p) => policyPriority(p.policy_key));
  const list = priority.length ? priority : policies;
  if (!list.length) return null;
  return (
    <div className="glass mb-4 flex flex-wrap items-center gap-2 rounded-xl px-3 py-2" data-testid="sla-policy-strip">
      <span className="mr-1 flex items-center gap-1.5 text-ui-2xs font-bold uppercase tracking-wide text-muted-foreground"><Timer size={13} /> Decision SLA</span>
      {list.map((p) => {
        const pr = policyPriority(p.policy_key);
        return (
          <span key={p.policy_key} data-testid="sla-policy" data-policy={p.policy_key} title={`${p.label} · updated by ${p.updated_by}`}
            className="inline-flex items-center gap-1.5 rounded-full border border-border bg-card/50 px-2.5 py-0.5 text-ui-xs">
            {pr ? <PriorityBadge priority={pr} /> : <span className="font-semibold">{p.label}</span>}
            <span>remind <span className="font-mono font-semibold">{qty(p.reminder_after_hours)} h</span></span>
            <span className="text-muted-foreground">·</span>
            <span>escalate <span className="font-mono font-semibold">{qty(p.escalate_after_hours)} h</span> → {ROLE_LABEL[p.escalate_to_role] ?? p.escalate_to_role}</span>
          </span>
        );
      })}
    </div>
  );
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-ui-2xs font-semibold uppercase tracking-wide text-muted-foreground">{label}</dt>
      <dd className="mt-1 flex flex-wrap items-center gap-1.5">{children}</dd>
    </div>
  );
}

function SlaDetail({ item }: { item: PriorityQueueItem }) {
  const s = item.sla;
  const rows: [string, ReactNode][] = [
    ["Review requested", dateTime(item.requested_at)],
    ["Reminder due", s.reminder_due_at ? <span>{dateTime(s.reminder_due_at)} · {until(s.reminder_due_at)}</span> : "—"],
    ["Escalates", s.escalate_due_at ? <span>{dateTime(s.escalate_due_at)} · {until(s.escalate_due_at)}</span> : "—"],
    ["Reminders sent", <span>{item.reminder_count}{item.last_reminder_at ? ` · last ${ago(item.last_reminder_at)}` : ""}</span>],
    ["Escalated", item.escalated_at ? <span className="text-destructive">{ago(item.escalated_at)}</span> : "—"],
  ];
  return (
    <div className="rounded-lg border border-border/70 bg-card/40 p-3" data-testid="sla-detail">
      <div className="mb-2 flex items-center gap-1.5 text-ui-2xs font-bold uppercase tracking-wide text-muted-foreground"><Timer size={12} /> SLA clock</div>
      <dl className="space-y-1.5 text-ui-xs">
        {rows.map(([k, v]) => (
          <div key={k} className="flex justify-between gap-3">
            <dt className="text-muted-foreground">{k}</dt>
            <dd className="text-right font-mono">{v}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

function QueueItem({ item, index, canDecide, expanded, onToggle, onConfirm, onOverride }: {
  item: PriorityQueueItem;
  index: number;
  canDecide: boolean;
  expanded: boolean;
  onToggle: () => void;
  onConfirm: () => void;
  onOverride: () => void;
}) {
  const pending = item.status === "PENDING_REVIEW";
  const decided = isDecided(item);
  const rec = item.recommended_priority;
  const gap = item.legacy_priority ? Math.abs(LEVEL[item.legacy_priority] - LEVEL[rec]) : 0;
  const accent = pending && item.sla.state === "ESCALATED" ? "bg-destructive" : pending && (item.sla.state === "REMINDER_DUE" || item.sla.state === "REMINDED") ? "bg-warning" : null;
  const r2 = item.rules.find((r) => r.startsWith("R2"));
  return (
    <motion.li initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.4, ease: "easeOut", delay: Math.min(index, 8) * 0.04 }}
      className="glass relative overflow-hidden rounded-xl" data-testid="queue-item" data-tender={item.tender_id} data-status={item.status}>
      {accent && <span aria-hidden className={`absolute inset-y-0 left-0 w-1 ${accent}`} />}
      <div className="space-y-3 p-4">
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1.5">
          <Link to={`/tenders/${item.tender_id}`} className="font-mono text-ui-sm font-bold text-primary hover:underline" data-testid="tender-link">{item.tender_id}</Link>
          <StrategicStar on={item.is_strategic} />
          <span className="text-ui-md font-semibold">{item.buyer_name}</span>
          <GovtBadge govtClass={item.govt_class} />
          <ReviewBadge status={item.status} />
          <span className="ml-auto flex flex-wrap items-center gap-2">
            <SlaBadge state={item.sla.state} dueAt={item.sla.reminder_due_at} />
            {pending && (
              <span className="font-mono text-ui-2xs text-muted-foreground" data-testid="sla-age">
                waiting {hours(item.sla.age_hours)}{item.sla.overdue_hours > 0 ? ` · ${hours(item.sla.overdue_hours)} past reminder` : ""}
                {item.reminder_count > 0 ? ` · ${item.reminder_count} reminder${item.reminder_count === 1 ? "" : "s"}` : ""}
                {item.escalated_at ? ` · escalated ${ago(item.escalated_at)}` : ""}
              </span>
            )}
          </span>
        </div>
        <p className="line-clamp-1 text-ui-xs text-muted-foreground">{item.tender_title} · {item.franchise}</p>

        <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6">
          <Fact label="Value"><Inr value={item.estimated_value_inr} className="text-ui-md font-semibold" /></Fact>
          <Fact label="Stage"><StageBadge stage={item.stage} /></Fact>
          <Fact label="L1 outcome"><L1Badge status={item.l1_status} /></Fact>
          <Fact label="Engine recommends">
            <PriorityBadge priority={rec} long muted={pending} title="Recommended by the priority engine" />
            <span className="font-mono text-ui-xs" data-testid="queue-score">{item.score.toFixed(0)}<span className="text-muted-foreground">/100</span></span>
          </Fact>
          <Fact label="Legacy tracker">
            {item.legacy_priority ? <PriorityBadge priority={item.legacy_priority} title={item.legacy_label ?? undefined} /> : <span className="text-ui-xs text-muted-foreground">Not in the sheet</span>}
            {gap >= 1 && (
              <span data-testid="legacy-mismatch" title={item.legacy_label ?? undefined}
                className="inline-flex items-center gap-1 rounded-md border border-warning/45 bg-warning/12 px-1.5 py-px text-ui-2xs font-bold text-warning">
                <TriangleAlert size={11} /> Legacy {item.legacy_priority} vs engine {rec} · {gap} level{gap === 1 ? "" : "s"}
              </span>
            )}
          </Fact>
          <Fact label="Final priority">
            {item.final_priority ? <PriorityBadge priority={item.final_priority} long />
              : <span className="text-ui-xs text-muted-foreground">{pending ? "Awaiting Business Head" : "—"}</span>}
          </Fact>
        </dl>

        {decided && (
          <div className="rounded-lg border border-border/70 bg-card/40 px-3 py-2 text-ui-xs" data-testid="decision">
            <span className="font-semibold">{item.status === "CONFIRMED" ? "Confirmed" : "Overridden"} as {item.final_priority ? PRIORITY_LABEL[item.final_priority] : "—"}</span>
            {" "}by {item.decided_by ?? "—"}{item.decided_role ? ` (${ROLE_LABEL[item.decided_role]})` : ""}
            {item.decided_at && <> · <span title={dateTime(item.decided_at)}>{ago(item.decided_at)}</span></>}
            {item.decision_reason && <p className="mt-0.5 leading-relaxed text-muted-foreground">“{item.decision_reason}”</p>}
          </div>
        )}
        {item.status === "AUTO_CLOSED" && (
          <p className="text-ui-xs text-muted-foreground" data-testid="auto-closed-note">
            No decision needed — {r2 ?? "the L1 outcome closed this review"}. Stock reserved for it is released to other tenders.
          </p>
        )}

        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" variant="ghost" onClick={onToggle} aria-expanded={expanded} data-testid="toggle-factors"
            icon={expanded ? <ChevronDown size={13} /> : <ChevronRight size={13} />}>
            Why {rec}? Score breakdown
          </Button>
          {canDecide && pending && (
            <>
              <Button size="sm" variant="primary" icon={<CheckCircle2 size={13} />} onClick={onConfirm} data-testid="confirm-btn">Confirm {rec}</Button>
              <Button size="sm" icon={<Gavel size={13} />} onClick={onOverride} data-testid="override-btn">Override</Button>
            </>
          )}
          {canDecide && decided && <Button size="sm" icon={<Gavel size={13} />} onClick={onOverride} data-testid="reprioritise-btn">Re-prioritise</Button>}
          <span className="ml-auto font-mono text-ui-2xs text-muted-foreground">cycle {item.cycle} · {item.engine_version}</span>
        </div>

        <AnimatePresence initial={false}>
          {expanded && (
            <motion.div key="why" initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: "auto" }} exit={{ opacity: 0, height: 0 }}
              transition={{ duration: 0.3, ease: "easeInOut" }} className="overflow-hidden">
              <div className="grid gap-4 border-t border-border/70 pt-3 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
                <FactorBreakdown factors={item.factors} score={item.score} priority={rec} rules={item.rules} engine={item.engine_version} />
                <SlaDetail item={item} />
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </motion.li>
  );
}

/** Override / re-prioritise: a priority different from the recommendation plus a reason (≥ 10 characters). */
function OverrideDialog({ item, open, onClose, onDone }: {
  item: PriorityQueueItem | null;
  open: boolean;
  onClose: () => void;
  onDone: (r: ReviewResult, item: PriorityQueueItem) => void;
}) {
  const [priority, setPriority] = useState<Priority | "">("");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const itemKey = item ? `${item.tender_id}:${item.cycle}` : null;
  useEffect(() => {
    if (open) {
      setPriority(""); setReason(""); setError(null); setBusy(false);
    }
  }, [open, itemKey]);
  if (!item) return null;
  const rec = item.recommended_priority;
  const decided = isDecided(item);
  const sameAsRec = priority === rec;
  const sameAsFinal = decided && priority !== "" && priority === item.final_priority;
  const reasonOk = reason.trim().length >= 10;
  const valid = priority !== "" && !sameAsRec && !sameAsFinal && reasonOk;
  const submit = async () => {
    if (!valid) return;
    setBusy(true);
    setError(null);
    try {
      const r = await apiPost<ReviewResult>(`/priority/${encodeURIComponent(item.tender_id)}/override`, { cycle: item.cycle, priority, reason: reason.trim() });
      onDone(r, item);
      onClose();
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog open={open} onClose={onClose} testId="override-dialog"
      title={`${decided ? "Re-prioritise" : "Override"} ${item.tender_id}`}
      subtitle={<>{item.buyer_name} · engine recommends {PRIORITY_LABEL[rec]} (score {item.score.toFixed(0)}/100){decided && item.final_priority ? ` · final today ${item.final_priority}` : ""}</>}
      footer={<>
        <Button onClick={onClose} disabled={busy}>Cancel</Button>
        <Button variant="primary" onClick={submit} disabled={busy || !valid} data-testid="override-dialog-submit">{busy ? "Saving…" : "Record override"}</Button>
      </>}>
      <label className="block space-y-1">
        <span className={LABEL}>Final priority</span>
        <select name="priority" className={FIELD} value={priority} onChange={(e) => setPriority(e.target.value as Priority | "")} data-testid="override-priority">
          <option value="">Choose a priority…</option>
          {PRIORITIES.map((p) => (
            <option key={p} value={p} disabled={p === rec}>{PRIORITY_LABEL[p]}{p === rec ? " (engine recommendation — use Confirm)" : ""}</option>
          ))}
        </select>
        {sameAsRec && <span className="block text-ui-2xs text-warning" data-testid="override-hint">That is the engine's recommendation — an override must choose a different priority.</span>}
        {sameAsFinal && <span className="block text-ui-2xs text-warning" data-testid="override-hint">{priority} is already the final priority.</span>}
      </label>
      <label className="block space-y-1">
        <span className={LABEL}>Reason (required, min 10 characters)</span>
        <textarea name="reason" className={`${FIELD} min-h-[90px]`} value={reason} onChange={(e) => setReason(e.target.value)} data-testid="override-reason"
          placeholder="Why the business priority differs from the recommendation (recorded in the change history)" />
      </label>
      <p className="text-ui-2xs leading-relaxed text-muted-foreground">
        The decision is stamped with your identity, role and time, written to the change history and drives the priority-aware stock allocation.
      </p>
      <WriteError error={error} />
    </Dialog>
  );
}

export default function PriorityReview() {
  const { me, can, identityKey } = useAppState();
  const [filter, setFilter] = useState<Filter>("pending");
  const queue = useApi<PriorityQueue>(`/priority/queue?status=${FILTER_API[filter]}`, [identityKey]);
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set());
  const [act, setAct] = useState<{ kind: "confirm" | "override"; item: PriorityQueueItem } | null>(null);
  const [open, setOpen] = useState(false);
  const [decision, setDecision] = useState<{ review: ReviewResult; buyer: string } | null>(null);
  const [recomputeOpen, setRecomputeOpen] = useState(false);
  const [recompute, setRecompute] = useState<RecomputeResult | null>(null);
  const bannerRef = useRef<HTMLDivElement | null>(null);

  const canDecide = can("priority.decide");
  const canRecompute = can("priority.recompute");
  const data = queue.data;
  const counts = data?.counts;
  const items = useMemo(() => (data ? sortItems(data.items.filter((i) => matchesFilter(i, filter))) : []), [data, filter]);

  useEffect(() => {
    if (decision || recompute) {
      bannerRef.current?.scrollIntoView?.({ block: "nearest", behavior: "smooth" });
    }
  }, [decision, recompute]);

  const toggle = (id: string) => setExpanded((s) => {
    const n = new Set(s);
    if (n.has(id)) n.delete(id); else n.add(id);
    return n;
  });
  const start = (kind: "confirm" | "override", item: PriorityQueueItem) => { setAct({ kind, item }); setOpen(true); };
  const recorded = (review: ReviewResult, item: PriorityQueueItem) => {
    setDecision({ review, buyer: item.buyer_name });
    queue.reload();
  };

  const options: { value: Filter; label: ReactNode; title?: string }[] = [
    { value: "pending", label: <>Pending<Count n={counts?.pending} /></>, title: "Waiting for a Business Head decision" },
    { value: "reminder_due", label: <>Reminder due<Count n={counts?.reminder_due} /></>, title: "Pending past the reminder threshold" },
    { value: "escalated", label: <>Escalated<Count n={counts?.escalated} /></>, title: "Pending past the escalation threshold" },
    { value: "decided", label: <>Decided<Count n={counts?.decided} /></>, title: "Confirmed or overridden" },
    { value: "auto_closed", label: <>Auto-closed<Count n={counts?.auto_closed} /></>, title: "L1 lost or cancelled (rule R2)" },
    { value: "all", label: "All" },
  ];

  let body: ReactNode;
  if (queue.error && !data) {
    body = <ErrorState error={queue.error} title="The priority queue could not load" onRetry={queue.reload} />;
  } else if (!data || (queue.loading && items.length === 0)) {
    body = <div className="space-y-3">{[0, 1, 2].map((i) => <SkeletonCard key={i} lines={3} />)}</div>;
  } else if (items.length === 0) {
    const [t, m] = EMPTY_TEXT[filter];
    body = <EmptyState title={t} message={m} icon={<ListOrdered size={22} />} />;
  } else {
    body = (
      <ul className={`space-y-3 transition-opacity ${queue.loading ? "opacity-60" : ""}`} aria-busy={queue.loading} data-testid="priority-queue">
        {items.map((item, i) => (
          <QueueItem key={`${item.tender_id}:${item.cycle}`} item={item} index={i} canDecide={canDecide}
            expanded={expanded.has(item.tender_id)} onToggle={() => toggle(item.tender_id)}
            onConfirm={() => start("confirm", item)} onOverride={() => start("override", item)} />
        ))}
      </ul>
    );
  }

  const confirmItem = act?.kind === "confirm" ? act.item : null;
  const roleText = me?.roles.length ? me.roles.map((r) => ROLE_LABEL[r]).join(", ") : "a read-only viewer";

  return (
    <div>
      <PageHeader title="Priority review" eyebrow="Business Head decisions" icon={<ListOrdered size={18} />} meta={queue}
        why="The engine scores every tender on value, government class, strategic importance, size, urgency and rate contract, and recommends P1–P4. A Business Head confirms it or overrides it with a reason — against an SLA with reminders and escalation — and the final priority drives stock allocation."
        actions={canRecompute ? (
          <Button variant="secondary" icon={<RefreshCw size={14} />} onClick={() => setRecomputeOpen(true)} data-testid="recompute-btn">Recompute recommendations</Button>
        ) : undefined} />

      {data && <PolicyStrip policies={data.policies} />}

      {me && !canDecide && (
        <div role="note" data-testid="readonly-note" className="mb-4 flex items-start gap-2 rounded-lg border border-info/35 bg-info/10 px-3 py-2 text-ui-xs leading-relaxed">
          <Lock size={14} className="mt-0.5 shrink-0 text-info" />
          <span>
            Read-only for {roleText}. Only a <span className="font-semibold">Business Head</span> confirms or overrides a recommended priority — the server enforces it.
            {canRecompute ? " You can recompute the recommendations after tender data changes; a changed priority opens a new review cycle for the Business Head." : ""}
          </span>
        </div>
      )}

      <div ref={bannerRef}>
        <AnimatePresence>
          {decision && (
            <motion.div key="decision" initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.4, ease: "easeOut" }}
              role="status" data-testid="decision-banner"
              className="mb-4 flex items-start gap-2 rounded-lg border border-success/40 bg-success/10 px-3 py-2 text-ui-sm">
              <CheckCircle2 size={16} className="mt-0.5 shrink-0 text-success" />
              <div className="min-w-0 flex-1">
                <span className="font-semibold">{decision.review.tender_id} · {decision.buyer}</span>{" "}
                {decision.review.status === "OVERRIDDEN" ? "overridden to" : "confirmed as"}{" "}
                {decision.review.final_priority ? <PriorityBadge priority={decision.review.final_priority} long /> : "—"}
                <span className="text-muted-foreground"> by {decision.review.decided_by ?? "you"}{decision.review.decided_at ? ` · ${dateTime(decision.review.decided_at)}` : ""}</span>
                {decision.review.decision_reason && <p className="mt-0.5 text-ui-xs text-muted-foreground">“{decision.review.decision_reason}”</p>}
              </div>
              <button type="button" onClick={() => setDecision(null)} aria-label="Dismiss" className="rounded p-0.5 hover:bg-accent"><X size={14} /></button>
            </motion.div>
          )}
          {recompute && (
            <motion.div key="recompute" initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.4, ease: "easeOut" }}
              role="status" data-testid="recompute-result"
              className="mb-4 flex items-start gap-2 rounded-lg border border-info/40 bg-info/10 px-3 py-2 text-ui-sm">
              <RefreshCw size={15} className="mt-0.5 shrink-0 text-info" />
              <div className="min-w-0 flex-1">
                <span className="font-semibold">Recommendations recomputed</span> — evaluated <span className="font-mono">{qty(recompute.evaluated)}</span>,
                changed <span className="font-mono">{qty(recompute.changed)}</span>, unchanged <span className="font-mono">{qty(recompute.unchanged)}</span>.
                <p className="mt-0.5 text-ui-xs text-muted-foreground">
                  {recompute.new_cycles.length
                    ? <>Back to review: {recompute.new_cycles.map((id, i) => <span key={id}>{i > 0 && ", "}<Link to={`/tenders/${id}`} className="font-mono text-primary hover:underline">{id}</Link></span>)}</>
                    : "No recommended priority changed — every decision stands."}
                </p>
              </div>
              <button type="button" onClick={() => setRecompute(null)} aria-label="Dismiss" className="rounded p-0.5 hover:bg-accent"><X size={14} /></button>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      <div className="mb-3 flex flex-wrap items-center gap-2">
        <Segmented label="Review status" value={filter} options={options} onChange={setFilter} />
        {queue.loading && data && <span className="text-ui-2xs text-muted-foreground" role="status">Refreshing…</span>}
      </div>

      {body}

      <ReasonDialog open={open && act?.kind === "confirm"} onClose={() => setOpen(false)} testId="confirm-dialog"
        title={confirmItem ? `Confirm ${confirmItem.recommended_priority} for ${confirmItem.tender_id}` : "Confirm priority"}
        subtitle={confirmItem?.buyer_name}
        label="Comment" required={false} confirmLabel={confirmItem ? `Confirm ${confirmItem.recommended_priority}` : "Confirm"}
        placeholder="Optional — e.g. agreed with the regional sales head"
        onSubmit={async (text) => {
          if (!confirmItem) return;
          const r = await apiPost<ReviewResult>(`/priority/${encodeURIComponent(confirmItem.tender_id)}/confirm`, { cycle: confirmItem.cycle, comment: text || null });
          recorded(r, confirmItem);
        }}>
        {confirmItem && (
          <p className="text-ui-sm leading-relaxed">
            The engine recommends <PriorityBadge priority={confirmItem.recommended_priority} long /> with a score of{" "}
            <span className="font-mono font-semibold">{confirmItem.score.toFixed(0)}/100</span>. Confirming makes it the final priority and stops the SLA clock.
          </p>
        )}
      </ReasonDialog>

      <OverrideDialog item={act?.kind === "override" ? act.item : null} open={open && act?.kind === "override"} onClose={() => setOpen(false)} onDone={recorded} />

      <ReasonDialog open={recomputeOpen} onClose={() => setRecomputeOpen(false)} testId="recompute-dialog"
        title="Recompute priority recommendations" subtitle="Re-scores every tender with the current data and rules."
        label="Reason" required={false} confirmLabel="Recompute" placeholder="Optional — e.g. HITES bid opening date moved"
        onSubmit={async (text) => {
          const r = await apiPost<RecomputeResult>("/priority/recompute", { reason: text || null });
          setRecompute(r);
          queue.reload();
        }}>
        <p className="text-ui-sm leading-relaxed text-muted-foreground">
          A tender whose recommended priority changes opens a new review cycle and goes back to the Business Head; unchanged decisions stand.
        </p>
      </ReasonDialog>
    </div>
  );
}
