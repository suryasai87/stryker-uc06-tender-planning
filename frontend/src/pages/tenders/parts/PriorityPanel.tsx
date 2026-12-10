import { CircleCheck, Gavel, History, Lock, Scale } from "lucide-react";
import { useState } from "react";
import { Card } from "../../../components/Card";
import { FIELD, LABEL, ReasonDialog } from "../../../components/Dialog";
import { PRIORITY_LABEL, PriorityBadge, REVIEW_LABEL, ROLE_LABEL, ReviewBadge, SlaBadge } from "../../../components/domain";
import { EmptyState } from "../../../components/EmptyState";
import { FactorBreakdown } from "../../../components/FactorBreakdown";
import { Button } from "../../../components/ui";
import { useAppState } from "../../../context/AppState";
import { ApiError, apiPost } from "../../../lib/api";
import { ago, dateTime, hours } from "../../../lib/format";
import type { Priority, PriorityReview, TenderDetail } from "../../../lib/types";

const PRIORITIES: Priority[] = ["P1", "P2", "P3", "P4"];

/** Explainable priority + the Business Head's confirm / override (reason ≥ 10 characters). */
export function PriorityPanel({ tenderId, review, history, writeBlock, onDecided, reload }: {
  tenderId: string;
  review: PriorityReview | null;
  history: TenderDetail["recommendation_history"];
  writeBlock: string | null;
  onDecided: (message: string) => void;
  reload: () => void;
}) {
  const { can, reference } = useAppState();
  const [dialog, setDialog] = useState<"confirm" | "override" | null>(null);
  const [choice, setChoice] = useState<Priority>("P2");

  if (!review) {
    return (
      <Card title="Priority" icon={<Scale size={16} />} testId="priority-panel">
        <EmptyState compact title="No priority review yet" message="The engine scores a tender when it is identified; this one has not been scored yet." />
      </Card>
    );
  }

  const mayDecide = can("priority.decide");
  const autoClosed = review.status === "AUTO_CLOSED";
  const pending = review.status === "PENDING_REVIEW";
  const options = (reference?.priorities.map((p) => p.code) ?? PRIORITIES).filter((p) => p !== review.effective_priority);

  /** 409 = the recommendation was recomputed meanwhile (stale cycle): refresh so the next attempt uses the new cycle. */
  const send = async (path: string, body: object) => {
    try {
      const r = await apiPost<PriorityReview>(`/priority/${encodeURIComponent(tenderId)}/${path}`, body);
      reload();
      return r;
    } catch (e) {
      if (e instanceof ApiError && e.status === 409) reload();
      throw e;
    }
  };
  const confirm = async (comment: string) => {
    const r = await send("confirm", comment ? { cycle: review.cycle, comment } : { cycle: review.cycle });
    onDecided(`Priority ${r.final_priority ?? review.recommended_priority} confirmed (cycle ${r.cycle}).`);
  };
  const override = async (reason: string) => {
    const r = await send("override", { cycle: review.cycle, priority: choice, reason });
    onDecided(`Priority overridden to ${r.final_priority ?? choice} (cycle ${r.cycle}).`);
  };
  const openOverride = () => {
    setChoice(options[0] ?? "P2");
    setDialog("override");
  };

  return (
    <Card title="Priority" icon={<Scale size={16} />} testId="priority-panel"
      subtitle="Recommended by the rules engine from value, government class, strategic flag, size, urgency and contract — the Business Head confirms or overrides it."
      actions={<span className="inline-flex items-center gap-2"><ReviewBadge status={review.status} /><SlaBadge state={review.sla.state} dueAt={review.sla.reminder_due_at} /></span>}>
      <div className="grid gap-5 xl:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]">
        <FactorBreakdown factors={review.factors} score={review.score} priority={review.recommended_priority} rules={review.rules} engine={review.engine_version} />

        <div className="space-y-4">
          <div className="grid grid-cols-3 gap-2" data-testid="priority-compare">
            {([
              ["Recommended", review.recommended_priority, true],
              ["Final", review.final_priority, false],
              ["Legacy sheet", review.legacy_priority, true],
            ] as const).map(([label, p, muted]) => (
              <div key={label} className="rounded-lg border border-border/80 bg-background/30 px-2.5 py-2">
                <div className="text-ui-2xs font-bold uppercase tracking-wide text-muted-foreground">{label}</div>
                <div className="mt-1">{p ? <PriorityBadge priority={p} long muted={muted} /> : <span className="text-ui-xs text-muted-foreground">{label === "Final" ? "not decided" : "—"}</span>}</div>
              </div>
            ))}
          </div>
          {review.legacy_priority && review.legacy_priority !== review.effective_priority && (
            <p className="text-ui-xs text-warning" data-testid="legacy-mismatch-note">
              The legacy sheet ranks this tender {PRIORITY_LABEL[review.legacy_priority]}{review.legacy_label ? ` (“${review.legacy_label}”)` : ""}; the app uses {review.effective_priority}.
            </p>
          )}

          <div className="space-y-1.5 rounded-lg border border-border/80 bg-background/30 p-3 text-ui-xs" data-testid="decision-status">
            {review.decided_at ? (
              <>
                <div className="flex flex-wrap items-center gap-1.5">
                  <CircleCheck size={13} className="text-success" />
                  <span className="font-semibold">{REVIEW_LABEL[review.status]}</span>{" "}
                  <span>by {review.decided_by}{review.decided_role ? ` (${ROLE_LABEL[review.decided_role]})` : ""}</span>{" "}
                  <span className="text-muted-foreground" title={dateTime(review.decided_at)}>{ago(review.decided_at)}</span>
                </div>
                {review.decision_reason && <p className="leading-relaxed text-muted-foreground">“{review.decision_reason}”</p>}
              </>
            ) : autoClosed ? (
              <p className="text-muted-foreground">Auto-closed by rule — the tender was lost at L1 or cancelled, so no decision is needed.</p>
            ) : (
              <>
                <div className="flex flex-wrap items-center gap-1.5">
                  <Gavel size={13} className="text-warning" />
                  <span className="font-semibold">Waiting for the Business Head</span>{" "}
                  <span className="text-muted-foreground">for {hours(review.sla.age_hours)} · cycle {review.cycle}</span>
                </div>
                <p className="text-muted-foreground">
                  {review.reminder_count > 0 ? `${review.reminder_count} reminder(s) sent${review.last_reminder_at ? `, last ${ago(review.last_reminder_at)}` : ""}. ` : ""}
                  {review.escalated_at ? `Escalated ${ago(review.escalated_at)}.` : review.sla.escalate_due_at ? `Escalates ${dateTime(review.sla.escalate_due_at)}.` : ""}
                </p>
              </>
            )}
          </div>

          {mayDecide && !autoClosed ? (
            <div className="space-y-1.5">
              <div className="flex flex-wrap gap-2">
                {pending && (
                  <Button variant="primary" icon={<CircleCheck size={14} />} onClick={() => setDialog("confirm")} disabled={!!writeBlock} title={writeBlock ?? undefined} data-testid="confirm-priority">
                    Confirm {review.recommended_priority}
                  </Button>
                )}
                <Button variant={pending ? "secondary" : "primary"} icon={<Gavel size={14} />} onClick={openOverride} disabled={!!writeBlock || !options.length}
                  title={writeBlock ?? undefined} data-testid="override-priority">
                  {pending ? "Override" : "Re-prioritise"}
                </Button>
              </div>
              {writeBlock && <p className="text-ui-2xs text-muted-foreground">{writeBlock}</p>}
            </div>
          ) : !autoClosed ? (
            <p className="flex items-start gap-1.5 text-ui-xs text-muted-foreground" data-testid="decide-locked">
              <Lock size={13} className="mt-px shrink-0" /> Only the Business Head confirms or overrides the recommended priority. Your role can see the reasoning.
            </p>
          ) : null}

          <div>
            <div className="mb-1.5 flex items-center gap-1.5 text-ui-2xs font-bold uppercase tracking-wide text-muted-foreground"><History size={12} /> Recommendation history</div>
            {history.length ? (
              <ol className="space-y-1" data-testid="recommendation-history">
                {[...history].sort((a, b) => b.cycle - a.cycle).map((r) => (
                  <li key={`${r.cycle}-${r.computed_at}`} className="flex flex-wrap items-center gap-2 text-ui-xs">
                    <span className="font-mono text-muted-foreground">cycle {r.cycle}</span>
                    <PriorityBadge priority={r.priority} />
                    <span className="num">{r.score.toFixed(0)}</span>
                    <span className="min-w-0 flex-1 truncate text-muted-foreground" title={r.trigger}>{r.trigger}</span>
                    <span className="text-ui-2xs text-muted-foreground" title={dateTime(r.computed_at)}>{ago(r.computed_at)}</span>
                  </li>
                ))}
              </ol>
            ) : <p className="text-ui-xs text-muted-foreground">No earlier recommendations.</p>}
          </div>
        </div>
      </div>

      <ReasonDialog open={dialog === "confirm"} onClose={() => setDialog(null)} required={false} label="Comment"
        title={`Confirm ${PRIORITY_LABEL[review.recommended_priority]}`} confirmLabel={`Confirm ${review.recommended_priority}`} testId="confirm-dialog"
        subtitle={`Final priority becomes the engine's recommendation (score ${review.score.toFixed(0)}, cycle ${review.cycle}).`}
        placeholder="Optional note for the record" onSubmit={confirm} />

      <ReasonDialog open={dialog === "override"} onClose={() => setDialog(null)} required minLength={10}
        title={pending ? "Override the recommended priority" : "Re-prioritise this tender"} confirmLabel={`Override to ${choice}`} testId="override-dialog"
        subtitle={`Engine recommends ${review.recommended_priority} (score ${review.score.toFixed(0)}). The reason is stored in the change history.`}
        placeholder="Why this tender needs a different priority" onSubmit={override}>
        <label className="block space-y-1">
          <span className={LABEL}>New priority</span>
          <select name="priority" className={FIELD} value={choice} onChange={(e) => setChoice(e.target.value as Priority)} data-testid="override-priority-select">
            {options.map((p) => <option key={p} value={p}>{PRIORITY_LABEL[p]}</option>)}
          </select>
        </label>
      </ReasonDialog>
    </Card>
  );
}
