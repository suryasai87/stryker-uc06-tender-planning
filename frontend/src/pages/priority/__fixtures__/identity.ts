// Identity + reference fixtures shared by the FE-B page tests (priority, approvals, notifications, fulfilment).
// Shapes follow lib/types.ts (Me, Reference); people and policies follow CONTRACT.md §3 / §4 / §6.
import type { Me, Reference } from "../../../lib/types";

const COMMON_SCREENS: Me["screens"] = ["how-it-works", "dashboard", "tenders", "data-model", "notifications"];

export const BUSINESS_HEAD: Me = {
  email: "rajesh.menon@stryker.com",
  display_name: "Rajesh Menon",
  authenticated: true,
  roles: ["BUSINESS_HEAD"],
  real_roles: ["BUSINESS_HEAD"],
  is_admin: false,
  view_as: null,
  admin_source: null,
  screens: [...COMMON_SCREENS, "priority", "inventory", "fulfilment", "approvals"],
  actions: ["priority.decide", "manual.approve", "note.add", "sla.sweep"],
  manual_fields: [],
  kiosk: false,
};

export const PLANNING: Me = {
  email: "anita.sharma@stryker.com",
  display_name: "Anita Sharma",
  authenticated: true,
  roles: ["PLANNING"],
  real_roles: ["PLANNING"],
  is_admin: false,
  view_as: null,
  admin_source: null,
  screens: [...COMMON_SCREENS, "priority", "inventory", "fulfilment", "approvals"],
  actions: ["priority.recompute", "manual.request", "manual.approve", "note.add", "sla.sweep"],
  manual_fields: ["fulfilled_qty", "planned_branch"],
  kiosk: false,
};

export const TENDER_OPS: Me = {
  email: "kavya.iyer@stryker.com",
  display_name: "Kavya Iyer",
  authenticated: true,
  roles: ["TENDER_OPS"],
  real_roles: ["TENDER_OPS"],
  is_admin: false,
  view_as: null,
  admin_source: null,
  screens: [...COMMON_SCREENS, "inventory", "fulfilment", "approvals"],
  actions: ["manual.request", "note.add"],
  manual_fields: ["shipment_status", "delivered_date", "invoice_no"],
  kiosk: false,
};

export const SALES: Me = {
  email: "vikram.rao@stryker.com",
  display_name: "Vikram Rao",
  authenticated: true,
  roles: ["SALES"],
  real_roles: ["SALES"],
  is_admin: false,
  view_as: null,
  admin_source: null,
  screens: [...COMMON_SCREENS, "fulfilment"],
  actions: ["note.add"],
  manual_fields: [],
  kiosk: false,
};

const AT = "2026-11-01T04:30:00Z";

export const REFERENCE: Reference = {
  company: "Stryker India Pvt. Ltd. — GLO",
  data_as_of: "2026-12-09",
  branches: [
    { code: "IN10", name: "Gurugram Central DC", state: "Haryana", region: "North" },
    { code: "IN20", name: "Bhiwandi DC", state: "Maharashtra", region: "West" },
    { code: "IN30", name: "Chennai", state: "Tamil Nadu", region: "South" },
    { code: "IN40", name: "Kolkata", state: "West Bengal", region: "East" },
    { code: "IN50", name: "Bengaluru", state: "Karnataka", region: "South" },
    { code: "IN60", name: "Hyderabad", state: "Telangana", region: "South" },
  ],
  franchises: [
    { code: "JR", name: "Joint Replacement" },
    { code: "TE", name: "Trauma & Extremities" },
    { code: "SP", name: "Spine" },
    { code: "EN", name: "Endoscopy" },
    { code: "MD", name: "Medical (Beds & Stretchers)" },
  ],
  govt_classes: [
    { code: "CENTRAL_AUTONOMOUS", label: "Central Govt - Autonomous", points: 30 },
    { code: "CENTRAL_GOVT", label: "Central Govt", points: 28 },
    { code: "DEFENCE", label: "Defence", points: 26 },
    { code: "ESIC", label: "ESIC", points: 22 },
    { code: "STATE_GOVT", label: "State Govt", points: 18 },
    { code: "PSU", label: "PSU", points: 14 },
    { code: "PRIVATE", label: "Private", points: 0 },
  ],
  stages: [
    { code: "IDENTIFIED", label: "Identified", group: "pipeline" },
    { code: "BID_SUBMITTED", label: "Bid submitted", group: "pipeline" },
    { code: "TECH_EVAL", label: "Technical evaluation", group: "pipeline" },
    { code: "FIN_EVAL", label: "Financial evaluation", group: "pipeline" },
    { code: "AWARDED", label: "Awarded", group: "active" },
    { code: "IN_FULFILMENT", label: "In fulfilment", group: "active" },
    { code: "COMPLETED", label: "Completed", group: "closed" },
    { code: "LOST", label: "Lost (L1)", group: "closed" },
    { code: "CANCELLED", label: "Cancelled", group: "closed" },
  ],
  priorities: [
    { code: "P1", label: "P1 Critical", description: "Score ≥ 70 or strategic government tender" },
    { code: "P2", label: "P2 High", description: "Score ≥ 50" },
    { code: "P3", label: "P3 Medium", description: "Score ≥ 30" },
    { code: "P4", label: "P4 Low", description: "Score < 30, or L1 lost / cancelled" },
  ],
  roles: [
    { code: "ADMIN", label: "Admin", description: "Manages roles, SLA policies and the demo" },
    { code: "PLANNING", label: "Planning", description: "Inventory planning, fulfilment corrections, checker" },
    { code: "TENDER_OPS", label: "Tender Operations", description: "Shipments, delivery and invoice corrections" },
    { code: "SALES", label: "Sales", description: "Read access to tenders and fulfilment" },
    { code: "BUSINESS_HEAD", label: "Business Head", description: "Confirms or overrides priorities, checker" },
  ],
  shipment_statuses: [
    { code: "10", status: "CREATED", label: "Created" },
    { code: "20", status: "PACKED", label: "Packed" },
    { code: "30", status: "IN_TRANSIT", label: "In transit" },
    { code: "40", status: "AT_CUSTOMER_GRN_PENDING", label: "At customer, GRN pending" },
    { code: "50", status: "DELIVERED", label: "Delivered (POD)" },
  ],
  manual_fields: [
    { field: "fulfilled_qty", entity_type: "POSITION", label: "Fulfilled quantity", roles: ["PLANNING"], input: "int",
      help: "Quantity actually supplied to the hospital when part of it moved outside JDE (e.g. dealer consignment)." },
    { field: "planned_branch", entity_type: "POSITION", label: "Planned branch", roles: ["PLANNING"], input: "select",
      options: [
        { value: "IN10", label: "IN10 Gurugram Central DC" }, { value: "IN20", label: "IN20 Bhiwandi DC" },
        { value: "IN30", label: "IN30 Chennai" }, { value: "IN40", label: "IN40 Kolkata" },
        { value: "IN50", label: "IN50 Bengaluru" }, { value: "IN60", label: "IN60 Hyderabad" },
      ],
      help: "Branch that will ship the line; used by the priority-aware allocation." },
    { field: "shipment_status", entity_type: "SHIPMENT", label: "Shipment status", roles: ["TENDER_OPS"], input: "select",
      options: [
        { value: "IN_TRANSIT", label: "In transit" }, { value: "AT_CUSTOMER_GRN_PENDING", label: "At customer, GRN pending" },
        { value: "DELIVERED", label: "Delivered (POD)" },
      ],
      help: "For carriers without an integration (e.g. Delhivery) — attach the POD or carrier e-mail as evidence." },
    { field: "delivered_date", entity_type: "SHIPMENT", label: "Delivered date", roles: ["TENDER_OPS"], input: "date",
      help: "Proof-of-delivery date from the carrier or the hospital GRN." },
    { field: "invoice_no", entity_type: "ORDER_LINE", label: "Invoice number", roles: ["TENDER_OPS"], input: "text",
      help: "Invoice raised outside the JDE run (manual invoice book) for a shipped line." },
  ],
  sla_policies: [
    { policy_key: "PRIORITY_P1", label: "P1 Critical decision", reminder_after_hours: 12, escalate_after_hours: 48, escalate_to_role: "BUSINESS_HEAD", updated_by: "seed", updated_at: AT },
    { policy_key: "PRIORITY_P2", label: "P2 High decision", reminder_after_hours: 24, escalate_after_hours: 72, escalate_to_role: "BUSINESS_HEAD", updated_by: "seed", updated_at: AT },
    { policy_key: "PRIORITY_P3", label: "P3 Medium decision", reminder_after_hours: 48, escalate_after_hours: 120, escalate_to_role: "BUSINESS_HEAD", updated_by: "seed", updated_at: AT },
    { policy_key: "PRIORITY_P4", label: "P4 Low decision", reminder_after_hours: 72, escalate_after_hours: 168, escalate_to_role: "BUSINESS_HEAD", updated_by: "seed", updated_at: AT },
    { policy_key: "MANUAL_UPDATE", label: "Manual update approval", reminder_after_hours: 24, escalate_after_hours: 72, escalate_to_role: "BUSINESS_HEAD", updated_by: "seed", updated_at: AT },
  ],
};

/** stubFetch routes for the app context (/api/me + /api/reference) as the given identity. */
export const identityRoutes = (me: Me) => ({ "/api/me": me, "/api/reference": REFERENCE });
