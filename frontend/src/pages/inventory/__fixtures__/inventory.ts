// GET /api/inventory fixture for the Inventory Planning tests — values from the shipped snapshot
// (gold_sku_branch_inventory, silver_inventory, gold_tender_sku_position) after priority-aware allocation.
import type { InventoryRow, InventoryView, LotRow, Position } from "../../../lib/types";

const FEMORAL = { sku: "6541-4-605", sku_description: "Triathlon CR Femoral Component #5 Left", franchise_code: "JR" };
const MOJAVE = { sku: "48771010", sku_description: "Mojave PL 3D Expandable Interbody 10mm", franchise_code: "SPINE" };
const TRIDENT = { sku: "502-11-52E", sku_description: "Trident II Acetabular Shell 52mm", franchise_code: "JR" };
const GAMMA = { sku: "3135-0-380", sku_description: "Gamma3 Trochanteric Nail 11x180mm 125 deg", franchise_code: "TRAUMA" };
const BR: Record<string, string> = { IN10: "Gurugram Central DC", IN20: "Bhiwandi DC", IN30: "Chennai", IN50: "Bengaluru" };

function row(p: typeof FEMORAL, branch: string, v: Partial<InventoryRow>): InventoryRow {
  return {
    ...p, branch, branch_name: BR[branch], on_hand: 0, hard_committed: 0, soft_committed: 0, available: 0, held_qty: 0, on_po: 0, lot_count: 1,
    tender_uncovered_demand: 0, pipeline_demand: 0, lost_tender_planned_qty: 0, net_position: 0, cover_status: "OK", allocated_to_tenders: 0,
    free_after_allocation: 0, ...v,
  };
}

export const ROWS: InventoryRow[] = [
  row(FEMORAL, "IN10", { on_hand: 70, hard_committed: 20, available: 50, lot_count: 2, tender_uncovered_demand: 160, pipeline_demand: 600, net_position: -110, cover_status: "SHORT", allocated_to_tenders: 50 }),
  row(FEMORAL, "IN20", { on_hand: 50, hard_committed: 5, available: 45, net_position: 45, cover_status: "EXCESS", free_after_allocation: 45 }),
  row(FEMORAL, "IN30", { on_hand: 12, available: 12, net_position: 12, cover_status: "EXCESS", free_after_allocation: 12 }),
  row(FEMORAL, "IN50", { on_hand: 18, soft_committed: 15, available: 3, net_position: 3, cover_status: "OK", free_after_allocation: 3 }),
  row(MOJAVE, "IN10", { on_hand: 24, hard_committed: 4, available: 20, on_po: 50, tender_uncovered_demand: 70, net_position: -50, cover_status: "SHORT", allocated_to_tenders: 20 }),
  row(MOJAVE, "IN20", { on_hand: 6, available: 6, net_position: 6, cover_status: "OK", free_after_allocation: 6 }),
  row(TRIDENT, "IN10", { on_hand: 26, available: 6, held_qty: 20, lot_count: 2, tender_uncovered_demand: 20, pipeline_demand: 300, net_position: -14, cover_status: "SHORT", allocated_to_tenders: 6 }),
  row(GAMMA, "IN30", { on_hand: 380, soft_committed: 200, available: 180, lost_tender_planned_qty: 400, net_position: 180, cover_status: "EXCESS", free_after_allocation: 180 }),
];

function lot(p: typeof FEMORAL, branch: string, location: string, lotNo: string, v: Partial<LotRow>): LotRow {
  return {
    sku: p.sku, branch, branch_name: BR[branch], location, lot: lotNo, lot_status: "APPROVED", on_hand: 0, hard_committed: 0, soft_committed: 0,
    on_po: 0, in_transit: 0, in_inspection: 0, available: 0, last_receipt_date: null, updated_date: "2026-12-09", ...v,
  };
}

export const LOTS: LotRow[] = [
  lot(FEMORAL, "IN10", "A-01-03", "L24A101", { on_hand: 40, hard_committed: 20, available: 20, last_receipt_date: "2026-12-05" }),
  lot(FEMORAL, "IN10", "A-01-04", "L24A117", { on_hand: 30, available: 30, last_receipt_date: "2026-12-05" }),
  lot(FEMORAL, "IN20", "B-02-11", "L24B033", { on_hand: 50, hard_committed: 5, available: 45, last_receipt_date: "2026-11-14" }),
  lot(FEMORAL, "IN30", "C-01-02", "L24C150", { on_hand: 12, available: 12, last_receipt_date: "2026-10-30" }),
  lot(FEMORAL, "IN50", "E-01-01", "L24C210", { on_hand: 18, soft_committed: 15, available: 3, last_receipt_date: "2026-11-10" }),
  lot(MOJAVE, "IN10", "A-06-01", "L25S011", { on_hand: 24, hard_committed: 4, available: 20, on_po: 50, last_receipt_date: "2026-12-04" }),
  lot(MOJAVE, "IN20", "B-06-01", "L25S015", { on_hand: 6, available: 6, last_receipt_date: "2026-11-22" }),
  lot(TRIDENT, "IN10", "Q-00-01", "L25H007", { lot_status: "HOLD", on_hand: 20, in_inspection: 20, available: 0, last_receipt_date: "2026-11-26" }),
  lot(TRIDENT, "IN10", "A-03-05", "L25H002", { on_hand: 6, available: 6, last_receipt_date: "2026-09-19" }),
  lot(GAMMA, "IN30", "C-04-02", "L25T044", { on_hand: 380, soft_committed: 200, available: 180, last_receipt_date: "2026-10-12" }),
];

function pos(p: typeof FEMORAL, v: Partial<Position> & Pick<Position, "tender_id" | "buyer_name" | "line_no">): Position {
  return {
    position_id: `${v.tender_id}:${v.line_no}`, ...p, stage: "AWARDED", effective_priority: null, requested_qty: 0, ordered_qty: 0, fulfilled_qty: 0,
    jde_fulfilled_qty: 0, fulfilled_source: "JDE", backordered_qty: 0, committed_qty: 0, pending_qty: 0, uncovered_qty: 0, unit_price_inr: 0,
    line_value_inr: 0, required_by_date: null, planned_branch: "IN10", plan_status: "Stock awaited", import_eta: null, available_at_branch: 0,
    available_network: 0, shortage_qty: 0, allocated_qty: 0, priority_short_qty: 0, allocation_rank: null, best_alt_branch: null, best_alt_available: null,
    transfer_suggestion: null, so_refs: null, invoice_refs: null, shipment_refs: null, shipment_status: null, position_status: "OPEN", manual_override: null,
    ...v,
  };
}

export const DEMAND: Position[] = [
  pos(FEMORAL, { tender_id: "TND-2026-0001", buyer_name: "AIIMS New Delhi", line_no: 2, stage: "IN_FULFILMENT", effective_priority: "P1", requested_qty: 180,
    ordered_qty: 180, fulfilled_qty: 60, jde_fulfilled_qty: 60, backordered_qty: 120, pending_qty: 120, uncovered_qty: 120, unit_price_inr: 41200, line_value_inr: 7416000,
    required_by_date: "2026-12-20", import_eta: "2026-12-28", available_at_branch: 50, available_network: 110, shortage_qty: 70, allocated_qty: 50,
    priority_short_qty: 70, allocation_rank: 1, best_alt_branch: "IN20", best_alt_available: 45, transfer_suggestion: { from_branch: "IN20", qty: 45 }, position_status: "PARTIAL" }),
  pos(FEMORAL, { tender_id: "TND-2026-0023", buyer_name: "Max Super Speciality Hospital, Saket", line_no: 1, stage: "IN_FULFILMENT", effective_priority: "P3",
    requested_qty: 60, ordered_qty: 60, fulfilled_qty: 20, jde_fulfilled_qty: 20, backordered_qty: 40, pending_qty: 40, uncovered_qty: 40, unit_price_inr: 41500,
    line_value_inr: 2490000, required_by_date: "2026-12-06", available_at_branch: 50, available_network: 110, allocated_qty: 0, priority_short_qty: 40,
    allocation_rank: 2, best_alt_branch: "IN20", best_alt_available: 45, position_status: "PARTIAL" }),
  pos(FEMORAL, { tender_id: "TND-2026-0016", buyer_name: "HLL Infra Tech Services (HITES) for MoHFW", line_no: 1, stage: "BID_SUBMITTED", effective_priority: "P1",
    requested_qty: 600, available_at_branch: 50, available_network: 110, position_status: "PIPELINE", plan_status: null, required_by_date: "2027-02-02" }),
  pos(MOJAVE, { tender_id: "TND-2026-0003", buyer_name: "PGIMER Chandigarh", line_no: 1, effective_priority: "P1", requested_qty: 60, ordered_qty: 60,
    backordered_qty: 60, pending_qty: 60, uncovered_qty: 60, unit_price_inr: 181000, line_value_inr: 10860000, required_by_date: "2027-01-15", import_eta: "2026-12-22",
    available_at_branch: 20, available_network: 26, shortage_qty: 40, allocated_qty: 20, priority_short_qty: 40, allocation_rank: 1, best_alt_branch: "IN20",
    best_alt_available: 6, transfer_suggestion: { from_branch: "IN20", qty: 6 } }),
  pos(MOJAVE, { tender_id: "TND-2026-0014", buyer_name: "Fortis Memorial Research Institute, Gurugram", line_no: 1, effective_priority: "P3", requested_qty: 10,
    ordered_qty: 10, backordered_qty: 10, pending_qty: 10, uncovered_qty: 10, unit_price_inr: 189000, line_value_inr: 1890000, required_by_date: "2026-12-11",
    import_eta: "2026-12-22", available_at_branch: 20, available_network: 26, shortage_qty: 0, allocated_qty: 0, priority_short_qty: 10, allocation_rank: 2 }),
  pos(TRIDENT, { tender_id: "TND-2026-0006", buyer_name: "Safdarjung Hospital (MoHFW), New Delhi", line_no: 2, stage: "IN_FULFILMENT", effective_priority: "P2",
    requested_qty: 100, ordered_qty: 100, fulfilled_qty: 80, jde_fulfilled_qty: 80, backordered_qty: 20, pending_qty: 20, uncovered_qty: 20, unit_price_inr: 43500,
    line_value_inr: 4350000, required_by_date: "2026-11-09", plan_status: "Quality hold", available_at_branch: 6, available_network: 6, shortage_qty: 14,
    allocated_qty: 6, priority_short_qty: 14, allocation_rank: 1, position_status: "PARTIAL" }),
];

export const INVENTORY: InventoryView = {
  rows: ROWS,
  lots: LOTS,
  demand: DEMAND,
  transfers: [
    { ...FEMORAL, from_branch: "IN20", to_branch: "IN10", qty: 45, for_tender_id: "TND-2026-0001", for_buyer: "AIIMS New Delhi", priority: "P1",
      reason: "70 still short at Gurugram after P1-first allocation; Bhiwandi has 45 free." },
    { ...MOJAVE, from_branch: "IN20", to_branch: "IN10", qty: 6, for_tender_id: "TND-2026-0003", for_buyer: "PGIMER Chandigarh", priority: "P1",
      reason: "PGIMER still needs 40 after taking Gurugram's 20; Bhiwandi has 6 free." },
  ],
  totals: { on_hand: 586, available: 322, uncovered_demand: 250, short_rows: 3, held_qty: 20, on_po: 50, free_after_allocation: 246 },
};
