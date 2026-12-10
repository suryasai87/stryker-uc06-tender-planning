// Shared tender visuals — every page renders priorities, stages, government classes, L1 outcomes, SLA states,
// money and data provenance through these, so the whole app reads as one system.
import { Building2, Clock, Hand, Landmark, ShieldAlert, Star, TriangleAlert } from "lucide-react";
import type { ReactNode } from "react";
import { inr, until } from "../lib/format";
import type { CoverStatus, GovtClass, L1Status, PositionStatus, Priority, ReviewStatus, Role, ShipmentStatus, SlaState, Stage, TraceStatus } from "../lib/types";
import { StatusChip, Tone } from "./StatusChip";
import { Tooltip } from "./Tooltip";

export const STAGE_LABEL: Record<Stage, string> = {
  IDENTIFIED: "Identified", BID_SUBMITTED: "Bid submitted", TECH_EVAL: "Technical evaluation", FIN_EVAL: "Financial evaluation",
  AWARDED: "Awarded", IN_FULFILMENT: "In fulfilment", COMPLETED: "Completed", LOST: "Lost (L1)", CANCELLED: "Cancelled",
};
export const STAGE_ORDER: Stage[] = ["IDENTIFIED", "BID_SUBMITTED", "TECH_EVAL", "FIN_EVAL", "AWARDED", "IN_FULFILMENT", "COMPLETED", "LOST", "CANCELLED"];
const STAGE_TONE: Record<Stage, Tone> = {
  IDENTIFIED: "neutral", BID_SUBMITTED: "info", TECH_EVAL: "info", FIN_EVAL: "info", AWARDED: "primary", IN_FULFILMENT: "violet",
  COMPLETED: "success", LOST: "danger", CANCELLED: "neutral",
};

export const GOVT_LABEL: Record<GovtClass, string> = {
  CENTRAL_AUTONOMOUS: "Central autonomous (AIIMS / INI)", CENTRAL_GOVT: "Central government", DEFENCE: "Defence (AFMS)",
  ESIC: "ESIC", STATE_GOVT: "State government", PSU: "PSU", PRIVATE: "Private",
};
export const GOVT_SHORT: Record<GovtClass, string> = {
  CENTRAL_AUTONOMOUS: "Central auto.", CENTRAL_GOVT: "Central govt", DEFENCE: "Defence", ESIC: "ESIC", STATE_GOVT: "State govt",
  PSU: "PSU", PRIVATE: "Private",
};

export const PRIORITY_LABEL: Record<Priority, string> = { P1: "P1 Critical", P2: "P2 High", P3: "P3 Medium", P4: "P4 Low" };
/** CSS colour per priority (token based, light + dark). */
export const PRIORITY_COLOR: Record<Priority, string> = {
  P1: "hsl(var(--destructive))", P2: "hsl(var(--warning))", P3: "hsl(var(--info))", P4: "hsl(var(--muted-foreground))",
};
const PRIORITY_CLS: Record<Priority, string> = {
  P1: "bg-destructive/15 text-destructive border-destructive/45",
  P2: "bg-warning/15 text-warning border-warning/45",
  P3: "bg-info/15 text-info border-info/40",
  P4: "bg-muted text-muted-foreground border-border",
};

export const ROLE_LABEL: Record<Role, string> = {
  ADMIN: "Admin", PLANNING: "Planning", TENDER_OPS: "Tender Operations", SALES: "Sales", BUSINESS_HEAD: "Business Head",
};

export const REVIEW_LABEL: Record<ReviewStatus, string> = {
  PENDING_REVIEW: "Pending review", CONFIRMED: "Confirmed", OVERRIDDEN: "Overridden", AUTO_CLOSED: "Auto-closed",
};

/** Priority pill (P1..P4). `muted` renders an outline for recommendations not yet confirmed. */
export function PriorityBadge({ priority, muted = false, long = false, title }: { priority: Priority | null | undefined; muted?: boolean; long?: boolean; title?: string }) {
  if (!priority) return <span className="text-muted-foreground">—</span>;
  return (
    <span data-testid="priority-badge" data-priority={priority} title={title}
      className={`inline-flex items-center whitespace-nowrap rounded-md border px-1.5 py-px font-mono text-ui-2xs font-bold ${PRIORITY_CLS[priority]} ${muted ? "border-dashed bg-transparent" : ""}`}>
      {long ? PRIORITY_LABEL[priority] : priority}
    </span>
  );
}

export function StageBadge({ stage }: { stage: Stage | null | undefined }) {
  if (!stage) return <span className="text-muted-foreground">—</span>;
  return <StatusChip status={stage} tone={STAGE_TONE[stage]} label={STAGE_LABEL[stage]} />;
}

export function ReviewBadge({ status }: { status: ReviewStatus | null | undefined }) {
  if (!status) return <span className="text-muted-foreground">—</span>;
  const tone: Tone = status === "PENDING_REVIEW" ? "warning" : status === "CONFIRMED" ? "success" : status === "OVERRIDDEN" ? "violet" : "neutral";
  return <StatusChip status={status} tone={tone} label={REVIEW_LABEL[status]} />;
}

/** Government class with an icon; government buyers get a landmark. */
export function GovtBadge({ govtClass, short = true }: { govtClass: GovtClass | null | undefined; short?: boolean }) {
  if (!govtClass) return <span className="text-muted-foreground">—</span>;
  const gov = govtClass !== "PRIVATE";
  return (
    <span data-testid="govt-badge" className={`inline-flex items-center gap-1 whitespace-nowrap text-ui-xs ${gov ? "text-foreground" : "text-muted-foreground"}`}>
      {gov ? <Landmark size={12} className="text-primary" /> : <Building2 size={12} />}
      {short ? GOVT_SHORT[govtClass] : GOVT_LABEL[govtClass]}
    </span>
  );
}

export function StrategicStar({ on, reason }: { on: boolean; reason?: string | null }) {
  if (!on) return null;
  return (
    <Tooltip width={260} content={<span className="block">Strategically important{reason ? `: ${reason}` : ""}</span>}>
      <Star size={13} className="fill-warning text-warning" aria-label="Strategic tender" data-testid="strategic-star" />
    </Tooltip>
  );
}

export function L1Badge({ status, gap }: { status: L1Status | null | undefined; gap?: number | null }) {
  if (!status) return <span className="text-muted-foreground">—</span>;
  const map: Record<L1Status, [Tone, string]> = {
    WON: ["success", "L1 won"], LOST: ["danger", gap != null ? `L1 lost (+${gap.toFixed(1)}%)` : "L1 lost"],
    NOT_OPENED: ["info", "Not opened"], PRE_BID: ["neutral", "Pre-bid"],
  };
  const [tone, label] = map[status];
  return <StatusChip status={status} tone={tone} label={label} />;
}

export function SlaBadge({ state, dueAt }: { state: SlaState | null | undefined; dueAt?: string | null }) {
  if (!state || state === "NOT_APPLICABLE") return <span className="text-muted-foreground">—</span>;
  const map: Record<Exclude<SlaState, "NOT_APPLICABLE">, [Tone, string]> = {
    ON_TRACK: ["success", "On track"], REMINDER_DUE: ["warning", "Reminder due"], REMINDED: ["warning", "Reminded"],
    ESCALATED: ["danger", "Escalated"], DECIDED: ["neutral", "Decided"],
  };
  const [tone, label] = map[state];
  return (
    <span className="inline-flex items-center gap-1" data-testid="sla-badge" data-state={state}>
      {state === "ESCALATED" ? <ShieldAlert size={12} className="text-destructive" /> : state !== "DECIDED" ? <Clock size={12} className="text-muted-foreground" /> : null}
      <StatusChip status={state} tone={tone} label={dueAt && state === "ON_TRACK" ? `Due ${until(dueAt)}` : label} />
    </span>
  );
}

export function CoverBadge({ status }: { status: CoverStatus | null | undefined }) {
  if (!status) return <span className="text-muted-foreground">—</span>;
  const tone: Tone = status === "SHORT" ? "danger" : status === "TIGHT" ? "warning" : status === "EXCESS" ? "info" : "success";
  return <StatusChip status={status} tone={tone} />;
}

export function PositionBadge({ status }: { status: PositionStatus | null | undefined }) {
  if (!status) return <span className="text-muted-foreground">—</span>;
  const tone: Tone = { PIPELINE: "neutral", OPEN: "info", PARTIAL: "warning", FULFILLED: "success", CLOSED_LOST: "danger", CANCELLED: "neutral" }[status] as Tone;
  return <StatusChip status={status} tone={tone} label={status === "CLOSED_LOST" ? "Lost" : undefined} />;
}

export const SHIPMENT_LABEL: Record<ShipmentStatus, string> = {
  CREATED: "Created", PACKED: "Packed", IN_TRANSIT: "In transit", AT_CUSTOMER_GRN_PENDING: "At customer, GRN pending", DELIVERED: "Delivered (POD)",
};
export function ShipmentBadge({ status, delayed = false }: { status: ShipmentStatus | null | undefined; delayed?: boolean }) {
  if (!status) return <span className="text-muted-foreground">—</span>;
  const tone: Tone = delayed ? "danger" : status === "DELIVERED" ? "success" : status === "AT_CUSTOMER_GRN_PENDING" ? "warning" : "violet";
  return <StatusChip status={status} tone={tone} label={`${SHIPMENT_LABEL[status]}${delayed ? " · late" : ""}`} />;
}

export const TRACE_LABEL: Record<TraceStatus, string> = {
  RESERVATION_OPEN: "Reservation open", BACKORDERED: "Backordered", AWAITING_PICK: "Awaiting pick", AWAITING_SHIPMENT: "Picked, awaiting ship",
  SHIPPED_NOT_INVOICED: "Shipped, not invoiced", INVOICED_IN_TRANSIT: "Invoiced, in transit", DELIVERED: "Delivered", CLOSED: "Closed",
};
export function TraceBadge({ status }: { status: TraceStatus | null | undefined }) {
  if (!status) return <span className="text-muted-foreground">—</span>;
  const tone: Tone = ({ RESERVATION_OPEN: "warning", BACKORDERED: "danger", AWAITING_PICK: "info", AWAITING_SHIPMENT: "info", SHIPPED_NOT_INVOICED: "warning", INVOICED_IN_TRANSIT: "violet", DELIVERED: "success", CLOSED: "neutral" } as Record<TraceStatus, Tone>)[status];
  return <StatusChip status={status} tone={tone} label={TRACE_LABEL[status]} />;
}

/** INR amount in lakh / crore, full value in the title. */
export function Inr({ value, className = "" }: { value: number | null | undefined; className?: string }) {
  return <span className={`num font-mono tabular-nums ${className}`} title={inr(value, true)}>{inr(value)}</span>;
}

/** "Manual" provenance tag for values that come from an approved maker-checker update instead of JDE. */
export function ManualTag({ by, at }: { by?: string | null; at?: string | null }) {
  return (
    <Tooltip width={280} content={<span className="block">Value from an approved manual update{by ? ` (approved by ${by})` : ""}{at ? ` on ${at.slice(0, 10)}` : ""} — the integration for this field is unavailable.</span>}>
      <span data-testid="manual-tag" className="inline-flex items-center gap-0.5 rounded border border-violet/40 bg-violet/10 px-1 text-ui-2xs font-bold text-violet">
        <Hand size={10} /> manual
      </span>
    </Tooltip>
  );
}

/** Red warning line used for shortages and delays. */
export function Alert({ children }: { children: ReactNode }) {
  return <span className="inline-flex items-center gap-1 text-ui-xs font-semibold text-destructive"><TriangleAlert size={12} />{children}</span>;
}
