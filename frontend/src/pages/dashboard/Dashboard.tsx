import {
  ArrowRight, BadgeIndianRupee, Boxes, ClipboardCheck, Clock, Gauge, Handshake, LayoutDashboard, PackageCheck, Receipt, RefreshCw, Trophy, Truck,
} from "lucide-react";
import { useNavigate } from "react-router-dom";
import { Card } from "../../components/Card";
import { EmptyState } from "../../components/EmptyState";
import { ErrorState } from "../../components/ErrorState";
import { KpiTile, KpiTileProps } from "../../components/KpiTile";
import { PageHeader } from "../../components/PageHeader";
import { SkeletonCard, SkeletonTiles } from "../../components/Skeleton";
import { Button } from "../../components/ui";
import { useAppState } from "../../context/AppState";
import { useApi } from "../../hooks/useApi";
import { date, inr, pctRaw, qty } from "../../lib/format";
import type { DashboardView } from "../../lib/types";
import { useStageGroups } from "../tenders/parts/tenderUi";
import { FulfilmentByTenderChart, GovtClassChart, PriorityMixChart, StageValueChart } from "./DashboardCharts";
import { InsightsPanel, screenOf } from "./InsightsPanel";

export default function Dashboard() {
  const { identityKey, sees, reference } = useAppState();
  const api = useApi<DashboardView>("/dashboard", [identityKey]);
  const navigate = useNavigate();
  const groupOf = useStageGroups();
  const d = api.data;

  /** Deep link only when the identity may open the target screen. */
  const link = (to: string) => {
    const s = screenOf(to);
    return s === null || sees(s) ? to : undefined;
  };

  const header = (
    <PageHeader title="Management Dashboard" eyebrow="Tender planning & tracking" icon={<LayoutDashboard size={18} />} meta={api}
      why="Pipeline, wins, fulfilment and the decisions that are holding supply up — one view for the Business Head instead of five Excel trackers and JDE screens."
      actions={<Button size="sm" icon={<RefreshCw size={13} />} onClick={api.reload} disabled={api.loading} aria-label="Refresh dashboard">Refresh</Button>}>
      {d && (
        <p className="mt-2 text-ui-sm" data-testid="dashboard-headline">
          <b>{d.kpis.active_tenders}</b> active tenders · <b>{inr(d.kpis.awarded_value_inr)}</b> awarded · <b>{pctRaw(d.kpis.fulfilment_pct)}</b> supplied ·{" "}
          <b className={d.insights.some((i) => i.severity === "critical") ? "text-destructive" : ""}>{d.insights.filter((i) => i.severity === "critical").length} critical</b> insights
          {reference?.data_as_of ? <span className="text-muted-foreground"> · data as of {date(reference.data_as_of)}</span> : null}
        </p>
      )}
    </PageHeader>
  );

  if (api.loading && !d) {
    return (
      <div data-testid="dashboard-page">
        {header}
        <div className="space-y-4" role="status" aria-label="Loading dashboard…">
          <SkeletonTiles count={5} />
          <SkeletonTiles count={5} />
          <div className="grid gap-4 lg:grid-cols-5"><SkeletonCard lines={8} className="lg:col-span-3" /><SkeletonCard lines={8} className="lg:col-span-2" /></div>
        </div>
      </div>
    );
  }
  if (api.error && !d) {
    return (
      <div data-testid="dashboard-page">
        {header}
        <ErrorState error={api.error} title="The dashboard could not load" onRetry={api.reload} />
      </div>
    );
  }
  if (!d) {
    return (
      <div data-testid="dashboard-page">
        {header}
        <EmptyState title="No dashboard data" message="The backend returned no figures for this view." />
      </div>
    );
  }

  const k = d.kpis;
  const tiles: KpiTileProps[] = [
    { label: "Pipeline value", value: k.pipeline_value_inr, format: "inr", icon: <BadgeIndianRupee size={14} />, to: link("/tenders?group=pipeline"),
      definition: "Estimated value of open pre-award tenders — identified, bid submitted, technical and financial evaluation.", hint: "pre-award, open" },
    { label: "Awarded value", value: k.awarded_value_inr, format: "inr", icon: <Trophy size={14} />, to: link("/tenders?group=active"), emphasis: true,
      definition: "Estimated value of tenders Stryker won: awarded, in fulfilment and completed.", hint: `${k.active_tenders} active tenders` },
    { label: "Win rate", value: k.win_rate_pct, format: "pctRaw", icon: <Handshake size={14} />, to: link("/tenders?group=closed"),
      definition: "Tenders won at L1 ÷ (won + lost) among tenders whose price bids have been opened.", tone: k.win_rate_pct >= 70 ? "success" : "default" },
    { label: "Fulfilment (qty)", value: k.fulfilment_pct, format: "pctRaw", icon: <PackageCheck size={14} />, to: link("/fulfilment"),
      definition: "Fulfilled ÷ requested quantity on awarded and in-fulfilment tenders, after approved manual updates. The hint shows the same ratio by value.",
      hint: `${pctRaw(k.fulfilment_value_pct)} by value` },
    { label: "Shortage lines", value: k.shortage_lines, format: "num", icon: <Boxes size={14} />, to: link("/inventory"), tone: k.shortage_lines ? "danger" : "success",
      definition: "Tender lines still uncovered after the priority-aware allocation (P1 first, then required-by date) — the real shortage, not the naive one.",
      hint: `${qty(k.short_qty)} units short` },
    { label: "Overdue decisions", value: k.overdue_decisions, format: "num", icon: <Clock size={14} />, to: link("/priority"),
      tone: k.escalated_decisions ? "danger" : k.overdue_decisions ? "warning" : "success",
      definition: "Pending priority reviews past the reminder SLA (P1 12 h, P2 24 h, P3 48 h, P4 72 h). Escalated = past the escalation SLA, sent to the Business Head on e-mail and Teams.",
      hint: `${k.escalated_decisions} escalated` },
    { label: "Delayed shipments", value: k.delayed_shipments, format: "num", icon: <Truck size={14} />, to: link("/fulfilment"), tone: k.delayed_shipments ? "danger" : "success",
      definition: "Shipments not delivered whose promised delivery date has passed (live, against today)." },
    { label: "Uninvoiced lines", value: k.uninvoiced_lines, format: "num", icon: <Receipt size={14} />, to: link("/fulfilment"), tone: k.uninvoiced_lines ? "warning" : "success",
      definition: "Sales-order lines that are ship-confirmed in JDE but have no invoice in F03B11." },
    { label: "Pending approvals", value: k.pending_approvals, format: "num", icon: <ClipboardCheck size={14} />, to: link("/approvals"), tone: k.pending_approvals ? "warning" : "default",
      definition: "Maker-checker manual updates waiting for a checker (Business Head or Planning, never the maker)." },
    { label: "Active tenders", value: k.active_tenders, format: "num", icon: <Gauge size={14} />, to: link("/tenders?group=active"),
      definition: "Tenders awarded or in fulfilment." },
  ];

  const pipelineValue = d.by_stage.filter((s) => groupOf[s.stage] === "pipeline").reduce((n, s) => n + s.value_inr, 0);
  const pendingTotal = d.priority_mix.reduce((n, p) => n + p.pending, 0);

  return (
    <div data-testid="dashboard-page" className="space-y-4">
      {header}

      <section aria-label="Key figures" className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5" data-testid="kpi-grid">
        {tiles.map((t) => <KpiTile key={t.label} {...t} testId={`kpi-${t.label.toLowerCase().replace(/[^a-z]+/g, "-").replace(/-$/, "")}`} />)}
      </section>

      <div className="grid gap-4 xl:grid-cols-5">
        <div className="xl:col-span-3"><InsightsPanel insights={d.insights} /></div>
        <div className="space-y-4 xl:col-span-2">
          <Card delay={3} title="Value by stage" subtitle={`${inr(pipelineValue)} still in the pipeline · lost and cancelled shown faded`}>
            <StageValueChart data={d.by_stage} groupOf={groupOf} />
            <div className="mt-2 flex flex-wrap gap-3 text-ui-2xs text-muted-foreground" aria-hidden>
              <span className="inline-flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-info" />Pipeline</span>
              <span className="inline-flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-primary" />Awarded / in fulfilment</span>
              <span className="inline-flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-muted-foreground" />Closed</span>
            </div>
          </Card>
          <Card delay={4} title="Priority mix" subtitle={`${pendingTotal} recommendation${pendingTotal === 1 ? "" : "s"} still waiting for a Business Head decision (dashed).`}
            actions={link("/priority") ? <Button size="sm" onClick={() => navigate("/priority")}>Review queue <ArrowRight size={13} /></Button> : undefined}>
            <PriorityMixChart data={d.priority_mix} />
          </Card>
        </div>
      </div>

      <div className="grid gap-4 xl:grid-cols-5">
        <Card className="xl:col-span-2" delay={5} title="Value by government class" subtitle="All tenders vs what Stryker won — government buyers carry most of the value.">
          <GovtClassChart data={d.by_govt_class} />
        </Card>
        <Card className="xl:col-span-3" delay={6} title="Fulfilment by tender" testId="fulfilment-card"
          subtitle="Awarded and in-fulfilment tenders: fulfilled ÷ requested quantity, coloured by effective priority. Click a bar to open the tender.">
          {d.fulfilment_by_tender.length ? (
            <FulfilmentByTenderChart data={d.fulfilment_by_tender} onOpen={(id) => navigate(`/tenders/${encodeURIComponent(id)}`)} />
          ) : <EmptyState compact title="No tender in fulfilment" message="Fulfilment appears once a tender is awarded and a sales order exists." />}
        </Card>
      </div>
    </div>
  );
}
