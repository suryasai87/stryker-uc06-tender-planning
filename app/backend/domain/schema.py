"""Lakebase app schema (``TP_PG_SCHEMA``, owned by the app service principal): workflow tables + srv_* serving copies.

Registered as additive migrations at import time; ``APP_TABLES`` documents every workflow table for the ER explorer
(a test checks it against the real DDL).
"""
from __future__ import annotations

from backend.core import catalog, migrations

PRIORITIES = "('P1', 'P2', 'P3', 'P4')"
ROLES = "('ADMIN', 'PLANNING', 'TENDER_OPS', 'SALES', 'BUSINESS_HEAD')"

WORKFLOW_DDL = f"""
CREATE TABLE IF NOT EXISTS {{app_schema}}.app_user_role (
    email         TEXT NOT NULL,
    role          TEXT NOT NULL,
    granted_by    TEXT NOT NULL,
    granted_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
    reason        TEXT NOT NULL,
    revoked_by    TEXT,
    revoked_at    TIMESTAMPTZ,
    revoke_reason TEXT,
    CONSTRAINT app_user_role_pk PRIMARY KEY (email, role),
    CONSTRAINT app_user_role_role_chk CHECK (role IN {ROLES}),
    CONSTRAINT app_user_role_email_chk CHECK (email = lower(email) AND position('@' IN email) > 1),
    CONSTRAINT app_user_role_revoke_chk CHECK ((revoked_at IS NULL) = (revoked_by IS NULL))
);
CREATE TABLE IF NOT EXISTS {{app_schema}}.role_audit (
    audit_id BIGSERIAL PRIMARY KEY,
    at       TIMESTAMPTZ NOT NULL DEFAULT now(),
    actor    TEXT NOT NULL,
    action   TEXT NOT NULL CONSTRAINT role_audit_action_chk CHECK (action IN ('GRANT', 'REVOKE')),
    email    TEXT NOT NULL,
    role     TEXT NOT NULL,
    reason   TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS {{app_schema}}.sla_policy (
    policy_key           TEXT PRIMARY KEY,
    label                TEXT NOT NULL,
    reminder_after_hours NUMERIC(7,1) NOT NULL CONSTRAINT sla_policy_rem_chk CHECK (reminder_after_hours > 0),
    escalate_after_hours NUMERIC(7,1) NOT NULL,
    escalate_to_role     TEXT NOT NULL CONSTRAINT sla_policy_role_chk CHECK (escalate_to_role IN {ROLES}),
    updated_by           TEXT NOT NULL,
    updated_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT sla_policy_order_chk CHECK (escalate_after_hours > reminder_after_hours)
);
CREATE TABLE IF NOT EXISTS {{app_schema}}.priority_review (
    tender_id            TEXT PRIMARY KEY,
    cycle                INT NOT NULL DEFAULT 1,
    status               TEXT NOT NULL CONSTRAINT priority_review_status_chk
                         CHECK (status IN ('PENDING_REVIEW', 'CONFIRMED', 'OVERRIDDEN', 'AUTO_CLOSED')),
    recommended_priority TEXT NOT NULL CONSTRAINT priority_review_rec_chk CHECK (recommended_priority IN {PRIORITIES}),
    score                NUMERIC(5,1) NOT NULL,
    factors              JSONB NOT NULL,
    rules                JSONB NOT NULL,
    engine_version       TEXT NOT NULL,
    recommended_at       TIMESTAMPTZ NOT NULL,
    final_priority       TEXT CONSTRAINT priority_review_final_chk CHECK (final_priority IN {PRIORITIES}),
    decided_by           TEXT,
    decided_role         TEXT,
    decided_at           TIMESTAMPTZ,
    decision_reason      TEXT,
    requested_at         TIMESTAMPTZ NOT NULL,
    reminder_count       INT NOT NULL DEFAULT 0,
    last_reminder_at     TIMESTAMPTZ,
    escalated_at         TIMESTAMPTZ,
    version              INT NOT NULL DEFAULT 1,
    updated_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT priority_review_decided_chk CHECK (status = 'PENDING_REVIEW' OR (final_priority IS NOT NULL AND decided_at IS NOT NULL)),
    CONSTRAINT priority_review_override_reason_chk CHECK (status <> 'OVERRIDDEN' OR length(btrim(coalesce(decision_reason, ''))) >= 10)
);
CREATE INDEX IF NOT EXISTS priority_review_pending_idx ON {{app_schema}}.priority_review (requested_at) WHERE status = 'PENDING_REVIEW';
CREATE TABLE IF NOT EXISTS {{app_schema}}.priority_recommendation (
    rec_id               BIGSERIAL PRIMARY KEY,
    tender_id            TEXT NOT NULL,
    cycle                INT NOT NULL,
    recommended_priority TEXT NOT NULL CONSTRAINT priority_recommendation_p_chk CHECK (recommended_priority IN {PRIORITIES}),
    score                NUMERIC(5,1) NOT NULL,
    factors              JSONB NOT NULL,
    rules                JSONB NOT NULL,
    engine_version       TEXT NOT NULL,
    computed_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    trigger              TEXT NOT NULL CONSTRAINT priority_recommendation_trigger_chk CHECK (trigger IN ('SEED', 'RECOMPUTE')),
    CONSTRAINT priority_recommendation_cycle_uq UNIQUE (tender_id, cycle)
);
CREATE SEQUENCE IF NOT EXISTS {{app_schema}}.manual_update_seq START 1;
CREATE TABLE IF NOT EXISTS {{app_schema}}.manual_update (
    request_id     TEXT PRIMARY KEY,
    entity_type    TEXT NOT NULL CONSTRAINT manual_update_entity_chk CHECK (entity_type IN ('POSITION', 'SHIPMENT', 'ORDER_LINE')),
    entity_key     TEXT NOT NULL,
    tender_id      TEXT NOT NULL,
    field          TEXT NOT NULL CONSTRAINT manual_update_field_chk
                   CHECK (field IN ('fulfilled_qty', 'planned_branch', 'shipment_status', 'delivered_date', 'invoice_no')),
    current_value  TEXT,
    new_value      TEXT NOT NULL,
    reason         TEXT NOT NULL CONSTRAINT manual_update_reason_chk CHECK (length(btrim(reason)) >= 10),
    evidence_ref   TEXT,
    status         TEXT NOT NULL CONSTRAINT manual_update_status_chk CHECK (status IN ('PENDING', 'APPROVED', 'REJECTED', 'WITHDRAWN')),
    requested_by   TEXT NOT NULL,
    requested_role TEXT NOT NULL,
    requested_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
    reviewed_by    TEXT,
    reviewed_role  TEXT,
    reviewed_at    TIMESTAMPTZ,
    review_comment TEXT,
    reminder_count INT NOT NULL DEFAULT 0,
    last_reminder_at TIMESTAMPTZ,
    escalated_at   TIMESTAMPTZ,
    version        INT NOT NULL DEFAULT 1,
    CONSTRAINT manual_update_sod_chk CHECK (status IN ('PENDING', 'WITHDRAWN') OR reviewed_by IS DISTINCT FROM requested_by),
    CONSTRAINT manual_update_reject_chk CHECK (status <> 'REJECTED' OR length(btrim(coalesce(review_comment, ''))) >= 5)
);
CREATE UNIQUE INDEX IF NOT EXISTS manual_update_one_pending_uq ON {{app_schema}}.manual_update (entity_type, entity_key, field) WHERE status = 'PENDING';
CREATE INDEX IF NOT EXISTS manual_update_tender_idx ON {{app_schema}}.manual_update (tender_id);
CREATE TABLE IF NOT EXISTS {{app_schema}}.change_history (
    history_id  BIGSERIAL PRIMARY KEY,
    at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    actor       TEXT NOT NULL,
    actor_role  TEXT,
    action      TEXT NOT NULL,
    entity_type TEXT NOT NULL,
    entity_key  TEXT NOT NULL,
    tender_id   TEXT,
    field       TEXT,
    old_value   TEXT,
    new_value   TEXT,
    reason      TEXT,
    source      TEXT NOT NULL CONSTRAINT change_history_source_chk CHECK (source IN ('APP', 'RULE', 'SEED', 'SYSTEM'))
);
CREATE INDEX IF NOT EXISTS change_history_tender_idx ON {{app_schema}}.change_history (tender_id, at DESC);
CREATE OR REPLACE FUNCTION {{app_schema}}.tp_append_only() RETURNS trigger LANGUAGE plpgsql AS $fn$
BEGIN
    RAISE EXCEPTION '% is append-only: % refused', TG_TABLE_NAME, TG_OP USING ERRCODE = '42501';
END
$fn$;
DROP TRIGGER IF EXISTS change_history_append_only ON {{app_schema}}.change_history;
CREATE TRIGGER change_history_append_only BEFORE UPDATE OR DELETE ON {{app_schema}}.change_history
    FOR EACH ROW EXECUTE FUNCTION {{app_schema}}.tp_append_only();
DROP TRIGGER IF EXISTS role_audit_append_only ON {{app_schema}}.role_audit;
CREATE TRIGGER role_audit_append_only BEFORE UPDATE OR DELETE ON {{app_schema}}.role_audit
    FOR EACH ROW EXECUTE FUNCTION {{app_schema}}.tp_append_only();
CREATE TABLE IF NOT EXISTS {{app_schema}}.notification_outbox (
    message_id     BIGSERIAL PRIMARY KEY,
    created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
    kind           TEXT NOT NULL CONSTRAINT notification_outbox_kind_chk CHECK (kind IN ('REVIEW_REQUESTED', 'REMINDER',
                   'ESCALATION', 'DECISION_RECORDED', 'APPROVAL_REQUESTED', 'APPROVAL_REMINDER', 'APPROVAL_ESCALATION',
                   'APPROVAL_DECIDED')),
    channel        TEXT NOT NULL CONSTRAINT notification_outbox_channel_chk CHECK (channel IN ('EMAIL', 'TEAMS')),
    recipients     TEXT NOT NULL,
    recipient_role TEXT,
    subject        TEXT NOT NULL,
    body           TEXT NOT NULL,
    tender_id      TEXT,
    entity_type    TEXT,
    entity_key     TEXT,
    dedupe_key     TEXT NOT NULL CONSTRAINT notification_outbox_dedupe_uq UNIQUE,
    status         TEXT NOT NULL DEFAULT 'PENDING' CONSTRAINT notification_outbox_status_chk
                   CHECK (status IN ('PENDING', 'SENT', 'SIMULATED', 'FAILED')),
    adapter_note   TEXT,
    attempts       INT NOT NULL DEFAULT 0,
    sent_at        TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS notification_outbox_pending_idx ON {{app_schema}}.notification_outbox (created_at) WHERE status = 'PENDING';
CREATE TABLE IF NOT EXISTS {{app_schema}}.tender_note (
    note_id     BIGSERIAL PRIMARY KEY,
    tender_id   TEXT NOT NULL,
    author      TEXT NOT NULL,
    author_role TEXT,
    body        TEXT NOT NULL CONSTRAINT tender_note_body_chk CHECK (length(btrim(body)) BETWEEN 1 AND 2000),
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS {{app_schema}}.serving_refresh (
    refresh_id   BIGSERIAL PRIMARY KEY,
    started_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
    finished_at  TIMESTAMPTZ,
    status       TEXT NOT NULL CONSTRAINT serving_refresh_status_chk CHECK (status IN ('RUNNING', 'SUCCEEDED', 'FAILED')),
    source       TEXT NOT NULL,
    rows         JSONB NOT NULL DEFAULT '{{}}'::jsonb,
    error        TEXT,
    triggered_by TEXT NOT NULL
);
"""

REQUIRED_OBJECTS = ["app_user_role_pk", "priority_review_decided_chk", "priority_review_override_reason_chk",
                    "manual_update_one_pending_uq", "manual_update_sod_chk", "change_history_append_only",
                    "role_audit_append_only", "notification_outbox_dedupe_uq", "priority_recommendation_cycle_uq"]

PG_TYPE = {"STRING": "TEXT", "INT": "BIGINT", "BIGINT": "BIGINT", "DOUBLE": "DOUBLE PRECISION", "BOOLEAN": "BOOLEAN",
           "DATE": "DATE"}


def serving_ddl() -> str:
    parts = []
    for name in catalog.serving_tables():
        spec = catalog.spec(name)
        cols = ",\n    ".join(f'"{c}" {PG_TYPE.get(t, "TEXT")}' for c, t in spec.columns.items())
        pk = ", ".join(f'"{c}"' for c in spec.pk)
        parts.append(f'CREATE TABLE IF NOT EXISTS {{app_schema}}."srv_{name}" (\n    {cols},\n    PRIMARY KEY ({pk})\n);')
    return "\n".join(parts)


migrations.register("tp_0001_workflow", WORKFLOW_DDL)
migrations.register("tp_0002_serving", serving_ddl())

# ------------------------------------------------------------------------------------------------- ER documentation
# (name, type, comment) per column; domain = ER business domain; pk = primary key.
APP_TABLES: dict[str, dict] = {
    "app_user_role": {"domain": "governance", "pk": ["email", "role"],
                      "comment": "In-app role grants (ADMIN, PLANNING, TENDER_OPS, SALES, BUSINESS_HEAD); revoked rows keep who/when/why.",
                      "columns": [("email", "TEXT", "Grantee email (lower case)"), ("role", "TEXT", "Granted role"),
                                  ("granted_by", "TEXT", "Admin who granted"), ("granted_at", "TIMESTAMPTZ", "When"),
                                  ("reason", "TEXT", "Why"), ("revoked_by", "TEXT", "Admin who revoked"),
                                  ("revoked_at", "TIMESTAMPTZ", "When revoked"), ("revoke_reason", "TEXT", "Why revoked")]},
    "role_audit": {"domain": "governance", "pk": ["audit_id"],
                   "comment": "Append-only audit of every role grant and revoke.",
                   "columns": [("audit_id", "BIGINT", "Audit id"), ("at", "TIMESTAMPTZ", "When"), ("actor", "TEXT", "Admin"),
                               ("action", "TEXT", "GRANT or REVOKE"), ("email", "TEXT", "Grantee"), ("role", "TEXT", "Role"),
                               ("reason", "TEXT", "Reason")]},
    "sla_policy": {"domain": "notifications", "pk": ["policy_key"],
                   "comment": "Reminder and escalation thresholds (hours) per priority and for manual-update approvals; admin-editable.",
                   "columns": [("policy_key", "TEXT", "PRIORITY_P1..P4 or MANUAL_UPDATE"), ("label", "TEXT", "Label"),
                               ("reminder_after_hours", "NUMERIC", "Reminder threshold"),
                               ("escalate_after_hours", "NUMERIC", "Escalation threshold"),
                               ("escalate_to_role", "TEXT", "Role escalations go to"), ("updated_by", "TEXT", "Last editor"),
                               ("updated_at", "TIMESTAMPTZ", "Last edit")]},
    "priority_review": {"domain": "priority", "pk": ["tender_id"],
                        "comment": "Current priority decision per tender: engine recommendation (score + factors), Business Head confirmation or override with reason, SLA reminder / escalation state.",
                        "columns": [("tender_id", "TEXT", "Tender"), ("cycle", "INT", "Review cycle (bumps when the recommendation changes)"),
                                    ("status", "TEXT", "PENDING_REVIEW, CONFIRMED, OVERRIDDEN, AUTO_CLOSED"),
                                    ("recommended_priority", "TEXT", "Engine recommendation"), ("score", "NUMERIC", "Score 0..100"),
                                    ("factors", "JSONB", "Explainable factors"), ("rules", "JSONB", "Rules applied"),
                                    ("engine_version", "TEXT", "Engine version"), ("recommended_at", "TIMESTAMPTZ", "When recommended"),
                                    ("final_priority", "TEXT", "Confirmed / overridden priority"), ("decided_by", "TEXT", "Business Head"),
                                    ("decided_role", "TEXT", "Role of the decider"), ("decided_at", "TIMESTAMPTZ", "When decided"),
                                    ("decision_reason", "TEXT", "Override reason (>= 10 chars) or comment"),
                                    ("requested_at", "TIMESTAMPTZ", "When the review was requested (SLA clock)"),
                                    ("reminder_count", "INT", "Reminders sent this cycle"), ("last_reminder_at", "TIMESTAMPTZ", "Last reminder"),
                                    ("escalated_at", "TIMESTAMPTZ", "When escalated"), ("version", "INT", "Optimistic lock"),
                                    ("updated_at", "TIMESTAMPTZ", "Last change")]},
    "priority_recommendation": {"domain": "priority", "pk": ["rec_id"],
                                "comment": "Every recommendation the engine produced (one per tender and cycle) — the recommendation history.",
                                "columns": [("rec_id", "BIGINT", "Id"), ("tender_id", "TEXT", "Tender"), ("cycle", "INT", "Cycle"),
                                            ("recommended_priority", "TEXT", "Priority"), ("score", "NUMERIC", "Score"),
                                            ("factors", "JSONB", "Factors"), ("rules", "JSONB", "Rules"),
                                            ("engine_version", "TEXT", "Engine"), ("computed_at", "TIMESTAMPTZ", "When"),
                                            ("trigger", "TEXT", "SEED or RECOMPUTE")]},
    "manual_update": {"domain": "fulfilment", "pk": ["request_id"],
                      "comment": "Controlled manual updates (maker-checker) for fields whose integration is unavailable; approved rows overlay the JDE value.",
                      "columns": [("request_id", "TEXT", "MU-nnnn"), ("entity_type", "TEXT", "POSITION, SHIPMENT, ORDER_LINE"),
                                  ("entity_key", "TEXT", "Position id, shipment number or trace id"), ("tender_id", "TEXT", "Tender"),
                                  ("field", "TEXT", "Field"), ("current_value", "TEXT", "System value at request time"),
                                  ("new_value", "TEXT", "Requested value"), ("reason", "TEXT", "Maker's reason"),
                                  ("evidence_ref", "TEXT", "Evidence reference"), ("status", "TEXT", "PENDING, APPROVED, REJECTED, WITHDRAWN"),
                                  ("requested_by", "TEXT", "Maker"), ("requested_role", "TEXT", "Maker role"),
                                  ("requested_at", "TIMESTAMPTZ", "When requested"), ("reviewed_by", "TEXT", "Checker (never the maker)"),
                                  ("reviewed_role", "TEXT", "Checker role"), ("reviewed_at", "TIMESTAMPTZ", "When reviewed"),
                                  ("review_comment", "TEXT", "Checker comment"), ("reminder_count", "INT", "Reminders"),
                                  ("last_reminder_at", "TIMESTAMPTZ", "Last reminder"), ("escalated_at", "TIMESTAMPTZ", "Escalated"),
                                  ("version", "INT", "Optimistic lock")]},
    "change_history": {"domain": "governance", "pk": ["history_id"],
                       "comment": "Append-only change history: who, when, old -> new, reason, for every decision, manual update, reminder, escalation and note.",
                       "columns": [("history_id", "BIGINT", "Id"), ("at", "TIMESTAMPTZ", "When"), ("actor", "TEXT", "Who"),
                                   ("actor_role", "TEXT", "Role acted in"), ("action", "TEXT", "What happened"),
                                   ("entity_type", "TEXT", "Entity type"), ("entity_key", "TEXT", "Entity key"),
                                   ("tender_id", "TEXT", "Tender"), ("field", "TEXT", "Field"), ("old_value", "TEXT", "Old"),
                                   ("new_value", "TEXT", "New"), ("reason", "TEXT", "Reason"), ("source", "TEXT", "APP, RULE, SEED, SYSTEM")]},
    "notification_outbox": {"domain": "notifications", "pk": ["message_id"],
                            "comment": "Notification outbox: review requests, reminders, escalations and decisions per channel (email / Teams); SIMULATED when the adapter is not configured.",
                            "columns": [("message_id", "BIGINT", "Id"), ("created_at", "TIMESTAMPTZ", "When"), ("kind", "TEXT", "Kind"),
                                        ("channel", "TEXT", "EMAIL or TEAMS"), ("recipients", "TEXT", "Resolved recipients"),
                                        ("recipient_role", "TEXT", "Target role"), ("subject", "TEXT", "Subject"), ("body", "TEXT", "Body"),
                                        ("tender_id", "TEXT", "Tender"), ("entity_type", "TEXT", "Entity"), ("entity_key", "TEXT", "Key"),
                                        ("dedupe_key", "TEXT", "Idempotency key (one reminder per cycle)"),
                                        ("status", "TEXT", "PENDING, SENT, SIMULATED, FAILED"), ("adapter_note", "TEXT", "Adapter result"),
                                        ("attempts", "INT", "Attempts"), ("sent_at", "TIMESTAMPTZ", "Dispatched at")]},
    "tender_note": {"domain": "tender", "pk": ["note_id"],
                    "comment": "Cross-functional notes on a tender (Sales, Tender Ops, Planning, Business Head).",
                    "columns": [("note_id", "BIGINT", "Id"), ("tender_id", "TEXT", "Tender"), ("author", "TEXT", "Author"),
                                ("author_role", "TEXT", "Role"), ("body", "TEXT", "Text"), ("created_at", "TIMESTAMPTZ", "When")]},
    "serving_refresh": {"domain": "governance", "pk": ["refresh_id"],
                        "comment": "Log of the srv_* serving-copy refreshes from the UC gold tables (warehouse -> Lakebase).",
                        "columns": [("refresh_id", "BIGINT", "Id"), ("started_at", "TIMESTAMPTZ", "Start"),
                                    ("finished_at", "TIMESTAMPTZ", "End"), ("status", "TEXT", "Status"), ("source", "TEXT", "Source tier"),
                                    ("rows", "JSONB", "Rows per table"), ("error", "TEXT", "Error"), ("triggered_by", "TEXT", "Who / what")]},
}
WORKFLOW_TABLES = list(APP_TABLES)
