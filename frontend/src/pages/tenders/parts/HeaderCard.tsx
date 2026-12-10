import { GitCompareArrows, Landmark, Star } from "lucide-react";
import { Card } from "../../../components/Card";
import { GovtBadge, Inr, L1Badge, PRIORITY_LABEL, PriorityBadge, StageBadge, StrategicStar } from "../../../components/domain";
import { date, humanize, num, pctRaw, qty } from "../../../lib/format";
import type { TenderHeader } from "../../../lib/types";
import { Fact, FulfilmentBar, PriorityCell } from "./tenderUi";

/** Drift (pts) at which the legacy tracker is called out as disagreeing with JDE. */
const DRIFT_WARN_PTS = 1;

export function HeaderCard({ h }: { h: TenderHeader }) {
  const drift = h.tracker_drift_pts;
  const drifting = drift !== null && Math.abs(drift) >= DRIFT_WARN_PTS;
  return (
    <Card testId="tender-header" className="overflow-hidden" bodyClassName="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0 flex-1 space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-mono text-ui-sm font-semibold text-primary">{h.tender_id}</span>
            <StrategicStar on={h.is_strategic} reason={h.strategic_reason} />
            <StageBadge stage={h.stage} />
            <L1Badge status={h.l1_status} gap={h.price_gap_pct} />
            <PriorityCell brief={h.priority} long />
          </div>
          <h2 className="text-ui-xl font-bold leading-snug">{h.tender_title}</h2>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-ui-sm">
            <span className="font-semibold">{h.buyer_name}</span>
            <span className="text-muted-foreground">{h.buyer_city}, {h.buyer_state} · {h.region}</span>
            <GovtBadge govtClass={h.govt_class} short={false} />
          </div>
          {h.is_strategic && h.strategic_reason && (
            <p className="inline-flex items-start gap-1.5 rounded-lg border border-warning/35 bg-warning/8 px-2.5 py-1.5 text-ui-xs" data-testid="strategic-reason">
              <Star size={13} className="mt-px shrink-0 fill-warning text-warning" />
              <span><span className="font-semibold">Strategic:</span> {h.strategic_reason}</span>
            </p>
          )}
        </div>
        <div className="text-right">
          <div className="text-ui-2xs font-bold uppercase tracking-wide text-muted-foreground">Estimated value</div>
          <Inr value={h.estimated_value_inr} className="text-ui-3xl font-medium" />
          {h.stryker_value_inr !== null && h.stryker_value_inr !== h.estimated_value_inr && (
            <div className="text-ui-xs text-muted-foreground">Stryker quote <Inr value={h.stryker_value_inr} /></div>
          )}
          <div className="mt-0.5 text-ui-xs text-muted-foreground">Invoiced <Inr value={h.invoiced_inr} /></div>
        </div>
      </div>

      <dl className="grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-3 lg:grid-cols-6">
        <Fact label="Portal · reference" mono><span title={h.tender_ref_no}>{h.portal} · {h.tender_ref_no}</span></Fact>
        <Fact label="Contract">{humanize(h.contract_type)}</Fact>
        <Fact label="Franchise">{h.franchise}</Fact>
        <Fact label="Bid due · opened">{date(h.bid_due_date)} · {date(h.bid_open_date)}</Fact>
        <Fact label="PO" mono>{h.po_number ? <span title={h.po_number}>{h.po_number} · {date(h.po_date)}</span> : "—"}</Fact>
        <Fact label="Required by">{date(h.required_by_date)}</Fact>
        <Fact label="L1 bidder">{h.l1_bidder ?? "—"}{h.stryker_rank ? <span className="text-muted-foreground"> · Stryker rank {h.stryker_rank} of {h.bidder_count}</span> : null}</Fact>
        <Fact label="L1 value"><Inr value={h.l1_value_inr} /></Fact>
        <Fact label="Sales owner">{h.sales_owner}</Fact>
        <Fact label="Tender Ops owner">{h.tender_ops_owner}</Fact>
        <Fact label="Legacy priority sheet">
          {h.legacy_priority ? (
            <span className="inline-flex items-center gap-1.5" title={h.legacy_finalized_by ? `Finalized by ${h.legacy_finalized_by} on ${date(h.legacy_finalized_on)}` : undefined}>
              <PriorityBadge priority={h.legacy_priority} muted />
              <span className="truncate text-ui-xs text-muted-foreground">{h.legacy_priority_label ?? PRIORITY_LABEL[h.legacy_priority]}</span>
            </span>
          ) : <span className="text-muted-foreground">not in the sheet</span>}
        </Fact>
        <Fact label="Published">{date(h.publish_date)}</Fact>
      </dl>

      <div className="grid gap-3 rounded-lg border border-border/80 bg-background/30 p-3 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto]" data-testid="fulfilment-compare">
        <div>
          <div className="flex items-center gap-1.5 text-ui-2xs font-bold uppercase tracking-wide text-muted-foreground"><Landmark size={12} /> JDE fulfilment (system of record)</div>
          <div className="mt-1"><FulfilmentBar pct={h.fulfilment_pct} width={180} label={`JDE fulfilment ${pctRaw(h.fulfilment_pct)}`} /></div>
          <div className="mt-0.5 text-ui-2xs text-muted-foreground">{qty(h.fulfilled_qty)} of {qty(h.total_requested_qty)} units · {qty(h.pending_qty)} pending · {h.line_count} lines</div>
        </div>
        <div>
          <div className="text-ui-2xs font-bold uppercase tracking-wide text-muted-foreground">Legacy fulfilment tracker</div>
          <div className="mt-1">{h.tracker_supply_pct === null ? <span className="text-ui-xs text-muted-foreground">not tracked</span>
            : <FulfilmentBar pct={h.tracker_supply_pct} width={180} label={`Legacy tracker ${pctRaw(h.tracker_supply_pct)}`} />}</div>
          <div className="mt-0.5 text-ui-2xs text-muted-foreground">Summarized Tender Fulfilment Tracker (Excel)</div>
        </div>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-ui-xs md:justify-end">
          <span><span className="text-muted-foreground">Short</span> <span className={`num font-semibold ${h.short_qty ? "text-destructive" : ""}`}>{qty(h.short_qty)}</span></span>
          <span><span className="text-muted-foreground">Open shipments</span> <span className="num font-semibold">{h.open_shipments}</span></span>
          <span><span className="text-muted-foreground">Late</span> <span className={`num font-semibold ${h.delayed_shipments ? "text-destructive" : ""}`}>{h.delayed_shipments}</span></span>
          <span><span className="text-muted-foreground">Uninvoiced</span> <span className={`num font-semibold ${h.uninvoiced_lines ? "text-warning" : ""}`}>{h.uninvoiced_lines}</span></span>
          {h.manual_overrides > 0 && <span><span className="text-muted-foreground">Manual updates</span> <span className="num font-semibold text-violet">{h.manual_overrides}</span></span>}
        </div>
        {drifting && (
          <div role="note" data-testid="drift-warning" className="flex items-start gap-2 rounded-md border border-warning/40 bg-warning/10 px-2.5 py-1.5 text-ui-xs text-warning md:col-span-3">
            <GitCompareArrows size={14} className="mt-px shrink-0" />
            <span>
              The legacy tracker says <b>{pctRaw(h.tracker_supply_pct)}</b> but JDE shipments say <b>{pctRaw(h.fulfilment_pct)}</b> — a drift of{" "}
              <b>{num(Math.abs(drift!), 1)} pts</b>. This app reads JDE, so the tracker {drift! > 0 ? "over" : "under"}states supply.
            </span>
          </div>
        )}
      </div>
      {h.remarks && <p className="text-ui-xs text-muted-foreground"><span className="font-semibold text-foreground">Remarks:</span> {h.remarks}</p>}
    </Card>
  );
}
