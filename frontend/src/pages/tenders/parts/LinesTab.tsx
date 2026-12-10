import { ArrowLeftRight, Lock, Pencil } from "lucide-react";
import { useState } from "react";
import { Column, DataTable } from "../../../components/DataTable";
import { Alert, Inr, ManualTag, PositionBadge } from "../../../components/domain";
import { ManualUpdateDialog } from "../../../components/ManualUpdateDialog";
import { StatusChip } from "../../../components/StatusChip";
import { Button } from "../../../components/ui";
import { useAppState } from "../../../context/AppState";
import { date, qty } from "../../../lib/format";
import type { ManualField, ManualUpdate, Position } from "../../../lib/types";

/** Stable reference (ManualUpdateDialog memoises on it). */
export const POSITION_FIELDS: ManualField[] = ["fulfilled_qty", "planned_branch"];

/** Pending maker-checker requests per entity key. */
export function pendingByEntity(approvals: ManualUpdate[], entity: ManualUpdate["entity_type"]): Map<string, ManualUpdate[]> {
  const m = new Map<string, ManualUpdate[]>();
  for (const a of approvals) {
    if (a.status !== "PENDING" || a.entity_type !== entity) continue;
    m.set(a.entity_key, [...(m.get(a.entity_key) ?? []), a]);
  }
  return m;
}

export function PendingChips({ items }: { items: ManualUpdate[] | undefined }) {
  if (!items?.length) return null;
  return (
    <span className="flex flex-wrap gap-1">
      {items.map((a) => (
        <span key={a.request_id} title={`${a.field_label}: ${a.current_value ?? "—"} → ${a.new_value} (awaiting a checker)`}>
          <StatusChip status="PENDING" tone="info" label={`${a.request_id} pending`} />
        </span>
      ))}
    </span>
  );
}

export function LinesTab({ lines, approvals, writeBlock, onRequested }: {
  lines: Position[];
  approvals: ManualUpdate[];
  writeBlock: string | null;
  onRequested: (mu: ManualUpdate) => void;
}) {
  const { can, me, reference } = useAppState();
  const [target, setTarget] = useState<Position | null>(null);
  const mayRequest = can("manual.request") && (me?.manual_fields ?? []).some((f) => POSITION_FIELDS.includes(f));
  const pending = pendingByEntity(approvals, "POSITION");
  const branchName = (code: string | null) => reference?.branches.find((b) => b.code === code)?.name ?? null;

  const columns: Column<Position>[] = [
    { key: "line_no", header: "#", mono: true, width: 36 },
    { key: "sku", header: "SKU", render: (p) => (
      <span className="block min-w-[9.5rem] max-w-[12.5rem]">
        <span className="font-mono text-ui-xs font-semibold">{p.sku}</span>
        <span className="block truncate text-ui-2xs text-muted-foreground" title={p.sku_description}>{p.sku_description}</span>
      </span>
    ) },
    { key: "requested_qty", header: "Requested", format: "qty" },
    { key: "fulfilled_qty", header: "Fulfilled", align: "right", render: (p) => (
      <span className="inline-flex items-center justify-end gap-1" title={p.fulfilled_source === "MANUAL" ? `JDE shipped ${qty(p.jde_fulfilled_qty)}` : undefined}>
        {p.fulfilled_source === "MANUAL" && <ManualTag by={p.manual_override?.approved_by} at={p.manual_override?.approved_at} />}
        <span className="num">{qty(p.fulfilled_qty)}</span>
      </span>
    ) },
    { key: "pending_qty", header: "Pending", format: "qty" },
    { key: "allocated_qty", header: "Covered by", align: "right",
      title: "Committed = hard-committed against the sales order in JDE · Allocated = free stock given to this line by the priority-aware allocation (P1 first, then required-by date)",
      sortValue: (p) => p.committed_qty + p.allocated_qty, render: (p) => (
        <span className="inline-flex flex-col items-end whitespace-nowrap text-ui-2xs text-muted-foreground">
          <span><span className="num text-ui-sm text-foreground">{qty(p.committed_qty)}</span> committed</span>
          <span><span className={`num text-ui-sm ${p.allocated_qty ? "text-info" : "text-foreground"}`}>{qty(p.allocated_qty)}</span> allocated</span>
        </span>
      ) },
    { key: "priority_short_qty", header: "Short", align: "right", title: "Uncovered after the priority-aware allocation — the real shortage", render: (p) => (
      p.priority_short_qty > 0 ? <Alert>{qty(p.priority_short_qty)}</Alert> : <span className="num text-muted-foreground">0</span>
    ) },
    { key: "available_at_branch", header: "Stock", align: "right", title: "Available at the planned branch · across the network", render: (p) => (
      <span className="inline-flex flex-col items-end whitespace-nowrap">
        <span><span className="num">{qty(p.available_at_branch)}</span> <span className="font-mono text-ui-2xs text-muted-foreground" title={branchName(p.planned_branch) ?? undefined}>at {p.planned_branch ?? "—"}</span></span>
        <span className="text-ui-2xs text-muted-foreground"><span className="num">{qty(p.available_network)}</span> network</span>
      </span>
    ) },
    { key: "transfer", header: "Transfer", sortValue: (p) => p.transfer_suggestion?.qty ?? null, render: (p) => (
      p.transfer_suggestion ? (
        <span className="inline-flex items-center gap-1 whitespace-nowrap text-ui-xs text-info" data-testid="transfer-suggestion"
          title={`Move ${p.transfer_suggestion.qty} free units from ${branchName(p.transfer_suggestion.from_branch) ?? p.transfer_suggestion.from_branch}`}>
          <ArrowLeftRight size={12} /> {qty(p.transfer_suggestion.qty)} from {p.transfer_suggestion.from_branch}
        </span>
      ) : <span className="text-muted-foreground">—</span>
    ) },
    { key: "plan_status", header: "Plan", render: (p) => (
      <span className="inline-flex flex-col items-start gap-0.5">
        <PositionBadge status={p.position_status} />
        <span className="text-ui-2xs text-muted-foreground">{p.plan_status ?? "—"}</span>
      </span>
    ) },
    { key: "import_eta", header: "Import ETA", render: (p) => {
      const late = !!p.import_eta && !!p.required_by_date && p.import_eta > p.required_by_date;
      return <span className={`whitespace-nowrap text-ui-xs ${late ? "font-semibold text-destructive" : ""}`} title={late ? "Arrives after the required-by date" : undefined}>{date(p.import_eta)}</span>;
    } },
    { key: "line_value_inr", header: "Value", align: "right", render: (p) => <Inr value={p.line_value_inr} className="whitespace-nowrap" /> },
  ];
  if (mayRequest) {
    columns.push({ key: "action", header: "Update", sortable: false, align: "right", render: (p) => (
      <span className="inline-flex flex-col items-end gap-1">
        <Button size="sm" icon={<Pencil size={12} />} onClick={(e) => { e.stopPropagation(); setTarget(p); }} disabled={!!writeBlock}
          title={writeBlock ?? "Request a maker-checker update of fulfilled qty or planned branch"} data-testid={`request-update-${p.line_no}`} className="whitespace-nowrap">Request update</Button>
        <PendingChips items={pending.get(p.position_id)} />
      </span>
    ) });
  }

  return (
    <div className="space-y-2" data-testid="lines-tab">
      <DataTable<Position> columns={columns} rows={lines} rowKey={(p) => p.position_id} initialSort={{ key: "line_no", dir: "asc" }} caption="SKU lines" dense testId="lines-table" />
      {!mayRequest && (
        <p className="flex items-center gap-1.5 text-ui-2xs text-muted-foreground" data-testid="request-locked">
          <Lock size={11} /> Planning requests manual updates of fulfilled quantity and planned branch; a checker approves them before they apply.
        </p>
      )}
      <ManualUpdateDialog open={!!target} onClose={() => setTarget(null)} entityType="POSITION" entityKey={target?.position_id ?? ""} fields={POSITION_FIELDS}
        currentValues={{ fulfilled_qty: target?.fulfilled_qty ?? null, planned_branch: target?.planned_branch ?? null }}
        context={target ? `${target.buyer_name} · line ${target.line_no} · ${target.sku}` : ""} onCreated={onRequested} />
    </div>
  );
}
