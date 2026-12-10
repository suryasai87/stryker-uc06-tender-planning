// GET /api/approvals fixtures — CONTRACT.md §6: MU-0002 pending "delivered" for the AIIMS Rishikesh Delhivery shipment
// (no carrier integration), MU-0004 Planning's fulfilled-qty correction for AIIMS New Delhi femoral #5, MU-0001 the
// approved Apollo dealer-consignment quantity. `can_approve` / `can_withdraw` / `why_not` depend on the viewer.
import type { ApprovalsView, ManualUpdate, SlaInfo } from "../../../lib/types";
import { REFERENCE } from "../../priority/__fixtures__/identity";

const sla = (s: Partial<SlaInfo>): SlaInfo => ({
  state: "ON_TRACK", policy_key: "MANUAL_UPDATE", reminder_due_at: null, escalate_due_at: null, age_hours: 0, overdue_hours: 0, ...s,
});

export const SOD_WHY_NOT = "You requested this update — a different checker must approve it (segregation of duties)";

const MU_0002: ManualUpdate = {
  request_id: "MU-0002", entity_type: "SHIPMENT", entity_key: "5033117", tender_id: "TND-2026-0025",
  field: "delivered_date", field_label: "Delivered date", current_value: null, new_value: "2026-12-02",
  reason: "Delhivery POD received by e-mail; the carrier has no integration with JDE, so the shipment still shows in transit.",
  evidence_ref: "POD DLV1209988731 e-mailed by Delhivery on 3 Dec",
  status: "PENDING", requested_by: "kavya.iyer@stryker.com", requested_role: "TENDER_OPS", requested_at: "2026-12-08T03:00:00Z",
  reviewed_by: null, reviewed_role: null, reviewed_at: null, review_comment: null, age_hours: 30,
  sla: sla({ state: "REMINDED", reminder_due_at: "2026-12-09T03:00:00Z", escalate_due_at: "2026-12-11T03:00:00Z", age_hours: 30, overdue_hours: 6 }),
  can_approve: false, can_withdraw: false, why_not: null,
};

const MU_0004: ManualUpdate = {
  request_id: "MU-0004", entity_type: "POSITION", entity_key: "TND-2026-0001:2", tender_id: "TND-2026-0001",
  field: "fulfilled_qty", field_label: "Fulfilled quantity", current_value: "60", new_value: "75",
  reason: "15 femoral #5 left components issued from the AIIMS consignment cabinet on 6 Dec, not yet billed in JDE.",
  evidence_ref: "Consignment usage report CU-AIIMS-1206",
  status: "PENDING", requested_by: "anita.sharma@stryker.com", requested_role: "PLANNING", requested_at: "2026-12-09T05:00:00Z",
  reviewed_by: null, reviewed_role: null, reviewed_at: null, review_comment: null, age_hours: 4,
  sla: sla({ state: "ON_TRACK", reminder_due_at: "2026-12-10T05:00:00Z", escalate_due_at: "2026-12-12T05:00:00Z", age_hours: 4 }),
  can_approve: false, can_withdraw: false, why_not: null,
};

const MU_0001: ManualUpdate = {
  request_id: "MU-0001", entity_type: "POSITION", entity_key: "TND-2026-0007:1", tender_id: "TND-2026-0007",
  field: "fulfilled_qty", field_label: "Fulfilled quantity", current_value: "30", new_value: "40",
  reason: "10 ProCuity beds supplied through the Chennai dealer consignment; JDE shows only the direct shipments.",
  evidence_ref: "Dealer delivery challan DC-7781",
  status: "APPROVED", requested_by: "anita.sharma@stryker.com", requested_role: "PLANNING", requested_at: "2026-12-02T06:00:00Z",
  reviewed_by: "rajesh.menon@stryker.com", reviewed_role: "BUSINESS_HEAD", reviewed_at: "2026-12-02T11:20:00Z",
  review_comment: "Challan matches the dealer statement.", age_hours: 5,
  sla: sla({ state: "DECIDED", age_hours: 5 }),
  can_approve: false, can_withdraw: false, why_not: "Already approved — decided requests cannot change.",
};

/** As the Business Head (checker): may approve both pending requests. */
export const VIEW_BUSINESS_HEAD: ApprovalsView = {
  items: [
    { ...MU_0004, can_approve: true },
    { ...MU_0002, can_approve: true },
    MU_0001,
  ],
  counts: { pending: 2, approved: 1, rejected: 0, withdrawn: 0, overdue: 1 },
  fields: REFERENCE.manual_fields,
};

/** As Planning (maker of MU-0004, checker of MU-0002). */
export const VIEW_PLANNING: ApprovalsView = {
  items: [
    { ...MU_0004, can_withdraw: true, why_not: SOD_WHY_NOT },
    { ...MU_0002, can_approve: true },
    MU_0001,
  ],
  counts: VIEW_BUSINESS_HEAD.counts,
  fields: REFERENCE.manual_fields,
};

export const MU_0002_APPROVED: ManualUpdate = {
  ...MU_0002, status: "APPROVED", reviewed_by: "rajesh.menon@stryker.com", reviewed_role: "BUSINESS_HEAD",
  reviewed_at: "2026-12-09T09:40:00Z", review_comment: "POD checked against the AWB.", sla: sla({ state: "DECIDED", age_hours: 30 }),
};

export const MU_0002_REJECTED: ManualUpdate = {
  ...MU_0002_APPROVED, status: "REJECTED", review_comment: "POD is for a different AWB — ask Delhivery for the right one.",
};

export const MU_0004_WITHDRAWN: ManualUpdate = {
  ...MU_0004, status: "WITHDRAWN", reviewed_by: "anita.sharma@stryker.com", reviewed_role: "PLANNING", reviewed_at: "2026-12-09T09:45:00Z",
  review_comment: null, sla: sla({ state: "DECIDED", age_hours: 4 }),
};
