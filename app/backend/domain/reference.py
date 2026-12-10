"""Static reference data (``GET /api/reference``) + the SLA policies of the current workflow state."""
from __future__ import annotations

from backend.core.config import get_settings
from backend.domain import engine
from backend.domain.views import manual_field_specs

BRANCHES = [
    {"code": "IN10", "name": "Gurugram Central DC", "state": "Haryana", "region": "North"},
    {"code": "IN20", "name": "Bhiwandi DC (Mumbai)", "state": "Maharashtra", "region": "West"},
    {"code": "IN30", "name": "Chennai Branch", "state": "Tamil Nadu", "region": "South"},
    {"code": "IN40", "name": "Kolkata Branch", "state": "West Bengal", "region": "East"},
    {"code": "IN50", "name": "Bengaluru Branch", "state": "Karnataka", "region": "South"},
    {"code": "IN60", "name": "Hyderabad Branch", "state": "Telangana", "region": "South"},
]
BRANCH_CODES = [b["code"] for b in BRANCHES]
FRANCHISES = [
    {"code": "JR", "name": "Joint Replacement"}, {"code": "TRAUMA", "name": "Trauma & Extremities"},
    {"code": "SPINE", "name": "Spine"}, {"code": "NEURO", "name": "Neurovascular"}, {"code": "ENDO", "name": "Endoscopy"},
    {"code": "MEDICAL", "name": "Medical (Beds & Stretchers)"}, {"code": "INSTRUMENTS", "name": "Instruments"},
]
STAGES = [
    ("IDENTIFIED", "Identified", "pipeline"), ("BID_SUBMITTED", "Bid submitted", "pipeline"),
    ("TECH_EVAL", "Technical evaluation", "pipeline"), ("FIN_EVAL", "Financial evaluation", "pipeline"),
    ("AWARDED", "Awarded", "active"), ("IN_FULFILMENT", "In fulfilment", "active"),
    ("COMPLETED", "Completed", "closed"), ("LOST", "Lost (L1)", "closed"), ("CANCELLED", "Cancelled", "closed"),
]
PRIORITIES = [
    {"code": "P1", "label": "P1 Critical", "description": "Strategic government or score >= 70: first call on stock"},
    {"code": "P2", "label": "P2 High", "description": "Score 50-69"},
    {"code": "P3", "label": "P3 Medium", "description": "Score 30-49"},
    {"code": "P4", "label": "P4 Low", "description": "Score < 30, or L1 lost / cancelled (auto-closed)"},
]
ROLES = [
    {"code": "PLANNING", "label": "Planning", "description": "Demand planners: inventory planning, recompute priorities, request fulfilled-qty / branch updates, check manual updates"},
    {"code": "TENDER_OPS", "label": "Tender Operations", "description": "Tender lifecycle, bids, shipments and invoices; request shipment / delivery / invoice updates"},
    {"code": "SALES", "label": "Sales", "description": "Key account managers: pipeline, tender status and notes"},
    {"code": "BUSINESS_HEAD", "label": "Business Head", "description": "Confirm or override recommended priorities; check manual updates"},
    {"code": "ADMIN", "label": "Admin", "description": "Roles, SLA policies, serving refresh, lakehouse build, demo reset; can view as any role"},
]
SHIPMENT_STATUSES = [("10", "CREATED", "Created"), ("20", "PACKED", "Packed"), ("30", "IN_TRANSIT", "In transit"),
                     ("40", "AT_CUSTOMER_GRN_PENDING", "At customer, GRN pending"), ("50", "DELIVERED", "Delivered (POD)")]


def payload(policies: list[dict]) -> dict:
    return {
        "company": "Stryker India GLO",
        "data_as_of": "2026-12-09",
        "branches": BRANCHES,
        "franchises": FRANCHISES,
        "govt_classes": [{"code": k, "label": engine.GOVT_LABEL[k], "points": v} for k, v in engine.GOVT_POINTS.items()],
        "stages": [{"code": c, "label": lbl, "group": g} for c, lbl, g in STAGES],
        "priorities": PRIORITIES,
        "roles": ROLES,
        "shipment_statuses": [{"code": c, "status": s, "label": lbl} for c, s, lbl in SHIPMENT_STATUSES],
        "manual_fields": manual_field_specs(BRANCHES),
        "sla_policies": policies,
        "app_name": get_settings().app_name,
    }
