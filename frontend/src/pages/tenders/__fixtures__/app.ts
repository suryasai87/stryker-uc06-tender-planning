// Identity + reference fixtures for the Dashboard / Tenders / Tender detail tests (GET /api/me, GET /api/reference).
import type { Action, ManualField, Me, Reference, Role, Screen } from "../../../lib/types";

const EVERYONE: Screen[] = ["how-it-works", "dashboard", "tenders", "data-model"];

const SCREENS: Record<Role, Screen[]> = {
  ADMIN: [...EVERYONE, "priority", "inventory", "fulfilment", "approvals", "notifications", "admin"],
  BUSINESS_HEAD: [...EVERYONE, "priority", "inventory", "fulfilment", "approvals", "notifications"],
  PLANNING: [...EVERYONE, "priority", "inventory", "fulfilment", "approvals", "notifications"],
  TENDER_OPS: [...EVERYONE, "inventory", "fulfilment", "approvals", "notifications"],
  SALES: [...EVERYONE, "fulfilment", "notifications"],
};
const ACTIONS: Record<Role, Action[]> = {
  ADMIN: ["priority.recompute", "note.add", "sla.sweep", "admin.manage"],
  BUSINESS_HEAD: ["priority.decide", "manual.approve", "note.add", "sla.sweep"],
  PLANNING: ["priority.recompute", "manual.request", "manual.approve", "note.add", "sla.sweep"],
  TENDER_OPS: ["manual.request", "note.add"],
  SALES: ["note.add"],
};
const FIELDS: Record<Role, ManualField[]> = {
  ADMIN: [], BUSINESS_HEAD: [], PLANNING: ["fulfilled_qty", "planned_branch"], TENDER_OPS: ["shipment_status", "delivered_date", "invoice_no"], SALES: [],
};
const PEOPLE: Record<Role, [string, string]> = {
  ADMIN: ["priya.nair@stryker.com", "Priya Nair"],
  BUSINESS_HEAD: ["anil.mehta@stryker.com", "Anil Mehta"],
  PLANNING: ["suresh.iyer@stryker.com", "Suresh Iyer"],
  TENDER_OPS: ["kavita.rao@stryker.com", "Kavita Rao"],
  SALES: ["rohit.malhotra@stryker.com", "Rohit Malhotra"],
};

export function meAs(role: Role | null): Me {
  const [email, name] = role ? PEOPLE[role] : ["guest.viewer@stryker.com", "Guest Viewer"];
  return {
    email, display_name: name, authenticated: true, roles: role ? [role] : [], real_roles: role ? [role] : [], is_admin: role === "ADMIN",
    view_as: null, admin_source: role === "ADMIN" ? "deployer" : null, screens: role ? SCREENS[role] : EVERYONE,
    actions: role ? ACTIONS[role] : [], manual_fields: role ? FIELDS[role] : [], kiosk: false,
  };
}

export const ME_ADMIN = meAs("ADMIN");
export const ME_BH = meAs("BUSINESS_HEAD");
export const ME_PLANNING = meAs("PLANNING");
export const ME_TENDER_OPS = meAs("TENDER_OPS");
export const ME_VIEWER = meAs(null);

export const REFERENCE: Reference = {
  company: "Stryker India — Government & Large Orders (GLO)",
  data_as_of: "2026-12-09",
  branches: [
    { code: "IN10", name: "Gurugram Central DC", state: "Haryana", region: "North" },
    { code: "IN20", name: "Bhiwandi DC (Mumbai)", state: "Maharashtra", region: "West" },
    { code: "IN30", name: "Chennai Branch", state: "Tamil Nadu", region: "South" },
    { code: "IN40", name: "Kolkata Branch", state: "West Bengal", region: "East" },
    { code: "IN50", name: "Bengaluru Branch", state: "Karnataka", region: "South" },
    { code: "IN60", name: "Hyderabad Branch", state: "Telangana", region: "South" },
  ],
  franchises: [
    { code: "JR", name: "Joint Replacement" }, { code: "TRAUMA", name: "Trauma & Extremities" }, { code: "SPINE", name: "Spine" },
    { code: "ENDO", name: "Endoscopy" }, { code: "MEDICAL", name: "Medical" }, { code: "NEURO", name: "Neurovascular" },
    { code: "INSTRUMENTS", name: "Instruments" },
  ],
  govt_classes: [
    { code: "CENTRAL_AUTONOMOUS", label: "Central autonomous (AIIMS / INI)", points: 30 },
    { code: "CENTRAL_GOVT", label: "Central government", points: 28 },
    { code: "DEFENCE", label: "Defence (AFMS)", points: 28 },
    { code: "ESIC", label: "ESIC", points: 22 },
    { code: "STATE_GOVT", label: "State government", points: 20 },
    { code: "PSU", label: "PSU", points: 15 },
    { code: "PRIVATE", label: "Private", points: 5 },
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
    { code: "P1", label: "P1 Critical", description: "Score ≥ 70 or a strategic government tender" },
    { code: "P2", label: "P2 High", description: "Score 50–69" },
    { code: "P3", label: "P3 Medium", description: "Score 30–49" },
    { code: "P4", label: "P4 Low", description: "Score below 30, or L1 lost / cancelled" },
  ],
  roles: [
    { code: "ADMIN", label: "Admin", description: "Grants roles, edits SLA policies, runs the build" },
    { code: "PLANNING", label: "Planning", description: "Plans inventory; requests fulfilled-qty / branch updates" },
    { code: "TENDER_OPS", label: "Tender Operations", description: "Runs bids and orders; requests shipment / invoice updates" },
    { code: "SALES", label: "Sales", description: "Follows tenders and adds notes" },
    { code: "BUSINESS_HEAD", label: "Business Head", description: "Confirms or overrides tender priority; approves manual updates" },
  ],
  shipment_statuses: [
    { code: "C", status: "CREATED", label: "Created" }, { code: "P", status: "PACKED", label: "Packed" },
    { code: "T", status: "IN_TRANSIT", label: "In transit" }, { code: "G", status: "AT_CUSTOMER_GRN_PENDING", label: "At customer, GRN pending" },
    { code: "D", status: "DELIVERED", label: "Delivered (POD)" },
  ],
  manual_fields: [
    { field: "fulfilled_qty", entity_type: "POSITION", label: "Fulfilled quantity", roles: ["PLANNING"], input: "int", help: "Units supplied outside JDE (dealer consignment, loan set conversion)." },
    { field: "planned_branch", entity_type: "POSITION", label: "Planned branch", roles: ["PLANNING"], input: "select", help: "Branch that will supply this line.",
      options: [{ value: "IN10", label: "IN10 Gurugram Central DC" }, { value: "IN20", label: "IN20 Bhiwandi DC" }, { value: "IN30", label: "IN30 Chennai" }] },
    { field: "shipment_status", entity_type: "SHIPMENT", label: "Shipment status", roles: ["TENDER_OPS"], input: "select", help: "For carriers without an integration.",
      options: [{ value: "IN_TRANSIT", label: "In transit" }, { value: "AT_CUSTOMER_GRN_PENDING", label: "At customer, GRN pending" }, { value: "DELIVERED", label: "Delivered (POD)" }] },
    { field: "delivered_date", entity_type: "SHIPMENT", label: "Delivered date", roles: ["TENDER_OPS"], input: "date", help: "Date on the signed proof of delivery." },
    { field: "invoice_no", entity_type: "ORDER_LINE", label: "Invoice number", roles: ["TENDER_OPS"], input: "text", help: "Invoice raised outside F03B11." },
  ],
  sla_policies: [
    { policy_key: "PRIORITY_P1", label: "P1 decision", reminder_after_hours: 12, escalate_after_hours: 48, escalate_to_role: "BUSINESS_HEAD", updated_by: "seed", updated_at: "2026-12-01T00:00:00Z" },
    { policy_key: "PRIORITY_P2", label: "P2 decision", reminder_after_hours: 24, escalate_after_hours: 72, escalate_to_role: "BUSINESS_HEAD", updated_by: "seed", updated_at: "2026-12-01T00:00:00Z" },
    { policy_key: "PRIORITY_P3", label: "P3 decision", reminder_after_hours: 48, escalate_after_hours: 120, escalate_to_role: "BUSINESS_HEAD", updated_by: "seed", updated_at: "2026-12-01T00:00:00Z" },
    { policy_key: "PRIORITY_P4", label: "P4 decision", reminder_after_hours: 72, escalate_after_hours: 168, escalate_to_role: "BUSINESS_HEAD", updated_by: "seed", updated_at: "2026-12-01T00:00:00Z" },
    { policy_key: "MANUAL_UPDATE", label: "Manual update approval", reminder_after_hours: 24, escalate_after_hours: 72, escalate_to_role: "BUSINESS_HEAD", updated_by: "seed", updated_at: "2026-12-01T00:00:00Z" },
  ],
};

/** The two reads AppStateProvider makes, for spreading into stubFetch routes. */
export const appRoutes = (me: Me = ME_ADMIN) => ({ "/api/me": me, "/api/reference": REFERENCE });
