import { motion } from "framer-motion";
import {
  ArrowRightLeft, BellRing, Boxes, Briefcase, ClipboardList, Database, FileSpreadsheet, Gauge, Layers, Scale, ShieldCheck, Timer, Truck,
  UserCheck, Users, Warehouse, Workflow,
} from "lucide-react";
import { ReactNode } from "react";
import { Link } from "react-router-dom";
import { Card } from "../../components/Card";
import { PriorityBadge, ROLE_LABEL } from "../../components/domain";
import FlowDiagram, { FlowEdge, FlowLane, FlowNode } from "../../components/FlowDiagram";
import { KpiTile } from "../../components/KpiTile";
import { PageHeader } from "../../components/PageHeader";
import { SkeletonTiles } from "../../components/Skeleton";
import { useAppState } from "../../context/AppState";
import { ApiState, useApi } from "../../hooks/useApi";
import { hours } from "../../lib/format";
import type { DashboardView, Priority, Role, Screen } from "../../lib/types";
import { WhereItRuns } from "./WhereItRuns";

const ORANGE = "hsl(var(--db-orange))";
const PRIMARY = "hsl(var(--primary))";
const TEAL = "hsl(var(--db-teal))";
const VIOLET = "hsl(var(--violet))";
const GREEN = "hsl(var(--success))";
const AMBER = "hsl(var(--warning))";
const LAVA = "hsl(var(--db-lava))";
const MUTED = "hsl(var(--muted-foreground))";
const IC = { size: 14 } as const;

// Five columns: outside the boundary → Unity Catalog → Lakebase → the app → people & channels.
const STEP = 290;
const LANE_W = 214;
const NODE_W = 190;
const col = (i: number) => i * STEP + 12;

const LANES: FlowLane[] = [
  { x: 0, w: LANE_W, label: "Outside the boundary", color: ORANGE, hint: "referenced, never copied back" },
  { x: STEP, w: LANE_W, label: "Unity Catalog", color: PRIMARY, hint: "bronze → silver → gold" },
  { x: STEP * 2, w: LANE_W, label: "Lakebase", color: TEAL, hint: "serving copies + workflow tables" },
  { x: STEP * 3, w: LANE_W, label: "The app", color: VIOLET, hint: "Databricks App · rules in code" },
  { x: STEP * 4, w: LANE_W, label: "People & channels", color: GREEN, hint: "roles · email · Teams" },
];

function List({ items, mono = false }: { items: string[]; mono?: boolean }) {
  return (
    <ul className={`mt-0.5 space-y-px text-[10.5px] leading-snug text-muted-foreground ${mono ? "font-mono" : ""}`}>
      {items.map((i) => <li key={i} className="break-words">· {i}</li>)}
    </ul>
  );
}

const NODES: FlowNode[] = [
  { id: "excel", x: col(0), y: 56, w: NODE_W, h: 196, step: 1, title: "Excel trackers", subtitle: "kept by Tender Ops and the demand team",
    icon: <FileSpreadsheet {...IC} />, accent: ORANGE,
    body: <List items={["Base Tender Data", "L1 Bids", "Finalized Tender Priority", "Demand Team Fulfilment Workbook", "Summarized Tender Fulfilment Tracker"]} /> },
  { id: "jde", x: col(0), y: 282, w: NODE_W, h: 172, step: 2, title: "JD Edwards E1", subtitle: "ERP table extracts",
    icon: <Database {...IC} />, accent: ORANGE,
    body: <List mono items={["F4101 item master", "F41021 on-hand by lot", "F4211 sales orders", "F03B11 invoices", "F4215 shipments"]} /> },

  { id: "bronze", x: col(1), y: 56, w: NODE_W, h: 96, step: 3, title: "Bronze", subtitle: "11 extracts as delivered (text dates, Julian dates, lakh values)",
    icon: <Layers {...IC} />, accent: ORANGE },
  { id: "silver", x: col(1), y: 196, w: NODE_W, h: 96, step: 4, title: "Silver", subtitle: "8 conformed tables: keys, dates, government class",
    icon: <Layers {...IC} />, accent: MUTED },
  { id: "gold", x: col(1), y: 336, w: NODE_W, h: 154, step: 5, title: "Gold", subtitle: "5 decision tables",
    icon: <Layers {...IC} />, accent: AMBER,
    body: <List items={["tender header", "tender × SKU position", "SKU × branch inventory", "order-to-delivery trace", "bid board"]} /> },

  { id: "serving", x: col(2), y: 56, w: NODE_W, h: 150, step: 6, title: "srv_* serving copies", subtitle: "gold + silver_inventory, refreshed from the warehouse",
    icon: <Database {...IC} />, accent: TEAL,
    body: <List items={["read tier 1 (milliseconds)", "then the SQL warehouse", "then a labelled snapshot"]} /> },
  { id: "workflow", x: col(2), y: 250, w: NODE_W, h: 240, step: 10, title: "Workflow tables", subtitle: "the app's system of record",
    icon: <ClipboardList {...IC} />, accent: TEAL,
    body: <List mono items={["priority_review", "priority_recommendation", "manual_update", "change_history", "notification_outbox", "sla_policy", "app_user_role", "role_audit"]} /> },

  { id: "engine", x: col(3), y: 56, w: NODE_W, h: 104, step: 7, title: "Priority engine", subtitle: "score 0–100 → P1..P4, rules R1 / R2, explained per factor",
    icon: <Scale {...IC} />, accent: VIOLET },
  { id: "allocation", x: col(3), y: 196, w: NODE_W, h: 104, step: 8, title: "Priority-aware allocation", subtitle: "free stock to P1 first → real shortages + transfers",
    icon: <ArrowRightLeft {...IC} />, accent: VIOLET },
  { id: "sla", x: col(3), y: 336, w: NODE_W, h: 104, step: 9, title: "SLA rules", subtitle: "remind, then escalate; sweep every 5 minutes",
    icon: <Timer {...IC} />, accent: VIOLET },

  { id: "bh", x: col(4), y: 56, w: NODE_W, h: 62, step: 11, title: "Business Head", subtitle: "confirms / overrides · approves", icon: <UserCheck {...IC} />, accent: GREEN },
  { id: "planning", x: col(4), y: 132, w: NODE_W, h: 62, title: "Planning", subtitle: "plans stock · requests updates", icon: <Boxes {...IC} />, accent: GREEN },
  { id: "ops", x: col(4), y: 208, w: NODE_W, h: 62, title: "Tender Operations", subtitle: "bids · shipments · invoices", icon: <Truck {...IC} />, accent: GREEN },
  { id: "sales", x: col(4), y: 284, w: NODE_W, h: 62, title: "Sales", subtitle: "tender status · notes", icon: <Briefcase {...IC} />, accent: GREEN },
  { id: "notify", x: col(4), y: 380, w: NODE_W, h: 110, step: 12, title: "Email / Teams adapters", subtitle: "send when configured, otherwise SIMULATED in the outbox",
    icon: <BellRing {...IC} />, accent: AMBER },
];

const EDGES: FlowEdge[] = [
  { from: "excel", to: "bronze", toAt: 0.3, color: ORANGE, label: "sheets" },
  { from: "jde", to: "bronze", toAt: 0.8, color: ORANGE, label: "JDE tables" },
  { from: "bronze", to: "silver", fromSide: "bottom", toSide: "top", color: PRIMARY, dots: 2 },
  { from: "silver", to: "gold", fromSide: "bottom", toSide: "top", color: PRIMARY, dots: 2 },
  { from: "gold", to: "serving", fromAt: 0.3, toAt: 0.75, color: TEAL, dots: 3, label: "srv_* refresh" },
  { from: "serving", to: "engine", fromAt: 0.28, toAt: 0.5, color: TEAL, label: "tender facts" },
  { from: "serving", to: "allocation", fromAt: 0.82, toAt: 0.4, color: TEAL, label: "stock · demand" },
  { from: "sla", to: "workflow", fromSide: "left", toSide: "right", fromAt: 0.5, toAt: 0.6, color: LAVA, dots: 3, label: "governed writes" },
  { from: "engine", to: "bh", fromAt: 0.4, toAt: 0.5, color: VIOLET, label: "review queue" },
  { from: "allocation", to: "planning", fromAt: 0.3, toAt: 0.5, color: VIOLET, label: "shortages" },
  { from: "allocation", to: "ops", fromAt: 0.6, toAt: 0.5, color: VIOLET },
  { from: "allocation", to: "sales", fromAt: 0.9, toAt: 0.5, color: VIOLET },
  { from: "sla", to: "notify", fromAt: 0.55, toAt: 0.4, color: AMBER, dots: 3, label: "reminders" },
];

const STEPS: [string, string, string][] = [
  ["1–2", "Sources stay where they are", "The five Excel trackers and the JDE E1 tables land in bronze as delivered. They are referenced, never copied back: the app replaces the email-and-spreadsheet loop, not JDE."],
  ["3–5", "Build the lakehouse", "The build job conforms bronze into silver (clean keys, Gregorian dates, INR values, government class) and gold: tender header, tender × SKU position, SKU × branch inventory, order trace and bid board."],
  ["6", "Serve in milliseconds", "The app keeps srv_* copies of gold in Lakebase. If Lakebase is unavailable it reads the SQL warehouse, then a labelled synthetic snapshot, so a page never fails to load."],
  ["7–9", "Decide with rules you can read", "The priority engine scores every tender and explains each point; allocation gives free stock to P1 first; SLA rules time every pending decision against the policy."],
  ["10", "Record every change", "Reviews, overrides, manual updates, notes, notifications and role grants are written to the workflow tables in one transaction, each with a change-history row (who, when, old → new, why)."],
  ["11–12", "People act, channels notify", "Each role sees its own work. Reminders and escalations go to the users holding the target role by email and Teams, or are recorded as SIMULATED when an adapter is not configured."],
];

const ROLE_GUIDE: { role: Role; icon: ReactNode; does: string; screens: Screen[] }[] = [
  { role: "BUSINESS_HEAD", icon: <UserCheck size={15} />, screens: ["priority", "approvals", "dashboard"],
    does: "Works the priority queue: confirms the recommended priority or overrides it with a reason of at least 10 characters. Approves or rejects manual updates (never their own)." },
  { role: "PLANNING", icon: <Boxes size={15} />, screens: ["inventory", "priority", "approvals"],
    does: "Plans stock against tender demand: real shortages after P1-first allocation and suggested branch transfers. Requests fulfilled-quantity and planned-branch corrections, recomputes priorities and checks other makers' updates." },
  { role: "TENDER_OPS", icon: <Truck size={15} />, screens: ["fulfilment", "tenders", "approvals"],
    does: "Follows bids, sales orders, invoices and shipments. Requests shipment-status, delivered-date and invoice-number corrections when a carrier has no integration or JDE lags." },
  { role: "SALES", icon: <Briefcase size={15} />, screens: ["tenders", "fulfilment", "notifications"],
    does: "Sees tender status, fulfilment and delivery for their buyers and adds notes on a tender for the rest of the team." },
  { role: "ADMIN", icon: <ShieldCheck size={15} />, screens: ["admin", "data-model"],
    does: "Grants and revokes roles, edits SLA thresholds, refreshes the Lakebase serving copies, runs the lakehouse build and can view the app as any role for a demo." },
];

const SCREEN_LINK: Partial<Record<Screen, [string, string]>> = {
  priority: ["/priority", "Priority Review"], approvals: ["/approvals", "Approvals"], dashboard: ["/dashboard", "Dashboard"],
  inventory: ["/inventory", "Inventory Planning"], fulfilment: ["/fulfilment", "Fulfilment"], tenders: ["/tenders", "Tenders"],
  notifications: ["/notifications", "Notifications"], admin: ["/admin", "Admin & Roles"], "data-model": ["/data-model", "Data Model"],
};

const FACTORS: { key: string; label: string; max: number; explain: string }[] = [
  { key: "value", label: "Value band", max: 35, explain: "Estimated tender value: larger tenders score more (₹ lakh / crore bands)." },
  { key: "govt_class", label: "Government class", max: 30, explain: "Who is buying: central autonomous institutes and central government score highest, private buyers lowest." },
  { key: "strategic", label: "Strategic", max: 15, explain: "The tender is flagged strategically important (flagship institute, national rate contract)." },
  { key: "size", label: "Size", max: 10, explain: "Number of BOQ lines and requested quantity." },
  { key: "urgency", label: "Urgency", max: 10, explain: "How soon the bid is due or supply is required." },
  { key: "contract", label: "Rate contract", max: 5, explain: "A multi-year rate contract rather than a one-off purchase." },
];
const BANDS: [Priority, string][] = [["P1", "score ≥ 70"], ["P2", "50–69"], ["P3", "30–49"], ["P4", "below 30"]];

/** Today's numbers from the live data; hidden (never an error) when the dashboard read is unavailable. */
function TodayStrip({ dash }: { dash: ApiState<DashboardView> }) {
  const { sees } = useAppState();
  if (dash.loading && !dash.data) return <SkeletonTiles count={6} />;
  const k = dash.data?.kpis;
  if (!k) return null;
  const to = (s: Screen, path: string) => (sees(s) ? path : undefined);
  return (
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-6" data-testid="today-strip">
      <KpiTile label="Active tenders" value={k.active_tenders} format="num" to={to("tenders", "/tenders")} definition="Awarded and in-fulfilment tenders." />
      <KpiTile label="Pipeline value" value={k.pipeline_value_inr} format="inr" to={to("tenders", "/tenders")} definition="Estimated value of open tenders before award." />
      <KpiTile label="Shortage lines" value={k.shortage_lines} format="num" tone={k.shortage_lines ? "danger" : "default"} to={to("inventory", "/inventory")}
        definition="Tender lines still short after priority-aware allocation (P1 first)." hint={`${k.short_qty.toLocaleString("en-IN")} units short`} />
      <KpiTile label="Escalated decisions" value={k.escalated_decisions} format="num" tone={k.escalated_decisions ? "danger" : "default"} to={to("priority", "/priority")}
        definition="Pending priority reviews past the escalation threshold of their SLA policy." hint={`${k.overdue_decisions} past reminder`} />
      <KpiTile label="Delayed shipments" value={k.delayed_shipments} format="num" tone={k.delayed_shipments ? "warning" : "default"} to={to("fulfilment", "/fulfilment")}
        definition="Shipments not delivered by the promised date." />
      <KpiTile label="Pending approvals" value={k.pending_approvals} format="num" to={to("approvals", "/approvals")}
        definition="Manual updates waiting for a checker (maker-checker)." />
    </div>
  );
}

function PriorityFormula() {
  const { reference } = useAppState();
  const govt = reference?.govt_classes ?? [];
  const policies = reference?.sla_policies ?? [];
  return (
    <div className="grid gap-4 xl:grid-cols-[1.25fr_1fr]">
      <Card title="How the priority is recommended" icon={<Scale size={16} />} delay={4} testId="priority-formula"
        subtitle="Score 0–100 = value band + government class + strategic + size + urgency + rate contract, capped at 100. Every factor comes back with its points and a sentence.">
        <ul className="space-y-2.5">
          {FACTORS.map((f, i) => (
            <li key={f.key} data-testid="formula-factor">
              <div className="flex items-baseline justify-between gap-2 text-ui-sm">
                <span className="font-semibold">{f.label}</span>
                <span className="font-mono text-ui-xs text-muted-foreground">up to {f.max}</span>
              </div>
              <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-muted" aria-hidden>
                <motion.div className="h-full rounded-full bg-primary" initial={{ width: 0 }} animate={{ width: `${(f.max / 35) * 100}%` }}
                  transition={{ duration: 0.5, ease: "easeOut", delay: i * 0.05 }} />
              </div>
              <p className="mt-0.5 text-ui-xs leading-snug text-muted-foreground">{f.explain}</p>
              {f.key === "govt_class" && govt.length > 0 && (
                <div className="mt-1 flex flex-wrap gap-1.5" data-testid="govt-points">
                  {govt.map((g) => (
                    <span key={g.code} className="rounded-full border border-border px-2 py-px text-ui-2xs">
                      {g.label} <span className="font-mono font-semibold text-primary">{g.points}</span>
                    </span>
                  ))}
                </div>
              )}
            </li>
          ))}
        </ul>
        <div className="mt-4 grid gap-3 md:grid-cols-2">
          <div className="rounded-lg border border-warning/35 bg-warning/8 px-3 py-2">
            <div className="text-ui-2xs font-bold uppercase tracking-wide text-warning">Rules</div>
            <ul className="mt-1 space-y-1 text-ui-xs">
              <li><b>R1</b> · a strategic government tender is never below <PriorityBadge priority="P1" />.</li>
              <li><b>R2</b> · L1 lost or cancelled → <PriorityBadge priority="P4" /> and auto-closed; no decision needed.</li>
            </ul>
          </div>
          <div className="rounded-lg border border-border px-3 py-2">
            <div className="text-ui-2xs font-bold uppercase tracking-wide text-muted-foreground">Bands</div>
            <ul className="mt-1 grid grid-cols-2 gap-1 text-ui-xs">
              {BANDS.map(([p, b]) => <li key={p} className="flex items-center gap-1.5"><PriorityBadge priority={p} /> {b}</li>)}
            </ul>
          </div>
        </div>
        <p className="mt-3 text-ui-xs leading-relaxed text-muted-foreground">
          The engine only recommends. A Business Head confirms it or overrides it with a reason; a recompute that changes the
          recommendation opens a new review cycle. In the demo data, AIIMS New Delhi (₹4.80 Cr, strategic) lands on P1 through
          R1, the HITES rate contract that the legacy sheet called P3 is recommended P1, and the TNMSC tender lost at L1 is
          auto-closed at P4.
        </p>
      </Card>
      <Card title="Decision and approval SLAs" icon={<Timer size={16} />} delay={5} testId="sla-policies"
        subtitle="Clocks run from real timestamps: on track → reminder due → reminded → escalated. Admins can change the thresholds.">
        {policies.length === 0 ? (
          <p className="text-ui-xs text-muted-foreground">The SLA thresholds appear here once the reference data loads.</p>
        ) : (
          <table className="w-full text-ui-sm" aria-label="SLA policies">
            <thead>
              <tr className="text-left text-ui-2xs uppercase tracking-wide text-muted-foreground">
                <th className="py-1 font-bold">Policy</th><th className="py-1 text-right font-bold">Remind after</th>
                <th className="py-1 text-right font-bold">Escalate after</th><th className="py-1 pl-3 font-bold">Escalates to</th>
              </tr>
            </thead>
            <tbody>
              {policies.map((p) => (
                <tr key={p.policy_key} className="border-t border-border/60">
                  <td className="py-1.5">{p.label}</td>
                  <td className="py-1.5 text-right font-mono">{hours(p.reminder_after_hours)}</td>
                  <td className="py-1.5 text-right font-mono">{hours(p.escalate_after_hours)}</td>
                  <td className="py-1.5 pl-3 text-ui-xs">{ROLE_LABEL[p.escalate_to_role] ?? p.escalate_to_role}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        <p className="mt-3 text-ui-xs leading-relaxed text-muted-foreground">
          The sweep runs every five minutes (or on “Run SLA check now”) and writes one reminder and one escalation per
          review cycle to the notification outbox, plus a change-history row.
        </p>
      </Card>
    </div>
  );
}

function RoleGuide() {
  const { me, sees } = useAppState();
  const mine = new Set(me?.roles ?? []);
  return (
    <Card title="What each role does here" icon={<Users size={16} />} delay={3} testId="role-guide"
      subtitle="The server decides what each identity may see and do; the screens below are where each role spends its time.">
      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-5">
        {ROLE_GUIDE.map((r) => (
          <section key={r.role} data-testid="role-card" data-role={r.role} aria-label={ROLE_LABEL[r.role]}
            className={`rounded-lg border p-3 ${mine.has(r.role) ? "border-primary/60 bg-primary/8" : "border-border/80 bg-background/30"}`}>
            <div className="flex items-center gap-2">
              <span className="text-primary">{r.icon}</span>
              <h3 className="text-ui-sm font-bold">{ROLE_LABEL[r.role]}</h3>
              {mine.has(r.role) && <span className="ml-auto rounded bg-primary/15 px-1.5 text-ui-2xs font-bold text-primary">you</span>}
            </div>
            <p className="mt-1.5 text-ui-xs leading-relaxed text-muted-foreground">{r.does}</p>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {r.screens.map((s) => {
                const link = SCREEN_LINK[s];
                if (!link) return null;
                return sees(s)
                  ? <Link key={s} to={link[0]} className="rounded-full border border-border px-2 py-px text-ui-2xs font-semibold text-primary hover:bg-accent">{link[1]}</Link>
                  : <span key={s} className="rounded-full border border-border px-2 py-px text-ui-2xs text-muted-foreground">{link[1]}</span>;
              })}
            </div>
          </section>
        ))}
      </div>
    </Card>
  );
}

export default function HowItWorks() {
  const { identityKey } = useAppState();
  // the page's live read: today's numbers from the dashboard view (its envelope drives the source pill)
  const dash = useApi<DashboardView>("/dashboard", [identityKey]);
  return (
    <div className="space-y-5" data-testid="how-it-works-page">
      <PageHeader title="How It Works" icon={<Workflow size={18} />} eyebrow="Overview" meta={dash}
        why="One governed place for tender priority, stock and fulfilment: the Excel trackers and JDE stay the sources, the lakehouse explains the numbers, and every decision is recorded with who, when and why." />

      <TodayStrip dash={dash} />

      <Card testId="flow-card" bodyClassName="p-3" delay={1}>
        <FlowDiagram nodes={NODES} edges={EDGES} lanes={LANES} width={STEP * 4 + LANE_W} height={510} />
      </Card>

      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3" data-testid="steps-legend" aria-label="Steps">
        {STEPS.map(([n, t, d], i) => (
          <motion.section key={n} initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.4, ease: "easeOut", delay: 0.1 + i * 0.05 }}
            className="glass rounded-xl p-4" data-testid="step-card">
            <div className="font-mono text-ui-xs font-semibold text-primary">STEP {n}</div>
            <h3 className="mt-0.5 text-ui-md font-bold">{t}</h3>
            <p className="mt-1 text-ui-xs leading-relaxed text-muted-foreground">{d}</p>
          </motion.section>
        ))}
      </div>

      <Card title="Priority-aware allocation in one sentence" icon={<Warehouse size={16} />} delay={2} testId="allocation-sentence">
        <p className="text-ui-sm leading-relaxed">
          For every SKU at every branch, free stock (on hand minus hard and soft commitments, approved lots only) goes to the
          uncovered tender demand in order of effective priority (P1 first), then required-by date, then tender id; what is
          left short is the real shortage, and surplus at another branch becomes a suggested transfer.
          <span className="ml-1 inline-flex items-center gap-1 text-muted-foreground"><Gauge size={13} aria-hidden /> e.g. PGIMER (P1) gets the 20 Mojave cages before Fortis (P3).</span>
        </p>
      </Card>

      <RoleGuide />
      <PriorityFormula />
      <WhereItRuns />
    </div>
  );
}
