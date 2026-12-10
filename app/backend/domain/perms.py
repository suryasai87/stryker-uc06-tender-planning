"""Role-based access: which screens a role sees, which actions it may perform, which manual-update fields it may
request (maker) and who may check them. The single source the API (``/api/me``) and every write check use."""
from __future__ import annotations

from backend.core.errors import Forbidden, StoreUnavailable
from backend.core.config import get_settings
from backend.core.identity import Actor

ALL_ROLES = ("ADMIN", "PLANNING", "TENDER_OPS", "SALES", "BUSINESS_HEAD")
EVERYONE = "*"          # any signed-in identity, including a role-less viewer

SCREENS: dict[str, tuple[str, ...]] = {
    "how-it-works": (EVERYONE,),
    "dashboard": (EVERYONE,),
    "tenders": (EVERYONE,),
    "priority": ("BUSINESS_HEAD", "PLANNING", "ADMIN"),
    "inventory": ("PLANNING", "TENDER_OPS", "BUSINESS_HEAD", "ADMIN"),
    "fulfilment": ("PLANNING", "TENDER_OPS", "SALES", "BUSINESS_HEAD", "ADMIN"),
    "approvals": ("PLANNING", "TENDER_OPS", "BUSINESS_HEAD", "ADMIN"),
    "notifications": ALL_ROLES,
    "data-model": (EVERYONE,),
    "admin": ("ADMIN",),
}

ACTIONS: dict[str, tuple[str, ...]] = {
    "priority.decide": ("BUSINESS_HEAD",),
    "priority.recompute": ("PLANNING", "ADMIN"),
    "manual.request": ("PLANNING", "TENDER_OPS"),
    "manual.approve": ("BUSINESS_HEAD", "PLANNING"),
    "note.add": ("PLANNING", "TENDER_OPS", "SALES", "BUSINESS_HEAD", "ADMIN"),
    "sla.sweep": ("ADMIN", "BUSINESS_HEAD", "PLANNING"),
    "admin.manage": ("ADMIN",),
}

SHIPMENT_STATUS_OPTIONS = [
    {"value": "IN_TRANSIT", "label": "30 In transit"},
    {"value": "AT_CUSTOMER_GRN_PENDING", "label": "40 At customer, GRN pending"},
    {"value": "DELIVERED", "label": "50 Delivered (POD received)"},
]

# Controlled manual updates for fields whose integration is unavailable.
MANUAL_FIELDS: list[dict] = [
    {"field": "fulfilled_qty", "entity_type": "POSITION", "label": "Fulfilled quantity", "roles": ["PLANNING"],
     "input": "int", "help": "Quantity actually supplied when JDE has not booked it (e.g. delivered from authorised "
                             "dealer consignment stock). Whole number between 0 and the requested quantity."},
    {"field": "planned_branch", "entity_type": "POSITION", "label": "Planned source branch", "roles": ["PLANNING"],
     "input": "select", "help": "Re-plan the line to another branch/plant (e.g. after an inter-branch stock transfer)."},
    {"field": "shipment_status", "entity_type": "SHIPMENT", "label": "Shipment status", "roles": ["TENDER_OPS"],
     "input": "select", "options": SHIPMENT_STATUS_OPTIONS,
     "help": "For carriers without a proof-of-delivery integration into JDE (Delhivery, DTDC)."},
    {"field": "delivered_date", "entity_type": "SHIPMENT", "label": "Delivered date (POD / GRN)", "roles": ["TENDER_OPS"],
     "input": "date", "help": "Proof-of-delivery or hospital GRN date (YYYY-MM-DD), not in the future."},
    {"field": "invoice_no", "entity_type": "ORDER_LINE", "label": "Invoice number", "roles": ["TENDER_OPS"],
     "input": "text", "help": "Tax invoice raised outside JDE for a ship-confirmed line (8 digits)."},
]
CHECKER_ROLES = ("BUSINESS_HEAD", "PLANNING")


def _allowed(actor: Actor, who: tuple[str, ...]) -> bool:
    if actor.anonymous:
        return False
    if EVERYONE in who:
        return True
    return actor.has(*who)


def screens(actor: Actor) -> list[str]:
    return [k for k, who in SCREENS.items() if _allowed(actor, who)]


def actions(actor: Actor) -> list[str]:
    return [k for k, who in ACTIONS.items() if _allowed(actor, who)]


def can(actor: Actor, action: str) -> bool:
    return _allowed(actor, ACTIONS[action])


def manual_fields(actor: Actor) -> list[str]:
    if actor.anonymous:
        return []
    return [f["field"] for f in MANUAL_FIELDS if actor.has(*f["roles"])]


def field_spec(field: str) -> dict | None:
    return next((f for f in MANUAL_FIELDS if f["field"] == field), None)


def require(actor: Actor, action: str) -> None:
    """Raise Forbidden (403) unless the effective identity may perform the action."""
    if not can(actor, action):
        who = " or ".join(ACTIONS[action])
        raise Forbidden(f"'{action}' requires the {who} role (you have: {', '.join(sorted(actor.roles)) or 'no role'})",
                        code="forbidden", extra={"required_roles": list(ACTIONS[action])})


def require_writable() -> None:
    """Kiosk mode (TP_ALLOW_MUTATIONS=false) answers 503 on every write."""
    if get_settings().kiosk:
        raise StoreUnavailable("this deployment is read-only (kiosk mode)", code="kiosk")
