import { motion } from "framer-motion";
import { ArrowRight, ClipboardCheck, Lock, MessageSquarePlus, StickyNote, Trophy } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router-dom";
import { Column, DataTable } from "../../../components/DataTable";
import { FIELD, LABEL, WriteError } from "../../../components/Dialog";
import { CoverBadge, Inr, ROLE_LABEL, SlaBadge } from "../../../components/domain";
import { EmptyState } from "../../../components/EmptyState";
import { StatusChip, Tone } from "../../../components/StatusChip";
import { Button } from "../../../components/ui";
import { useAppState } from "../../../context/AppState";
import { apiPost } from "../../../lib/api";
import { ago, date, dateTime, humanize, pctRaw, qty } from "../../../lib/format";
import type { Bid, InventoryRow, ManualUpdate, Note, Position } from "../../../lib/types";

// ------------------------------------------------------------------------------------------------ bids

/** L1 board: every bidder by rank, Stryker highlighted, gap to L1. */
export function BidsTab({ bids }: { bids: Bid[] }) {
  if (!bids.length) {
    return <EmptyState compact icon={<Trophy size={18} />} title="No bids recorded" message="Bids appear once the tender has been opened on the portal and the L1 sheet is loaded." />;
  }
  const sorted = [...bids].sort((a, b) => (a.rank_no ?? 99) - (b.rank_no ?? 99));
  const max = Math.max(...sorted.map((b) => b.quoted_total_inr ?? 0), 1);
  const l1 = sorted.find((b) => b.rank_no === 1);
  const stryker = sorted.find((b) => b.is_stryker);
  return (
    <div className="space-y-3" data-testid="bids-tab">
      <p className="text-ui-xs text-muted-foreground">
        {l1 ? <>L1 is <b className="text-foreground">{l1.bidder_name}</b> at <Inr value={l1.quoted_total_inr} />. </> : "Price bids not opened yet. "}
        {stryker && stryker.rank_no ? <>Stryker ranks <b className="text-foreground">L{stryker.rank_no}</b> of {sorted.length}{stryker.gap_to_l1_pct ? ` (+${pctRaw(stryker.gap_to_l1_pct)} above L1)` : ""}.</> : null}
      </p>
      <ol className="space-y-2" data-testid="bid-board">
        {sorted.map((b, i) => {
          const w = b.quoted_total_inr ? (100 * b.quoted_total_inr) / max : 0;
          return (
            <motion.li key={b.bid_id} initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.4, ease: "easeOut", delay: i * 0.05 }}
              data-testid="bid-row" data-stryker={b.is_stryker ? "true" : undefined}
              className={`grid grid-cols-[3rem_minmax(0,19rem)_minmax(0,1fr)_7rem_6rem] items-center gap-3 rounded-lg border px-3 py-2 ${b.is_stryker ? "border-primary/55 bg-primary/10" : "border-border/70 bg-card/40"}`}>
              <span className={`font-mono text-ui-md font-bold ${b.rank_no === 1 ? "text-success" : "text-muted-foreground"}`}>{b.rank_no ? `L${b.rank_no}` : "—"}</span>
              <span className="min-w-0">
                <span className="flex items-center gap-1.5 truncate font-semibold">{b.bidder_name}{b.is_stryker && <StatusChip status="STRYKER" tone="primary" label="Stryker" />}</span>
                <span className="text-ui-2xs text-muted-foreground">Technically {b.technically_qualified === "Y" ? "qualified" : b.technically_qualified === "N" ? "disqualified" : "pending"} · opened {date(b.bid_opened_on)}</span>
              </span>
              <span className="h-2 overflow-hidden rounded-full bg-muted" aria-hidden>
                <motion.span className={`block h-full rounded-full ${b.is_stryker ? "bg-primary" : "bg-muted-foreground/50"}`} initial={{ width: 0 }} animate={{ width: `${w}%` }} transition={{ duration: 0.5, ease: "easeOut" }} />
              </span>
              <Inr value={b.quoted_total_inr} className="text-right" />
              <span className={`num text-right text-ui-xs ${b.gap_to_l1_pct ? "text-destructive" : "text-success"}`}>{b.gap_to_l1_pct ? `+${pctRaw(b.gap_to_l1_pct)}` : b.rank_no === 1 ? "L1" : "—"}</span>
            </motion.li>
          );
        })}
      </ol>
    </div>
  );
}

// ------------------------------------------------------------------------------------------------ inventory

/** Branch stock for this tender's SKUs (on hand vs committed vs tender demand, after priority allocation). */
export function InventoryTab({ rows, lines }: { rows: InventoryRow[]; lines: Position[] }) {
  const planned = new Set(lines.map((l) => `${l.sku}@${l.planned_branch}`));
  const columns: Column<InventoryRow>[] = [
    { key: "sku", header: "SKU", render: (r) => (
      <span className="block min-w-[11rem] max-w-[16rem]">
        <span className="font-mono text-ui-xs font-semibold">{r.sku}</span>
        <span className="block truncate text-ui-2xs text-muted-foreground" title={r.sku_description}>{r.sku_description}</span>
      </span>
    ) },
    { key: "branch", header: "Branch", render: (r) => (
      <span className="inline-flex flex-col items-start">
        <span className="inline-flex items-center gap-1 font-mono text-ui-xs">{r.branch}{planned.has(`${r.sku}@${r.branch}`) && <StatusChip status="PLANNED" tone="primary" label="planned" />}</span>
        <span className="text-ui-2xs text-muted-foreground">{r.branch_name}</span>
      </span>
    ) },
    { key: "on_hand", header: "On hand", format: "qty" },
    { key: "hard_committed", header: "Hard commit", format: "qty" },
    { key: "soft_committed", header: "Soft commit", format: "qty" },
    { key: "held_qty", header: "On hold", format: "qty", title: "Lots on quality hold" },
    { key: "available", header: "Available", format: "qty" },
    { key: "on_po", header: "On PO", format: "qty" },
    { key: "tender_uncovered_demand", header: "Tender demand", format: "qty", title: "Uncovered demand of awarded tenders at this branch" },
    { key: "allocated_to_tenders", header: "Allocated", format: "qty", title: "Given to tender lines by the priority-aware allocation" },
    { key: "free_after_allocation", header: "Free", align: "right", title: "Available after allocation — can be transferred", render: (r) => (
      <span className={`num ${r.free_after_allocation > 0 && !planned.has(`${r.sku}@${r.branch}`) ? "font-semibold text-info" : ""}`}>{qty(r.free_after_allocation)}</span>
    ) },
    { key: "net_position", header: "Net", align: "right", render: (r) => <span className={`num ${r.net_position < 0 ? "font-semibold text-destructive" : ""}`}>{qty(r.net_position)}</span> },
    { key: "cover_status", header: "Cover", render: (r) => <CoverBadge status={r.cover_status} /> },
  ];
  return (
    <div className="space-y-2" data-testid="inventory-tab">
      <DataTable<InventoryRow> columns={columns} rows={rows} rowKey={(r) => `${r.sku}@${r.branch}`} initialSort={{ key: "sku", dir: "asc" }} caption="Branch inventory for this tender's SKUs" dense testId="inventory-table"
        empty={<EmptyState compact title="No stock rows" message="None of this tender's SKUs is stocked at any branch." />} />
      <p className="text-ui-2xs text-muted-foreground">JDE F41021 on-hand by branch. Free stock at a branch other than the planned one is what transfer suggestions draw from.</p>
    </div>
  );
}

// ------------------------------------------------------------------------------------------------ notes

export function NotesTab({ tenderId, notes, writeBlock, onAdded }: { tenderId: string; notes: Note[]; writeBlock: string | null; onAdded: (n: Note) => void }) {
  const { can } = useAppState();
  const [body, setBody] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const mayAdd = can("note.add");
  const sorted = [...notes].sort((a, b) => b.created_at.localeCompare(a.created_at));

  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      const n = await apiPost<Note>(`/tenders/${encodeURIComponent(tenderId)}/notes`, { body: body.trim() });
      setBody("");
      onAdded(n);
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]" data-testid="notes-tab">
      <div>
        {sorted.length ? (
          <ol className="space-y-2" data-testid="notes-list">
            {sorted.map((n) => (
              <li key={n.note_id} className="rounded-lg border border-border/70 bg-card/40 px-3 py-2" data-testid="note-row">
                <div className="flex flex-wrap items-center gap-2 text-ui-xs">
                  <StickyNote size={12} className="text-muted-foreground" />
                  <span className="font-semibold">{n.author}</span>
                  {n.author_role && <span className="text-ui-2xs text-muted-foreground">as {humanize(n.author_role)}</span>}
                  <span className="ml-auto text-ui-2xs text-muted-foreground" title={dateTime(n.created_at)}>{ago(n.created_at)}</span>
                </div>
                <p className="mt-1 whitespace-pre-wrap text-ui-sm leading-relaxed">{n.body}</p>
              </li>
            ))}
          </ol>
        ) : <EmptyState compact icon={<StickyNote size={18} />} title="No notes yet" message="Notes replace the remarks column of the tracker — every note is kept in the change history." />}
      </div>
      <div className="rounded-lg border border-border/80 bg-background/30 p-3">
        {mayAdd ? (
          <div className="space-y-2">
            <label className="block space-y-1">
              <span className={LABEL}>Add a note</span>
              <textarea name="body" className={`${FIELD} min-h-[96px]`} value={body} onChange={(e) => setBody(e.target.value)} maxLength={2000}
                placeholder="e.g. Hospital stores confirmed the call-off date; dealer to collect from Gurugram" data-testid="note-body" />
            </label>
            <div className="flex items-center justify-between gap-2">
              <span className="text-ui-2xs text-muted-foreground">{writeBlock ?? "Visible to every role on this tender."}</span>
              <Button variant="primary" icon={<MessageSquarePlus size={14} />} onClick={submit} disabled={busy || !body.trim() || !!writeBlock} data-testid="note-submit">
                {busy ? "Saving…" : "Add note"}
              </Button>
            </div>
            <WriteError error={error} />
          </div>
        ) : (
          <p className="flex items-start gap-1.5 text-ui-xs text-muted-foreground" data-testid="note-locked">
            <Lock size={13} className="mt-px shrink-0" /> Read-only viewers cannot add notes — ask an admin for a Planning, Tender Ops, Sales or Business Head role.
          </p>
        )}
      </div>
    </div>
  );
}

// ------------------------------------------------------------------------------------------------ approvals

const MU_TONE: Record<ManualUpdate["status"], Tone> = { PENDING: "info", APPROVED: "success", REJECTED: "danger", WITHDRAWN: "neutral" };

export function ApprovalsTab({ approvals }: { approvals: ManualUpdate[] }) {
  const { sees } = useAppState();
  if (!approvals.length) {
    return <EmptyState compact icon={<ClipboardCheck size={18} />} title="No manual updates" message="Nothing on this tender has been changed outside JDE. Requests made from the SKU lines or order trace tabs appear here." />;
  }
  const sorted = [...approvals].sort((a, b) => b.requested_at.localeCompare(a.requested_at));
  return (
    <div className="space-y-2" data-testid="approvals-tab">
      <ol className="space-y-2">
        {sorted.map((a) => (
          <li key={a.request_id} className="rounded-lg border border-border/70 bg-card/40 px-3 py-2.5" data-testid="approval-row">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono text-ui-xs font-semibold">{a.request_id}</span>
              <StatusChip status={a.status} tone={MU_TONE[a.status]} />
              <span className="text-ui-sm font-semibold">{a.field_label}</span>
              <span className="font-mono text-ui-2xs text-muted-foreground">{a.entity_type} {a.entity_key}</span>
              {a.status === "PENDING" && <span className="ml-auto"><SlaBadge state={a.sla.state} dueAt={a.sla.reminder_due_at} /></span>}
            </div>
            <div className="mt-1 flex flex-wrap items-center gap-1.5 text-ui-xs">
              <span className="rounded bg-muted px-1.5 font-mono">{a.current_value ?? "∅"}</span>
              <ArrowRight size={12} className="text-muted-foreground" />
              <span className="rounded bg-primary/12 px-1.5 font-mono text-primary">{a.new_value}</span>
              {a.evidence_ref && <span className="text-ui-2xs text-muted-foreground">evidence {a.evidence_ref}</span>}
            </div>
            <p className="mt-1 text-ui-xs leading-relaxed text-muted-foreground">“{a.reason}”</p>
            <div className="mt-1 flex flex-wrap gap-x-3 text-ui-2xs text-muted-foreground">
              <span>Requested by {a.requested_by} ({ROLE_LABEL[a.requested_role as keyof typeof ROLE_LABEL] ?? humanize(a.requested_role)}) {ago(a.requested_at)}</span>
              {a.reviewed_by && <span>{humanize(a.status)} by {a.reviewed_by} {ago(a.reviewed_at)}{a.review_comment ? ` — “${a.review_comment}”` : ""}</span>}
            </div>
          </li>
        ))}
      </ol>
      {sees("approvals") && approvals.some((a) => a.status === "PENDING") && (
        <Link to="/approvals" className="inline-flex items-center gap-1 text-ui-sm font-semibold text-primary hover:underline">Review pending requests in Approvals <ArrowRight size={13} /></Link>
      )}
    </div>
  );
}
