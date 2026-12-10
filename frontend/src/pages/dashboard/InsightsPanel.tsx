import { motion } from "framer-motion";
import type { LucideIcon } from "lucide-react";
import {
  ArrowLeftRight, ArrowRight, Boxes, CalendarClock, CircleAlert, ClipboardCheck, Clock, GitCompareArrows, Info, Lightbulb, OctagonAlert, PackageOpen, Receipt, Scale,
  ShieldAlert, ShieldBan, TriangleAlert, Truck,
} from "lucide-react";
import { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Card } from "../../components/Card";
import { FIELD } from "../../components/Dialog";
import { EmptyState } from "../../components/EmptyState";
import { Button, Segmented } from "../../components/ui";
import { useAppState } from "../../context/AppState";
import { humanize } from "../../lib/format";
import type { Insight, Screen } from "../../lib/types";

type Severity = Insight["severity"];
type Kind = Insight["kind"];
const SEVERITIES: Severity[] = ["critical", "high", "medium", "info"];
const SEV_RANK: Record<Severity, number> = { critical: 0, high: 1, medium: 2, info: 3 };

const SEV: Record<Severity, { label: string; icon: LucideIcon; text: string; bar: string; ring: string }> = {
  critical: { label: "Critical", icon: OctagonAlert, text: "text-destructive", bar: "bg-destructive", ring: "border-destructive/45" },
  high: { label: "High", icon: TriangleAlert, text: "text-db-orange", bar: "bg-db-orange", ring: "border-db-orange/40" },
  medium: { label: "Medium", icon: CircleAlert, text: "text-warning", bar: "bg-warning", ring: "border-warning/35" },
  info: { label: "Info", icon: Info, text: "text-info", bar: "bg-info", ring: "border-border" },
};

const KIND_ICON: Record<Kind, LucideIcon> = {
  SHORTAGE: Boxes, TRANSFER: ArrowLeftRight, OVERDUE_DECISION: Clock, ESCALATED_DECISION: ShieldAlert, DELAYED_SHIPMENT: Truck,
  INVOICE_PENDING: Receipt, TRACKER_DRIFT: GitCompareArrows, LOST_TENDER_RELEASE: PackageOpen, BID_DUE_SOON: CalendarClock,
  LEGACY_PRIORITY_MISMATCH: Scale, APPROVAL_PENDING: ClipboardCheck, QUALITY_HOLD: ShieldBan,
};

const SCREENS: Screen[] = ["how-it-works", "dashboard", "tenders", "priority", "inventory", "fulfilment", "approvals", "notifications", "data-model", "admin"];

/** Screen an in-app link opens ("/tenders/TND-1" → tenders), or null for anything else. */
export function screenOf(link: string): Screen | null {
  const first = link.replace(/^\/+/, "").split(/[/?#]/)[0] as Screen;
  return SCREENS.includes(first) ? first : null;
}

/** Ranked, filterable list of what management should act on, each with a deep link. */
export function InsightsPanel({ insights }: { insights: Insight[] }) {
  const navigate = useNavigate();
  const { sees } = useAppState();
  const [severity, setSeverity] = useState<"all" | Severity>("all");
  const [kind, setKind] = useState<"" | Kind>("");

  const counts = useMemo(() => {
    const c: Record<Severity, number> = { critical: 0, high: 0, medium: 0, info: 0 };
    for (const i of insights) c[i.severity] += 1;
    return c;
  }, [insights]);
  const kinds = useMemo(() => [...new Set(insights.map((i) => i.kind))].sort(), [insights]);
  const shown = useMemo(() => insights
    .filter((i) => (severity === "all" || i.severity === severity) && (!kind || i.kind === kind))
    .sort((a, b) => SEV_RANK[a.severity] - SEV_RANK[b.severity]), [insights, severity, kind]);

  return (
    <Card testId="insights-panel" delay={2} className="h-full" icon={<Lightbulb size={16} />}
      title={<span>Actionable insights <span className="ml-1 font-mono text-ui-sm text-muted-foreground">{insights.length}</span></span>}
      subtitle="Computed from live positions, reviews, shipments and invoices — each one opens the screen where it gets fixed."
      actions={
        <>
          <Segmented<"all" | Severity> label="Filter insights by severity" size="sm" value={severity} onChange={setSeverity}
            options={[{ value: "all", label: `All ${insights.length}` }, ...SEVERITIES.filter((s) => counts[s] > 0).map((s) => ({ value: s, label: `${SEV[s].label} ${counts[s]}` }))]} />
          <label>
            <span className="sr-only">Filter insights by kind</span>
            <select name="insight_kind" value={kind} onChange={(e) => setKind(e.target.value as Kind | "")} className={`${FIELD} w-48 py-1 text-ui-xs`} data-testid="insight-kind">
              <option value="">All kinds</option>
              {kinds.map((k) => <option key={k} value={k}>{humanize(k)}</option>)}
            </select>
          </label>
        </>
      }>
      {!insights.length ? (
        <EmptyState compact icon={<Lightbulb size={18} />} title="Nothing needs action" message="No shortages, overdue decisions, late shipments or uninvoiced lines right now." />
      ) : !shown.length ? (
        <EmptyState compact title="No insight matches" message="Change the severity or kind filter." action={<Button size="sm" onClick={() => { setSeverity("all"); setKind(""); }}>Show all</Button>} />
      ) : (
        <ol className="max-h-[760px] space-y-2 overflow-y-auto pr-1" data-testid="insight-list">
            {shown.map((i, n) => {
              const s = SEV[i.severity];
              const SevIcon = s.icon;
              const KindIcon = KIND_ICON[i.kind] ?? Info;
              const target = screenOf(i.link);
              const blocked = target !== null && !sees(target);
              return (
                <motion.li key={i.insight_id} initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.35, ease: "easeOut", delay: Math.min(n, 10) * 0.03 }}
                  data-testid="insight" data-severity={i.severity} data-kind={i.kind}
                  className={`relative flex items-start gap-3 overflow-hidden rounded-lg border bg-card/50 py-2.5 pl-4 pr-3 ${s.ring}`}>
                  <span className={`absolute inset-y-0 left-0 w-1 ${s.bar}`} aria-hidden />
                  <span className={`mt-0.5 shrink-0 ${s.text}`} title={s.label}><SevIcon size={17} aria-label={`${s.label} severity`} /></span>
                  <div className="min-w-0 flex-1">
                    <div className="text-ui-sm font-bold leading-snug">{i.title}</div>
                    <p className="mt-0.5 text-ui-xs leading-relaxed text-muted-foreground">{i.detail}</p>
                    <div className="mt-1 flex flex-wrap items-center gap-2 text-ui-2xs text-muted-foreground">
                      <span className="inline-flex items-center gap-1 font-semibold uppercase tracking-wide"><KindIcon size={11} />{humanize(i.kind)}</span>
                      {i.tender_id && <span className="font-mono">{i.tender_id}</span>}
                      {i.sku && <span className="font-mono">SKU {i.sku}</span>}
                    </div>
                  </div>
                  <Button size="sm" variant={i.severity === "critical" ? "cta" : "secondary"} className="shrink-0 self-center" disabled={blocked}
                    title={blocked ? "Your role cannot open that screen" : i.link} onClick={() => navigate(i.link)} data-testid={`insight-action-${i.insight_id}`}>
                    {i.action_label} <ArrowRight size={13} />
                  </Button>
                </motion.li>
              );
            })}
        </ol>
      )}
    </Card>
  );
}
