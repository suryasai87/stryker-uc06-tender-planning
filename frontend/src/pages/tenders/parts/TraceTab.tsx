import { Lock, Pencil, Unplug } from "lucide-react";
import { useState } from "react";
import { Column, DataTable } from "../../../components/DataTable";
import { Alert, Inr, ManualTag, ShipmentBadge, TraceBadge } from "../../../components/domain";
import { ManualUpdateDialog } from "../../../components/ManualUpdateDialog";
import { StatusChip } from "../../../components/StatusChip";
import { Button } from "../../../components/ui";
import { useAppState } from "../../../context/AppState";
import { date, humanize, qty } from "../../../lib/format";
import type { ManualEntity, ManualField, ManualUpdate, TraceLine } from "../../../lib/types";
import { PendingChips, pendingByEntity } from "./LinesTab";

/** Stable references (ManualUpdateDialog memoises on them). */
export const SHIPMENT_FIELDS: ManualField[] = ["shipment_status", "delivered_date"];
export const ORDER_LINE_FIELDS: ManualField[] = ["invoice_no"];

const FLAG_TONE: Record<string, "danger" | "warning" | "violet" | "info" | "neutral"> = {
  DELAYED: "danger", INVOICE_PENDING: "warning", BACKORDER: "danger", NO_CARRIER_INTEGRATION: "neutral", MANUAL_OVERRIDE: "violet", RESERVATION_ON_LOST_TENDER: "warning",
};

interface Target { entity: ManualEntity; key: string; fields: ManualField[]; line: TraceLine }

/** SO line → invoice → shipment, with request-update buttons for the fields JDE / the carrier cannot provide. */
export function TraceTab({ trace, approvals, writeBlock, onRequested }: {
  trace: TraceLine[];
  approvals: ManualUpdate[];
  writeBlock: string | null;
  onRequested: (mu: ManualUpdate) => void;
}) {
  const { can, me } = useAppState();
  const [target, setTarget] = useState<Target | null>(null);
  const mine = me?.manual_fields ?? [];
  const maker = can("manual.request");
  const mayShipment = maker && mine.some((f) => SHIPMENT_FIELDS.includes(f));
  const mayInvoice = maker && mine.includes("invoice_no");
  const pendingShip = pendingByEntity(approvals, "SHIPMENT");
  const pendingLine = pendingByEntity(approvals, "ORDER_LINE");

  const columns: Column<TraceLine>[] = [
    { key: "order_no", header: "Sales order", mono: true, sortValue: (t) => t.order_no * 1000 + t.line_no, render: (t) => (
      <span className="block whitespace-nowrap">
        <span className="font-mono text-ui-xs font-semibold">{t.order_no} {t.order_type}</span>
        <span className="block font-mono text-ui-2xs text-muted-foreground">line {t.line_no} · {t.branch} · {date(t.order_date)}</span>
      </span>
    ) },
    { key: "sku", header: "SKU", render: (t) => (
      <span className="block min-w-[9rem] max-w-[13rem]">
        <span className="font-mono text-ui-xs">{t.sku}</span>
        <span className="block truncate text-ui-2xs text-muted-foreground" title={t.sku_description}>{t.sku_description}</span>
      </span>
    ) },
    { key: "shipped_qty", header: "Shipped", align: "right", title: "Shipped of ordered (backordered below)", render: (t) => (
      <span className="inline-flex flex-col items-end whitespace-nowrap">
        <span><span className="num">{qty(t.shipped_qty)}</span><span className="text-ui-2xs text-muted-foreground"> / {qty(t.ordered_qty)}</span></span>
        {t.backordered_qty > 0 && <span className="text-ui-2xs font-semibold text-destructive">{qty(t.backordered_qty)} B/O</span>}
      </span>
    ) },
    { key: "trace_status", header: "Status", render: (t) => (
      <span className="inline-flex flex-col items-start gap-0.5">
        <TraceBadge status={t.trace_status} />
        <span className="text-ui-2xs text-muted-foreground">{t.jde_status}</span>
      </span>
    ) },
    { key: "invoice_no", header: "Invoice", render: (t) => (
      <span className="flex flex-col items-start gap-1">
        {t.invoice_no ? (
          <span className="block whitespace-nowrap">
            <span className="inline-flex items-center gap-1 font-mono text-ui-xs">{t.invoice_no}{t.invoice_source === "MANUAL" && <ManualTag />}</span>
            <span className="block text-ui-2xs text-muted-foreground">{date(t.invoice_date)} · <Inr value={t.invoice_gross_inr} />{t.invoice_pay_status ? ` · ${humanize(t.invoice_pay_status)}` : ""}</span>
          </span>
        ) : t.days_uninvoiced !== null ? <span className="text-ui-xs font-semibold text-warning">not invoiced</span> : <span className="text-muted-foreground">—</span>}
        {mayInvoice && (
          <Button size="sm" variant="ghost" className="-ml-2" icon={<Pencil size={11} />} disabled={!!writeBlock} title={writeBlock ?? "Request an invoice number raised outside JDE"}
            onClick={(e) => { e.stopPropagation(); setTarget({ entity: "ORDER_LINE", key: t.trace_id, fields: ORDER_LINE_FIELDS, line: t }); }}
            data-testid={`request-invoice-${t.trace_id}`}>Invoice no.</Button>
        )}
        <PendingChips items={pendingLine.get(t.trace_id)} />
      </span>
    ) },
    { key: "shipment_no", header: "Shipment · delivery", render: (t) => {
      const shipKey = t.shipment_no !== null ? String(t.shipment_no) : null;
      if (!t.shipment_no) return <span className="text-muted-foreground">—</span>;
      return (
        <span className="flex flex-col items-start gap-1">
          <span className="flex items-center gap-1 whitespace-nowrap text-ui-2xs text-muted-foreground">
            <span className="font-mono text-ui-xs text-foreground">{t.shipment_no}</span> · {t.carrier} · {t.awb_no}
            {t.carrier_integrated === false && <span title="This carrier has no tracking integration — status comes from manual updates"><Unplug size={11} className="text-warning" aria-label="No carrier integration" /></span>}
          </span>
          {t.shipment_status && (
            <span className="inline-flex items-center gap-1">
              <ShipmentBadge status={t.shipment_status} delayed={(t.days_late ?? 0) > 0} />
              {t.shipment_status_source === "MANUAL" && <ManualTag />}
            </span>
          )}
          <span className="whitespace-nowrap text-ui-2xs text-muted-foreground">
            promised {date(t.promised_delivery_date)}{t.delivered_date ? ` · delivered ${date(t.delivered_date)}` : ""}
          </span>
          {mayShipment && shipKey && (
            <Button size="sm" variant="ghost" className="-ml-2" icon={<Pencil size={11} />} disabled={!!writeBlock} title={writeBlock ?? "Request a shipment status / delivered date update"}
              onClick={(e) => { e.stopPropagation(); setTarget({ entity: "SHIPMENT", key: shipKey, fields: SHIPMENT_FIELDS, line: t }); }}
              data-testid={`request-shipment-${t.trace_id}`}>Shipment update</Button>
          )}
          <PendingChips items={shipKey ? pendingShip.get(shipKey) : undefined} />
        </span>
      );
    } },
    { key: "flags", header: "Flags", sortValue: (t) => (t.days_late ?? 0) * 10 + (t.days_uninvoiced ?? 0), render: (t) => (
      <span className="flex min-w-[8rem] flex-wrap gap-1" data-testid="trace-flags">
        {t.days_late !== null && t.days_late > 0 && <Alert>{t.days_late} d late</Alert>}
        {t.days_uninvoiced !== null && t.days_uninvoiced > 0 && <span className="text-ui-xs font-semibold text-warning">{t.days_uninvoiced} d uninvoiced</span>}
        {t.flags.filter((f) => f !== "DELAYED" && f !== "INVOICE_PENDING").map((f) => <StatusChip key={f} status={f} tone={FLAG_TONE[f] ?? "neutral"} label={humanize(f)} />)}
        {!t.flags.length && t.days_late === null && t.days_uninvoiced === null && <span className="text-ui-xs text-muted-foreground">—</span>}
      </span>
    ) },
    { key: "extended_inr", header: "Value", align: "right", render: (t) => <Inr value={t.extended_inr} /> },
  ];
  const t = target?.line;
  return (
    <div className="space-y-2" data-testid="trace-tab">
      <DataTable<TraceLine> columns={columns} rows={trace} rowKey={(r) => r.trace_id} initialSort={{ key: "order_no", dir: "asc" }} caption="Order trace" dense testId="trace-table"
        empty={<p className="rounded-lg border border-dashed border-border p-4 text-center text-ui-xs text-muted-foreground">No sales order has been entered for this tender yet.</p>} />
      {!(mayShipment || mayInvoice) && (
        <p className="flex items-center gap-1.5 text-ui-2xs text-muted-foreground" data-testid="trace-request-locked">
          <Lock size={11} /> Tender Operations requests shipment status, delivered date and invoice number updates; a checker approves them before they apply.
        </p>
      )}
      <ManualUpdateDialog open={!!target} onClose={() => setTarget(null)} entityType={target?.entity ?? "SHIPMENT"} entityKey={target?.key ?? ""}
        fields={target?.fields ?? SHIPMENT_FIELDS}
        currentValues={{ shipment_status: t?.shipment_status ?? null, delivered_date: t?.delivered_date ?? null, invoice_no: t?.invoice_no ?? null }}
        context={t ? (target!.entity === "SHIPMENT" ? `${t.buyer_name} · shipment ${t.shipment_no} (${t.carrier ?? "carrier"})` : `${t.buyer_name} · SO ${t.order_no} line ${t.line_no}`) : ""}
        onCreated={onRequested} />
    </div>
  );
}
