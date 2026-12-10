import { ArrowRight, ArrowRightLeft, Boxes, FilterX, Grid3x3, PackageSearch, Search, Table2, TriangleAlert } from "lucide-react";
import { ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { Card } from "../../components/Card";
import { Column, DataTable } from "../../components/DataTable";
import { FIELD, LABEL } from "../../components/Dialog";
import { CoverBadge, PriorityBadge, STAGE_LABEL } from "../../components/domain";
import { EmptyState } from "../../components/EmptyState";
import { ErrorState } from "../../components/ErrorState";
import { KpiTile } from "../../components/KpiTile";
import { PageHeader } from "../../components/PageHeader";
import { SkeletonCard, SkeletonTiles } from "../../components/Skeleton";
import { StatusChip } from "../../components/StatusChip";
import { Button, Segmented } from "../../components/ui";
import { useAppState } from "../../context/AppState";
import { useApi } from "../../hooks/useApi";
import { withQuery } from "../../lib/api";
import { date, qty } from "../../lib/format";
import type { CoverStatus, InventoryRow, InventoryView, LotRow, Position, TransferSuggestion } from "../../lib/types";
import { SidePanel } from "./SidePanel";

const STATUSES: CoverStatus[] = ["SHORT", "TIGHT", "OK", "EXCESS"];
const STATUS_LABEL: Record<CoverStatus, string> = {
  SHORT: "Short: uncovered tender demand exceeds available stock",
  TIGHT: "Tight: available barely covers demand",
  OK: "OK: demand covered",
  EXCESS: "Excess: free stock beyond any demand",
};
const CELL_CLS: Record<CoverStatus, string> = {
  SHORT: "border-destructive/45 bg-destructive/15 text-destructive",
  TIGHT: "border-warning/45 bg-warning/15 text-warning",
  OK: "border-success/35 bg-success/10 text-success",
  EXCESS: "border-info/40 bg-info/12 text-info",
};
const SELECT = `${FIELD} py-1.5`;

type InvTotals = InventoryView["totals"];
type Sel = { sku: string; branch: string };
const keyOf = (sku: string, branch: string) => `${sku}|${branch}`;

function totalsOf(rows: InventoryRow[]): InvTotals {
  const sum = (f: (r: InventoryRow) => number) => rows.reduce((n, r) => n + (f(r) || 0), 0);
  return {
    on_hand: sum((r) => r.on_hand), available: sum((r) => r.available), uncovered_demand: sum((r) => r.tender_uncovered_demand),
    short_rows: rows.filter((r) => r.cover_status === "SHORT").length, held_qty: sum((r) => r.held_qty), on_po: sum((r) => r.on_po),
    free_after_allocation: sum((r) => r.free_after_allocation),
  };
}

function TotalsStrip({ t, filtered }: { t: InvTotals; filtered: boolean }) {
  const hint = filtered ? "for the filtered rows" : undefined;
  return (
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4 2xl:grid-cols-7" data-testid="inventory-totals">
      <KpiTile label="On hand" value={t.on_hand} format="qty" hint={hint} definition="Units on hand across the SKU × branch rows (JDE F41021, every lot)." />
      <KpiTile label="Available" value={t.available} format="qty" hint={hint} definition="On hand minus hard and soft commitments, approved lots only." />
      <KpiTile label="Uncovered tender demand" value={t.uncovered_demand} format="qty" tone={t.uncovered_demand ? "danger" : "default"} hint={hint}
        definition="Awarded and in-fulfilment tender quantity not yet covered by a JDE commitment." />
      <KpiTile label="Short rows" value={t.short_rows} format="num" tone={t.short_rows ? "danger" : "default"} emphasis={t.short_rows > 0}
        definition="SKU × branch rows whose uncovered tender demand exceeds the stock available there." />
      <KpiTile label="On quality hold" value={t.held_qty} format="qty" tone={t.held_qty ? "warning" : "default"}
        definition="Units in HOLD lots: on hand but not available to allocate until quality releases them." />
      <KpiTile label="On PO" value={t.on_po} format="qty" definition="Inbound on purchase or import orders (not yet available)." />
      <KpiTile label="Free after allocation" value={t.free_after_allocation} format="qty" tone="success"
        definition="Available minus what the priority-aware allocation gave to tender lines: stock that can move to another branch." />
    </div>
  );
}

function Legend() {
  return (
    <ul className="flex flex-wrap items-center gap-x-3 gap-y-1 text-ui-2xs text-muted-foreground" aria-label="Cover status colours">
      {STATUSES.map((s) => (
        <li key={s} className="inline-flex items-center gap-1.5" title={STATUS_LABEL[s]}>
          <span className={`h-3 w-3 rounded-sm border ${CELL_CLS[s]}`} aria-hidden />{s.charAt(0) + s.slice(1).toLowerCase()}
        </li>
      ))}
      <li>cell = available · <span className="font-semibold">need</span> = uncovered tender demand</li>
    </ul>
  );
}

/** SKU × branch heatmap: rows SKU, columns branch; a cell shows available vs uncovered demand, coloured by cover status. */
function Matrix({ rows, branches, selected, onOpen }: {
  rows: InventoryRow[];
  branches: { code: string; name: string }[];
  selected: Sel | null;
  onOpen: (s: Sel) => void;
}) {
  const cells = useMemo(() => new Map(rows.map((r) => [keyOf(r.sku, r.branch), r])), [rows]);
  const skus = useMemo(() => {
    const m = new Map<string, InventoryRow>();
    for (const r of rows) if (!m.has(r.sku)) m.set(r.sku, r);
    return [...m.values()].sort((a, b) => a.franchise_code.localeCompare(b.franchise_code) || a.sku.localeCompare(b.sku, undefined, { numeric: true }));
  }, [rows]);
  return (
    <div className="overflow-auto rounded-lg border border-border/80" style={{ maxHeight: 560 }}>
      <table className="w-full border-collapse text-ui-sm" data-testid="inventory-matrix" aria-label="SKU by branch cover">
        <thead className="sticky top-0 z-[1] bg-card/95 backdrop-blur">
          <tr>
            <th scope="col" className="border-b border-border px-3 py-2 text-left text-ui-2xs font-bold uppercase tracking-wide text-muted-foreground">SKU</th>
            {branches.map((b) => (
              <th key={b.code} scope="col" className="border-b border-border px-2 py-2 text-center text-ui-2xs font-bold uppercase tracking-wide text-muted-foreground" title={b.name}>
                <span className="block font-mono">{b.code}</span>
                <span className="block max-w-[7.5rem] truncate font-medium normal-case tracking-normal">{b.name}</span>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {skus.map((s) => (
            <tr key={s.sku} className="border-b border-border/40 last:border-0" data-testid="matrix-row" data-sku={s.sku}>
              <th scope="row" className="max-w-[17rem] px-3 py-1.5 text-left align-middle font-normal">
                <span className="block font-mono text-ui-xs font-semibold">{s.sku}</span>
                <span className="block truncate text-ui-2xs text-muted-foreground" title={s.sku_description}>{s.sku_description} · {s.franchise_code}</span>
              </th>
              {branches.map((b) => {
                const r = cells.get(keyOf(s.sku, b.code));
                if (!r) return <td key={b.code} className="px-1.5 py-1 text-center text-muted-foreground/60" aria-label={`${s.sku} at ${b.code}: no stock or demand`}>·</td>;
                const sel = selected?.sku === r.sku && selected.branch === r.branch;
                return (
                  <td key={b.code} className="px-1.5 py-1">
                    <button type="button" data-testid="matrix-cell" data-status={r.cover_status} data-cell={keyOf(r.sku, r.branch)}
                      onClick={() => onOpen({ sku: r.sku, branch: r.branch })}
                      aria-label={`${r.sku} at ${b.name}: available ${r.available}, uncovered tender demand ${r.tender_uncovered_demand}, ${r.cover_status}`}
                      title={`${b.name} · on hand ${qty(r.on_hand)} · available ${qty(r.available)} · uncovered ${qty(r.tender_uncovered_demand)} · allocated ${qty(r.allocated_to_tenders)} · free ${qty(r.free_after_allocation)}`}
                      className={`flex w-full min-w-[5.5rem] flex-col items-center rounded-md border px-2 py-1 font-mono leading-tight transition hover:brightness-125 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${CELL_CLS[r.cover_status]} ${sel ? "ring-2 ring-ring" : ""}`}>
                      <span className="text-ui-sm font-semibold">{qty(r.available)}</span>
                      <span className="text-ui-2xs opacity-90">{r.tender_uncovered_demand > 0 ? `need ${qty(r.tender_uncovered_demand)}` : r.held_qty > 0 ? `${qty(r.held_qty)} held` : "no need"}</span>
                    </button>
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Transfers({ items, branchName, onOpen }: { items: TransferSuggestion[]; branchName: (c: string) => string; onOpen?: (s: Sel) => void }) {
  if (!items.length) {
    return <EmptyState compact icon={<ArrowRightLeft size={18} />} title="No transfers suggested" message="Every shortage in view is either covered at its branch or has no surplus elsewhere in the network." />;
  }
  return (
    <ul className="space-y-2" data-testid="transfer-list">
      {items.map((t) => (
        <li key={`${t.sku}-${t.from_branch}-${t.to_branch}-${t.for_tender_id}`} data-testid="transfer"
          className="rounded-lg border border-border/80 bg-background/30 px-3 py-2">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 font-mono text-ui-sm font-semibold">
              <span title={branchName(t.from_branch)}>{t.from_branch}</span>
              <ArrowRight size={13} className="text-primary" aria-label="to" />
              <span title={branchName(t.to_branch)}>{t.to_branch}</span>
            </span>
            <span className="font-mono text-ui-sm font-semibold text-primary">{qty(t.qty)} units</span>
            <PriorityBadge priority={t.priority} />
          </div>
          {onOpen ? (
            <button type="button" onClick={() => onOpen({ sku: t.sku, branch: t.to_branch })} className="mt-0.5 block text-left text-ui-xs hover:underline"
              aria-label={`Open ${t.sku} at ${t.to_branch}`}>
              <span className="font-mono">{t.sku}</span> <span className="text-muted-foreground">· {t.sku_description}</span>
            </button>
          ) : (
            <div className="mt-0.5 text-ui-xs"><span className="font-mono">{t.sku}</span> <span className="text-muted-foreground">· {t.sku_description}</span></div>
          )}
          <div className="mt-0.5 text-ui-xs">
            for <Link to={`/tenders/${t.for_tender_id}`} className="font-mono font-semibold text-primary hover:underline">{t.for_tender_id}</Link>
            <span className="text-muted-foreground"> · {t.for_buyer}</span>
          </div>
          <p className="mt-0.5 text-ui-2xs leading-relaxed text-muted-foreground">{branchName(t.from_branch)} → {branchName(t.to_branch)}: {t.reason}</p>
        </li>
      ))}
    </ul>
  );
}

function Fact({ label, value, tone }: { label: string; value: ReactNode; tone?: string }) {
  return (
    <div className="min-w-0">
      <dt className="text-ui-2xs font-semibold uppercase tracking-wide text-muted-foreground">{label}</dt>
      <dd className={`num mt-0.5 text-ui-md font-semibold ${tone ?? ""}`}>{value}</dd>
    </div>
  );
}

function LotTable({ lots, showBranch, label }: { lots: LotRow[]; showBranch: boolean; label: string }) {
  if (!lots.length) return <EmptyState compact title="No lots" message="JDE F41021 has no location / lot rows for this SKU here." />;
  return (
    <div className="overflow-x-auto rounded-lg border border-border/80">
      <table className="w-full text-ui-xs" aria-label={label} data-testid="lot-table">
        <thead className="bg-muted/60 text-left text-ui-2xs uppercase tracking-wide text-muted-foreground">
          <tr>
            {showBranch && <th className="px-2.5 py-1.5 font-bold">Branch</th>}
            <th className="px-2.5 py-1.5 font-bold">Location</th><th className="px-2.5 py-1.5 font-bold">Lot</th><th className="px-2.5 py-1.5 font-bold">Status</th>
            <th className="px-2.5 py-1.5 text-right font-bold">On hand</th><th className="px-2.5 py-1.5 text-right font-bold">Hard</th>
            <th className="px-2.5 py-1.5 text-right font-bold">Soft</th><th className="px-2.5 py-1.5 text-right font-bold">Available</th>
            <th className="px-2.5 py-1.5 font-bold">Last receipt</th>
          </tr>
        </thead>
        <tbody>
          {lots.map((l) => (
            <tr key={`${l.branch}-${l.location}-${l.lot}`} data-testid="lot-row" data-status={l.lot_status}
              className={`border-t border-border/60 ${l.lot_status === "HOLD" ? "bg-destructive/10" : ""}`}>
              {showBranch && <td className="px-2.5 py-1.5 font-mono">{l.branch}</td>}
              <td className="px-2.5 py-1.5 font-mono">{l.location}</td>
              <td className="px-2.5 py-1.5 font-mono">{l.lot}</td>
              <td className="px-2.5 py-1.5">
                {l.lot_status === "HOLD"
                  ? <span className="inline-flex items-center gap-1"><TriangleAlert size={12} className="text-destructive" aria-hidden /><StatusChip status="HOLD" tone="danger" label="Quality hold" /></span>
                  : <StatusChip status={l.lot_status} tone="success" label="Approved" />}
              </td>
              <td className="px-2.5 py-1.5 text-right font-mono">{qty(l.on_hand)}</td>
              <td className="px-2.5 py-1.5 text-right font-mono">{qty(l.hard_committed)}</td>
              <td className="px-2.5 py-1.5 text-right font-mono">{qty(l.soft_committed)}</td>
              <td className="px-2.5 py-1.5 text-right font-mono font-semibold">{qty(l.available)}</td>
              <td className="px-2.5 py-1.5">{date(l.last_receipt_date)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function DemandTable({ lines, branch }: { lines: Position[]; branch: string }) {
  if (!lines.length) return <EmptyState compact title="No tender demand" message="No awarded, in-fulfilment or pipeline tender line asks for this SKU." />;
  return (
    <div className="overflow-x-auto rounded-lg border border-border/80">
      <table className="w-full text-ui-xs" aria-label="Tender demand for this SKU" data-testid="demand-table">
        <thead className="bg-muted/60 text-left text-ui-2xs uppercase tracking-wide text-muted-foreground">
          <tr>
            <th className="px-2.5 py-1.5 font-bold">Rank</th><th className="px-2.5 py-1.5 font-bold">Tender</th><th className="px-2.5 py-1.5 font-bold">Priority</th>
            <th className="px-2.5 py-1.5 font-bold">Branch</th><th className="px-2.5 py-1.5 text-right font-bold">Uncovered</th>
            <th className="px-2.5 py-1.5 text-right font-bold">Allocated</th><th className="whitespace-nowrap px-2.5 py-1.5 text-right font-bold">Still short</th>
            <th className="whitespace-nowrap px-2.5 py-1.5 font-bold">Required by</th>
          </tr>
        </thead>
        <tbody>
          {lines.map((p) => (
            <tr key={p.position_id} data-testid="demand-row" className={`border-t border-border/60 align-top ${p.planned_branch === branch ? "" : "opacity-75"}`}>
              <td className="px-2.5 py-1.5 font-mono">{p.allocation_rank ?? "—"}</td>
              <td className="px-2.5 py-1.5">
                <Link to={`/tenders/${p.tender_id}`} className="font-mono font-semibold text-primary hover:underline">{p.tender_id}</Link>
                <span className="block max-w-[11rem] truncate text-ui-2xs text-muted-foreground" title={p.buyer_name}>{p.buyer_name}</span>
                {p.position_status === "PIPELINE" && <span className="text-ui-2xs text-muted-foreground">{STAGE_LABEL[p.stage]} · pipeline</span>}
              </td>
              <td className="px-2.5 py-1.5"><PriorityBadge priority={p.effective_priority} /></td>
              <td className="px-2.5 py-1.5 font-mono">{p.planned_branch ?? "—"}</td>
              <td className="px-2.5 py-1.5 text-right font-mono">{qty(p.uncovered_qty)}</td>
              <td className="px-2.5 py-1.5 text-right font-mono">{qty(p.allocated_qty)}</td>
              <td className={`px-2.5 py-1.5 text-right font-mono font-semibold ${p.priority_short_qty > 0 ? "text-destructive" : ""}`} data-testid="priority-short">{qty(p.priority_short_qty)}</td>
              <td className="whitespace-nowrap px-2.5 py-1.5">{date(p.required_by_date)}{p.transfer_suggestion && (
                <span className="block text-ui-2xs text-primary">transfer {qty(p.transfer_suggestion.qty)} from {p.transfer_suggestion.from_branch}</span>
              )}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

const rank = (p: Position) => (p.position_status === "PIPELINE" ? 2 : 1) * 1000 + (p.allocation_rank ?? 999);

function DetailPanel({ view, sel, branchName, onClose }: { view: InventoryView; sel: Sel | null; branchName: (c: string) => string; onClose: () => void }) {
  const [scope, setScope] = useState<"here" | "all">("here");
  useEffect(() => {
    setScope("here");
  }, [sel?.sku, sel?.branch]);
  const row = sel ? view.rows.find((r) => r.sku === sel.sku && r.branch === sel.branch) ?? null : null;
  const anyRow = sel ? row ?? view.rows.find((r) => r.sku === sel.sku) ?? null : null;
  const lots = sel ? view.lots.filter((l) => l.sku === sel.sku && (scope === "all" || l.branch === sel.branch)) : [];
  const demand = sel ? view.demand.filter((p) => p.sku === sel.sku).sort((a, b) => Number(b.planned_branch === sel.branch) - Number(a.planned_branch === sel.branch) || rank(a) - rank(b)) : [];
  const transfers = sel ? view.transfers.filter((t) => t.sku === sel.sku) : [];
  return (
    <SidePanel open={!!sel} onClose={onClose} testId="inventory-panel" width={880}
      title={sel ? <span><span className="font-mono">{sel.sku}</span> at {branchName(sel.branch)}</span> : ""}
      subtitle={anyRow ? <span className="flex flex-wrap items-center gap-2">{anyRow.sku_description} · {anyRow.franchise_code} {row && <CoverBadge status={row.cover_status} />}</span> : null}>
      {sel && (
        <>
          {row ? (
            <dl className="grid grid-cols-2 gap-x-5 gap-y-3 sm:grid-cols-4" data-testid="panel-facts">
              <Fact label="On hand" value={qty(row.on_hand)} />
              <Fact label="Hard committed" value={qty(row.hard_committed)} />
              <Fact label="Soft committed" value={qty(row.soft_committed)} />
              <Fact label="Available" value={qty(row.available)} />
              <Fact label="Held (quality)" value={qty(row.held_qty)} tone={row.held_qty ? "text-warning" : ""} />
              <Fact label="On PO" value={qty(row.on_po)} />
              <Fact label="Uncovered tender" value={qty(row.tender_uncovered_demand)} tone={row.tender_uncovered_demand ? "text-destructive" : ""} />
              <Fact label="Pipeline demand" value={qty(row.pipeline_demand)} />
              <Fact label="Lost-tender plan" value={qty(row.lost_tender_planned_qty)} tone={row.lost_tender_planned_qty ? "text-warning" : ""} />
              <Fact label="Allocated" value={qty(row.allocated_to_tenders)} />
              <Fact label="Free after allocation" value={qty(row.free_after_allocation)} tone="text-success" />
              <Fact label="Net position" value={qty(row.net_position)} tone={row.net_position < 0 ? "text-destructive" : ""} />
            </dl>
          ) : (
            <p className="text-ui-sm text-muted-foreground">No stock or tender demand recorded for this SKU at {branchName(sel.branch)}.</p>
          )}
          {row && row.lost_tender_planned_qty > 0 && (
            <p className="rounded-lg border border-warning/40 bg-warning/10 px-3 py-2 text-ui-xs text-warning">
              {qty(row.lost_tender_planned_qty)} units were planned for tenders that are now lost or cancelled; soft commitments on reservation orders
              can be released to free {qty(row.soft_committed)} units.
            </p>
          )}

          <section aria-label="JDE F41021 lots">
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-ui-sm font-bold">JDE F41021 lots</h3>
              <Segmented<"here" | "all"> size="sm" label="Lot scope" value={scope} onChange={setScope}
                options={[{ value: "here", label: `This branch (${sel.branch})` }, { value: "all", label: "All branches" }]} />
            </div>
            <LotTable lots={lots} showBranch={scope === "all"} label={`JDE F41021 lots of ${sel.sku}${scope === "here" ? ` at ${sel.branch}` : ""}`} />
          </section>

          <section aria-label="Tender demand">
            <h3 className="mb-1 text-ui-sm font-bold">Tender demand for {sel.sku}</h3>
            <p className="mb-2 text-ui-xs text-muted-foreground">Ranked by the priority-aware allocation (P1 first, then required-by date); lines planned at other branches are dimmed.</p>
            <DemandTable lines={demand} branch={sel.branch} />
          </section>

          {transfers.length > 0 && (
            <section aria-label="Suggested transfers for this SKU">
              <h3 className="mb-2 text-ui-sm font-bold">Suggested transfers</h3>
              <Transfers items={transfers} branchName={branchName} />
            </section>
          )}
        </>
      )}
    </SidePanel>
  );
}

export default function Inventory() {
  const { identityKey, reference } = useAppState();
  const [params, setParams] = useSearchParams();
  const franchise = params.get("franchise") ?? "";
  const branch = params.get("branch") ?? "";
  const status = (params.get("status") ?? "") as CoverStatus | "";
  const q = params.get("sku") ?? "";
  const setFilter = useCallback((key: string, value: string) => {
    setParams((cur) => {
      const next = new URLSearchParams(cur);
      if (value) next.set(key, value);
      else next.delete(key);
      return next;
    }, { replace: true });
  }, [setParams]);

  // branch and cover status filter on the server (and again here, so a broader answer still shows the right rows);
  // franchise and the SKU search filter in the browser
  const inv = useApi<InventoryView>(withQuery("/inventory", { branch, status }), [identityKey]);
  const view = inv.data;

  const [sel, setSel] = useState<Sel | null>(null);
  const autoOpened = useRef(false);
  useEffect(() => {
    if (autoOpened.current || !view) return;
    const s = params.get("sku"), b = params.get("branch");
    autoOpened.current = true;
    if (s && b && view.rows.some((r) => r.sku === s && r.branch === b)) setSel({ sku: s, branch: b });
  }, [view, params]);

  const branchName = useCallback((code: string) => reference?.branches.find((b) => b.code === code)?.name
    ?? view?.rows.find((r) => r.branch === code)?.branch_name ?? code, [reference, view]);

  const rows = useMemo(() => {
    const s = q.trim().toLowerCase();
    return (view?.rows ?? []).filter((r) => (!franchise || r.franchise_code === franchise) && (!branch || r.branch === branch)
      && (!status || r.cover_status === status) && (!s || r.sku.toLowerCase().includes(s) || r.sku_description.toLowerCase().includes(s)));
  }, [view, franchise, branch, status, q]);
  const clientFiltered = !!view && (rows.length !== view.rows.length || !!franchise || !!q.trim());
  const totals = view ? (clientFiltered ? totalsOf(rows) : view.totals) : null;
  const branches = useMemo(() => {
    const all = reference?.branches.length ? reference.branches.map((b) => ({ code: b.code, name: b.name }))
      : [...new Map((view?.rows ?? []).map((r) => [r.branch, { code: r.branch, name: r.branch_name }])).values()].sort((a, b) => a.code.localeCompare(b.code));
    return branch ? all.filter((b) => b.code === branch) : all;
  }, [reference, view, branch]);
  const skuSet = useMemo(() => new Set(rows.map((r) => r.sku)), [rows]);
  const transfers = (view?.transfers ?? []).filter((t) => skuSet.has(t.sku) && (!branch || t.to_branch === branch || t.from_branch === branch));
  const franchises = reference?.franchises.length ? reference.franchises
    : [...new Set((view?.rows ?? []).map((r) => r.franchise_code))].sort().map((c) => ({ code: c, name: c }));
  const anyFilter = !!(franchise || branch || status || q);
  const clear = () => setParams(new URLSearchParams(), { replace: true });

  const columns: Column<InventoryRow>[] = [
    { key: "sku", header: "SKU", render: (r) => (
      <span className="block max-w-[15rem]"><span className="block font-mono font-semibold">{r.sku}</span><span className="block truncate text-ui-2xs text-muted-foreground" title={r.sku_description}>{r.sku_description}</span></span>
    ) },
    { key: "branch", header: "Branch", render: (r) => <span title={r.branch_name}><span className="font-mono">{r.branch}</span> <span className="text-ui-2xs text-muted-foreground">{r.branch_name}</span></span> },
    { key: "on_hand", header: "On hand", format: "qty" },
    { key: "hard_committed", header: "Hard", format: "qty", title: "Hard committed (picked / allocated to a sales order)" },
    { key: "soft_committed", header: "Soft", format: "qty", title: "Soft committed (reservation orders)" },
    { key: "available", header: "Available", format: "qty" },
    { key: "held_qty", header: "Held", format: "qty", title: "On quality hold" },
    { key: "on_po", header: "On PO", format: "qty" },
    { key: "tender_uncovered_demand", header: "Uncovered tender", format: "qty" },
    { key: "pipeline_demand", header: "Pipeline", format: "qty", title: "Quantity on tenders not yet awarded" },
    { key: "lost_tender_planned_qty", header: "Lost-tender plan", format: "qty", title: "Planned for tenders now lost or cancelled" },
    { key: "net_position", header: "Net", format: "qty", render: (r) => <span className={r.net_position < 0 ? "font-semibold text-destructive" : ""}>{qty(r.net_position)}</span> },
    { key: "allocated_to_tenders", header: "Allocated", format: "qty" },
    { key: "free_after_allocation", header: "Free", format: "qty" },
    { key: "cover_status", header: "Cover", render: (r) => <CoverBadge status={r.cover_status} />, sortValue: (r) => STATUSES.indexOf(r.cover_status) },
  ];

  let body: ReactNode;
  if (inv.error && !view) {
    body = <ErrorState error={inv.error} title={inv.error.status === 403 ? "Inventory planning is not part of your role" : "Inventory could not load"} onRetry={inv.reload} />;
  } else if (!view) {
    body = (
      <div className="space-y-4">
        <SkeletonTiles count={7} />
        <div className="grid gap-4 xl:grid-cols-[2fr_1fr]"><SkeletonCard lines={10} /><SkeletonCard lines={6} /></div>
      </div>
    );
  } else if (view.rows.length === 0 && !anyFilter) {
    body = <EmptyState icon={<PackageSearch size={24} />} title="No inventory rows yet" message="The SKU × branch position fills in once the lakehouse build has run and the serving copies are refreshed." />;
  } else {
    const noMatch = <EmptyState compact title="Nothing matches" message="No SKU × branch row matches these filters."
      action={<Button size="sm" icon={<FilterX size={13} />} onClick={clear}>Clear filters</Button>} />;
    body = (
      <div className="space-y-4">
        {totals && <TotalsStrip t={totals} filtered={clientFiltered} />}
        <div className="grid gap-4 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
          <Card title="SKU × branch cover" icon={<Grid3x3 size={16} />} delay={1} testId="matrix-card"
            subtitle="Available stock against uncovered tender demand at each branch. Click a cell for its JDE lots and the tenders asking for it."
            actions={<Legend />}>
            {rows.length ? <Matrix rows={rows} branches={branches} selected={sel} onOpen={setSel} /> : noMatch}
          </Card>
          <Card title="Suggested transfers" icon={<ArrowRightLeft size={16} />} delay={2} testId="transfers-card"
            subtitle="Free stock left at another branch after allocation, moved to the highest-priority shortage first.">
            <Transfers items={transfers} branchName={branchName} onOpen={setSel} />
          </Card>
        </div>
        <Card title="Every SKU × branch row" icon={<Table2 size={16} />} delay={3} testId="rows-card"
          subtitle="On hand, commitments and demand from gold_sku_branch_inventory, with what the allocation gave to tenders and what is left free.">
          <DataTable columns={columns} rows={rows} rowKey={(r) => keyOf(r.sku, r.branch)} onRowClick={(r) => setSel({ sku: r.sku, branch: r.branch })}
            selectedKey={sel ? keyOf(sel.sku, sel.branch) : null} initialSort={{ key: "cover_status", dir: "asc" }} caption="SKU by branch inventory rows"
            testId="inventory-table" empty={noMatch} />
        </Card>
        <DetailPanel view={view} sel={sel} branchName={branchName} onClose={() => setSel(null)} />
      </div>
    );
  }

  return (
    <div className="space-y-4" data-testid="inventory-page">
      <PageHeader title="Inventory Planning" icon={<Boxes size={18} />} eyebrow="Operations" meta={inv}
        why="On-hand, committed and available stock per SKU and branch against tender demand, so Planning sees the real shortages and where stock can come from.">
        <p className="mt-2 max-w-4xl rounded-lg border border-primary/30 bg-primary/8 px-3 py-2 text-ui-xs leading-relaxed" data-testid="allocation-note">
          <b>Priority-aware allocation:</b> at each branch, free stock goes to uncovered tender demand in order of effective priority (P1 first),
          then required-by date, then tender id; what is still short after that is the real shortage, and surplus at another branch becomes a suggested transfer.
        </p>
      </PageHeader>

      <div className="glass flex flex-wrap items-end gap-3 rounded-xl p-3" data-testid="inventory-filters" role="search" aria-label="Filter inventory">
        <label className="min-w-[11rem] space-y-1">
          <span className={LABEL}>Franchise</span>
          <select name="franchise" className={SELECT} value={franchise} onChange={(e) => setFilter("franchise", e.target.value)}>
            <option value="">All franchises</option>
            {franchises.map((f) => <option key={f.code} value={f.code}>{f.name}</option>)}
          </select>
        </label>
        <label className="min-w-[12rem] space-y-1">
          <span className={LABEL}>Branch</span>
          <select name="branch" className={SELECT} value={branch} onChange={(e) => setFilter("branch", e.target.value)}>
            <option value="">All branches</option>
            {(reference?.branches ?? []).map((b) => <option key={b.code} value={b.code}>{b.code} · {b.name}</option>)}
          </select>
        </label>
        <label className="min-w-[10rem] space-y-1">
          <span className={LABEL}>Cover status</span>
          <select name="status" className={SELECT} value={status} onChange={(e) => setFilter("status", e.target.value)}>
            <option value="">All statuses</option>
            {STATUSES.map((s) => <option key={s} value={s}>{s.charAt(0) + s.slice(1).toLowerCase()}</option>)}
          </select>
        </label>
        <label className="min-w-[14rem] flex-1 space-y-1">
          <span className={LABEL}>Search SKU</span>
          <span className="relative block">
            <Search size={13} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground" aria-hidden />
            <input type="search" name="sku" value={q} onChange={(e) => setFilter("sku", e.target.value)} placeholder="SKU or description…" className={`${SELECT} pl-7`} />
          </span>
        </label>
        {anyFilter && <Button size="sm" variant="ghost" icon={<FilterX size={13} />} onClick={clear}>Clear</Button>}
        {inv.loading && view && <span className="text-ui-2xs text-muted-foreground" role="status">Refreshing…</span>}
      </div>

      {body}
    </div>
  );
}
