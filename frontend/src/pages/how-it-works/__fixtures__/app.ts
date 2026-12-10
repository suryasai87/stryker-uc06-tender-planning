// Test fixtures shared by the FE-C page tests (How It Works, Inventory, Admin): /api/me for a role and /api/reference.
// Screens and actions follow CONTRACT §3.
import type { Action, Me, Reference, Role, Screen } from "../../../lib/types";

const SCREENS: Record<Role, Screen[]> = {
  ADMIN: ["how-it-works", "dashboard", "tenders", "data-model", "priority", "inventory", "fulfilment", "approvals", "notifications", "admin"],
  PLANNING: ["how-it-works", "dashboard", "tenders", "data-model", "priority", "inventory", "fulfilment", "approvals", "notifications"],
  TENDER_OPS: ["how-it-works", "dashboard", "tenders", "data-model", "inventory", "fulfilment", "approvals", "notifications"],
  SALES: ["how-it-works", "dashboard", "tenders", "data-model", "fulfilment", "notifications"],
  BUSINESS_HEAD: ["how-it-works", "dashboard", "tenders", "data-model", "priority", "inventory", "fulfilment", "approvals", "notifications"],
};
const ACTIONS: Record<Role, Action[]> = {
  ADMIN: ["priority.recompute", "note.add", "sla.sweep", "admin.manage"],
  PLANNING: ["priority.recompute", "manual.request", "manual.approve", "note.add", "sla.sweep"],
  TENDER_OPS: ["manual.request", "note.add"],
  SALES: ["note.add"],
  BUSINESS_HEAD: ["priority.decide", "manual.approve", "note.add", "sla.sweep"],
};

export function meFor(roles: Role[], over: Partial<Me> = {}): Me {
  const screens = roles.length ? [...new Set(roles.flatMap((r) => SCREENS[r]))] : (["how-it-works", "dashboard", "tenders", "data-model"] as Screen[]);
  return {
    email: roles.includes("ADMIN") ? "priya.nair@stryker-demo.in" : "rahul.mehta@stryker-demo.in",
    display_name: null,
    authenticated: true,
    roles,
    real_roles: roles,
    is_admin: roles.includes("ADMIN"),
    view_as: null,
    admin_source: roles.includes("ADMIN") ? "deployer" : null,
    screens,
    actions: [...new Set(roles.flatMap((r) => ACTIONS[r]))],
    manual_fields: roles.includes("PLANNING") ? ["fulfilled_qty", "planned_branch"] : roles.includes("TENDER_OPS") ? ["shipment_status", "delivered_date", "invoice_no"] : [],
    kiosk: false,
    ...over,
  };
}

export const REFERENCE: Reference = {
  company: "Stryker India GLO",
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
    { code: "JR", name: "Joint Replacement" }, { code: "TRAUMA", name: "Trauma & Extremities" }, { code: "SPINE", name: "Spine" },
    { code: "INSTRUMENTS", name: "Instruments" }, { code: "MEDICAL", name: "Medical" }, { code: "NEURO", name: "Neurovascular" }, { code: "ENDO", name: "Endoscopy" },
  ],
  govt_classes: [
    { code: "CENTRAL_AUTONOMOUS", label: "Central autonomous (AIIMS / INI)", points: 30 },
    { code: "CENTRAL_GOVT", label: "Central government", points: 28 },
    { code: "DEFENCE", label: "Defence (AFMS)", points: 26 },
    { code: "ESIC", label: "ESIC", points: 22 },
    { code: "STATE_GOVT", label: "State government", points: 18 },
    { code: "PSU", label: "PSU", points: 14 },
    { code: "PRIVATE", label: "Private", points: 0 },
  ],
  stages: [
    { code: "IDENTIFIED", label: "Identified", group: "pipeline" }, { code: "BID_SUBMITTED", label: "Bid submitted", group: "pipeline" },
    { code: "TECH_EVAL", label: "Technical evaluation", group: "pipeline" }, { code: "FIN_EVAL", label: "Financial evaluation", group: "pipeline" },
    { code: "AWARDED", label: "Awarded", group: "active" }, { code: "IN_FULFILMENT", label: "In fulfilment", group: "active" },
    { code: "COMPLETED", label: "Completed", group: "closed" }, { code: "LOST", label: "Lost (L1)", group: "closed" }, { code: "CANCELLED", label: "Cancelled", group: "closed" },
  ],
  priorities: [
    { code: "P1", label: "P1 Critical", description: "Score 70 or more, or a strategic government tender" },
    { code: "P2", label: "P2 High", description: "Score 50-69" },
    { code: "P3", label: "P3 Medium", description: "Score 30-49" },
    { code: "P4", label: "P4 Low", description: "Score below 30, or L1 lost / cancelled" },
  ],
  roles: [
    { code: "ADMIN", label: "Admin", description: "Grants roles, edits SLA policies, refreshes serving copies" },
    { code: "PLANNING", label: "Planning", description: "Plans stock against tender demand, requests fulfilled qty / planned branch changes" },
    { code: "TENDER_OPS", label: "Tender Operations", description: "Runs bids and shipments, requests shipment / invoice corrections" },
    { code: "SALES", label: "Sales", description: "Follows tender status and fulfilment, adds notes" },
    { code: "BUSINESS_HEAD", label: "Business Head", description: "Confirms or overrides the recommended priority, approves manual updates" },
  ],
  shipment_statuses: [],
  manual_fields: [],
  sla_policies: [
    { policy_key: "PRIORITY_P1", label: "P1 decision", reminder_after_hours: 12, escalate_after_hours: 48, escalate_to_role: "BUSINESS_HEAD", updated_by: "seed", updated_at: "2026-12-01T00:00:00Z" },
    { policy_key: "PRIORITY_P2", label: "P2 decision", reminder_after_hours: 24, escalate_after_hours: 72, escalate_to_role: "BUSINESS_HEAD", updated_by: "seed", updated_at: "2026-12-01T00:00:00Z" },
    { policy_key: "PRIORITY_P3", label: "P3 decision", reminder_after_hours: 48, escalate_after_hours: 120, escalate_to_role: "BUSINESS_HEAD", updated_by: "seed", updated_at: "2026-12-01T00:00:00Z" },
    { policy_key: "PRIORITY_P4", label: "P4 decision", reminder_after_hours: 72, escalate_after_hours: 168, escalate_to_role: "BUSINESS_HEAD", updated_by: "seed", updated_at: "2026-12-01T00:00:00Z" },
    { policy_key: "MANUAL_UPDATE", label: "Manual update approval", reminder_after_hours: 24, escalate_after_hours: 72, escalate_to_role: "BUSINESS_HEAD", updated_by: "seed", updated_at: "2026-12-01T00:00:00Z" },
  ],
};
