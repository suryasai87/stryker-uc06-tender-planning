import { motion } from "framer-motion";
import { FileStack, Search, TriangleAlert, X } from "lucide-react";
import { useMemo } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { Card } from "../../components/Card";
import { Column, DataTable } from "../../components/DataTable";
import { FIELD, LABEL } from "../../components/Dialog";
import { GOVT_LABEL, GovtBadge, Inr, L1Badge, PriorityBadge, STAGE_ORDER, StageBadge, StrategicStar } from "../../components/domain";
import { EmptyState } from "../../components/EmptyState";
import { ErrorState } from "../../components/ErrorState";
import { PageHeader } from "../../components/PageHeader";
import { SkeletonCard } from "../../components/Skeleton";
import { Button, FilterChip, Segmented } from "../../components/ui";
import { useAppState } from "../../context/AppState";
import { useApi } from "../../hooks/useApi";
import { inr, qty } from "../../lib/format";
import type { GovtClass, Priority, TenderSummary } from "../../lib/types";
import {
  FulfilmentBar, GROUP_HINT, GROUP_LABEL, needsAttention, PRIORITY_RANK, PriorityCell, ReviewCell, StageGroup, TenderFlags, useStageGroups,
} from "./parts/tenderUi";

type GroupFilter = "all" | StageGroup;
type PriorityFilter = "all" | Priority;

interface Filters {
  q: string;
  group: GroupFilter;
  govt: GovtClass | "";
  priority: PriorityFilter;
  franchises: string[];
  attention: boolean;
}

const GROUPS: StageGroup[] = ["pipeline", "active", "closed"];
const PRIORITIES: Priority[] = ["P1", "P2", "P3", "P4"];

/** Filters live in the URL (same names as the /api/tenders query params) so dashboard tiles can deep-link here. */
function readFilters(p: URLSearchParams): Filters {
  const group = p.get("group") ?? p.get("stage_group") ?? "all";
  const priority = p.get("priority") ?? "all";
  return {
    q: p.get("q") ?? "",
    group: (["all", ...GROUPS] as string[]).includes(group) ? (group as GroupFilter) : "all",
    govt: (p.get("govt_class") as GovtClass | null) ?? "",
    priority: (["all", ...PRIORITIES] as string[]).includes(priority) ? (priority as PriorityFilter) : "all",
    franchises: (p.get("franchise") ?? "").split(",").map((s) => s.trim()).filter(Boolean),
    attention: p.get("attention") === "1",
  };
}

function matchesQuery(t: TenderSummary, q: string): boolean {
  if (!q) return true;
  const s = q.toLowerCase();
  return [t.tender_id, t.tender_ref_no, t.buyer_name, t.tender_title, t.franchise, t.buyer_state, t.portal, t.l1_bidder ?? ""]
    .some((v) => v.toLowerCase().includes(s));
}

export default function Tenders() {
  const { identityKey, reference } = useAppState();
  const api = useApi<TenderSummary[]>("/tenders", [identityKey]);
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const groupOf = useStageGroups();
  const f = readFilters(params);
  const rows = api.data ?? [];

  const set = (key: string, value: string | null) => {
    const next = new URLSearchParams(params);
    if (value === null || value === "" || value === "all") next.delete(key);
    else next.set(key, value);
    if (key === "group") next.delete("stage_group");
    setParams(next, { replace: true });
  };
  const toggleFranchise = (code: string) => {
    const on = f.franchises.includes(code);
    set("franchise", (on ? f.franchises.filter((c) => c !== code) : [...f.franchises, code]).join(","));
  };
  const clearAll = () => setParams(new URLSearchParams(), { replace: true });
  const anyFilter = !!(f.q || f.group !== "all" || f.govt || f.priority !== "all" || f.franchises.length || f.attention);

  // Everything except the stage group — the summary strip counts every group under the other filters.
  const base = useMemo(() => rows.filter((t) =>
    matchesQuery(t, f.q.trim())
    && (!f.govt || t.govt_class === f.govt)
    && (f.priority === "all" || t.priority?.effective === f.priority)
    && (!f.franchises.length || f.franchises.includes(t.franchise_code))
    && (!f.attention || needsAttention(t)),
  ), [rows, f.q, f.govt, f.priority, f.franchises, f.attention]);
  const shown = useMemo(() => (f.group === "all" ? base : base.filter((t) => groupOf[t.stage] === f.group)), [base, f.group, groupOf]);

  const strip = useMemo(() => GROUPS.map((g) => {
    const list = base.filter((t) => groupOf[t.stage] === g);
    return { group: g, count: list.length, value: list.reduce((s, t) => s + t.estimated_value_inr, 0) };
  }), [base, groupOf]);
  const attentionCount = useMemo(() => rows.filter(needsAttention).length, [rows]);

  const franchises = useMemo(() => {
    const m = new Map<string, { code: string; name: string; count: number }>();
    for (const t of rows) {
      const cur = m.get(t.franchise_code) ?? { code: t.franchise_code, name: t.franchise, count: 0 };
      cur.count += 1;
      m.set(t.franchise_code, cur);
    }
    const order = (reference?.franchises ?? []).map((x) => x.code);
    return [...m.values()].sort((a, b) => {
      const ia = order.indexOf(a.code), ib = order.indexOf(b.code);
      return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib) || a.name.localeCompare(b.name);
    });
  }, [rows, reference]);
  const govtOptions = reference?.govt_classes.map((g) => ({ code: g.code, label: g.label }))
    ?? (Object.keys(GOVT_LABEL) as GovtClass[]).map((code) => ({ code, label: GOVT_LABEL[code] }));

  const columns: Column<TenderSummary>[] = [
    { key: "tender_id", header: "Tender", mono: true, render: (t) => (
      <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
        <span className="font-mono text-ui-xs font-semibold">{t.tender_id}</span>
        <StrategicStar on={t.is_strategic} />
      </span>
    ) },
    { key: "buyer_name", header: "Buyer / title", render: (t) => (
      <span className="block min-w-[12rem] max-w-[17rem]">
        <span className="block truncate font-semibold" title={t.buyer_name}>{t.buyer_name}</span>
        <span className="block truncate text-ui-xs text-muted-foreground" title={t.tender_title}>{t.tender_title}</span>
        <span className="mt-0.5 flex items-center gap-2 whitespace-nowrap">
          <GovtBadge govtClass={t.govt_class} />
          <span className="truncate text-ui-2xs text-muted-foreground">{t.franchise} · {t.buyer_state}</span>
        </span>
      </span>
    ) },
    { key: "stage", header: "Stage / L1", sortValue: (t) => STAGE_ORDER.indexOf(t.stage), render: (t) => (
      <span className="inline-flex flex-col items-start gap-1">
        <StageBadge stage={t.stage} />
        <span className="inline-flex items-center gap-1 whitespace-nowrap">
          <L1Badge status={t.l1_status} gap={t.price_gap_pct} />
          {t.l1_status === "LOST" && t.l1_bidder && <span className="text-ui-2xs text-muted-foreground">to {t.l1_bidder}</span>}
        </span>
      </span>
    ) },
    { key: "estimated_value_inr", header: "Value", align: "right", render: (t) => <Inr value={t.estimated_value_inr} className="whitespace-nowrap" /> },
    { key: "priority", header: "Priority", sortValue: (t) => (t.priority ? PRIORITY_RANK[t.priority.effective] * 1000 - t.priority.score : null),
      title: "Effective priority: the Business Head's decision, else the engine's recommendation (dashed)", render: (t) => <PriorityCell brief={t.priority} /> },
    { key: "review", header: "Review", sortValue: (t) => t.priority?.status ?? null, render: (t) => <ReviewCell brief={t.priority} /> },
    { key: "fulfilment_pct", header: "Fulfilment", align: "right", render: (t) => (
      <FulfilmentBar pct={t.fulfilment_pct} width={56} muted={groupOf[t.stage] === "pipeline" || t.stage === "LOST" || t.stage === "CANCELLED"} />
    ) },
    { key: "flags", header: "Flags", sortValue: (t) => t.shortage_lines * 100 + t.delayed_shipments * 10 + t.uninvoiced_lines, render: (t) => <TenderFlags t={t} /> },
    { key: "legacy_priority", header: "Legacy", title: "Priority in the legacy Finalized Tender Priority sheet", render: (t) => {
      const mismatch = !!t.legacy_priority && !!t.priority && t.legacy_priority !== t.priority.effective;
      return (
        <span className="inline-flex items-center gap-1 whitespace-nowrap" title={mismatch ? `Legacy sheet ${t.legacy_priority} vs app ${t.priority!.effective}` : undefined}>
          <PriorityBadge priority={t.legacy_priority} muted />
          {mismatch && <TriangleAlert size={12} className="text-warning" aria-label="Differs from the app priority" data-testid="legacy-mismatch" />}
        </span>
      );
    } },
  ];

  return (
    <div data-testid="tenders-page">
      <PageHeader title="Tenders" icon={<FileStack size={18} />} eyebrow="Tender pipeline" meta={api}
        why="Every government and large-order tender in one list — stage, L1 outcome, explainable priority and live fulfilment from JDE — replacing the Base Tender Data, L1 Bids and priority trackers." />

      {api.loading && !api.data ? (
        <div className="space-y-4" role="status" aria-label="Loading tenders…">
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">{[0, 1, 2, 3].map((i) => <SkeletonCard key={i} lines={2} />)}</div>
          <SkeletonCard lines={10} />
        </div>
      ) : api.error && !api.data ? (
        <ErrorState error={api.error} title="The tender list could not load" onRetry={api.reload} />
      ) : !rows.length ? (
        <EmptyState icon={<FileStack size={22} />} title="No tenders yet" message="Tenders appear here once the Base Tender Data extract has been loaded into the lakehouse." />
      ) : (
        <div className="space-y-4">
          <SummaryStrip strip={strip} total={base.length} totalValue={base.reduce((s, t) => s + t.estimated_value_inr, 0)} group={f.group}
            onGroup={(g) => set("group", g)} attentionCount={attentionCount} attention={f.attention} onAttention={() => set("attention", f.attention ? null : "1")} />

          <Card testId="tender-filters" bodyClassName="space-y-3">
            <div className="flex flex-wrap items-end gap-3">
              <label className="relative block min-w-[16rem] flex-1">
                <span className="sr-only">Search tenders</span>
                <Search size={14} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground" aria-hidden />
                <input type="search" name="q" value={f.q} onChange={(e) => set("q", e.target.value)} placeholder="Search tender id, buyer, title, reference…"
                  className={`${FIELD} pl-8`} data-testid="tender-search" />
              </label>
              <div className="space-y-1">
                <span className={LABEL}>Stage</span>
                <Segmented<GroupFilter> label="Stage group" value={f.group} onChange={(g) => set("group", g)}
                  options={[{ value: "all", label: "All" }, ...GROUPS.map((g) => ({ value: g, label: GROUP_LABEL[g], title: GROUP_HINT[g] }))]} />
              </div>
              <label className="block space-y-1">
                <span className={LABEL}>Government class</span>
                <select name="govt_class" value={f.govt} onChange={(e) => set("govt_class", e.target.value)} className={`${FIELD} w-56 py-1.5`} data-testid="govt-filter">
                  <option value="">All classes</option>
                  {govtOptions.map((g) => <option key={g.code} value={g.code}>{g.label}</option>)}
                </select>
              </label>
              <div className="space-y-1">
                <span className={LABEL}>Priority</span>
                <Segmented<PriorityFilter> label="Priority" value={f.priority} onChange={(p) => set("priority", p)}
                  options={[{ value: "all", label: "All" }, ...PRIORITIES.map((p) => ({ value: p, label: p }))]} />
              </div>
              {anyFilter && <Button size="sm" variant="ghost" icon={<X size={13} />} onClick={clearAll} data-testid="clear-filters">Clear filters</Button>}
            </div>
            <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Franchise">
              <span className="mr-1 text-ui-2xs font-bold uppercase tracking-wide text-muted-foreground">Franchise</span>
              {franchises.map((fr) => (
                <FilterChip key={fr.code} active={!f.franchises.length || f.franchises.includes(fr.code)} count={fr.count} onClick={() => toggleFranchise(fr.code)}>{fr.name}</FilterChip>
              ))}
            </div>
          </Card>

          <Card title={<span data-testid="tender-count">{shown.length} of {rows.length} tenders</span>}
            subtitle={`${inr(shown.reduce((s, t) => s + t.estimated_value_inr, 0))} estimated value · click a row for priority, SKU lines, bids, inventory and the SO → invoice → shipment trace`}>
            <DataTable<TenderSummary> columns={columns} rows={shown} rowKey={(t) => t.tender_id} onRowClick={(t) => navigate(`/tenders/${encodeURIComponent(t.tender_id)}`)}
              initialSort={{ key: "priority", dir: "asc" }} maxHeight="calc(100vh - 220px)" caption="Tenders" testId="tenders-table" dense
              empty={<EmptyState compact title="No tenders match" message="Nothing matches the current filters."
                action={<Button size="sm" onClick={clearAll}>Clear filters</Button>} />} />
          </Card>
        </div>
      )}
    </div>
  );
}

function SummaryStrip({ strip, total, totalValue, group, onGroup, attentionCount, attention, onAttention }: {
  strip: { group: StageGroup; count: number; value: number }[];
  total: number;
  totalValue: number;
  group: GroupFilter;
  onGroup: (g: GroupFilter) => void;
  attentionCount: number;
  attention: boolean;
  onAttention: () => void;
}) {
  const tiles: { key: GroupFilter; label: string; count: number; value: number; hint: string }[] = [
    { key: "all", label: "All tenders", count: total, value: totalValue, hint: "Under the current filters" },
    ...strip.map((s) => ({ key: s.group as GroupFilter, label: GROUP_LABEL[s.group], count: s.count, value: s.value, hint: GROUP_HINT[s.group] })),
  ];
  return (
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5" data-testid="tender-summary">
      {tiles.map((t, i) => {
        const on = group === t.key;
        return (
          <motion.button key={t.key} type="button" aria-pressed={on} onClick={() => onGroup(on && t.key !== "all" ? "all" : t.key)} data-testid={`summary-${t.key}`}
            initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.4, ease: "easeOut", delay: i * 0.05 }}
            whileHover={{ y: -2 }}
            className={`glass card-hover rounded-xl p-3.5 text-left ${on ? "ring-1 ring-primary/60" : ""}`}>
            <div className="text-ui-xs font-semibold uppercase tracking-wide text-muted-foreground">{t.label}</div>
            <div className="mt-1 flex items-baseline gap-2">
              <span className="num text-ui-2xl font-medium">{t.count}</span>
              <span className="num text-ui-sm text-muted-foreground">{inr(t.value)}</span>
            </div>
            <div className="mt-0.5 truncate text-ui-2xs text-muted-foreground">{t.hint}</div>
          </motion.button>
        );
      })}
      <motion.button type="button" aria-pressed={attention} onClick={onAttention} data-testid="summary-attention"
        initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.4, ease: "easeOut", delay: 0.2 }} whileHover={{ y: -2 }}
        className={`glass card-hover rounded-xl p-3.5 text-left ${attentionCount ? "border-destructive/45" : ""} ${attention ? "ring-1 ring-destructive/60" : ""}`}>
        <div className="flex items-center gap-1.5 text-ui-xs font-semibold uppercase tracking-wide text-muted-foreground">
          <TriangleAlert size={13} className={attentionCount ? "text-destructive" : ""} /> Need attention
        </div>
        <div className="mt-1 flex items-baseline gap-2">
          <span className="num text-ui-2xl font-medium">{qty(attentionCount)}</span>
          <span className="text-ui-xs text-muted-foreground">{attention ? "showing only these" : "click to filter"}</span>
        </div>
        <div className="mt-0.5 truncate text-ui-2xs text-muted-foreground">Shortage, late shipment, uninvoiced line or overdue decision</div>
      </motion.button>
    </div>
  );
}
