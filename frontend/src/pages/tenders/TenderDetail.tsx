import { AnimatePresence, motion } from "framer-motion";
import { ArrowLeft, ArrowLeftRight, CircleCheck, ClipboardCheck, FileSearch, GitCompareArrows, Receipt, TriangleAlert, Truck, X } from "lucide-react";
import { ReactNode, useState } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { Card } from "../../components/Card";
import { EmptyState } from "../../components/EmptyState";
import { ErrorState } from "../../components/ErrorState";
import { HistoryList } from "../../components/HistoryList";
import { PageHeader } from "../../components/PageHeader";
import { Skeleton, SkeletonCard } from "../../components/Skeleton";
import { Button } from "../../components/ui";
import { useAppState } from "../../context/AppState";
import { useApi } from "../../hooks/useApi";
import { num, qty } from "../../lib/format";
import type { ManualUpdate, Note, TenderDetail as TenderDetailView } from "../../lib/types";
import { HeaderCard } from "./parts/HeaderCard";
import { LinesTab } from "./parts/LinesTab";
import { ApprovalsTab, BidsTab, InventoryTab, NotesTab } from "./parts/OtherTabs";
import { PriorityPanel } from "./parts/PriorityPanel";
import { TabDef, Tabs, useWriteBlock } from "./parts/tenderUi";
import { TraceTab } from "./parts/TraceTab";

type TabKey = "overview" | "lines" | "bids" | "inventory" | "trace" | "history" | "notes" | "approvals";
const TAB_KEYS: TabKey[] = ["overview", "lines", "bids", "inventory", "trace", "history", "notes", "approvals"];

export default function TenderDetail() {
  const { tenderId = "" } = useParams();
  const { identityKey } = useAppState();
  const api = useApi<TenderDetailView>(tenderId ? `/tenders/${encodeURIComponent(tenderId)}` : null, [identityKey]);
  const [params, setParams] = useSearchParams();
  const [flash, setFlash] = useState<string | null>(null);
  const writeBlock = useWriteBlock(api.source);
  const raw = params.get("tab") as TabKey | null;
  const tab: TabKey = raw && TAB_KEYS.includes(raw) ? raw : "overview";
  const setTab = (k: TabKey) => {
    const next = new URLSearchParams(params);
    if (k === "overview") next.delete("tab");
    else next.set("tab", k);
    setParams(next, { replace: true });
  };

  const back = <Link to="/tenders" className="inline-flex items-center gap-1 text-ui-sm font-semibold text-primary hover:underline"><ArrowLeft size={14} /> All tenders</Link>;

  if (api.error?.status === 404) {
    return (
      <div data-testid="tender-not-found">
        <PageHeader title="Tender not found" why="The tender id in the address does not match any tender in Base Tender Data." actions={back} />
        <EmptyState icon={<FileSearch size={22} />} title={`No tender “${tenderId}”`}
          message="It may have been mistyped, or the tender was removed from the extract. Search the tender list instead."
          action={<Link to={`/tenders?q=${encodeURIComponent(tenderId)}`} className="text-ui-sm font-semibold text-primary hover:underline">Search the tender list</Link>} />
      </div>
    );
  }

  if (api.error && !api.data) {
    return (
      <div data-testid="tender-detail-page">
        <PageHeader title={tenderId} eyebrow="Tender" why="Priority, SKU lines, bids, inventory, order trace and change history for one tender." meta={api} actions={back} />
        <ErrorState error={api.error} title="This tender could not load" onRetry={api.reload} />
      </div>
    );
  }

  if (!api.data) {
    return (
      <div className="space-y-4" role="status" aria-label="Loading tender…" data-testid="tender-detail-loading">
        <div className="space-y-2"><Skeleton className="h-7 w-72" /><Skeleton className="h-4 w-[30rem] max-w-full" /></div>
        <SkeletonCard lines={5} />
        <SkeletonCard lines={8} />
      </div>
    );
  }

  const d = api.data;
  const h = d.header;
  const done = (message: string) => setFlash(message);
  const requested = (mu: ManualUpdate) => {
    setFlash(`${mu.request_id} submitted for approval — ${mu.field_label} ${mu.current_value ?? "—"} → ${mu.new_value}. The system value stays until a checker approves.`);
    api.reload();
  };
  const noted = (n: Note) => {
    setFlash(`Note added by ${n.author}.`);
    api.reload();
  };

  const pendingApprovals = d.approvals.filter((a) => a.status === "PENDING").length;
  const shortLines = d.lines.filter((l) => l.priority_short_qty > 0).length;
  const lateTrace = d.trace.filter((t) => (t.days_late ?? 0) > 0 || (t.days_uninvoiced ?? 0) > 0).length;
  const tabs: TabDef<TabKey>[] = [
    { key: "overview", label: "Overview" },
    { key: "lines", label: "SKU lines", count: d.lines.length, alert: shortLines > 0 },
    { key: "bids", label: "Bids", count: d.bids.length },
    { key: "inventory", label: "Inventory", count: d.inventory.length, alert: d.inventory.some((r) => r.cover_status === "SHORT") },
    { key: "trace", label: "Order trace", count: d.trace.length, alert: lateTrace > 0 },
    { key: "history", label: "History", count: d.history.length },
    { key: "notes", label: "Notes", count: d.notes.length },
    { key: "approvals", label: "Approvals", count: d.approvals.length, alert: pendingApprovals > 0 },
  ];

  return (
    <div data-testid="tender-detail-page" className="space-y-4">
      <PageHeader title={h.buyer_name} eyebrow={`Tender ${h.tender_id}`} meta={api} actions={back}
        why="One record per tender: the explainable priority and the Business Head's decision, SKU-level fulfilment against JDE, bids, stock, the SO → invoice → shipment trace and every change." />

      <AnimatePresence>
        {flash && (
          <motion.div role="status" data-testid="write-result" initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.3, ease: "easeOut" }}
            className="flex items-start gap-2 rounded-lg border border-success/40 bg-success/10 px-3 py-2 text-ui-sm text-success">
            <CircleCheck size={15} className="mt-px shrink-0" />
            <span className="flex-1">{flash}</span>
            <button type="button" onClick={() => setFlash(null)} aria-label="Dismiss message" className="rounded p-0.5 hover:bg-success/15"><X size={14} /></button>
          </motion.div>
        )}
      </AnimatePresence>

      <HeaderCard h={h} />

      <div className="space-y-4">
        <Tabs<TabKey> tabs={tabs} value={tab} onChange={setTab} label="Tender sections" />
        <div role="tabpanel" id={`panel-${tab}`} aria-labelledby={`tab-${tab}`} data-testid={`panel-${tab}`}>
          {tab === "overview" && (
            <div className="grid gap-4 2xl:grid-cols-[minmax(0,2.2fr)_minmax(0,1fr)]">
              <PriorityPanel tenderId={h.tender_id} review={d.review} history={d.recommendation_history} writeBlock={writeBlock} onDecided={done} reload={api.reload} />
              <OpenIssues d={d} onOpen={setTab} />
            </div>
          )}
          {tab === "lines" && (
            <Card title="SKU lines" subtitle="Requested vs fulfilled vs pending per BOQ line, with the stock the priority-aware allocation gave each line and the real shortage after it.">
              <LinesTab lines={d.lines} approvals={d.approvals} writeBlock={writeBlock} onRequested={requested} />
            </Card>
          )}
          {tab === "bids" && <Card title="Bid board" subtitle="Financial bids as opened on the portal (L1 Bids sheet)."><BidsTab bids={d.bids} /></Card>}
          {tab === "inventory" && <Card title="Inventory for this tender's SKUs" subtitle="Every branch row for the SKUs on this tender."><InventoryTab rows={d.inventory} lines={d.lines} /></Card>}
          {tab === "trace" && (
            <Card title="Order trace" subtitle="JDE sales order line → invoice (F03B11) → shipment (F4215) → delivery, with live days-late and days-uninvoiced.">
              <TraceTab trace={d.trace} approvals={d.approvals} writeBlock={writeBlock} onRequested={requested} />
            </Card>
          )}
          {tab === "history" && <Card title="Change history" subtitle="Who changed what, when, from which value and why — newest first."><HistoryList items={d.history} empty="Nothing has changed on this tender yet." /></Card>}
          {tab === "notes" && <Card title="Notes"><NotesTab tenderId={h.tender_id} notes={d.notes} writeBlock={writeBlock} onAdded={noted} /></Card>}
          {tab === "approvals" && <Card title="Manual updates" subtitle="Maker-checker requests for fields whose integration is unavailable."><ApprovalsTab approvals={d.approvals} /></Card>}
        </div>
      </div>
    </div>
  );
}

interface Issue { key: string; tone: "danger" | "warning" | "info"; icon: ReactNode; text: ReactNode; tab: TabKey; cta: string }

/** What needs doing on this tender, derived from the lines, trace, approvals and tracker drift. */
function OpenIssues({ d, onOpen }: { d: TenderDetailView; onOpen: (t: TabKey) => void }) {
  const issues: Issue[] = [];
  for (const l of d.lines.filter((x) => x.priority_short_qty > 0)) {
    issues.push({ key: `short-${l.position_id}`, tone: "danger", icon: <TriangleAlert size={14} />, tab: "lines", cta: "SKU lines",
      text: <>Line {l.line_no} <span className="font-mono">{l.sku}</span> is <b>{qty(l.priority_short_qty)} short</b> at {l.planned_branch ?? "the planned branch"} after allocation.</> });
    if (l.transfer_suggestion) {
      issues.push({ key: `xfer-${l.position_id}`, tone: "info", icon: <ArrowLeftRight size={14} />, tab: "inventory", cta: "Inventory",
        text: <>Transfer <b>{qty(l.transfer_suggestion.qty)}</b> free units of <span className="font-mono">{l.sku}</span> from {l.transfer_suggestion.from_branch}.</> });
    }
  }
  const lateShipments = new Map<number, number>();
  for (const t of d.trace) if (t.shipment_no !== null && (t.days_late ?? 0) > 0) lateShipments.set(t.shipment_no, t.days_late!);
  for (const [no, late] of lateShipments) {
    const t = d.trace.find((x) => x.shipment_no === no)!;
    issues.push({ key: `late-${no}`, tone: "danger", icon: <Truck size={14} />, tab: "trace", cta: "Order trace",
      text: <>Shipment <span className="font-mono">{no}</span> ({t.carrier}) is <b>{late} days late</b>{t.carrier_integrated === false ? " — no carrier integration" : ""}.</> });
  }
  for (const t of d.trace.filter((x) => (x.days_uninvoiced ?? 0) > 0)) {
    issues.push({ key: `inv-${t.trace_id}`, tone: "warning", icon: <Receipt size={14} />, tab: "trace", cta: "Order trace",
      text: <>SO {t.order_no} line {t.line_no} shipped <b>{t.days_uninvoiced} days ago</b>, not invoiced.</> });
  }
  const pending = d.approvals.filter((a) => a.status === "PENDING");
  if (pending.length) {
    issues.push({ key: "mu", tone: "info", icon: <ClipboardCheck size={14} />, tab: "approvals", cta: "Approvals",
      text: <><b>{pending.length}</b> manual update{pending.length > 1 ? "s" : ""} awaiting a checker ({pending.map((a) => a.request_id).join(", ")}).</> });
  }
  const drift = d.header.tracker_drift_pts;
  if (drift !== null && Math.abs(drift) >= 1) {
    issues.push({ key: "drift", tone: "warning", icon: <GitCompareArrows size={14} />, tab: "overview", cta: "",
      text: <>Legacy tracker drifts <b>{num(Math.abs(drift), 1)} pts</b> from JDE fulfilment.</> });
  }
  const TONE = { danger: "text-destructive", warning: "text-warning", info: "text-info" } as const;
  return (
    <Card title="Open issues" subtitle="What needs a person on this tender right now." testId="open-issues">
      {issues.length ? (
        <ul className="space-y-2">
          {issues.map((i) => (
            <li key={i.key} className="flex items-start gap-2 rounded-lg border border-border/70 bg-background/30 px-2.5 py-2 text-ui-xs" data-testid="open-issue">
              <span className={`mt-px shrink-0 ${TONE[i.tone]}`}>{i.icon}</span>
              <span className="min-w-0 flex-1 leading-relaxed">{i.text}</span>
              {i.cta && <Button size="sm" variant="ghost" onClick={() => onOpen(i.tab)}>{i.cta}</Button>}
            </li>
          ))}
        </ul>
      ) : <EmptyState compact icon={<CircleCheck size={18} />} title="Nothing open" message="No shortage, late shipment, uninvoiced line or pending manual update on this tender." />}
    </Card>
  );
}
