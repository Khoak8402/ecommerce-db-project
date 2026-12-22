"""
Zero-ORM MS SQL Server database layer (pyodbc).

Provides:
- `get_conn()` with Indexed-View-safe SET options
- `serialize()` and `fetch_dicts()` result helpers
- `run_trace()` returning the `{ data, trace }` contract envelope
- `parse_sql_err()` and `APIError` mapping SQL Server codes (229, 547, 2601,
  2627, 1205, 50001-50145) to clean HTTP status codes
- `as_seller_context(conn, shop_id, user_id)` for Row-Level Security
- `as_admin_role(conn, admin_role)` for loginless Admin role principals
"""

from __future__ import annotations

import re
import time
from contextlib import contextmanager
from datetime import date, datetime
from decimal import Decimal
from typing import Any, Callable, Iterator, TypeVar

import pyodbc

from .config import DB_CONN_STR

T = TypeVar("T")

ADMIN_PRINCIPAL_MAP: dict[str, str] = {
    "CatalogAdmin": "catalog_admin_user",
    "OperationsAdmin": "operations_admin_user",
    "FinanceAdmin": "finance_admin_user",
    "SupportAdmin": "support_admin_user",
    "SuperAdmin": "super_admin_user",
}

# Maps SQL Server error numbers to HTTP status codes
SQL_HTTP_STATUS: dict[int, int] = {
    # Engine constraints & permissions
    229: 403,   # Permission denied (Admin role / Seller grant enforcement)
    230: 403,   # Column permission denied
    515: 400,   # Cannot insert NULL
    547: 400,   # CHECK or FOREIGN KEY constraint violation
    2601: 409,  # Unique index violation
    2627: 409,  # Primary key / UNIQUE constraint violation
    1205: 409,  # Deadlock victim
    13535: 409, # Temporal table update contention
    # SP 1-10 (sql/03_stored_procedures.sql: 50001-50072)
    50001: 400,
    50002: 400,
    50003: 400,
    50004: 400,
    50005: 409, # Flash sale allocated_stock / limit_per_user exhausted
    50006: 409, # Insufficient stock
    50007: 400,
    50010: 400,
    50011: 409,
    50020: 400,
    50030: 403, # Unauthorized shop staff or SubOrder shop mismatch
    50031: 400, # Invalid fulfillment state transition
    50035: 400,
    50036: 400,
    50040: 403, # Only Owner or Finance may request payout
    50041: 409, # Optimistic ROWVERSION conflict
    50042: 400, # Invalid amount or insufficient balance
    50043: 400, # Payout bank details not configured
    50050: 409, # Voucher limit_per_user reached
    50051: 400,
    50060: 400,
    50061: 400,
    50062: 400,
    50070: 400,
    50071: 400,
    50072: 400,
    # SP 11-19 (sql/06_app_procedures.sql: 50080-50145)
    50080: 404, # User not found or inactive
    50081: 409, # User already owns a shop
    50082: 400, # Invalid KYC input
    50083: 409, # Shop name/slug taken
    50084: 409, # National ID already registered to another user
    50085: 403, # OperationsAdmin/SuperAdmin required for KYC review
    50086: 404, # KYC record not found / invalid decision
    50087: 409, # KYC not Pending
    50090: 403, # Only Owner/Manager may edit products or RLS denied
    50091: 400, # Invalid product status/title/category/JSON or Banned
    50092: 400, # Missing required inherited CategoryAttribute (BR-04)
    50093: 400, # Invalid variation axis/options (BR-03)
    50094: 409, # Duplicate SKU or combination_key
    50095: 400, # Invalid SKU values or stock_on_hand < stock_reserved
    50100: 403, # Only Owner/Manager/Packer may adjust stock
    50101: 404, # Variant not found for shop or denied by RLS
    50102: 400, # Stock delta invalid or drops below stock_reserved
    50103: 400, # Invalid TransactionType
    50110: 404, # OrderItem not found or does not belong to buyer
    50111: 400, # Reviews allowed only for Completed orders
    50112: 409, # Review already submitted for OrderItem
    50113: 400, # Invalid rating or media JSON
    50115: 403, # Only Owner/Manager/Support may reply to reviews
    50116: 404, # Review not found for shop
    50117: 400, # Empty seller reply
    50120: 403, # Only Owner/Manager/Support may respond to returns
    50121: 400, # Return not found for shop or not seller-actionable
    50122: 400, # Insufficient ShopWallet balance (or role) for settled refund
    50123: 400, # Invalid action or ApprovedRefundAmount
    50124: 400, # No Succeeded Payment found
    50130: 403, # SupportAdmin/SuperAdmin required to arbitrate return
    50131: 400, # Return not found or not EscalatedToAdmin
    50132: 400, # Invalid arbitration decision or ApprovedRefundAmount
    50133: 400, # Insufficient ShopWallet balance to claw back
    50134: 400, # No Succeeded Payment found
    50140: 403, # FinanceAdmin/SuperAdmin required to review payout
    50141: 400, # Payout not found or invalid transition
    50142: 400, # ExternalTransferRef required on Transferred
}


class APIError(Exception):
    """Structured error carrying HTTP status, SQL errorCode, and clean message."""

    def __init__(self, status_code: int, message: str, error_code: int | None = None):
        super().__init__(message)
        self.status_code = status_code
        self.message = message
        self.error_code = error_code


def get_conn() -> pyodbc.Connection:
    """Open a fresh SQL Server connection with required SET options."""
    conn = pyodbc.connect(DB_CONN_STR, autocommit=True)
    cur = conn.cursor()
    try:
        cur.execute(
            "SET ANSI_NULLS ON; SET QUOTED_IDENTIFIER ON; "
            "SET ANSI_PADDING ON; SET ANSI_WARNINGS ON; "
            "SET ARITHABORT ON; SET CONCAT_NULL_YIELDS_NULL ON; "
            "SET NUMERIC_ROUNDABORT OFF;"
        )
    finally:
        cur.close()
    return conn


def serialize(val: Any) -> Any:
    """Convert SQL Server / pyodbc native values to JSON-serializable values."""
    if isinstance(val, Decimal):
        return float(val)
    if isinstance(val, datetime):
        return val.isoformat(sep=" ", timespec="milliseconds")
    if isinstance(val, date):
        return val.isoformat()
    if isinstance(val, bytes):
        return "0x" + val.hex().upper()
    return val


def fetch_dicts(cur: pyodbc.Cursor) -> list[dict[str, Any]]:
    """Advance past non-rowset statements and return rows as JSON-safe dicts."""
    while cur.description is None:
        if not cur.nextset():
            return []
    cols = [col[0] for col in cur.description]
    return [
        {cols[i]: serialize(row[i]) for i in range(len(cols))}
        for row in cur.fetchall()
    ]


def fetch_one_dict(cur: pyodbc.Cursor) -> dict[str, Any] | None:
    """Fetch first row as a dict, or None."""
    rows = fetch_dicts(cur)
    return rows[0] if rows else None


def parse_sql_err(exc: Exception) -> tuple[int | None, str]:
    """Extract primary SQL Server error code and clean error message from pyodbc."""
    msg = str(exc)
    # Match first SQL Server message segment
    m = re.search(r"\[SQL Server\](.+?)(?:\s*\(\d+\)\s*\(|$)", msg)
    # pyodbc appends trailing "The statement has been terminated. (3621)" after
    # the real error code; prefer the primary non-3621 error code.
    codes = [int(x) for x in re.findall(r"\((\d+)\)", msg) if x.isdigit()]
    non_term = [c for c in codes if c != 3621]
    code = non_term[0] if non_term else (codes[0] if codes else None)
    clean = m.group(1).strip() if m else msg
    return code, clean


def raise_sql_error(exc: Exception, default_status: int = 400) -> None:
    """Translate a pyodbc.Error into APIError with mapped HTTP status."""
    code, clean = parse_sql_err(exc)
    status = SQL_HTTP_STATUS.get(code or -1, default_status)
    raise APIError(status_code=status, message=clean, error_code=code) from exc


def run_trace(action: str, sql: str, fn: Callable[[], T]) -> dict[str, Any]:
    """Execute a DB operation and wrap result in `{ data, trace }` envelope."""
    t0 = time.perf_counter()
    try:
        data = fn()
    except pyodbc.Error as exc:
        raise_sql_error(exc)
    ms = round((time.perf_counter() - t0) * 1000, 2)
    return {
        "data": data,
        "trace": {
            "action": action,
            "sql": sql,
            "durationMs": ms,
        },
    }


@contextmanager
def as_seller_context(
    conn: pyodbc.Connection,
    shop_id: int | None,
    user_id: int | None,
) -> Iterator[pyodbc.Cursor]:
    """
    Execute Seller Center queries under `seller_center_user` (`role_seller_app`)
    with SQL Server Row-Level Security SESSION_CONTEXT (`shop_id`, `user_id`).
    Always runs `REVERT` in `finally` to prevent leaked execution contexts.
    """
    cur = conn.cursor()
    impersonated = False
    try:
        cur.execute("EXECUTE AS USER = 'seller_center_user';")
        impersonated = True
        cur.execute("EXEC sys.sp_set_session_context @key = N'shop_id', @value = ?;", shop_id)
        cur.execute("EXEC sys.sp_set_session_context @key = N'user_id', @value = ?;", user_id)
        yield cur
    finally:
        try:
            if impersonated:
                cur.execute("REVERT;")
        finally:
            cur.close()


@contextmanager
def as_admin_role(
    conn: pyodbc.Connection,
    admin_role: str,
) -> Iterator[pyodbc.Cursor]:
    """
    Execute Admin Console queries under the loginless database principal mapped
    to `admin_role` (`catalog_admin_user`, `operations_admin_user`,
    `finance_admin_user`, `support_admin_user`, `super_admin_user`).
    Always runs `REVERT` in `finally` to prevent leaked execution contexts.
    """
    principal = ADMIN_PRINCIPAL_MAP.get(admin_role)
    if not principal:
        raise APIError(
            status_code=403,
            message=f"Unsupported admin role '{admin_role}'.",
            error_code=None,
        )
    cur = conn.cursor()
    impersonated = False
    try:
        cur.execute(f"EXECUTE AS USER = '{principal}';")
        impersonated = True
        yield cur
    finally:
        try:
            if impersonated:
                cur.execute("REVERT;")
        finally:
            cur.close()
