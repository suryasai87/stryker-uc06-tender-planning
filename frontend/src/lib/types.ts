// API contract — TypeScript mirror of every /api response (CONTRACT.md §5). The backend MUST answer these shapes.
// Dates are "YYYY-MM-DD", timestamps ISO-8601 UTC "YYYY-MM-DDTHH:MM:SSZ", money is INR (number), qty integers.

export type Source = "lakebase" | "warehouse" | "synthetic";

/** Every data GET returns this envelope. `source` = the worst tier that served any part of the view. */
export interface Envelope<T> {
  source: Source;
  as_of: string | null;
  degraded_reason: string | null;
  data: T;
}

export type Role = "ADMIN" | "PLANNING" | "TENDER_OPS" | "SALES" | "BUSINESS_HEAD";
export type Priority = "P1" | "P2" | "P3" | "P4";
export type Stage = "IDENTIFIED" | "BID_SUBMITTED" | "TECH_EVAL" | "FIN_EVAL" | "AWARDED" | "IN_FULFILMENT" | "COMPLETED" | "LOST" | "CANCELLED";
export type GovtClass = "CENTRAL_AUTONOMOUS" | "CENTRAL_GOVT" | "DEFENCE" | "ESIC" | "STATE_GOVT" | "PSU" | "PRIVATE";
export type L1Status = "WON" | "LOST" | "NOT_OPENED" | "PRE_BID";
export type ReviewStatus = "PENDING_REVIEW" | "CONFIRMED" | "OVERRIDDEN" | "AUTO_CLOSED";
/** SLA state of a pending decision / approval, computed from real timestamps against sla_policy. */
export type SlaState = "ON_TRACK" | "REMINDER_DUE" | "REMINDED" | "ESCALATED" | "DECIDED" | "NOT_APPLICABLE";
export type Screen = "how-it-works" | "dashboard" | "tenders" | "priority" | "inventory" | "fulfilment" | "approvals" | "notifications" | "data-model" | "admin";
export type Action = "priority.decide" | "priority.recompute" | "manual.request" | "manual.approve" | "note.add" | "sla.sweep" | "admin.manage";
export type PositionStatus = "PIPELINE" | "OPEN" | "PARTIAL" | "FULFILLED" | "CLOSED_LOST" | "CANCELLED";
export type CoverStatus = "SHORT" | "TIGHT" | "OK" | "EXCESS";
export type ShipmentStatus = "CREATED" | "PACKED" | "IN_TRANSIT" | "AT_CUSTOMER_GRN_PENDING" | "DELIVERED";
export type TraceStatus = "RESERVATION_OPEN" | "BACKORDERED" | "AWAITING_PICK" | "AWAITING_SHIPMENT" | "SHIPPED_NOT_INVOICED" | "INVOICED_IN_TRANSIT" | "DELIVERED" | "CLOSED";
export type ManualEntity = "POSITION" | "SHIPMENT" | "ORDER_LINE";
export type ManualField = "fulfilled_qty" | "planned_branch" | "shipment_status" | "delivered_date" | "invoice_no";
export type ManualStatus = "PENDING" | "APPROVED" | "REJECTED" | "WITHDRAWN";

// ------------------------------------------------------------------------------------------------ identity

/** GET /api/me (not enveloped). Send `X-View-As-Role: <Role>` (admins only) to view the app as that role. */
export interface Me {
  email: string;
  display_name: string | null;
  authenticated: boolean;
  /** Effective roles (after "view as"). Empty = read-only viewer. */
  roles: Role[];
  /** Roles of the signed-in user (ignores view-as). */
  real_roles: Role[];
  /** Real admin — shows the "View as role" switcher. */
  is_admin: boolean;
  view_as: Role | null;
  admin_source: "deployer" | "bootstrap" | "granted" | null;
  screens: Screen[];
  actions: Action[];
  /** Manual-update fields this identity may REQUEST (maker). */
  manual_fields: ManualField[];
  kiosk: boolean;
}

// ------------------------------------------------------------------------------------------------ reference

export interface SlaPolicy {
  policy_key: string;            // PRIORITY_P1 | PRIORITY_P2 | PRIORITY_P3 | PRIORITY_P4 | MANUAL_UPDATE
  label: string;
  reminder_after_hours: number;
  escalate_after_hours: number;
  escalate_to_role: Role;
  updated_by: string;
  updated_at: string;
}

export interface ManualFieldSpec {
  field: ManualField;
  entity_type: ManualEntity;
  label: string;
  /** Roles allowed to request (maker). Checkers: BUSINESS_HEAD or PLANNING, never the maker. */
  roles: Role[];
  input: "int" | "date" | "select" | "text";
  options?: { value: string; label: string }[];
  help: string;
}

/** GET /api/reference (not enveloped). */
export interface Reference {
  company: string;
  data_as_of: string;
  branches: { code: string; name: string; state: string; region: string }[];
  franchises: { code: string; name: string }[];
  govt_classes: { code: GovtClass; label: string; points: number }[];
  stages: { code: Stage; label: string; group: "pipeline" | "active" | "closed" }[];
  priorities: { code: Priority; label: string; description: string }[];
  roles: { code: Role; label: string; description: string }[];
  shipment_statuses: { code: string; status: ShipmentStatus; label: string }[];
  manual_fields: ManualFieldSpec[];
  sla_policies: SlaPolicy[];
}

// ------------------------------------------------------------------------------------------------ priority

export interface PriorityFactor {
  key: string;                   // value | govt_class | strategic | size | urgency | contract | l1
  label: string;
  value: string;                 // human value, e.g. "₹4.86 Cr", "Central Govt - Autonomous"
  points: number;
  max_points: number;
  explanation: string;
}

export interface SlaInfo {
  state: SlaState;
  policy_key: string | null;
  reminder_due_at: string | null;
  escalate_due_at: string | null;
  age_hours: number;
  /** Hours past the reminder threshold (0 when not overdue). */
  overdue_hours: number;
}

export interface PriorityReview {
  tender_id: string;
  cycle: number;
  status: ReviewStatus;
  recommended_priority: Priority;
  score: number;                 // 0..100
  factors: PriorityFactor[];
  rules: string[];               // rules applied, e.g. "R1 strategic government floor -> P1"
  engine_version: string;
  recommended_at: string;
  final_priority: Priority | null;
  effective_priority: Priority;  // final ?? recommended
  decided_by: string | null;
  decided_role: Role | null;
  decided_at: string | null;
  decision_reason: string | null;
  requested_at: string;
  reminder_count: number;
  last_reminder_at: string | null;
  escalated_at: string | null;
  legacy_priority: Priority | null;
  legacy_label: string | null;
  sla: SlaInfo;
  version: number;
}

/** Row of GET /api/priority/queue. */
export interface PriorityQueueItem extends PriorityReview {
  buyer_name: string;
  tender_title: string;
  govt_class: GovtClass;
  is_strategic: boolean;
  stage: Stage;
  franchise: string;
  estimated_value_inr: number;
  l1_status: L1Status;
}

export interface PriorityQueue {
  items: PriorityQueueItem[];
  counts: { pending: number; reminder_due: number; escalated: number; decided: number; auto_closed: number };
  policies: SlaPolicy[];
}

/** POST /api/priority/{tender_id}/confirm {cycle, comment?} and /override {cycle, priority, reason} → PriorityReview.
 *  POST /api/priority/recompute {reason?} → RecomputeResult. */
export interface RecomputeResult {
  evaluated: number;
  changed: number;
  unchanged: number;
  new_cycles: string[];          // tender ids that went back to PENDING_REVIEW
}

// ------------------------------------------------------------------------------------------------ tenders

export interface TenderPriorityBrief {
  recommended: Priority;
  final: Priority | null;
  effective: Priority;
  status: ReviewStatus;
  sla_state: SlaState;
  score: number;
}

/** Row of GET /api/tenders?stage=&govt_class=&priority=&franchise=&q= */
export interface TenderSummary {
  tender_id: string;
  tender_ref_no: string;
  portal: string;
  buyer_name: string;
  govt_class: GovtClass;
  is_government: boolean;
  is_strategic: boolean;
  region: string;
  buyer_state: string;
  tender_title: string;
  franchise_code: string;
  franchise: string;
  stage: Stage;
  l1_status: L1Status;
  l1_bidder: string | null;
  price_gap_pct: number | null;
  estimated_value_inr: number;
  bid_due_date: string | null;
  required_by_date: string | null;
  fulfilment_pct: number;        // 0..100, after approved manual updates
  pending_qty: number;
  shortage_lines: number;        // priority-aware (after allocation)
  short_qty: number;
  uninvoiced_lines: number;
  delayed_shipments: number;     // live: not delivered and promised date < today
  legacy_priority: Priority | null;
  priority: TenderPriorityBrief | null;
  manual_overrides: number;      // approved manual updates applied to this tender
}

/** gold_tender_header (full) + live fields. */
export interface TenderHeader extends TenderSummary {
  strategic_reason: string | null;
  buyer_city: string;
  contract_type: string;
  publish_date: string | null;
  bid_open_date: string | null;
  po_number: string | null;
  po_date: string | null;
  line_count: number;
  total_requested_qty: number;
  fulfilled_qty: number;
  stryker_rank: number | null;
  l1_value_inr: number | null;
  stryker_value_inr: number | null;
  bidder_count: number;
  legacy_priority_label: string | null;
  legacy_finalized_by: string | null;
  legacy_finalized_on: string | null;
  invoiced_inr: number;
  open_shipments: number;
  tracker_supply_pct: number | null;
  tracker_drift_pts: number | null;
  sales_owner: string;
  tender_ops_owner: string;
  remarks: string | null;
}

export interface ManualOverrideRef {
  request_id: string;
  field: ManualField;
  value: string;
  approved_by: string;
  approved_at: string;
}

/** Tender x SKU position (gold_tender_sku_position + approved manual updates + priority-aware allocation). */
export interface Position {
  position_id: string;           // "<tender_id>:<line_no>"
  tender_id: string;
  buyer_name: string;
  line_no: number;
  sku: string;
  sku_description: string;
  franchise_code: string;
  stage: Stage;
  effective_priority: Priority | null;
  requested_qty: number;
  ordered_qty: number;
  fulfilled_qty: number;         // manual override when approved, else JDE shipped
  jde_fulfilled_qty: number;
  fulfilled_source: "JDE" | "MANUAL";
  backordered_qty: number;
  committed_qty: number;
  pending_qty: number;
  uncovered_qty: number;
  unit_price_inr: number;
  line_value_inr: number;
  required_by_date: string | null;
  planned_branch: string | null;
  plan_status: string | null;
  import_eta: string | null;
  available_at_branch: number;
  available_network: number;
  /** Naive shortage from gold (ignores competing tenders). */
  shortage_qty: number;
  /** Stock allocated to this line by the priority-aware allocation (P1 first, then required-by date). */
  allocated_qty: number;
  /** uncovered - allocated after allocation (the real shortage). */
  priority_short_qty: number;
  allocation_rank: number | null;
  best_alt_branch: string | null;
  best_alt_available: number | null;
  transfer_suggestion: { from_branch: string; qty: number } | null;
  so_refs: string | null;
  invoice_refs: string | null;
  shipment_refs: string | null;
  shipment_status: ShipmentStatus | null;
  position_status: PositionStatus;
  manual_override: ManualOverrideRef | null;
}

export interface Bid {
  bid_id: string;
  tender_id: string;
  bidder_name: string;
  is_stryker: boolean;
  quoted_total_inr: number | null;
  rank_no: number | null;
  technically_qualified: string;
  bid_opened_on: string | null;
  gap_to_l1_pct: number | null;
}

/** SO line -> invoice -> shipment (gold_order_trace + manual overrides + live day counts). */
export interface TraceLine {
  trace_id: string;
  tender_id: string;
  buyer_name: string;
  order_no: number;
  order_type: string;
  line_id: number;
  line_no: number;
  sku: string;
  sku_description: string;
  branch: string;
  ordered_qty: number;
  shipped_qty: number;
  backordered_qty: number;
  committed_qty: number;
  extended_inr: number;
  order_date: string | null;
  promised_date: string | null;
  ship_date: string | null;
  invoice_no: number | null;
  invoice_source: "JDE" | "MANUAL" | null;
  invoice_date: string | null;
  invoice_gross_inr: number | null;
  invoice_open_inr: number | null;
  invoice_pay_status: "OPEN" | "PAID" | null;
  shipment_no: number | null;
  carrier: string | null;
  carrier_integrated: boolean | null;
  awb_no: string | null;
  shipment_status: ShipmentStatus | null;
  shipment_status_source: "JDE" | "MANUAL" | null;
  promised_delivery_date: string | null;
  delivered_date: string | null;
  jde_status: string;
  trace_status: TraceStatus;
  /** Days past promised delivery while not delivered (live), else null. */
  days_late: number | null;
  /** Days since ship-confirm while not invoiced (live), else null. */
  days_uninvoiced: number | null;
  flags: string[];               // DELAYED | INVOICE_PENDING | BACKORDER | NO_CARRIER_INTEGRATION | MANUAL_OVERRIDE | RESERVATION_ON_LOST_TENDER
}

export interface Shipment {
  shipment_no: number;
  tender_id: string;
  buyer_name: string;
  carrier: string;
  carrier_integrated: boolean;
  awb_no: string;
  origin_branch: string;
  ship_date: string | null;
  promised_delivery_date: string | null;
  delivered_date: string | null;
  status: ShipmentStatus;
  status_source: "JDE" | "MANUAL";
  days_late: number | null;
  delayed: boolean;
  lines: number;
  qty: number;
  value_inr: number;
  manual_override: ManualOverrideRef | null;
  pending_request_id: string | null;
}

export interface InventoryRow {
  sku: string;
  sku_description: string;
  franchise_code: string;
  branch: string;
  branch_name: string;
  on_hand: number;
  hard_committed: number;
  soft_committed: number;
  available: number;
  held_qty: number;
  on_po: number;
  lot_count: number;
  tender_uncovered_demand: number;
  pipeline_demand: number;
  lost_tender_planned_qty: number;
  net_position: number;
  cover_status: CoverStatus;
  /** Allocated to tender lines by the priority-aware allocation. */
  allocated_to_tenders: number;
  /** available - allocated (free stock for transfers). */
  free_after_allocation: number;
}

export interface LotRow {
  sku: string;
  branch: string;
  branch_name: string;
  location: string;
  lot: string;
  lot_status: "APPROVED" | "HOLD";
  on_hand: number;
  hard_committed: number;
  soft_committed: number;
  on_po: number;
  in_transit: number;
  in_inspection: number;
  available: number;
  last_receipt_date: string | null;
  updated_date: string | null;
}

export interface TransferSuggestion {
  sku: string;
  sku_description: string;
  from_branch: string;
  to_branch: string;
  qty: number;
  for_tender_id: string;
  for_buyer: string;
  priority: Priority | null;
  reason: string;
}

export interface HistoryEntry {
  history_id: number;
  at: string;
  actor: string;
  actor_role: string | null;
  action: string;                // PRIORITY_RECOMMENDED | PRIORITY_CONFIRMED | PRIORITY_OVERRIDDEN | REMINDER_SENT | ESCALATED | MANUAL_UPDATE_REQUESTED | MANUAL_UPDATE_APPROVED | MANUAL_UPDATE_REJECTED | MANUAL_UPDATE_WITHDRAWN | FIELD_UPDATED | NOTE_ADDED | SLA_POLICY_CHANGED | ROLE_GRANTED | ROLE_REVOKED | DEMO_RESET
  entity_type: string;           // TENDER | PRIORITY | POSITION | SHIPMENT | ORDER_LINE | SLA_POLICY | ROLE
  entity_key: string;
  tender_id: string | null;
  field: string | null;
  old_value: string | null;
  new_value: string | null;
  reason: string | null;
  source: "APP" | "RULE" | "SEED" | "SYSTEM";
}

export interface Note {
  note_id: number;
  tender_id: string;
  author: string;
  author_role: string | null;
  body: string;
  created_at: string;
}

export interface ManualUpdate {
  request_id: string;            // MU-0001
  entity_type: ManualEntity;
  entity_key: string;            // POSITION: "<tender_id>:<line_no>", SHIPMENT: "<shipment_no>", ORDER_LINE: trace_id
  tender_id: string;
  field: ManualField;
  field_label: string;
  current_value: string | null;  // system value when requested
  new_value: string;
  reason: string;
  evidence_ref: string | null;
  status: ManualStatus;
  requested_by: string;
  requested_role: string;
  requested_at: string;
  reviewed_by: string | null;
  reviewed_role: string | null;
  reviewed_at: string | null;
  review_comment: string | null;
  age_hours: number;
  sla: SlaInfo;
  /** For the CURRENT identity. */
  can_approve: boolean;
  can_withdraw: boolean;
  why_not: string | null;
}

/** GET /api/tenders/{id} */
export interface TenderDetail {
  header: TenderHeader;
  review: PriorityReview | null;
  recommendation_history: { cycle: number; priority: Priority; score: number; computed_at: string; trigger: string }[];
  lines: Position[];
  bids: Bid[];
  trace: TraceLine[];
  inventory: InventoryRow[];     // every branch row for this tender's SKUs
  history: HistoryEntry[];
  notes: Note[];
  approvals: ManualUpdate[];
}

/** GET /api/inventory?sku=&branch=&status= */
export interface InventoryView {
  rows: InventoryRow[];
  lots: LotRow[];
  demand: Position[];            // awarded / in-fulfilment lines with uncovered demand + pipeline lines
  transfers: TransferSuggestion[];
  totals: { on_hand: number; available: number; uncovered_demand: number; short_rows: number; held_qty: number; on_po: number; free_after_allocation: number };
}

/** GET /api/fulfilment */
export interface FulfilmentView {
  positions: Position[];         // awarded / in-fulfilment / completed lines
  trace: TraceLine[];
  shipments: Shipment[];
  totals: { requested_qty: number; fulfilled_qty: number; pending_qty: number; fulfilment_pct: number; delayed_shipments: number; uninvoiced_lines: number; backordered_qty: number; manual_overrides: number };
}

/** GET /api/approvals?status=PENDING|APPROVED|REJECTED|WITHDRAWN|ALL&mine=true */
export interface ApprovalsView {
  items: ManualUpdate[];
  counts: { pending: number; approved: number; rejected: number; withdrawn: number; overdue: number };
  fields: ManualFieldSpec[];
}

/** POST /api/approvals {entity_type, entity_key, field, new_value, reason, evidence_ref?} → ManualUpdate (201)
 *  POST /api/approvals/{id}/approve {comment?} · /reject {comment} · /withdraw {comment?} → ManualUpdate */
export interface ManualUpdateRequest {
  entity_type: ManualEntity;
  entity_key: string;
  field: ManualField;
  new_value: string;
  reason: string;
  evidence_ref?: string | null;
}

// ------------------------------------------------------------------------------------------------ notifications

export interface OutboxMessage {
  message_id: number;
  created_at: string;
  kind: "REVIEW_REQUESTED" | "REMINDER" | "ESCALATION" | "DECISION_RECORDED" | "APPROVAL_REQUESTED" | "APPROVAL_REMINDER" | "APPROVAL_ESCALATION" | "APPROVAL_DECIDED";
  channel: "EMAIL" | "TEAMS";
  recipients: string;            // comma-separated emails, or "role:BUSINESS_HEAD (no user assigned)"
  recipient_role: Role | null;
  subject: string;
  body: string;
  tender_id: string | null;
  entity_type: string | null;
  entity_key: string | null;
  status: "PENDING" | "SENT" | "SIMULATED" | "FAILED";
  adapter_note: string | null;
  attempts: number;
  sent_at: string | null;
}

export interface SweepResult {
  at: string;
  reminders: number;
  escalations: number;
  dispatched: number;
  evaluated: number;
}

/** GET /api/notifications */
export interface NotificationsView {
  messages: OutboxMessage[];
  policies: SlaPolicy[];
  channels: { email: { configured: boolean; detail: string }; teams: { configured: boolean; detail: string } };
  last_sweep: SweepResult | null;
  counts: { total: number; simulated: number; sent: number; failed: number; pending: number; reminders: number; escalations: number };
}

// ------------------------------------------------------------------------------------------------ dashboard

export interface Insight {
  insight_id: string;
  severity: "critical" | "high" | "medium" | "info";
  kind: "SHORTAGE" | "TRANSFER" | "OVERDUE_DECISION" | "ESCALATED_DECISION" | "DELAYED_SHIPMENT" | "INVOICE_PENDING" | "TRACKER_DRIFT" | "LOST_TENDER_RELEASE" | "BID_DUE_SOON" | "LEGACY_PRIORITY_MISMATCH" | "APPROVAL_PENDING" | "QUALITY_HOLD";
  title: string;
  detail: string;
  tender_id: string | null;
  sku: string | null;
  action_label: string;
  link: string;                  // in-app route, e.g. "/tenders/TND-2026-0001"
  metric: number | null;
}

/** GET /api/dashboard */
export interface DashboardView {
  kpis: {
    pipeline_value_inr: number;      // pre-award open tenders
    awarded_value_inr: number;       // awarded + in fulfilment + completed
    win_rate_pct: number;            // won / (won + lost) of opened tenders, 0..100
    fulfilment_pct: number;          // fulfilled / requested qty of awarded + in-fulfilment tenders, 0..100
    fulfilment_value_pct: number;    // by value, 0..100
    shortage_lines: number;          // priority-aware
    short_qty: number;
    overdue_decisions: number;       // pending priority reviews past the reminder SLA
    escalated_decisions: number;
    delayed_shipments: number;
    uninvoiced_lines: number;
    pending_approvals: number;
    active_tenders: number;
  };
  by_stage: { stage: Stage; label: string; count: number; value_inr: number }[];
  by_govt_class: { govt_class: GovtClass; label: string; count: number; value_inr: number; awarded_value_inr: number }[];
  priority_mix: { priority: Priority; pending: number; decided: number }[];
  fulfilment_by_tender: { tender_id: string; buyer_name: string; requested_qty: number; fulfilled_qty: number; fulfilment_pct: number; effective_priority: Priority | null }[];
  insights: Insight[];
}

// ------------------------------------------------------------------------------------------------ admin

export interface RoleGrant { email: string; role: Role; granted_by: string; granted_at: string; reason: string }
export interface RoleAudit { audit_id: number; at: string; actor: string; action: "GRANT" | "REVOKE"; email: string; role: Role; reason: string }
export interface ServingRefresh { refresh_id: number; started_at: string; finished_at: string | null; status: "RUNNING" | "SUCCEEDED" | "FAILED"; source: string; rows: Record<string, number>; error: string | null; triggered_by: string }

/** GET /api/admin (admins only; 403 otherwise) */
export interface AdminView {
  grants: RoleGrant[];
  bootstrap_admins: { email: string; source: "deployer" | "bootstrap" | "app_creator" }[];
  audit: RoleAudit[];
  policies: SlaPolicy[];
  serving: { last_refresh: ServingRefresh | null; tables: { table: string; rows: number }[] };
  job: { job_id: string; name: string; url: string | null; last_run: { run_id: number; state: string; result_state: string | null; start_time: string | null; url: string | null } | null } | null;
}
// POST /api/admin/roles {email, role, reason} · POST /api/admin/roles/revoke {email, role, reason} → AdminView["grants"]
// PUT  /api/admin/sla-policies/{policy_key} {reminder_after_hours, escalate_after_hours, reason} → SlaPolicy
// POST /api/admin/serving/refresh {} → ServingRefresh · POST /api/admin/jobs/build/run {} → {run_id, url}
// POST /api/admin/reset-demo {reason} → {reset: true, counts}

// ------------------------------------------------------------------------------------------------ platform

export interface ResourceItem { label: string; value: string; url: string | null }
export interface ResourceGroup { title: string; items: ResourceItem[] }
/** GET /api/platform/resources (not enveloped) */
export interface PlatformResources { groups: ResourceGroup[] }

/** GET /api/health (not enveloped) */
export interface Health {
  status: "ok" | "degraded";
  version: string;
  app_name: string;
  lakebase: { ok: boolean; latency_ms: number | null; error: string | null };
  warehouse: { ok: boolean; error: string | null };
  migrations: { status: string; applied: string[]; error: string | null };
  seed: { status: string; counts: Record<string, number> };
  serving: { status: string; rows: Record<string, number> };
  kiosk: boolean;
}

/** Write error body (400 / 403 / 404 / 409 / 503). */
export interface ApiErrorBody { detail: string; code: string }
