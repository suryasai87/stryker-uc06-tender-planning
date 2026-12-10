"""Who is calling, and which roles apply to this request.

* **User**: on Databricks Apps the proxy authenticates the user and injects ``X-Forwarded-Email``. Locally
  ``TP_LOCAL_USER`` is used. On Apps a request without the header is anonymous (read-only, no roles).
* **Roles**: ``core.roles.roles_of(email)`` (grants in Lakebase ∪ bootstrap admins).
* **View as role** (demo): an ADMIN may send ``X-View-As-Role: <ROLE>``; the request then runs with exactly that one
  role (screens, actions and server checks), while the real email is recorded on every write. Ignored for
  non-admins and when ``TP_VIEW_AS=false``.
"""
from __future__ import annotations

import re
from dataclasses import dataclass

from fastapi import Request

from backend.core import roles as roles_mod
from backend.core.config import get_settings

EMAIL_RE = re.compile(r"^[^@\s\"'<>\\,;]+@[^@\s\"'<>\\,;]+\.[^@\s\"'<>\\,;]+$")
ANONYMOUS = "anonymous@unknown"
VIEW_AS_HEADER = "x-view-as-role"
ROLE_RANK = ("ADMIN", "BUSINESS_HEAD", "PLANNING", "TENDER_OPS", "SALES")


@dataclass(frozen=True)
class Actor:
    email: str
    real_roles: frozenset[str]
    roles: frozenset[str]          # effective (after view-as)
    view_as: str | None = None

    @property
    def anonymous(self) -> bool:
        return self.email == ANONYMOUS

    @property
    def is_admin(self) -> bool:
        """Real admin (the view-as switcher stays available while viewing as another role)."""
        return "ADMIN" in self.real_roles

    def has(self, *wanted: str) -> bool:
        return bool(self.roles.intersection(wanted))

    @property
    def role_label(self) -> str | None:
        """The role recorded next to the actor on history rows (view-as role, else the highest held role)."""
        if self.view_as:
            return self.view_as
        for r in ROLE_RANK:
            if r in self.roles:
                return r
        return None

    def role_for(self, *candidates: str) -> str | None:
        """The first of ``candidates`` the actor holds (the role an action is performed in)."""
        for r in candidates:
            if r in self.roles:
                return r
        return self.role_label


def normalise_email(value: str | None) -> str:
    return (value or "").strip().strip('"').strip("'").lower()


def is_email(value: str | None) -> bool:
    return bool(value) and bool(EMAIL_RE.match(value or ""))


def actor_from_headers(headers) -> Actor:
    get = headers.get if hasattr(headers, "get") else dict(headers).get
    lowered = None
    if not isinstance(headers, Request) and isinstance(headers, dict):
        lowered = {str(k).lower(): v for k, v in headers.items()}
        get = lowered.get
    email = normalise_email(get("x-forwarded-email"))
    if not email:
        preferred = normalise_email(get("x-forwarded-preferred-username"))
        email = preferred if is_email(preferred) else ""
    s = get_settings()
    if not email:
        email = s.local_user if (s.local_user and not s.on_databricks_apps) else ANONYMOUS
    real = frozenset(roles_mod.roles_of(email)) if email != ANONYMOUS else frozenset()
    wanted = (get(VIEW_AS_HEADER) or "").strip().upper()
    if wanted and s.view_as and "ADMIN" in real and wanted in roles_mod.ROLES:
        return Actor(email=email, real_roles=real, roles=frozenset({wanted}), view_as=wanted)
    return Actor(email=email, real_roles=real, roles=real, view_as=None)


def current_actor(request: Request) -> Actor:
    """FastAPI dependency: ``actor: Actor = Depends(current_actor)``."""
    return actor_from_headers(request.headers)
