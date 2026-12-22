"""Global Persona Switcher discovery endpoint (`GET /api/personas`)."""

from __future__ import annotations

from fastapi import APIRouter

from ..db import fetch_dicts, get_conn, run_trace

router = APIRouter(prefix="/api/personas", tags=["Personas"])


@router.get("")
def list_personas():
    """Return seeded Buyer accounts, Seller staff memberships, and Admin accounts."""
    sql = "SELECT [Identity].[User], Seller.ShopMember JOIN Seller.Shop, [Identity].AdminAccount, [Identity].Country"

    def _work():
        with get_conn() as conn:
            cur = conn.cursor()
            cur.execute("""
                SELECT u.user_id, u.user_name, u.email_address, u.phone_number,
                       u.gender, u.account_status,
                       upi.kyc_status
                FROM [Identity].[User] u
                LEFT JOIN [Identity].UserPersonalInfo upi ON upi.user_id = u.user_id
                WHERE u.account_status = 'Active'
                  AND u.user_name NOT LIKE 'rush_buyer_%'
                ORDER BY u.user_id
            """)
            buyers = fetch_dicts(cur)

            cur.execute("""
                SELECT sm.shop_id, s.shop_name, s.shop_slug, s.status AS shop_status,
                       sm.user_id, u.user_name, u.email_address, sm.staff_role, sm.is_active
                FROM Seller.ShopMember sm
                INNER JOIN Seller.Shop s ON s.shop_id = sm.shop_id
                INNER JOIN [Identity].[User] u ON u.user_id = sm.user_id
                WHERE sm.is_active = 1
                  AND u.account_status = 'Active'
                ORDER BY sm.shop_id, sm.user_id
            """)
            sellers = fetch_dicts(cur)

            cur.execute("""
                SELECT admin_id, employee_code, corporate_email, full_name,
                       admin_role, account_status
                FROM [Identity].AdminAccount
                WHERE account_status = 'Active'
                ORDER BY admin_id
            """)
            admins = fetch_dicts(cur)

            cur.execute("""
                SELECT country_id, iso_code, country_name, phone_code, currency_code
                FROM [Identity].Country
                ORDER BY country_id
            """)
            countries = fetch_dicts(cur)

            return {
                "buyers": buyers,
                "sellers": sellers,
                "admins": admins,
                "countries": countries,
            }

    return run_trace("List Seeded Personas", sql, _work)
