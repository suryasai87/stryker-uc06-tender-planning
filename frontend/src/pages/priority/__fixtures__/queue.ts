// GET /api/priority/queue fixture — CONTRACT.md §6: PGIMER escalated (strategic, P1), HITES legacy P3 vs engine P1,
// Fortis P3 contending for the same Mojave cages, AIIMS New Delhi confirmed, Apollo overridden, TNMSC auto-closed (L1 lost).
import type { PriorityFactor, PriorityQueue, PriorityQueueItem, PriorityReview, SlaInfo } from "../../../lib/types";
import { REFERENCE } from "./identity";

const f = (key: string, label: string, value: string, points: number, max_points: number, explanation: string): PriorityFactor =>
  ({ key, label, value, points, max_points, explanation });

const sla = (s: Partial<SlaInfo>): SlaInfo => ({
  state: "ON_TRACK", policy_key: "PRIORITY_P1", reminder_due_at: null, escalate_due_at: null, age_hours: 0, overdue_hours: 0, ...s,
});

const base = {
  engine_version: "priority-engine v1.3",
  final_priority: null, decided_by: null, decided_role: null, decided_at: null, decision_reason: null,
  reminder_count: 0, last_reminder_at: null, escalated_at: null, version: 1,
} as const;

export const PGIMER: PriorityQueueItem = {
  ...base,
  tender_id: "TND-2026-0003", cycle: 2, status: "PENDING_REVIEW", recommended_priority: "P1", score: 82,
  factors: [
    f("value", "Tender value", "₹1.75 Cr", 24, 35, "₹1–2.5 Cr band"),
    f("govt_class", "Government class", "Central Govt - Autonomous", 30, 30, "AIIMS / INI buyers carry the highest government weight"),
    f("strategic", "Strategic", "Yes — national spine reference centre", 15, 15, "Strategic accounts add a flat 15"),
    f("size", "Size", "2 lines · 540 units", 6, 10, "Line count and quantity"),
    f("urgency", "Urgency", "Required by 22 Dec 2026", 7, 10, "13 days to the required-by date"),
    f("contract", "Rate contract", "No", 0, 5, "One-time purchase"),
  ],
  rules: ["R1 strategic government tender -> P1 floor"],
  recommended_at: "2026-12-06T08:00:00Z", effective_priority: "P1", requested_at: "2026-12-06T08:00:00Z",
  reminder_count: 1, last_reminder_at: "2026-12-06T20:05:00Z", escalated_at: "2026-12-08T08:05:00Z",
  legacy_priority: null, legacy_label: null,
  sla: sla({ state: "ESCALATED", reminder_due_at: "2026-12-06T20:00:00Z", escalate_due_at: "2026-12-08T08:00:00Z", age_hours: 62, overdue_hours: 50 }),
  version: 3,
  buyer_name: "PGIMER Chandigarh", tender_title: "Spinal fusion implants - expandable interbody cages and pedicle screws",
  govt_class: "CENTRAL_AUTONOMOUS", is_strategic: true, stage: "AWARDED", franchise: "Spine", estimated_value_inr: 17484000, l1_status: "WON",
};

export const HITES: PriorityQueueItem = {
  ...base,
  tender_id: "TND-2026-0016", cycle: 1, status: "PENDING_REVIEW", recommended_priority: "P1", score: 88,
  factors: [
    f("value", "Tender value", "₹7.49 Cr", 35, 35, "≥ ₹5 Cr band"),
    f("govt_class", "Government class", "Central Govt", 28, 30, "Central ministry buyer (MoHFW via HITES)"),
    f("strategic", "Strategic", "Yes — CGHS central rate contract", 15, 15, "Strategic accounts add a flat 15"),
    f("size", "Size", "6 lines · 2,400 units", 5, 10, "Line count and quantity"),
    f("urgency", "Urgency", "Bid opens 15 Dec 2026", 0, 10, "Pre-award, no delivery date yet"),
    f("contract", "Rate contract", "3-year rate contract", 5, 5, "Rate contracts lock in volume"),
  ],
  rules: ["R1 strategic government tender -> P1 floor"],
  recommended_at: "2026-12-08T12:00:00Z", effective_priority: "P1", requested_at: "2026-12-08T12:00:00Z",
  legacy_priority: "P3", legacy_label: "P3 - Medium (finalized tender priority sheet)",
  sla: sla({ state: "REMINDER_DUE", reminder_due_at: "2026-12-09T00:00:00Z", escalate_due_at: "2026-12-10T12:00:00Z", age_hours: 20, overdue_hours: 8 }),
  buyer_name: "HLL Infra Tech Services (HITES) for MoHFW",
  tender_title: "Central rate contract - knee and hip implants for CGHS and central hospitals (3 years)",
  govt_class: "CENTRAL_GOVT", is_strategic: true, stage: "BID_SUBMITTED", franchise: "Joint Replacement", estimated_value_inr: 74880000, l1_status: "NOT_OPENED",
};

export const FORTIS: PriorityQueueItem = {
  ...base,
  tender_id: "TND-2026-0014", cycle: 1, status: "PENDING_REVIEW", recommended_priority: "P3", score: 34,
  factors: [
    f("value", "Tender value", "₹30.3 L", 8, 35, "₹25–50 L band"),
    f("govt_class", "Government class", "Private", 0, 30, "Private hospital"),
    f("strategic", "Strategic", "No", 0, 15, "Not on the strategic list"),
    f("size", "Size", "2 lines · 70 units", 3, 10, "Line count and quantity"),
    f("urgency", "Urgency", "Required by 15 Dec 2026", 9, 10, "6 days to the required-by date"),
    f("contract", "Rate contract", "No", 0, 5, "One-time purchase"),
  ],
  rules: [],
  recommended_at: "2026-12-08T23:00:00Z", effective_priority: "P3", requested_at: "2026-12-08T23:00:00Z",
  legacy_priority: "P3", legacy_label: "P3 - Medium",
  sla: sla({ policy_key: "PRIORITY_P3", state: "ON_TRACK", reminder_due_at: "2026-12-10T23:00:00Z", escalate_due_at: "2026-12-13T23:00:00Z", age_hours: 9 }),
  buyer_name: "Fortis Memorial Research Institute, Gurugram", tender_title: "Spine implants - expandable cages and screws",
  govt_class: "PRIVATE", is_strategic: false, stage: "AWARDED", franchise: "Spine", estimated_value_inr: 3026000, l1_status: "WON",
};

export const AIIMS_DELHI: PriorityQueueItem = {
  ...base,
  tender_id: "TND-2026-0001", cycle: 1, status: "CONFIRMED", recommended_priority: "P1", score: 96,
  factors: [
    f("value", "Tender value", "₹4.80 Cr", 30, 35, "₹2.5–5 Cr band"),
    f("govt_class", "Government class", "Central Govt - Autonomous", 30, 30, "AIIMS / INI buyers carry the highest government weight"),
    f("strategic", "Strategic", "Yes — Mako flagship site", 15, 15, "Strategic accounts add a flat 15"),
    f("size", "Size", "4 lines · 541 units", 8, 10, "Line count and quantity"),
    f("urgency", "Urgency", "In fulfilment", 8, 10, "Lines already short at IN10"),
    f("contract", "Rate contract", "2-year rate contract", 5, 5, "Rate contracts lock in volume"),
  ],
  rules: ["R1 strategic government tender -> P1 floor"],
  recommended_at: "2026-11-20T06:00:00Z", final_priority: "P1", effective_priority: "P1",
  decided_by: "rajesh.menon@stryker.com", decided_role: "BUSINESS_HEAD", decided_at: "2026-11-20T10:12:00Z",
  decision_reason: "Mako flagship — keep femoral #5 supply ahead of private orders.", requested_at: "2026-11-20T06:00:00Z",
  legacy_priority: "P1", legacy_label: "P1 - Critical",
  sla: sla({ state: "DECIDED", age_hours: 4 }),
  version: 2,
  buyer_name: "AIIMS New Delhi", tender_title: "Mako robotic system and total knee implants (2-year rate contract)",
  govt_class: "CENTRAL_AUTONOMOUS", is_strategic: true, stage: "IN_FULFILMENT", franchise: "Joint Replacement", estimated_value_inr: 48018000, l1_status: "WON",
};

export const APOLLO: PriorityQueueItem = {
  ...base,
  tender_id: "TND-2026-0007", cycle: 1, status: "OVERRIDDEN", recommended_priority: "P3", score: 44,
  factors: [
    f("value", "Tender value", "₹3.48 Cr", 30, 35, "₹2.5–5 Cr band"),
    f("govt_class", "Government class", "Private", 0, 30, "Private hospital"),
    f("strategic", "Strategic", "No", 0, 15, "Not on the strategic list"),
    f("size", "Size", "2 lines · 55 units", 4, 10, "Line count and quantity"),
    f("urgency", "Urgency", "Required by 31 Dec 2026", 5, 10, "22 days to the required-by date"),
    f("contract", "Rate contract", "No", 0, 5, "One-time purchase"),
  ],
  rules: [],
  recommended_at: "2026-11-24T06:00:00Z", final_priority: "P2", effective_priority: "P2",
  decided_by: "rajesh.menon@stryker.com", decided_role: "BUSINESS_HEAD", decided_at: "2026-11-25T05:40:00Z",
  decision_reason: "Critical-care tower opens 15 Jan; ProCuity reference site for the South region.", requested_at: "2026-11-24T06:00:00Z",
  legacy_priority: "P3", legacy_label: "P3 - Medium",
  sla: sla({ policy_key: "PRIORITY_P3", state: "DECIDED", age_hours: 24 }),
  version: 2,
  buyer_name: "Apollo Hospitals Enterprise, Chennai", tender_title: "ICU beds and stretchers for the new critical-care tower",
  govt_class: "PRIVATE", is_strategic: false, stage: "IN_FULFILMENT", franchise: "Medical (Beds & Stretchers)", estimated_value_inr: 34795000, l1_status: "WON",
};

export const TNMSC: PriorityQueueItem = {
  ...base,
  tender_id: "TND-2026-0002", cycle: 1, status: "AUTO_CLOSED", recommended_priority: "P4", score: 46,
  factors: [
    f("value", "Tender value", "₹2.56 Cr", 30, 35, "₹2.5–5 Cr band"),
    f("govt_class", "Government class", "State Govt", 18, 30, "State medical services corporation"),
    f("strategic", "Strategic", "No", 0, 15, "Not on the strategic list"),
    f("l1", "L1 outcome", "Lost to Meril (+8.3 %)", 0, 0, "Lost tenders need no supply priority"),
  ],
  rules: ["R2 L1 lost / cancelled -> P4, auto-closed"],
  recommended_at: "2026-11-28T06:00:00Z", final_priority: "P4", effective_priority: "P4", requested_at: "2026-11-28T06:00:00Z",
  legacy_priority: "P2", legacy_label: "P2 - High",
  sla: sla({ policy_key: null, state: "NOT_APPLICABLE" }),
  buyer_name: "Tamil Nadu Medical Services Corporation (TNMSC)", tender_title: "Intramedullary nails and locking plates for district hospitals",
  govt_class: "STATE_GOVT", is_strategic: false, stage: "LOST", franchise: "Trauma & Extremities", estimated_value_inr: 25640000, l1_status: "LOST",
};

export const QUEUE: PriorityQueue = {
  items: [FORTIS, HITES, PGIMER, AIIMS_DELHI, APOLLO, TNMSC],
  counts: { pending: 3, reminder_due: 1, escalated: 1, decided: 2, auto_closed: 1 },
  policies: REFERENCE.sla_policies,
};

/** What POST /api/priority/TND-2026-0003/confirm answers. */
export const PGIMER_CONFIRMED: PriorityReview = {
  ...PGIMER,
  status: "CONFIRMED", final_priority: "P1", effective_priority: "P1",
  decided_by: "rajesh.menon@stryker.com", decided_role: "BUSINESS_HEAD", decided_at: "2026-12-09T09:30:00Z",
  decision_reason: "Agreed — spine reference centre, cages go to PGIMER first.",
  sla: { ...PGIMER.sla, state: "DECIDED" }, version: 4,
};

/** What POST /api/priority/TND-2026-0003/override answers (P2 chosen). */
export const PGIMER_OVERRIDDEN: PriorityReview = {
  ...PGIMER_CONFIRMED, status: "OVERRIDDEN", final_priority: "P2", effective_priority: "P2",
  decision_reason: "Hospital deferred surgeries to February; keep cages for AIIMS first.",
};
