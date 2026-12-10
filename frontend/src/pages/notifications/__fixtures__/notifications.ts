// GET /api/notifications fixture — neither SMTP_HOST nor TEAMS_WEBHOOK_URL is configured, so every outbox row is
// SIMULATED with an adapter note (CONTRACT.md §4). PGIMER escalated, HITES reminded, MU-0002 approval requested.
import type { NotificationsView, OutboxMessage, SweepResult } from "../../../lib/types";
import { REFERENCE } from "../../priority/__fixtures__/identity";

const EMAIL_NOTE = "SMTP_HOST is not configured — recorded in the outbox, not sent.";
const TEAMS_NOTE = "TEAMS_WEBHOOK_URL is not configured — recorded in the outbox, not posted.";

const msg = (m: Partial<OutboxMessage> & Pick<OutboxMessage, "message_id" | "kind" | "channel" | "subject" | "body" | "created_at">): OutboxMessage => ({
  recipients: "rajesh.menon@stryker.com", recipient_role: "BUSINESS_HEAD", tender_id: null, entity_type: null, entity_key: null,
  status: "SIMULATED", adapter_note: m.channel === "TEAMS" ? TEAMS_NOTE : EMAIL_NOTE, attempts: 1, sent_at: null, ...m,
});

export const MESSAGES: OutboxMessage[] = [
  msg({ message_id: 41, kind: "ESCALATION", channel: "TEAMS", created_at: "2026-12-08T08:05:00Z", tender_id: "TND-2026-0003", entity_type: "PRIORITY", entity_key: "TND-2026-0003:2",
    recipients: "role:BUSINESS_HEAD (no user assigned)",
    subject: "ESCALATED: P1 priority decision for PGIMER Chandigarh (TND-2026-0003) is 48 h old",
    body: "The priority engine recommends P1 (score 82/100) for PGIMER Chandigarh — spinal fusion implants, ₹1.75 Cr.\nRule R1: strategic government tender → P1 floor.\nNo Business Head decision for 48 h. Mojave cages are contended with Fortis (P3).\nOpen: /priority" }),
  msg({ message_id: 40, kind: "ESCALATION", channel: "EMAIL", created_at: "2026-12-08T08:05:00Z", tender_id: "TND-2026-0003", entity_type: "PRIORITY", entity_key: "TND-2026-0003:2",
    subject: "ESCALATED: P1 priority decision for PGIMER Chandigarh (TND-2026-0003) is 48 h old",
    body: "The priority engine recommends P1 for PGIMER Chandigarh. Please confirm or override in the Priority Review queue." }),
  msg({ message_id: 44, kind: "REMINDER", channel: "EMAIL", created_at: "2026-12-09T00:05:00Z", tender_id: "TND-2026-0016", entity_type: "PRIORITY", entity_key: "TND-2026-0016:1",
    subject: "Reminder: P1 priority decision pending for HITES central rate contract (TND-2026-0016)",
    body: "Engine P1 (score 88/100) vs legacy sheet P3. Reminder threshold of 12 h passed." }),
  msg({ message_id: 45, kind: "APPROVAL_REQUESTED", channel: "EMAIL", created_at: "2026-12-08T03:00:00Z", tender_id: "TND-2026-0025", entity_type: "SHIPMENT", entity_key: "5033117",
    recipients: "rajesh.menon@stryker.com, anita.sharma@stryker.com", recipient_role: null,
    subject: "Approval needed: MU-0002 delivered date for Delhivery shipment 5033117 (AIIMS Rishikesh)",
    body: "kavya.iyer@stryker.com requested Delivered date = 2026-12-02. Evidence: POD DLV1209988731." }),
  msg({ message_id: 39, kind: "DECISION_RECORDED", channel: "EMAIL", created_at: "2026-11-25T05:41:00Z", tender_id: "TND-2026-0007", entity_type: "PRIORITY", entity_key: "TND-2026-0007:1",
    recipients: "anita.sharma@stryker.com", recipient_role: "PLANNING", status: "SENT", adapter_note: null, sent_at: "2026-11-25T05:41:02Z",
    subject: "Priority overridden: Apollo Hospitals (TND-2026-0007) P3 → P2",
    body: "Reason: Critical-care tower opens 15 Jan; ProCuity reference site for the South region." }),
];

export const LAST_SWEEP: SweepResult = { at: "2026-12-09T09:00:00Z", reminders: 1, escalations: 0, dispatched: 1, evaluated: 9 };

export const VIEW: NotificationsView = {
  messages: MESSAGES,
  policies: REFERENCE.sla_policies,
  channels: {
    email: { configured: false, detail: "SMTP_HOST not set — e-mails are written to the outbox as SIMULATED." },
    teams: { configured: false, detail: "TEAMS_WEBHOOK_URL not set — escalations are written to the outbox as SIMULATED." },
  },
  last_sweep: LAST_SWEEP,
  counts: { total: 5, simulated: 4, sent: 1, failed: 0, pending: 0, reminders: 1, escalations: 2 },
};

export const SWEEP: SweepResult = { at: "2026-12-09T09:31:00Z", reminders: 1, escalations: 1, dispatched: 3, evaluated: 9 };
