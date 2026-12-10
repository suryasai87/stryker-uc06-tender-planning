import { AnimatePresence, motion } from "framer-motion";
import { ArrowRightLeft, CheckCircle2, ClipboardCheck, PencilLine, Truck, Unplug, X } from "lucide-react";
import { ReactNode, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { Card } from "../../components/Card";
import { Column, DataTable } from "../../components/DataTable";
import { Alert, Inr, ManualTag, PositionBadge, PriorityBadge, ShipmentBadge, TraceBadge } from "../../components/domain";
import { EmptyState } from "../../components/EmptyState";
import { ErrorState } from "../../components/ErrorState";
import { KpiTile } from "../../components/KpiTile";
import { ManualUpdateDialog } from "../../components/ManualUpdateDialog";
import { PageHeader } from "../../components/PageHeader";
import { SkeletonCard, SkeletonTiles } from "../../components/Skeleton";
import { StatusChip, Tone } from "../../components/StatusChip";
import { Button, FilterChip, Segmented } from "../../components/ui";
import { useAppState } from "../../context/AppState";
import { useApi } from "../../hooks/useApi";
import { date, pctRaw, qty } from "../../lib/format";
import type { FulfilmentView, ManualEntity, ManualField, ManualUpdate, Position, Priority, Shipment, TraceLine } from "../../lib/types";

type Tab = "positions" | "shipments" | "trace";

const POSITION_FIELDS: ManualField[] = ["fulfilled_qty", "planned_branch"];
const SHIPMENT_FIELDS: ManualField[] = ["shipment_status", "delivered_date"];
const ORDER_LINE_FIELDS: ManualField[] = ["invoice_no"];
const LEVEL: Record<Priority, number> = { P1: 1, P2: 2, P3: 3, P4: 4 };

const FLAG: Record<string, [Tone, string]> = {
  DELAYED: ["danger", "Delayed"],
  INVOICE_PENDING: ["warning", "Invoice pending"],
  BACKORDER: ["danger", "Backorder"],
  NO_CARRIER_INTEGRATION: ["neutral", "No carrier integration"],
  MANUAL_OVERRIDE: ["violet", "Manual override"],
  RESERVATION_ON_LOST_TENDER: ["warning", "Reservation on lost tender"],
};

interface Target {
  entityType: ManualEntity;
  entityKey: string;
  fields: ManualField[];
  currentValues: Partial<Record<ManualField, string | number | null>>;
  context: string;
}

const isOpen = (p: Position) => p.pending_qty > 0 && p.position_status !== "CLOSED_LOST" && p.position_status !== "CANCELLED";
const isManual = (p: Position) => p.fulfilled_source === "MANUAL" || !!p.manual_override;

function TenderCell({ id, buyer }: { id: string; buyer: string }) {
  return (
    <div className="min-w-[10rem] max-w-[16rem]">
      <Link to={`/tenders/${id}`} className="font-mono text-ui-xs font-bold text-primary hover:underline" data-testid="tender-link">{id}</Link>
      <div className="truncate text-ui-2xs text-muted-foreground" title={buyer}>{buyer}</div>
    </div>
  );
}

function SkuCell({ sku, desc }: { sku: string; desc: string }) {
  return (
    <div className="min-w-[9rem] max-w-[15rem]">
      <div className="font-mono text-ui-xs font-semibold">{sku}</div>
      <div className="truncate text-ui-2xs text-muted-foreground" title={desc}>{desc}</div>
    </div>
  );
}

function Progress({ done, total }: { done: number; total: number }) {
  const p = total > 0 ? Math.min(100, (100 * done) / total) : 0;
  const tone = p >= 100 ? "bg-success" : p > 0 ? "bg-warning" : "bg-destructive/70";
  return (
    <div className="flex items-center gap-2" role="meter" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(p)} aria-label="Fulfilled share">
      <div className="h-1.5 w-20 overflow-hidden rounded-full bg-muted">
        <motion.div className={`h-full rounded-full ${tone}`} initial={{ width: 0 }} animate={{ width: `${p}%` }} transition={{ duration: 0.5, ease: "easeOut" }} />
      </div>
      <span className="font-mono text-ui-2xs tabular-nums">{pctRaw(p, 0)}</span>
    </div>
  );
}

function Refs({ label, value }: { label: string; value: string | null }) {
  if (!value) return null;
  return <div className="whitespace-nowrap text-ui-2xs"><span className="text-muted-foreground">{label} </span><span className="font-mono">{value}</span></div>;
}

function NoIntegration() {
  return (
    <span data-testid="no-integration" title="This carrier has no tracking integration — delivery is confirmed through a controlled manual update."
      className="inline-flex items-center gap-1 whitespace-nowrap rounded border border-border bg-muted px-1 text-ui-2xs font-semibold text-muted-foreground">
      <Unplug size={10} /> no carrier integration
    </span>
  );
}

function RequestButton({ onClick, label }: { onClick: () => void; label: string }) {
  return (
    <Button size="sm" variant="ghost" icon={<PencilLine size={12} />} onClick={onClick} aria-label={label} title={label} data-testid="request-update-btn">
      Request update
    </Button>
  );
}

export default function Fulfilment() {
  const { me, can, identityKey } = useAppState();
  const api = useApi<FulfilmentView>("/fulfilment", [identityKey]);
  const [tab, setTab] = useState<Tab>("positions");
  const [onlyOpen, setOnlyOpen] = useState(false);
  const [onlyShort, setOnlyShort] = useState(false);
  const [onlyManual, setOnlyManual] = useState(false);
  const [onlyDelayed, setOnlyDelayed] = useState(false);
  const [onlyNoIntegration, setOnlyNoIntegration] = useState(false);
  const [onlyFlagged, setOnlyFlagged] = useState(false);
  const [target, setTarget] = useState<Target | null>(null);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [created, setCreated] = useState<ManualUpdate | null>(null);

  const data = api.data;
  const mayRequest = (fields: ManualField[]) => can("manual.request") && fields.some((f) => (me?.manual_fields ?? []).includes(f));
  const canPos = mayRequest(POSITION_FIELDS);
  const canShip = mayRequest(SHIPMENT_FIELDS);
  const canLine = mayRequest(ORDER_LINE_FIELDS);
  const request = (t: Target) => { setTarget(t); setDialogOpen(true); };

  const positions = useMemo(() => (data?.positions ?? []).filter((p) =>
    (!onlyOpen || isOpen(p)) && (!onlyShort || p.priority_short_qty > 0) && (!onlyManual || isManual(p))), [data, onlyOpen, onlyShort, onlyManual]);
  const shipments = useMemo(() => (data?.shipments ?? []).filter((s) =>
    (!onlyDelayed || s.delayed) && (!onlyNoIntegration || !s.carrier_integrated)), [data, onlyDelayed, onlyNoIntegration]);
  const trace = useMemo(() => (data?.trace ?? []).filter((t) => !onlyFlagged || t.flags.length > 0), [data, onlyFlagged]);

  const positionColumns: Column<Position>[] = [
    { key: "tender_id", header: "Tender", render: (p) => <TenderCell id={p.tender_id} buyer={p.buyer_name} /> },
    { key: "sku", header: "SKU", render: (p) => <SkuCell sku={p.sku} desc={p.sku_description} /> },
    { key: "effective_priority", header: "Priority", sortValue: (p) => (p.effective_priority ? LEVEL[p.effective_priority] : null), render: (p) => <PriorityBadge priority={p.effective_priority} /> },
    { key: "requested_qty", header: "Requested", format: "qty" },
    { key: "fulfilled_qty", header: "Fulfilled", align: "right", sortValue: (p) => p.fulfilled_qty, render: (p) => (
      <div className="flex flex-col items-end gap-0.5" data-testid="fulfilled-cell">
        <span className="inline-flex items-center gap-1 font-mono tabular-nums">
          {p.fulfilled_source === "MANUAL" && <ManualTag by={p.manual_override?.approved_by} at={p.manual_override?.approved_at} />}
          {qty(p.fulfilled_qty)}
        </span>
        {p.fulfilled_source === "MANUAL" && <span className="font-mono text-ui-2xs text-muted-foreground">JDE {qty(p.jde_fulfilled_qty)}</span>}
      </div>
    ) },
    { key: "pending_qty", header: "Pending", format: "qty" },
    { key: "backordered_qty", header: "Backordered", format: "qty" },
    { key: "progress", header: "Progress", sortValue: (p) => (p.requested_qty ? p.fulfilled_qty / p.requested_qty : 0), render: (p) => <Progress done={p.fulfilled_qty} total={p.requested_qty} /> },
    { key: "priority_short_qty", header: "Short after allocation", title: "Uncovered demand left after the priority-aware allocation (P1 first, then required-by date)", align: "right",
      render: (p) => p.priority_short_qty > 0 ? (
        <div className="flex flex-col items-end gap-0.5" data-testid="shortage-cell">
          <Alert>short {qty(p.priority_short_qty)}</Alert>
          {p.transfer_suggestion && (
            <span className="inline-flex items-center gap-1 whitespace-nowrap text-ui-2xs text-info"><ArrowRightLeft size={10} /> {qty(p.transfer_suggestion.qty)} free at {p.transfer_suggestion.from_branch}</span>
          )}
          {p.import_eta && <span className="whitespace-nowrap text-ui-2xs text-muted-foreground">import ETA {date(p.import_eta)}</span>}
        </div>
      ) : <span className="text-muted-foreground">—</span> },
    { key: "refs", header: "SO · invoice", sortable: false, render: (p) => (
      <div><Refs label="SO" value={p.so_refs} /><Refs label="Inv" value={p.invoice_refs} />{!p.so_refs && !p.invoice_refs && <span className="text-muted-foreground">—</span>}</div>
    ) },
    { key: "shipment_status", header: "Shipment", render: (p) => <ShipmentBadge status={p.shipment_status} /> },
    { key: "position_status", header: "Status", render: (p) => <PositionBadge status={p.position_status} /> },
    ...(canPos ? [{ key: "action", header: <span className="sr-only">Actions</span>, sortable: false, render: (p: Position) => (
      <RequestButton label={`Request a manual update for ${p.tender_id} line ${p.line_no}`}
        onClick={() => request({ entityType: "POSITION", entityKey: p.position_id, fields: POSITION_FIELDS,
          currentValues: { fulfilled_qty: p.fulfilled_qty, planned_branch: p.planned_branch }, context: `${p.buyer_name} · line ${p.line_no} · ${p.sku}` })} />
    ) } as Column<Position>] : []),
  ];

  const shipmentColumns: Column<Shipment>[] = [
    { key: "shipment_no", header: "Shipment", render: (s) => (
      <div><div className="font-mono text-ui-xs font-semibold">{s.shipment_no}</div><div className="whitespace-nowrap text-ui-2xs text-muted-foreground">{s.lines} line{s.lines === 1 ? "" : "s"} · {qty(s.qty)} units</div></div>
    ) },
    { key: "tender_id", header: "Tender", render: (s) => <TenderCell id={s.tender_id} buyer={s.buyer_name} /> },
    { key: "carrier", header: "Carrier", render: (s) => (
      <div className="flex flex-col items-start gap-0.5"><span className="whitespace-nowrap font-semibold">{s.carrier}</span>{!s.carrier_integrated && <NoIntegration />}</div>
    ) },
    { key: "awb_no", header: "AWB", mono: true },
    { key: "origin_branch", header: "Origin", mono: true },
    { key: "ship_date", header: "Shipped", format: "date" },
    { key: "promised_delivery_date", header: "Promised", format: "date" },
    { key: "delivered_date", header: "Delivered", render: (s) => (
      <span className="inline-flex items-center gap-1 whitespace-nowrap">{date(s.delivered_date)}{s.status_source === "MANUAL" && s.delivered_date && <ManualTag by={s.manual_override?.approved_by} at={s.manual_override?.approved_at} />}</span>
    ) },
    { key: "status", header: "Status", sortValue: (s) => `${s.delayed ? 0 : 1}${s.status}`, render: (s) => (
      <div className="flex flex-col items-start gap-0.5" data-testid="shipment-status">
        <span className="inline-flex items-center gap-1"><ShipmentBadge status={s.status} delayed={s.delayed} />{s.status_source === "MANUAL" && <ManualTag by={s.manual_override?.approved_by} at={s.manual_override?.approved_at} />}</span>
        {s.delayed && s.days_late != null && <Alert>{s.days_late} d late</Alert>}
      </div>
    ) },
    { key: "pending_request_id", header: "Pending update", render: (s) => s.pending_request_id ? (
      <Link to="/approvals" data-testid="pending-request" title="A manual update for this shipment is waiting for a checker"
        className="inline-flex items-center gap-1 whitespace-nowrap rounded border border-info/40 bg-info/10 px-1.5 font-mono text-ui-2xs font-bold text-info hover:underline">
        <ClipboardCheck size={10} /> {s.pending_request_id} pending
      </Link>
    ) : <span className="text-muted-foreground">—</span> },
    { key: "value_inr", header: "Value", align: "right", render: (s) => <Inr value={s.value_inr} /> },
    ...(canShip ? [{ key: "action", header: <span className="sr-only">Actions</span>, sortable: false, render: (s: Shipment) => (
      <RequestButton label={`Request a manual update for shipment ${s.shipment_no}`}
        onClick={() => request({ entityType: "SHIPMENT", entityKey: String(s.shipment_no), fields: SHIPMENT_FIELDS,
          currentValues: { shipment_status: s.status, delivered_date: s.delivered_date }, context: `${s.buyer_name} · shipment ${s.shipment_no} · ${s.carrier} AWB ${s.awb_no}` })} />
    ) } as Column<Shipment>] : []),
  ];

  const traceColumns: Column<TraceLine>[] = [
    { key: "order_no", header: "Order line", render: (t) => (
      <div className="whitespace-nowrap"><div className="font-mono text-ui-xs font-semibold">{t.order_no} {t.order_type} · {t.line_no}</div><div className="font-mono text-ui-2xs text-muted-foreground">{t.trace_id}</div></div>
    ) },
    { key: "tender_id", header: "Tender", render: (t) => <TenderCell id={t.tender_id} buyer={t.buyer_name} /> },
    { key: "sku", header: "SKU", render: (t) => <SkuCell sku={t.sku} desc={t.sku_description} /> },
    { key: "branch", header: "Branch", mono: true },
    { key: "ordered_qty", header: "Ordered", format: "qty" },
    { key: "shipped_qty", header: "Shipped", format: "qty" },
    { key: "backordered_qty", header: "Backordered", format: "qty" },
    { key: "invoice_no", header: "Invoice", render: (t) => t.invoice_no != null ? (
      <div className="whitespace-nowrap">
        <span className="inline-flex items-center gap-1 font-mono text-ui-xs">{t.invoice_no}{t.invoice_source === "MANUAL" && <ManualTag />}</span>
        <div className="text-ui-2xs text-muted-foreground">{date(t.invoice_date)}{t.invoice_pay_status ? ` · ${t.invoice_pay_status.toLowerCase()}` : ""}</div>
      </div>
    ) : <span className="text-ui-xs text-muted-foreground">Not invoiced</span> },
    { key: "shipment_no", header: "Shipment", render: (t) => t.shipment_no != null ? (
      <div className="whitespace-nowrap"><span className="font-mono text-ui-xs">{t.shipment_no}</span><div className="text-ui-2xs text-muted-foreground">{t.carrier ?? "—"}</div></div>
    ) : <span className="text-muted-foreground">—</span> },
    { key: "trace_status", header: "Trace status", render: (t) => <TraceBadge status={t.trace_status} /> },
    { key: "flags", header: "Flags", sortValue: (t) => t.flags.length, render: (t) => t.flags.length ? (
      <div className="flex max-w-[14rem] flex-wrap gap-1">
        {t.flags.map((f) => {
          const [tone, label] = FLAG[f] ?? ["neutral", f.replace(/_/g, " ").toLowerCase()];
          return <span key={f} data-testid="trace-flag" data-flag={f}><StatusChip status={f} tone={tone} label={label} /></span>;
        })}
      </div>
    ) : <span className="text-muted-foreground">—</span> },
    { key: "days_uninvoiced", header: "Days uninvoiced", align: "right", mono: true, render: (t) => t.days_uninvoiced != null ? <span className="text-warning">{t.days_uninvoiced} d</span> : "—" },
    { key: "days_late", header: "Days late", align: "right", mono: true, render: (t) => t.days_late != null ? <span className="text-destructive">{t.days_late} d</span> : "—" },
    ...(canLine ? [{ key: "action", header: <span className="sr-only">Actions</span>, sortable: false, render: (t: TraceLine) => (
      <RequestButton label={`Request a manual update for order line ${t.trace_id}`}
        onClick={() => request({ entityType: "ORDER_LINE", entityKey: t.trace_id, fields: ORDER_LINE_FIELDS,
          currentValues: { invoice_no: t.invoice_no }, context: `${t.buyer_name} · SO ${t.order_no} ${t.order_type} line ${t.line_no} · ${t.sku}` })} />
    ) } as Column<TraceLine>] : []),
  ];

  const n = (v: number) => <>{" "}<span className="font-mono opacity-80">{v}</span></>;
  const tabs: { value: Tab; label: ReactNode }[] = [
    { value: "positions", label: <>Tender × SKU fulfilment{n(data?.positions.length ?? 0)}</> },
    { value: "shipments", label: <>Shipments{n(data?.shipments.length ?? 0)}</> },
    { value: "trace", label: <>Order trace{n(data?.trace.length ?? 0)}</> },
  ];

  let body: ReactNode;
  if (api.error && !data) {
    body = <ErrorState error={api.error} title="Fulfilment could not load" onRetry={api.reload} />;
  } else if (!data) {
    body = (
      <div className="space-y-4">
        <SkeletonTiles count={8} />
        <SkeletonCard lines={8} />
      </div>
    );
  } else {
    const t = data.totals;
    const panel: Record<Tab, ReactNode> = {
      positions: (
        <>
          <div className="mb-3 flex flex-wrap items-center gap-2" role="group" aria-label="Position filters">
            <FilterChip active={onlyOpen} onClick={() => setOnlyOpen((v) => !v)} count={data.positions.filter(isOpen).length}>Only open</FilterChip>
            <FilterChip active={onlyShort} onClick={() => setOnlyShort((v) => !v)} count={data.positions.filter((p) => p.priority_short_qty > 0).length}>Only shortages</FilterChip>
            <FilterChip active={onlyManual} onClick={() => setOnlyManual((v) => !v)} count={data.positions.filter(isManual).length}>Only manual</FilterChip>
          </div>
          <DataTable columns={positionColumns} rows={positions} rowKey={(p) => p.position_id} dense caption="Tender x SKU fulfilment" testId="positions-table" maxHeight={620}
            empty={<EmptyState compact title="No tender lines match" message={data.positions.length ? "Clear a filter to see more lines." : "Awarded and in-fulfilment tender lines appear here."} />} />
        </>
      ),
      shipments: (
        <>
          <div className="mb-3 flex flex-wrap items-center gap-2" role="group" aria-label="Shipment filters">
            <FilterChip active={onlyDelayed} onClick={() => setOnlyDelayed((v) => !v)} count={data.shipments.filter((s) => s.delayed).length}>Only delayed</FilterChip>
            <FilterChip active={onlyNoIntegration} onClick={() => setOnlyNoIntegration((v) => !v)} count={data.shipments.filter((s) => !s.carrier_integrated).length}>No carrier integration</FilterChip>
          </div>
          <DataTable columns={shipmentColumns} rows={shipments} rowKey={(s) => String(s.shipment_no)} dense caption="Shipments" testId="shipments-table" maxHeight={620}
            empty={<EmptyState compact title="No shipments match" message={data.shipments.length ? "Clear a filter to see more shipments." : "Ship-confirmed tender orders appear here."} />} />
        </>
      ),
      trace: (
        <>
          <div className="mb-3 flex flex-wrap items-center gap-2" role="group" aria-label="Trace filters">
            <FilterChip active={onlyFlagged} onClick={() => setOnlyFlagged((v) => !v)} count={data.trace.filter((x) => x.flags.length > 0).length}>Only flagged</FilterChip>
          </div>
          <DataTable columns={traceColumns} rows={trace} rowKey={(x) => x.trace_id} dense caption="Sales order to invoice to shipment trace" testId="trace-table" maxHeight={620}
            empty={<EmptyState compact title="No order lines match" message={data.trace.length ? "Clear the filter to see every line." : "Tender sales orders appear here once they are entered in JDE."} />} />
        </>
      ),
    };
    body = (
      <div className="space-y-5">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4 2xl:grid-cols-8" data-testid="fulfilment-kpis">
          <KpiTile label="Requested" value={t.requested_qty} format="qty" definition="Units on awarded, in-fulfilment and completed tender lines." />
          <KpiTile label="Fulfilled" value={t.fulfilled_qty} format="qty" tone="success" definition="Units shipped in JDE, or the approved manual quantity where a manual update applies." />
          <KpiTile label="Pending" value={t.pending_qty} format="qty" definition="Requested − fulfilled." />
          <KpiTile label="Fulfilment" value={t.fulfilment_pct} format="pctRaw" emphasis definition="Fulfilled ÷ requested units, after approved manual updates." />
          <KpiTile label="Delayed shipments" value={t.delayed_shipments} tone={t.delayed_shipments ? "danger" : "default"} definition="Not delivered and the promised delivery date has passed (live)." />
          <KpiTile label="Uninvoiced lines" value={t.uninvoiced_lines} tone={t.uninvoiced_lines ? "warning" : "default"} definition="Ship-confirmed order lines without an invoice." />
          <KpiTile label="Backordered" value={t.backordered_qty} format="qty" tone={t.backordered_qty ? "warning" : "default"} definition="Units on backorder in JDE sales orders." />
          <KpiTile label="Manual overrides" value={t.manual_overrides} definition="Approved maker-checker updates applied on top of JDE values." />
        </div>

        <Card delay={1} testId="fulfilment-tabs" bodyClassName="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Segmented label="Fulfilment view" value={tab} options={tabs} onChange={setTab} />
            {(canPos || canShip || canLine) && (
              <span className="text-ui-2xs text-muted-foreground">“Request update” sends a correction to <Link to="/approvals" className="font-semibold text-primary hover:underline">Approvals</Link> — nothing changes until a checker approves.</span>
            )}
          </div>
          <AnimatePresence mode="wait">
            <motion.div key={tab} initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.4, ease: "easeOut" }}
              data-testid={`panel-${tab}`} className={api.loading ? "opacity-60 transition-opacity" : ""}>
              {panel[tab]}
            </motion.div>
          </AnimatePresence>
        </Card>
      </div>
    );
  }

  return (
    <div>
      <PageHeader title="Fulfilment & shipments" eyebrow="Requested → fulfilled → invoiced → delivered" icon={<Truck size={18} />} meta={api}
        why="One view of every awarded tender line — requested vs fulfilled vs pending — traced through JDE sales orders, invoices and shipments, with delays, uninvoiced lines and backorders flagged, and controlled manual updates where an integration is missing." />

      <AnimatePresence>
        {created && (
          <motion.div key={created.request_id} initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.4, ease: "easeOut" }}
            role="status" data-testid="request-created" className="mb-4 flex items-start gap-2 rounded-lg border border-success/40 bg-success/10 px-3 py-2 text-ui-sm">
            <CheckCircle2 size={16} className="mt-0.5 shrink-0 text-success" />
            <div className="min-w-0 flex-1">
              <span className="font-semibold">{created.request_id} submitted for approval</span> — {created.field_label}{" "}
              <span className="font-mono">{created.current_value ?? "—"}</span> → <span className="font-mono">{created.new_value}</span> on {created.tender_id}.
              <p className="mt-0.5 text-ui-xs text-muted-foreground">
                The system value stays until a checker (Business Head or Planning, not you) approves it.{" "}
                <Link to="/approvals" className="font-semibold text-primary hover:underline">Open approvals</Link>
              </p>
            </div>
            <button type="button" onClick={() => setCreated(null)} aria-label="Dismiss" className="rounded p-0.5 hover:bg-accent"><X size={14} /></button>
          </motion.div>
        )}
      </AnimatePresence>

      {body}

      {target && (
        <ManualUpdateDialog open={dialogOpen} onClose={() => setDialogOpen(false)} entityType={target.entityType} entityKey={target.entityKey}
          fields={target.fields} currentValues={target.currentValues} context={target.context}
          onCreated={(mu) => { setCreated(mu); api.reload(); }} />
      )}
    </div>
  );
}
