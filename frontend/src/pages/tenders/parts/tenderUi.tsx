// Page-local building blocks shared by the Tenders list and the Tender detail page.
import { motion } from "framer-motion";
import { Hand, Receipt, TriangleAlert, Truck } from "lucide-react";
import { KeyboardEvent, ReactNode, useMemo, useRef } from "react";
import { PriorityBadge, REVIEW_LABEL, SlaBadge, ReviewBadge } from "../../../components/domain";
import { Tooltip } from "../../../components/Tooltip";
import { useAppState } from "../../../context/AppState";
import { pctRaw, qty } from "../../../lib/format";
import type { Priority, Stage, TenderPriorityBrief, TenderSummary } from "../../../lib/types";

export type StageGroup = "pipeline" | "active" | "closed";

/** Used until /api/reference has loaded (same grouping the reference endpoint publishes). */
const STAGE_GROUP_DEFAULT: Record<Stage, StageGroup> = {
  IDENTIFIED: "pipeline", BID_SUBMITTED: "pipeline", TECH_EVAL: "pipeline", FIN_EVAL: "pipeline",
  AWARDED: "active", IN_FULFILMENT: "active", COMPLETED: "closed", LOST: "closed", CANCELLED: "closed",
};

export const GROUP_LABEL: Record<StageGroup, string> = { pipeline: "Pipeline", active: "Active", closed: "Closed" };
export const GROUP_HINT: Record<StageGroup, string> = {
  pipeline: "Identified → financial evaluation (pre-award)",
  active: "Awarded and in fulfilment",
  closed: "Completed, lost at L1 or cancelled",
};

/** Stage → group map from /api/reference (falls back to the standard grouping). */
export function useStageGroups(): Record<Stage, StageGroup> {
  const { reference } = useAppState();
  return useMemo(() => {
    const out = { ...STAGE_GROUP_DEFAULT };
    for (const s of reference?.stages ?? []) out[s.code] = s.group;
    return out;
  }, [reference]);
}

export const PRIORITY_RANK: Record<Priority, number> = { P1: 1, P2: 2, P3: 3, P4: 4 };

const ATTENTION_SLA = new Set(["REMINDER_DUE", "REMINDED", "ESCALATED"]);

/** Something on this tender needs a person: a shortage, a late shipment, an uninvoiced line or an overdue decision. */
export function needsAttention(t: TenderSummary): boolean {
  return t.shortage_lines > 0 || t.delayed_shipments > 0 || t.uninvoiced_lines > 0
    || (!!t.priority && t.priority.status === "PENDING_REVIEW" && ATTENTION_SLA.has(t.priority.sla_state));
}

/** Effective priority; dashed outline while it is only the engine's recommendation (no Business Head decision yet). */
export function PriorityCell({ brief, long = false }: { brief: TenderPriorityBrief | null | undefined; long?: boolean }) {
  if (!brief) return <PriorityBadge priority={null} />;
  const onlyRecommended = brief.final === null;
  const title = onlyRecommended
    ? `Recommended ${brief.recommended} (score ${brief.score.toFixed(0)}) — ${brief.status === "AUTO_CLOSED" ? "auto-closed, no decision needed" : "not yet confirmed by the Business Head"}`
    : brief.final !== brief.recommended
      ? `Business Head chose ${brief.final} (engine recommended ${brief.recommended}, score ${brief.score.toFixed(0)})`
      : `Confirmed ${brief.final} (score ${brief.score.toFixed(0)})`;
  return (
    <span className="inline-flex items-center gap-1" data-testid="priority-cell" data-recommended-only={onlyRecommended ? "true" : undefined}>
      <PriorityBadge priority={brief.effective} muted={onlyRecommended} long={long} title={title} />
      {onlyRecommended && brief.status !== "AUTO_CLOSED" && <span className="text-ui-2xs text-muted-foreground">rec.</span>}
    </span>
  );
}

/** Review status; pending decisions show their SLA state instead. */
export function ReviewCell({ brief }: { brief: TenderPriorityBrief | null | undefined }) {
  if (!brief) return <span className="text-muted-foreground">—</span>;
  if (brief.status === "PENDING_REVIEW") {
    return (
      <span className="inline-flex flex-col items-start gap-0.5" title={REVIEW_LABEL[brief.status]}>
        <ReviewBadge status={brief.status} />
        {brief.sla_state !== "ON_TRACK" && <SlaBadge state={brief.sla_state} />}
      </span>
    );
  }
  return <ReviewBadge status={brief.status} />;
}

/** Thin progress bar with the percentage (0–100). */
export function FulfilmentBar({ pct, muted = false, width = 96, label }: { pct: number | null | undefined; muted?: boolean; width?: number; label?: string }) {
  if (pct === null || pct === undefined || muted) return <span className="text-muted-foreground">—</span>;
  const w = Math.max(0, Math.min(100, pct));
  const color = w >= 99.95 ? "bg-success" : w >= 60 ? "bg-primary" : w >= 30 ? "bg-warning" : "bg-destructive";
  return (
    <span className="inline-flex items-center gap-2 whitespace-nowrap" data-testid="fulfilment-bar" aria-label={label ?? `Fulfilment ${pctRaw(pct)}`}>
      <span className="h-1.5 overflow-hidden rounded-full bg-muted" style={{ width }}>
        <motion.span className={`block h-full rounded-full ${color}`} initial={{ width: 0 }} animate={{ width: `${w}%` }} transition={{ duration: 0.5, ease: "easeOut" }} />
      </span>
      <span className="num w-12 shrink-0 text-right text-ui-xs">{pctRaw(pct)}</span>
    </span>
  );
}

function Flag({ tone, icon, children, tip }: { tone: "danger" | "warning" | "violet"; icon: ReactNode; children: ReactNode; tip: string }) {
  const cls = tone === "danger" ? "border-destructive/40 bg-destructive/10 text-destructive"
    : tone === "warning" ? "border-warning/40 bg-warning/10 text-warning" : "border-violet/40 bg-violet/10 text-violet";
  return (
    <Tooltip width={240} content={<span className="block">{tip}</span>}>
      <span tabIndex={0} className={`inline-flex items-center gap-1 whitespace-nowrap rounded-md border px-1.5 py-px text-ui-2xs font-bold ${cls}`}>{icon}{children}</span>
    </Tooltip>
  );
}

/** Shortage / delay / invoice / manual-override flags of one tender. */
export function TenderFlags({ t }: { t: TenderSummary }) {
  const flags: ReactNode[] = [];
  if (t.shortage_lines > 0) {
    flags.push(<Flag key="s" tone="danger" icon={<TriangleAlert size={11} />} tip={`${t.shortage_lines} line(s) short ${qty(t.short_qty)} units after priority-aware allocation`}>short {qty(t.short_qty)}</Flag>);
  }
  if (t.delayed_shipments > 0) {
    flags.push(<Flag key="d" tone="danger" icon={<Truck size={11} />} tip={`${t.delayed_shipments} shipment(s) past the promised delivery date and not delivered`}>{t.delayed_shipments} late</Flag>);
  }
  if (t.uninvoiced_lines > 0) {
    flags.push(<Flag key="i" tone="warning" icon={<Receipt size={11} />} tip={`${t.uninvoiced_lines} shipped line(s) without an invoice`}>{t.uninvoiced_lines} uninvoiced</Flag>);
  }
  if (t.manual_overrides > 0) {
    flags.push(<Flag key="m" tone="violet" icon={<Hand size={11} />} tip={`${t.manual_overrides} approved manual update(s) applied`}>{t.manual_overrides} manual</Flag>);
  }
  if (!flags.length) return <span className="text-ui-xs text-muted-foreground">—</span>;
  return <span className="flex min-w-[6.5rem] flex-wrap gap-1" data-testid="tender-flags">{flags}</span>;
}

export interface TabDef<K extends string> { key: K; label: string; count?: number; alert?: boolean }

/** Accessible tab strip (arrow keys move between tabs). */
export function Tabs<K extends string>({ tabs, value, onChange, label }: { tabs: TabDef<K>[]; value: K; onChange: (k: K) => void; label: string }) {
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const onKey = (e: KeyboardEvent<HTMLButtonElement>, i: number) => {
    if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
    e.preventDefault();
    const next = (i + (e.key === "ArrowRight" ? 1 : -1) + tabs.length) % tabs.length;
    onChange(tabs[next].key);
    refs.current[next]?.focus();
  };
  return (
    <div role="tablist" aria-label={label} className="flex gap-1 overflow-x-auto border-b border-border">
      {tabs.map((t, i) => {
        const on = t.key === value;
        return (
          <button key={t.key} ref={(el) => { refs.current[i] = el; }} type="button" role="tab" id={`tab-${t.key}`} aria-selected={on} aria-controls={`panel-${t.key}`}
            tabIndex={on ? 0 : -1} onClick={() => onChange(t.key)} onKeyDown={(e) => onKey(e, i)} data-testid={`tab-${t.key}`}
            className={`relative -mb-px inline-flex items-center gap-1.5 whitespace-nowrap border-b-2 px-3 py-2 text-ui-sm font-semibold transition ${on ? "border-primary text-foreground" : "border-transparent text-muted-foreground hover:text-foreground"}`}>
            {t.label}
            {t.count !== undefined && (
              <span className={`rounded-full px-1.5 font-mono text-ui-2xs ${t.alert ? "bg-destructive/15 text-destructive" : "bg-muted text-muted-foreground"}`}>{t.count}</span>
            )}
          </button>
        );
      })}
    </div>
  );
}

/** Label / value pair for fact grids. */
export function Fact({ label, children, mono = false }: { label: string; children: ReactNode; mono?: boolean }) {
  return (
    <div className="min-w-0">
      <dt className="text-ui-2xs font-bold uppercase tracking-wide text-muted-foreground">{label}</dt>
      <dd className={`mt-0.5 truncate text-ui-sm ${mono ? "font-mono" : ""}`}>{children}</dd>
    </div>
  );
}

/** Why a write button is disabled for everyone right now (kiosk / synthetic read), or null. */
export function useWriteBlock(source: string | null | undefined): string | null {
  const { me } = useAppState();
  if (me?.kiosk) return "The app runs in read-only kiosk mode — changes are disabled.";
  if (source === "synthetic") return "The live store is unavailable, so this page shows a read-only synthetic copy — changes are disabled until it is back.";
  return null;
}
