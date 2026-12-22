"""
FastAPI dependencies for the Global Persona Switcher contract:
  - X-Persona-Type: buyer | seller | admin
  - X-Persona-Id:   user_id (buyer/seller) or admin_id (admin)
  - X-Shop-Id:      required when X-Persona-Type is seller

Validates active user / active shop staff / active admin against SQL Server.
"""

from __future__ import annotations

from dataclasses import dataclass

from fastapi import Header

from .db import APIError, get_conn


@dataclass(frozen=True)
class BuyerContext:
    user_id: int
    user_name: str
    email_address: str


@dataclass(frozen=True)
class SellerContext:
    user_id: int
    user_name: str
    shop_id: int
    shop_name: str
    shop_slug: str
    staff_role: str


@dataclass(frozen=True)
class AdminContext:
    admin_id: int
    employee_code: str
    full_name: str
    admin_role: str


def _parse_int_header(raw: str | None, header_name: str) -> int:
    if raw is None or not raw.strip():
        raise APIError(400, f"Missing required header '{header_name}'.")
    try:
        val = int(raw.strip())
    except ValueError as exc:
        raise APIError(400, f"Header '{header_name}' must be an integer.") from exc
    if val <= 0:
        raise APIError(400, f"Header '{header_name}' must be a positive integer.")
    return val


def require_buyer(
    x_persona_type: str | None = Header(default=None, alias="X-Persona-Type"),
    x_persona_id: str | None = Header(default=None, alias="X-Persona-Id"),
) -> BuyerContext:
    """Validate active Buyer persona from headers."""
    ptype = (x_persona_type or "").strip().lower()
    if ptype != "buyer":
        raise APIError(403, "Buyer persona required (set header X-Persona-Type: buyer).")
    user_id = _parse_int_header(x_persona_id, "X-Persona-Id")

    with get_conn() as conn:
        cur = conn.cursor()
        cur.execute(
            """
            SELECT user_id, user_name, email_address
            FROM [Identity].[User]
            WHERE user_id = ? AND account_status = 'Active'
            """,
            user_id,
        )
        row = cur.fetchone()
        if not row:
            raise APIError(403, f"Active buyer account not found for user_id={user_id}.")
        return BuyerContext(
            user_id=int(row[0]),
            user_name=str(row[1]),
            email_address=str(row[2]),
        )


def require_seller(
    x_persona_type: str | None = Header(default=None, alias="X-Persona-Type"),
    x_persona_id: str | None = Header(default=None, alias="X-Persona-Id"),
    x_shop_id: str | None = Header(default=None, alias="X-Shop-Id"),
) -> SellerContext:
    """
    Validate active Seller staff persona.
    Note: Still enforces SQL Server RLS inside every Seller endpoint via
    `as_seller_context(conn, seller.shop_id, seller.user_id)`.
    """
    ptype = (x_persona_type or "").strip().lower()
    if ptype != "seller":
        raise APIError(403, "Seller persona required (set header X-Persona-Type: seller).")
    user_id = _parse_int_header(x_persona_id, "X-Persona-Id")
    shop_id = _parse_int_header(x_shop_id, "X-Shop-Id")

    with get_conn() as conn:
        cur = conn.cursor()
        cur.execute(
            """
            SELECT u.user_id, u.user_name, s.shop_id, s.shop_name, s.shop_slug, sm.staff_role
            FROM Seller.ShopMember sm
            INNER JOIN [Identity].[User] u ON u.user_id = sm.user_id
            INNER JOIN Seller.Shop s ON s.shop_id = sm.shop_id
            WHERE sm.shop_id = ?
              AND sm.user_id = ?
              AND sm.is_active = 1
              AND u.account_status = 'Active'
            """,
            shop_id,
            user_id,
        )
        row = cur.fetchone()
        if not row:
            raise APIError(
                403,
                f"Active shop staff membership not found for user_id={user_id}, shop_id={shop_id}.",
                error_code=50030,
            )
        return SellerContext(
            user_id=int(row[0]),
            user_name=str(row[1]),
            shop_id=int(row[2]),
            shop_name=str(row[3]),
            shop_slug=str(row[4]),
            staff_role=str(row[5]),
        )


def require_admin(
    x_persona_type: str | None = Header(default=None, alias="X-Persona-Type"),
    x_persona_id: str | None = Header(default=None, alias="X-Persona-Id"),
) -> AdminContext:
    """Validate active AdminAccount persona from headers."""
    ptype = (x_persona_type or "").strip().lower()
    if ptype != "admin":
        raise APIError(403, "Admin persona required (set header X-Persona-Type: admin).")
    admin_id = _parse_int_header(x_persona_id, "X-Persona-Id")

    with get_conn() as conn:
        cur = conn.cursor()
        cur.execute(
            """
            SELECT admin_id, employee_code, full_name, admin_role
            FROM [Identity].AdminAccount
            WHERE admin_id = ? AND account_status = 'Active'
            """,
            admin_id,
        )
        row = cur.fetchone()
        if not row:
            raise APIError(403, f"Active admin account not found for admin_id={admin_id}.")
        return AdminContext(
            admin_id=int(row[0]),
            employee_code=str(row[1]),
            full_name=str(row[2]),
            admin_role=str(row[3]),
        )
