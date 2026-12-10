// GET /api/fulfilment fixture — CONTRACT.md §6: AIIMS New Delhi femoral #5 short 70 at IN10 (45 free at IN20),
// PGIMER gets the 20 contended Mojave cages, ESIC Faridabad invoiced / shipped-not-invoiced / backordered lines,
// Apollo's approved dealer-consignment quantity (MANUAL), Army Hospital's delayed Safexpress shipment, AIIMS Rishikesh's
// Delhivery shipment without carrier integration and pending MU-0002, TNMSC's reservation on a lost tender.
import type { FulfilmentView, ManualUpdate, Position, Shipment, TraceLine } from "../../../lib/types";

type PosKey = "tender_id" | "buyer_name" | "line_no" | "sku" | "sku_description" | "requested_qty" | "fulfilled_qty" | "unit_price_inr";
const pos = (p: Partial<Position> & Pick<Position, PosKey>): Position => ({
  position_id: `${p.tender_id}:${p.line_no}`, franchise_code: "JR", stage: "IN_FULFILMENT", effective_priority: "P2",
  ordered_qty: p.requested_qty, jde_fulfilled_qty: p.fulfilled_qty, fulfilled_source: "JDE", backordered_qty: 0, committed_qty: 0,
  pending_qty: p.requested_qty - p.fulfilled_qty, uncovered_qty: 0, line_value_inr: p.unit_price_inr * p.requested_qty,
  required_by_date: "2026-12-31", planned_branch: "IN10", plan_status: "PLANNED", import_eta: null, available_at_branch: 0, available_network: 0,
  shortage_qty: 0, allocated_qty: 0, priority_short_qty: 0, allocation_rank: null, best_alt_branch: null, best_alt_available: null,
  transfer_suggestion: null, so_refs: null, invoice_refs: null, shipment_refs: null, shipment_status: null,
  position_status: p.fulfilled_qty >= p.requested_qty ? "FULFILLED" : p.fulfilled_qty > 0 ? "PARTIAL" : "OPEN", manual_override: null, ...p,
});

export const POSITIONS: Position[] = [
  pos({ tender_id: "TND-2026-0001", buyer_name: "AIIMS New Delhi", line_no: 2, sku: "6541-4-605", sku_description: "Triathlon CR Femoral Component #5 Left",
    requested_qty: 180, fulfilled_qty: 60, unit_price_inr: 41200, effective_priority: "P1", backordered_qty: 120, uncovered_qty: 120,
    available_at_branch: 50, available_network: 95, shortage_qty: 70, allocated_qty: 50, priority_short_qty: 70, allocation_rank: 1,
    best_alt_branch: "IN20", best_alt_available: 45, transfer_suggestion: { from_branch: "IN20", qty: 45 },
    so_refs: "712401-SO-2000, 712401-SO-2001", invoice_refs: "26110002", shipment_refs: "5033102", shipment_status: "DELIVERED", required_by_date: "2026-12-20" }),
  pos({ tender_id: "TND-2026-0003", buyer_name: "PGIMER Chandigarh", line_no: 1, sku: "48771010", sku_description: "Mojave PL 3D Expandable Interbody 10mm",
    franchise_code: "SP", stage: "AWARDED", requested_qty: 60, fulfilled_qty: 0, unit_price_inr: 181000, effective_priority: "P1", backordered_qty: 60, uncovered_qty: 60,
    available_at_branch: 20, available_network: 20, shortage_qty: 40, allocated_qty: 20, priority_short_qty: 40, allocation_rank: 1,
    so_refs: "712455-SO-1000", required_by_date: "2026-12-22" }),
  pos({ tender_id: "TND-2026-0014", buyer_name: "Fortis Memorial Research Institute, Gurugram", line_no: 1, sku: "48771010", sku_description: "Mojave PL 3D Expandable Interbody 10mm",
    franchise_code: "SP", stage: "AWARDED", requested_qty: 20, fulfilled_qty: 0, unit_price_inr: 176000, effective_priority: "P3", uncovered_qty: 20,
    available_at_branch: 20, available_network: 20, shortage_qty: 0, allocated_qty: 0, priority_short_qty: 20, allocation_rank: 2,
    so_refs: "712460-SO-1000", required_by_date: "2026-12-15" }),
  pos({ tender_id: "TND-2026-0005", buyer_name: "ESIC Medical College & Hospital, Faridabad", line_no: 1, sku: "3135-0-380", sku_description: "Gamma3 Trochanteric Nail 11x180mm 125 deg",
    franchise_code: "TE", requested_qty: 120, fulfilled_qty: 120, unit_price_inr: 32000, effective_priority: "P3",
    so_refs: "712436-SO-1000", invoice_refs: "26110004", shipment_refs: "5033104", shipment_status: "DELIVERED" }),
  pos({ tender_id: "TND-2026-0005", buyer_name: "ESIC Medical College & Hospital, Faridabad", line_no: 2, sku: "1825-1036S", sku_description: "T2 Tibial Nail 10x360mm",
    franchise_code: "TE", requested_qty: 80, fulfilled_qty: 80, unit_price_inr: 28000, effective_priority: "P3",
    so_refs: "712436-SO-2000", shipment_refs: "5033105", shipment_status: "DELIVERED" }),
  pos({ tender_id: "TND-2026-0005", buyer_name: "ESIC Medical College & Hospital, Faridabad", line_no: 3, sku: "5605012", sku_description: "VariAx 2 Distal Radius Plate",
    franchise_code: "TE", requested_qty: 60, fulfilled_qty: 0, unit_price_inr: 18100, effective_priority: "P3", backordered_qty: 60, uncovered_qty: 60,
    shortage_qty: 60, priority_short_qty: 60, import_eta: "2026-12-28", so_refs: "712436-SO-3000" }),
  pos({ tender_id: "TND-2026-0007", buyer_name: "Apollo Hospitals Enterprise, Chennai", line_no: 1, sku: "3009-000-001", sku_description: "ProCuity ICU Bed",
    franchise_code: "MD", requested_qty: 40, fulfilled_qty: 40, jde_fulfilled_qty: 30, fulfilled_source: "MANUAL", unit_price_inr: 718000, planned_branch: "IN30",
    so_refs: "712441-SO-1000, 712441-SO-1001", invoice_refs: "26110006", shipment_refs: "5033107", shipment_status: "DELIVERED",
    manual_override: { request_id: "MU-0001", field: "fulfilled_qty", value: "40", approved_by: "rajesh.menon@stryker.com", approved_at: "2026-12-02T11:20:00Z" } }),
];

export const SHIPMENTS: Shipment[] = [
  { shipment_no: 5033103, tender_id: "TND-2026-0004", buyer_name: "Army Hospital (Research & Referral), Delhi Cantt", carrier: "Safexpress", carrier_integrated: true,
    awb_no: "SX44120987", origin_branch: "IN10", ship_date: "2026-11-20", promised_delivery_date: "2026-11-28", delivered_date: null, status: "IN_TRANSIT",
    status_source: "JDE", days_late: 11, delayed: true, lines: 2, qty: 8, value_inr: 22760000, manual_override: null, pending_request_id: null },
  { shipment_no: 5033117, tender_id: "TND-2026-0025", buyer_name: "AIIMS Rishikesh", carrier: "Delhivery", carrier_integrated: false,
    awb_no: "DLV1209988731", origin_branch: "IN10", ship_date: "2026-11-24", promised_delivery_date: "2026-11-30", delivered_date: null, status: "IN_TRANSIT",
    status_source: "JDE", days_late: 9, delayed: true, lines: 1, qty: 25, value_inr: 17625000, manual_override: null, pending_request_id: "MU-0002" },
  { shipment_no: 5033105, tender_id: "TND-2026-0005", buyer_name: "ESIC Medical College & Hospital, Faridabad", carrier: "Gati", carrier_integrated: true,
    awb_no: "GT90240176", origin_branch: "IN10", ship_date: "2026-11-30", promised_delivery_date: "2026-12-04", delivered_date: "2026-12-03", status: "DELIVERED",
    status_source: "JDE", days_late: null, delayed: false, lines: 1, qty: 80, value_inr: 2240000, manual_override: null, pending_request_id: null },
  { shipment_no: 5033107, tender_id: "TND-2026-0007", buyer_name: "Apollo Hospitals Enterprise, Chennai", carrier: "Blue Dart", carrier_integrated: true,
    awb_no: "BD77120456", origin_branch: "IN30", ship_date: "2026-11-18", promised_delivery_date: "2026-11-21", delivered_date: "2026-11-21", status: "DELIVERED",
    status_source: "MANUAL", days_late: null, delayed: false, lines: 2, qty: 40, value_inr: 25590000,
    manual_override: { request_id: "MU-0003", field: "shipment_status", value: "DELIVERED", approved_by: "anita.sharma@stryker.com", approved_at: "2026-11-22T06:00:00Z" },
    pending_request_id: null },
];

type TraceKey = "trace_id" | "tender_id" | "buyer_name" | "order_no" | "line_no" | "sku" | "sku_description" | "ordered_qty" | "shipped_qty" | "trace_status" | "flags";
const tr = (t: Partial<TraceLine> & Pick<TraceLine, TraceKey>): TraceLine => ({
  order_type: "SO", line_id: t.line_no * 1000, branch: "IN10", backordered_qty: 0, committed_qty: 0, extended_inr: 0, order_date: "2026-10-16",
  promised_date: "2026-11-30", ship_date: null, invoice_no: null, invoice_source: null, invoice_date: null, invoice_gross_inr: null, invoice_open_inr: null,
  invoice_pay_status: null, shipment_no: null, carrier: null, carrier_integrated: null, awb_no: null, shipment_status: null, shipment_status_source: null,
  promised_delivery_date: null, delivered_date: null, jde_status: "", days_late: null, days_uninvoiced: null, ...t,
});

export const TRACE: TraceLine[] = [
  tr({ trace_id: "712430-SO-1000", tender_id: "TND-2026-0004", buyer_name: "Army Hospital (Research & Referral), Delhi Cantt", order_no: 712430, line_no: 1,
    sku: "1688-010-000", sku_description: "1688 4K Camera Control Unit", ordered_qty: 4, shipped_qty: 4, extended_inr: 19000000, order_date: "2026-11-02",
    promised_date: "2026-11-29", ship_date: "2026-11-20", invoice_no: 26110003, invoice_source: "JDE", invoice_date: "2026-11-20", invoice_gross_inr: 22420000,
    invoice_open_inr: 22420000, invoice_pay_status: "OPEN", shipment_no: 5033103, carrier: "Safexpress", carrier_integrated: true, awb_no: "SX44120987",
    shipment_status: "IN_TRANSIT", shipment_status_source: "JDE", promised_delivery_date: "2026-11-28", jde_status: "Invoiced - awaiting sales update",
    trace_status: "INVOICED_IN_TRANSIT", days_late: 11, flags: ["DELAYED"] }),
  tr({ trace_id: "712436-SO-2000", tender_id: "TND-2026-0005", buyer_name: "ESIC Medical College & Hospital, Faridabad", order_no: 712436, line_no: 2,
    sku: "1825-1036S", sku_description: "T2 Tibial Nail 10x360mm", ordered_qty: 80, shipped_qty: 80, extended_inr: 2240000, ship_date: "2026-11-30",
    shipment_no: 5033105, carrier: "Gati", carrier_integrated: true, awb_no: "GT90240176", shipment_status: "DELIVERED", shipment_status_source: "JDE",
    promised_delivery_date: "2026-12-04", delivered_date: "2026-12-03", jde_status: "Ship confirmed - awaiting invoice", trace_status: "SHIPPED_NOT_INVOICED",
    days_uninvoiced: 9, flags: ["INVOICE_PENDING"] }),
  tr({ trace_id: "712436-SO-3000", tender_id: "TND-2026-0005", buyer_name: "ESIC Medical College & Hospital, Faridabad", order_no: 712436, line_no: 3,
    sku: "5605012", sku_description: "VariAx 2 Distal Radius Plate", ordered_qty: 60, shipped_qty: 0, backordered_qty: 60, extended_inr: 1086000,
    jde_status: "Backordered", trace_status: "BACKORDERED", flags: ["BACKORDER"] }),
  tr({ trace_id: "712444-SO-1000", tender_id: "TND-2026-0025", buyer_name: "AIIMS Rishikesh", order_no: 712444, line_no: 1,
    sku: "3009-000-001", sku_description: "ProCuity ICU Bed", ordered_qty: 25, shipped_qty: 25, extended_inr: 17625000, order_date: "2026-10-29",
    promised_date: "2026-12-12", ship_date: "2026-11-24", invoice_no: 26110016, invoice_source: "JDE", invoice_date: "2026-11-24", invoice_gross_inr: 20797500,
    invoice_open_inr: 20797500, invoice_pay_status: "OPEN", shipment_no: 5033117, carrier: "Delhivery", carrier_integrated: false, awb_no: "DLV1209988731",
    shipment_status: "IN_TRANSIT", shipment_status_source: "JDE", promised_delivery_date: "2026-11-30", jde_status: "Invoiced - awaiting sales update",
    trace_status: "INVOICED_IN_TRANSIT", days_late: 9, flags: ["DELAYED", "NO_CARRIER_INTEGRATION"] }),
  tr({ trace_id: "712428-S5-1000", tender_id: "TND-2026-0002", buyer_name: "Tamil Nadu Medical Services Corporation (TNMSC)", order_no: 712428, order_type: "S5", line_no: 1,
    sku: "3135-0-380", sku_description: "Gamma3 Trochanteric Nail 11x180mm 125 deg", branch: "IN30", ordered_qty: 200, shipped_qty: 0, committed_qty: 200,
    extended_inr: 6300000, order_date: "2026-10-10", promised_date: "2026-12-09", jde_status: "Reservation open (bid)", trace_status: "RESERVATION_OPEN",
    flags: ["RESERVATION_ON_LOST_TENDER"] }),
];

export const VIEW: FulfilmentView = {
  positions: POSITIONS,
  trace: TRACE,
  shipments: SHIPMENTS,
  totals: { requested_qty: 560, fulfilled_qty: 300, pending_qty: 260, fulfilment_pct: 53.6, delayed_shipments: 2, uninvoiced_lines: 1, backordered_qty: 240, manual_overrides: 2 },
};

/** What POST /api/approvals answers for Planning's fulfilled-qty correction of AIIMS New Delhi line 2. */
export const CREATED_POSITION_REQUEST: ManualUpdate = {
  request_id: "MU-0005", entity_type: "POSITION", entity_key: "TND-2026-0001:2", tender_id: "TND-2026-0001",
  field: "fulfilled_qty", field_label: "Fulfilled quantity", current_value: "60", new_value: "75",
  reason: "15 components issued from the AIIMS consignment cabinet on 6 Dec.", evidence_ref: "CU-AIIMS-1206",
  status: "PENDING", requested_by: "anita.sharma@stryker.com", requested_role: "PLANNING", requested_at: "2026-12-09T09:50:00Z",
  reviewed_by: null, reviewed_role: null, reviewed_at: null, review_comment: null, age_hours: 0,
  sla: { state: "ON_TRACK", policy_key: "MANUAL_UPDATE", reminder_due_at: "2026-12-10T09:50:00Z", escalate_due_at: "2026-12-12T09:50:00Z", age_hours: 0, overdue_hours: 0 },
  can_approve: false, can_withdraw: true, why_not: "You requested this update — a different checker must approve it (segregation of duties)",
};

/** What POST /api/approvals answers for Tender Ops' delivered-status correction of the Army Hospital shipment. */
export const CREATED_SHIPMENT_REQUEST: ManualUpdate = {
  ...CREATED_POSITION_REQUEST, request_id: "MU-0006", entity_type: "SHIPMENT", entity_key: "5033103", tender_id: "TND-2026-0004",
  field: "shipment_status", field_label: "Shipment status", current_value: "IN_TRANSIT", new_value: "DELIVERED",
  reason: "Hospital stores confirmed receipt; Safexpress tracking not updated.", evidence_ref: null,
  requested_by: "kavya.iyer@stryker.com", requested_role: "TENDER_OPS",
};
