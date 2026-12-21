"""
Minimal Mock Demo API for EcommerceMarketplace (MS SQL Server).

Zero ORM — every endpoint directly executes our T-SQL stored procedures
and parameterized queries via pyodbc, returning `{ data, trace }` so the
team and instructor can inspect the exact SQL and execution latency.
"""

from __future__ import annotations

import os
import re
import threading
import time
from datetime import date, datetime
from decimal import Decimal
from pathlib import Path
from typing import Any

import pyodbc
from fastapi import FastAPI, HTTPException, Query
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

CONN_STR = os.getenv(
    "DB_CONN_STR",
    "DRIVER={ODBC Driver 18 for SQL Server};"
    "SERVER=localhost;"
    "DATABASE=EcommerceMarketplace;"
    "Trusted_Connection=yes;"
    "TrustServerCertificate=yes;",
)

app = FastAPI(title="EcommerceMarketplace Mock Demo", version="0.1.0")
INDEX_HTML = Path(__file__).parent / "index.html"
MOCK_UI_DIR = Path(__file__).parent.parent / "mock-ui"
if MOCK_UI_DIR.is_dir():
    app.mount("/mock", StaticFiles(directory=MOCK_UI_DIR, html=True), name="mock-ui")


def get_conn() -> pyodbc.Connection:
    conn = pyodbc.connect(CONN_STR, autocommit=True)
    cur = conn.cursor()
    cur.execute("SET ANSI_NULLS ON; SET QUOTED_IDENTIFIER ON;")
    cur.close()
    return conn


def serialize(val: Any) -> Any:
    if isinstance(val, Decimal):
        return float(val)
    if isinstance(val, (datetime, date)):
        return val.isoformat(sep=" ", timespec="milliseconds") if isinstance(val, datetime) else val.isoformat()
    if isinstance(val, bytes):
        return "0x" + val.hex().upper()
    return val


def fetch_dicts(cur: pyodbc.Cursor) -> list[dict[str, Any]]:
    while cur.description is None:
        if not cur.nextset():
            return []
    cols = [col[0] for col in cur.description]
    return [{cols[i]: serialize(row[i]) for i in range(len(cols))} for row in cur.fetchall()]


def parse_sql_err(exc: Exception) -> tuple[int | None, str]:
    msg = str(exc)
    m = re.search(r"\[SQL Server\](.+?)(?:\s*\(\d+\)\s*\(|$)", msg)
    # pyodbc appends trailing "The statement has been terminated. (3621)" after
    # the real error code (e.g. 2627, 2601, 547, 50005); prefer the non-3621 code.
    paren_m = [int(x) for x in re.findall(r"\((\d+)\)", msg) if x.isdigit()]
    non_term = [x for x in paren_m if x != 3621]
    code = non_term[0] if non_term else (paren_m[0] if paren_m else None)
    clean = m.group(1).strip() if m else msg
    return code, clean


def run_trace(action: str, sql: str, fn):
    t0 = time.perf_counter()
    data = fn()
    ms = round((time.perf_counter() - t0) * 1000, 2)
    return {"data": data, "trace": {"action": action, "sql": sql, "durationMs": ms}}


def get_minh_buyer_id(cur: pyodbc.Cursor) -> int:
    cur.execute("SELECT user_id FROM [Identity].[User] WHERE user_name = 'minh_buyer'")
    row = cur.fetchone()
    if not row:
        raise HTTPException(status_code=500, detail="Demo user minh_buyer not found. Run sql/04_seed_and_benchmark.sql.")
    return int(row[0])


# ---------------------------------------------------------------------------
# Request models
# ---------------------------------------------------------------------------

class CartAddReq(BaseModel):
    variant_id: int
    quantity: int = 1


class CheckoutReq(BaseModel):
    payment_method_type: str = "EWallet"  # EWallet | COD
    shipping_method_id: int
    platform_user_voucher_id: int | None = None


class PayoutReq(BaseModel):
    persona: str = "tech_owner"  # tech_owner | tech_packer | urban_owner
    amount: float = 50000.0


# ---------------------------------------------------------------------------
# Static UI
# ---------------------------------------------------------------------------

@app.get("/")
def serve_index():
    return FileResponse(INDEX_HTML)


# ---------------------------------------------------------------------------
# Tab 1: Meta & Catalog Search
# ---------------------------------------------------------------------------

@app.get("/api/meta")
def api_meta():
    sql = "SELECT Categories (HIERARCHYID), ShippingMethods, Vouchers, Flagship SKUs"

    def _work():
        with get_conn() as conn:
            cur = conn.cursor()
            buyer_id = get_minh_buyer_id(cur)

            cur.execute("""
                SELECT category_id, category_name, category_path.ToString() AS path,
                       category_path.GetLevel() AS level
                FROM Catalog.Category
                WHERE is_active = 1
                ORDER BY category_path
            """)
            categories = fetch_dicts(cur)

            cur.execute("""
                SELECT shipping_method_id, carrier_name, service_tier,
                       base_fee, fee_per_kg, max_weight_grams, supports_cod
                FROM Ordering.ShippingMethod
                WHERE is_active = 1
                ORDER BY shipping_method_id
            """)
            shipping = fetch_dicts(cur)

            cur.execute("""
                SELECT uv.user_voucher_id, v.voucher_code, v.discount_mode,
                       v.discount_value, v.min_spend, uv.usage_status
                FROM Promotion.UserVoucher uv
                INNER JOIN Promotion.Voucher v ON v.voucher_id = uv.voucher_id
                WHERE uv.user_id = ? AND uv.usage_status = 'Available'
                ORDER BY uv.user_voucher_id
            """, buyer_id)
            vouchers = fetch_dicts(cur)

            cur.execute("""
                SELECT TOP (9) pv.variant_id, p.product_id, p.product_title,
                       s.shop_name, pv.sku_code, pv.option_summary,
                       pv.sale_price, pv.stock_on_hand, pv.stock_reserved
                FROM Catalog.ProductVariant pv
                INNER JOIN Catalog.Product p ON p.product_id = pv.product_id
                INNER JOIN Seller.Shop s ON s.shop_id = p.shop_id
                WHERE pv.sku_code NOT LIKE 'BENCH-%'
                ORDER BY p.product_id, pv.variant_id
            """)
            flagship = fetch_dicts(cur)

            cur.execute("""
                SELECT DISTINCT sa.region_province
                FROM Seller.ShopAddress sa
                WHERE sa.is_default_pickup = 1
                ORDER BY sa.region_province
            """)
            provinces = [r[0] for r in cur.fetchall()]

            return {
                "categories": categories,
                "shippingMethods": shipping,
                "vouchers": vouchers,
                "flagshipVariants": flagship,
                "provinces": provinces,
            }

    return run_trace("Load Demo Metadata", sql, _work)


@app.get("/api/products")
def api_products(
    categoryId: int | None = None,
    keyword: str | None = None,
    sortBy: str = Query("TopSales", pattern="^(TopSales|PriceAsc|PriceDesc|Rating)$"),
    shipFromProvince: str | None = None,
    pageSize: int = Query(15, ge=1, le=50),
):
    sql = (
        f"EXEC Catalog.usp_SearchProducts @CategoryId={categoryId}, "
        f"@Keyword={keyword!r}, @ShipFromProvince={shipFromProvince!r}, "
        f"@SortBy='{sortBy}', @PageNumber=1, @PageSize={pageSize}"
    )

    def _work():
        with get_conn() as conn:
            cur = conn.cursor()
            cur.execute(
                """
                EXEC Catalog.usp_SearchProducts
                    @CategoryId = ?,
                    @Keyword = ?,
                    @ShipFromProvince = ?,
                    @SortBy = ?,
                    @PageNumber = 1,
                    @PageSize = ?
                """,
                categoryId,
                keyword or None,
                shipFromProvince or None,
                sortBy,
                pageSize,
            )
            rows = fetch_dicts(cur)
            # Attach default active variant_id so UI can add to cart in 1 click
            if rows:
                pids = [r["product_id"] for r in rows]
                ph = ",".join("?" for _ in pids)
                cur.execute(
                    f"""
                    SELECT product_id, MIN(variant_id) AS default_variant_id
                    FROM Catalog.ProductVariant
                    WHERE is_active = 1 AND product_id IN ({ph})
                    GROUP BY product_id
                    """,
                    *pids,
                )
                vmap = {r[0]: r[1] for r in cur.fetchall()}
                for r in rows:
                    r["default_variant_id"] = vmap.get(r["product_id"])
            return rows

    return run_trace("Catalog.usp_SearchProducts", sql, _work)


# ---------------------------------------------------------------------------
# Tab 2: Cart & Multi-Shop Checkout
# ---------------------------------------------------------------------------

@app.get("/api/cart")
def api_cart():
    sql = "SELECT Ordering.CartItem JOIN Catalog.ProductVariant JOIN Catalog.Product JOIN Seller.Shop"

    def _work():
        with get_conn() as conn:
            cur = conn.cursor()
            buyer_id = get_minh_buyer_id(cur)
            cur.execute("""
                SELECT ci.variant_id, p.product_title, pv.sku_code, pv.option_summary,
                       s.shop_id, s.shop_name, pv.sale_price, ci.quantity,
                       CAST(pv.sale_price * ci.quantity AS DECIMAL(18,2)) AS line_subtotal,
                       (pv.stock_on_hand - pv.stock_reserved) AS available_stock
                FROM Ordering.CartItem ci
                INNER JOIN Catalog.ProductVariant pv ON pv.variant_id = ci.variant_id
                INNER JOIN Catalog.Product p ON p.product_id = pv.product_id
                INNER JOIN Seller.Shop s ON s.shop_id = p.shop_id
                WHERE ci.buyer_id = ? AND ci.is_selected = 1
                ORDER BY s.shop_id, ci.variant_id
            """, buyer_id)
            return fetch_dicts(cur)

    return run_trace("Load Buyer Cart", sql, _work)


@app.post("/api/cart/add")
def api_cart_add(req: CartAddReq):
    if req.quantity <= 0:
        raise HTTPException(status_code=400, detail="Quantity must be > 0.")
    sql = f"MERGE Ordering.CartItem (variant_id={req.variant_id}, qty+={req.quantity})"

    def _work():
        with get_conn() as conn:
            cur = conn.cursor()
            buyer_id = get_minh_buyer_id(cur)
            cur.execute("""
                UPDATE Ordering.CartItem
                SET quantity = quantity + ?, updated_timestamp = SYSDATETIME()
                WHERE buyer_id = ? AND variant_id = ?;
                IF @@ROWCOUNT = 0
                    INSERT INTO Ordering.CartItem (buyer_id, variant_id, quantity)
                    VALUES (?, ?, ?);
            """, req.quantity, buyer_id, req.variant_id, buyer_id, req.variant_id, req.quantity)
            return {"ok": True}

    return run_trace("Add Item to Cart", sql, _work)


@app.post("/api/cart/reset")
def api_cart_reset():
    sql = "DELETE Ordering.CartItem; INSERT NOVA-BLK-256 (1) + CUP-SET-4 (2) + ensure SAVE50K claimed"

    def _work():
        with get_conn() as conn:
            cur = conn.cursor()
            buyer_id = get_minh_buyer_id(cur)
            cur.execute("DELETE FROM Ordering.CartItem WHERE buyer_id = ?", buyer_id)
            cur.execute("""
                INSERT INTO Ordering.CartItem (buyer_id, variant_id, quantity)
                SELECT ?, variant_id, CASE sku_code WHEN 'NOVA-BLK-256' THEN 1 ELSE 2 END
                FROM Catalog.ProductVariant
                WHERE sku_code IN ('NOVA-BLK-256', 'CUP-SET-4')
            """, buyer_id)
            cur.execute("""
                SELECT COUNT(*)
                FROM Promotion.UserVoucher uv
                INNER JOIN Promotion.Voucher v ON v.voucher_id = uv.voucher_id
                WHERE uv.user_id = ? AND v.voucher_code = 'SAVE50K' AND uv.usage_status = 'Available'
            """, buyer_id)
            if int(cur.fetchone()[0]) == 0:
                try:
                    cur.execute(
                        "DECLARE @Uv BIGINT; EXEC Promotion.usp_ClaimVoucher @UserId = ?, @VoucherCode = 'SAVE50K', @UserVoucherId = @Uv OUTPUT;",
                        buyer_id,
                    )
                except pyodbc.Error as exc:
                    code, _ = parse_sql_err(exc)
                    if code != 50050:
                        raise
            return {"ok": True}

    return run_trace("Reset Demo Cart", sql, _work)


@app.post("/api/checkout")
def api_checkout(req: CheckoutReq):
    sql = (
        f"EXEC Ordering.usp_Checkout @BuyerId=minh_buyer, "
        f"@PaymentMethodType='{req.payment_method_type}', "
        f"@DefaultShippingMethodId={req.shipping_method_id}, "
        f"@PlatformUserVoucherId={req.platform_user_voucher_id}"
    )

    def _work():
        with get_conn() as conn:
            cur = conn.cursor()
            buyer_id = get_minh_buyer_id(cur)
            cur.execute(
                "SELECT address_id FROM [Identity].UserAddress WHERE user_id = ? AND is_default = 1",
                buyer_id,
            )
            addr_row = cur.fetchone()
            if not addr_row:
                raise HTTPException(status_code=400, detail="Default shipping address missing.")
            addr_id = int(addr_row[0])

            pay_method_id = None
            if req.payment_method_type == "EWallet":
                cur.execute(
                    "SELECT user_payment_method_id FROM [Identity].UserPaymentMethod "
                    "WHERE user_id = ? AND method_type = 'EWallet' AND is_deleted = 0",
                    buyer_id,
                )
                pm_row = cur.fetchone()
                pay_method_id = int(pm_row[0]) if pm_row else None

            try:
                cur.execute(
                    """
                    DECLARE @FoId BIGINT;
                    EXEC Ordering.usp_Checkout
                        @BuyerId = ?,
                        @ShippingAddressId = ?,
                        @PaymentMethodType = ?,
                        @UserPaymentMethodId = ?,
                        @PlatformUserVoucherId = ?,
                        @DefaultShippingMethodId = ?,
                        @FullOrderId = @FoId OUTPUT;
                    """,
                    buyer_id,
                    addr_id,
                    req.payment_method_type,
                    pay_method_id,
                    req.platform_user_voucher_id,
                    req.shipping_method_id,
                )
                suborders = fetch_dicts(cur)
            except pyodbc.Error as exc:
                code, clean = parse_sql_err(exc)
                raise HTTPException(status_code=400, detail={"errorCode": code, "message": clean})

            fo_id = suborders[0]["full_order_id"] if suborders else None
            payments, inv_txns = [], []
            if fo_id is not None:
                cur.execute("""
                    SELECT payment_id, full_order_id, suborder_id, payment_method_type,
                           provider_name, payment_amount, payment_status
                    FROM Ordering.Payment
                    WHERE full_order_id = ?
                    ORDER BY payment_id
                """, fo_id)
                payments = fetch_dicts(cur)

                so_ids = [s["suborder_id"] for s in suborders]
                ph = ",".join("?" for _ in so_ids)
                cur.execute(
                    f"""
                    SELECT transaction_id, variant_id, reference_suborder_id,
                           quantity_delta, transaction_type, actor_type
                    FROM Catalog.InventoryTransaction
                    WHERE reference_suborder_id IN ({ph})
                    ORDER BY transaction_id
                    """,
                    *so_ids,
                )
                inv_txns = fetch_dicts(cur)

            return {
                "fullOrderId": fo_id,
                "subOrders": suborders,
                "payments": payments,
                "inventoryTransactions": inv_txns,
            }

    return run_trace("Ordering.usp_Checkout", sql, _work)


@app.post("/api/payments/{payment_id}/confirm")
def api_confirm_payment(payment_id: int):
    sql = f"EXEC Ordering.usp_ConfirmPayment @PaymentId={payment_id}"

    def _work():
        with get_conn() as conn:
            cur = conn.cursor()
            try:
                cur.execute(
                    "EXEC Ordering.usp_ConfirmPayment @PaymentId = ?, @ExternalTransactionRef = ?",
                    payment_id,
                    f"DEMO_CONF_{payment_id}",
                )
            except pyodbc.Error as exc:
                code, clean = parse_sql_err(exc)
                raise HTTPException(status_code=400, detail={"errorCode": code, "message": clean})

            cur.execute("""
                SELECT p.payment_id, p.payment_status, fo.full_order_id, fo.payment_status AS full_order_status
                FROM Ordering.Payment p
                INNER JOIN Ordering.FullOrder fo ON fo.full_order_id = p.full_order_id
                WHERE p.payment_id = ?
            """, payment_id)
            return fetch_dicts(cur)

    return run_trace("Ordering.usp_ConfirmPayment", sql, _work)


# ---------------------------------------------------------------------------
# Tab 3: Flash Sale Rush (15 Concurrent Buyers, No Redis) & Seller RLS
# ---------------------------------------------------------------------------

@app.post("/api/flash-rush")
def api_flash_rush():
    """
    Fires 15 simultaneous Ordering.usp_Checkout calls (synchronized via
    threading.Barrier) against FlashSaleItem #1 (PULSE-ANC-WHT, allocated_stock=5).
    Proves zero overselling and zero deadlocks natively in SQL Server.
    """
    sql = "15 threads x Barrier -> EXEC Ordering.usp_Checkout (PULSE-ANC-WHT, allocated_stock=5)"

    def _work():
        buyer_ids: list[tuple[int, int]] = []
        with get_conn() as conn:
            cur = conn.cursor()

            cur.execute("SELECT country_id FROM [Identity].Country WHERE iso_code = 'VN'")
            vn_id = int(cur.fetchone()[0])
            cur.execute(
                "SELECT shipping_method_id FROM Ordering.ShippingMethod "
                "WHERE carrier_name = N'SPX' AND service_tier = 'Standard'"
            )
            sm_std = int(cur.fetchone()[0])

            cur.execute("""
                SELECT fsi.flash_item_id, fsi.variant_id, fsi.allocated_stock
                FROM Promotion.FlashSaleItem fsi
                INNER JOIN Catalog.ProductVariant pv ON pv.variant_id = fsi.variant_id
                WHERE pv.sku_code = 'PULSE-ANC-WHT'
            """)
            fs_row = cur.fetchone()
            if not fs_row:
                raise HTTPException(status_code=500, detail="Flash sale item PULSE-ANC-WHT not found.")
            flash_item_id, variant_id, allocated_stock = int(fs_row[0]), int(fs_row[1]), int(fs_row[2])

            # Ensure 15 rush buyer accounts + default addresses exist idempotently
            for i in range(1, 16):
                uname = f"rush_buyer_{i:02d}"
                cur.execute("SELECT user_id FROM [Identity].[User] WHERE user_name = ?", uname)
                u = cur.fetchone()
                if not u:
                    cur.execute("""
                        INSERT INTO [Identity].[User] (user_name, email_address, phone_number, password_hash)
                        VALUES (?, ?, ?, 'pbkdf2$demo$rush');
                    """, uname, f"{uname}@rush.local", f"09880000{i:02d}")
                    cur.execute("SELECT user_id FROM [Identity].[User] WHERE user_name = ?", uname)
                    u = cur.fetchone()
                uid = int(u[0])

                cur.execute("SELECT address_id FROM [Identity].UserAddress WHERE user_id = ? AND is_default = 1", uid)
                a = cur.fetchone()
                if not a:
                    cur.execute("""
                        INSERT INTO [Identity].UserAddress
                            (user_id, country_id, recipient_full_name, phone_number,
                             region_province, district_ward, detail_address, is_default)
                        VALUES (?, ?, ?, ?, N'Ho Chi Minh', N'District 1', N'1 Flash St', 1);
                    """, uid, vn_id, f"Rush Buyer {i:02d}", f"09880000{i:02d}")
                    cur.execute("SELECT address_id FROM [Identity].UserAddress WHERE user_id = ? AND is_default = 1", uid)
                    a = cur.fetchone()
                buyer_ids.append((uid, int(a[0])))

            # Clean up any prior rush_buyer_% orders in reverse FK order
            cur.execute("""
                SELECT fo.full_order_id
                FROM Ordering.FullOrder fo
                INNER JOIN [Identity].[User] u ON u.user_id = fo.buyer_id
                WHERE u.user_name LIKE 'rush_buyer_%'
            """)
            old_fo_ids = [int(r[0]) for r in cur.fetchall()]
            if old_fo_ids:
                ph = ",".join("?" for _ in old_fo_ids)
                cur.execute(
                    f"DELETE it FROM Catalog.InventoryTransaction it "
                    f"INNER JOIN Ordering.SubOrder so ON so.suborder_id = it.reference_suborder_id "
                    f"WHERE so.full_order_id IN ({ph})",
                    *old_fo_ids,
                )
                cur.execute(
                    f"DELETE osl FROM Ordering.OrderStatusLog osl "
                    f"INNER JOIN Ordering.SubOrder so ON so.suborder_id = osl.suborder_id AND so.order_timestamp = osl.order_timestamp "
                    f"WHERE so.full_order_id IN ({ph})",
                    *old_fo_ids,
                )
                cur.execute(f"DELETE FROM Ordering.Payment WHERE full_order_id IN ({ph})", *old_fo_ids)
                cur.execute(
                    f"DELETE oi FROM Ordering.OrderItem oi "
                    f"INNER JOIN Ordering.SubOrder so ON so.suborder_id = oi.suborder_id AND so.order_timestamp = oi.order_timestamp "
                    f"WHERE so.full_order_id IN ({ph})",
                    *old_fo_ids,
                )
                cur.execute(f"DELETE FROM Ordering.SubOrder WHERE full_order_id IN ({ph})", *old_fo_ids)
                cur.execute(f"DELETE FROM Ordering.FullOrder WHERE full_order_id IN ({ph})", *old_fo_ids)

            # Reset Flash Item #1 counters & stock safely, then load 1 unit per rush buyer
            cur.execute("UPDATE Promotion.FlashSaleItem SET sold_count = 0 WHERE flash_item_id = ?", flash_item_id)
            cur.execute(
                "UPDATE Catalog.ProductVariant "
                "SET stock_reserved = 0, stock_on_hand = CASE WHEN stock_on_hand < 20 THEN 20 ELSE stock_on_hand END "
                "WHERE variant_id = ?",
                variant_id,
            )
            for uid, _ in buyer_ids:
                cur.execute("DELETE FROM Ordering.CartItem WHERE buyer_id = ?", uid)
                cur.execute(
                    "INSERT INTO Ordering.CartItem (buyer_id, variant_id, quantity) VALUES (?, ?, 1)",
                    uid, variant_id,
                )

        # Fire all 15 checkouts simultaneously
        barrier = threading.Barrier(len(buyer_ids))
        lock = threading.Lock()
        results: list[dict[str, Any]] = []
        temporal_retries = 0

        def worker(idx: int, uid: int, addr_id: int):
            nonlocal temporal_retries
            conn_w = get_conn()
            try:
                cur_w = conn_w.cursor()
                barrier.wait(timeout=15)
                for attempt in range(3):
                    try:
                        cur_w.execute(
                            """
                            DECLARE @FoId BIGINT;
                            EXEC Ordering.usp_Checkout
                                @BuyerId = ?,
                                @ShippingAddressId = ?,
                                @PaymentMethodType = 'COD',
                                @DefaultShippingMethodId = ?,
                                @FullOrderId = @FoId OUTPUT;
                            """,
                            uid, addr_id, sm_std,
                        )
                        rows = fetch_dicts(cur_w)
                        with lock:
                            results.append({
                                "buyer": f"rush_buyer_{idx:02d}",
                                "ok": True,
                                "fullOrderId": rows[0]["full_order_id"] if rows else None,
                                "errorCode": None,
                                "message": "Confirmed" if attempt == 0 else f"Confirmed (after {attempt} temporal retry)",
                            })
                        return
                    except Exception as exc:
                        code, clean = parse_sql_err(exc)
                        # Error 13535: Temporal history period contention on overlapping
                        # BEGIN TRAN timestamps updating ProductVariant.stock_reserved.
                        if code == 13535 and attempt < 2:
                            with lock:
                                temporal_retries += 1
                            time.sleep(0.005)
                            continue
                        with lock:
                            results.append({
                                "buyer": f"rush_buyer_{idx:02d}",
                                "ok": False,
                                "fullOrderId": None,
                                "errorCode": code,
                                "message": clean,
                            })
                        return
            finally:
                conn_w.close()

        threads = [
            threading.Thread(target=worker, args=(i + 1, uid, addr_id))
            for i, (uid, addr_id) in enumerate(buyer_ids)
        ]
        for t in threads:
            t.start()
        for t in threads:
            t.join()

        results.sort(key=lambda r: r["buyer"])
        succeeded = sum(1 for r in results if r["ok"])
        sold_out = sum(1 for r in results if not r["ok"] and r["errorCode"] == 50005)
        deadlocks = sum(1 for r in results if not r["ok"] and r["errorCode"] == 1205)
        other_errors = len(results) - succeeded - sold_out - deadlocks

        with get_conn() as conn:
            cur = conn.cursor()
            cur.execute("""
                SELECT fsi.allocated_stock, fsi.sold_count, pv.stock_on_hand, pv.stock_reserved
                FROM Promotion.FlashSaleItem fsi
                INNER JOIN Catalog.ProductVariant pv ON pv.variant_id = fsi.variant_id
                WHERE fsi.flash_item_id = ?
            """, flash_item_id)
            after = fetch_dicts(cur)[0]

        return {
            "attempted": len(results),
            "succeeded": succeeded,
            "soldOut50005": sold_out,
            "deadlocks1205": deadlocks,
            "temporalRetries13535": temporal_retries,
            "otherErrors": other_errors,
            "flashItemAfter": after,
            "orders": results,
        }

    return run_trace("Flash Sale Rush (15 Threads, No Redis)", sql, _work)


PERSONA_MAP = {
    "none": (None, None),
    "tech_packer": ("techzone-official", "tech_packer"),
    "tech_owner": ("techzone-official", "tech_owner"),
    "urban_owner": ("urbanwear-studio", "urban_owner"),
}


@app.get("/api/rls-demo")
def api_rls_demo(persona: str = Query("tech_packer", pattern="^(none|tech_packer|tech_owner|urban_owner)$")):
    sql = f"EXECUTE AS USER = 'seller_center_user'; sp_set_session_context ({persona}); SELECT Product, ShopWallet, vw_MyShopSubOrders; REVERT;"

    def _work():
        shop_slug, user_name = PERSONA_MAP[persona]
        with get_conn() as conn:
            cur = conn.cursor()
            shop_id = None
            user_id = None
            if shop_slug and user_name:
                cur.execute("SELECT shop_id FROM Seller.Shop WHERE shop_slug = ?", shop_slug)
                shop_id = int(cur.fetchone()[0])
                cur.execute("SELECT user_id FROM [Identity].[User] WHERE user_name = ?", user_name)
                user_id = int(cur.fetchone()[0])

            cur.execute("EXECUTE AS USER = 'seller_center_user';")
            try:
                cur.execute("EXEC sys.sp_set_session_context @key = N'shop_id', @value = ?;", shop_id)
                cur.execute("EXEC sys.sp_set_session_context @key = N'user_id', @value = ?;", user_id)

                cur.execute("SELECT COUNT(*) FROM Catalog.Product")
                prod_count = int(cur.fetchone()[0])
                cur.execute("SELECT TOP (5) product_id, shop_id, product_title, min_display_price FROM Catalog.Product ORDER BY product_id")
                products = fetch_dicts(cur)

                cur.execute("SELECT shop_id, available_balance, payout_bank_name, payout_account_masked FROM Seller.ShopWallet")
                wallets = fetch_dicts(cur)

                cur.execute("SELECT COUNT(*) FROM Seller.vw_MyShopSubOrders")
                so_count = int(cur.fetchone()[0])
                cur.execute("SELECT TOP (5) suborder_id, shop_id, order_status, buyer_paid_subtotal, net_seller_payout FROM Seller.vw_MyShopSubOrders ORDER BY suborder_id DESC")
                suborders = fetch_dicts(cur)
            finally:
                cur.execute("REVERT;")

            return {
                "persona": persona,
                "sessionShopId": shop_id,
                "sessionUserId": user_id,
                "productCount": prod_count,
                "products": products,
                "walletCount": len(wallets),
                "wallets": wallets,
                "subOrderCount": so_count,
                "subOrders": suborders,
            }

    return run_trace(f"RLS Context: {persona}", sql, _work)


@app.post("/api/payout")
def api_payout(req: PayoutReq):
    if req.persona not in PERSONA_MAP or req.persona == "none":
        raise HTTPException(status_code=400, detail="Select a shop staff persona.")
    shop_slug, user_name = PERSONA_MAP[req.persona]
    sql = f"EXECUTE AS USER = 'seller_center_user'; EXEC Seller.usp_RequestShopPayout ({req.persona}, {req.amount}); REVERT;"

    def _work():
        with get_conn() as conn:
            cur = conn.cursor()
            cur.execute("SELECT shop_id FROM Seller.Shop WHERE shop_slug = ?", shop_slug)
            shop_id = int(cur.fetchone()[0])
            cur.execute("SELECT user_id FROM [Identity].[User] WHERE user_name = ?", user_name)
            user_id = int(cur.fetchone()[0])

            cur.execute("EXECUTE AS USER = 'seller_center_user';")
            try:
                cur.execute("EXEC sys.sp_set_session_context @key = N'shop_id', @value = ?;", shop_id)
                cur.execute("EXEC sys.sp_set_session_context @key = N'user_id', @value = ?;", user_id)
                try:
                    cur.execute(
                        """
                        DECLARE @Pid BIGINT;
                        EXEC Seller.usp_RequestShopPayout
                            @ShopId = ?,
                            @RequestedByUserId = ?,
                            @PayoutAmount = ?,
                            @PayoutId = @Pid OUTPUT;
                        SELECT @Pid AS payout_id;
                        """,
                        shop_id, user_id, req.amount,
                    )
                    res = fetch_dicts(cur)
                except pyodbc.Error as exc:
                    code, clean = parse_sql_err(exc)
                    raise HTTPException(status_code=403 if code == 50040 else 400, detail={"errorCode": code, "message": clean})
            finally:
                cur.execute("REVERT;")

            return {"payoutId": res[0]["payout_id"] if res else None, "persona": req.persona, "amount": req.amount}

    return run_trace("Seller.usp_RequestShopPayout", sql, _work)


# ---------------------------------------------------------------------------
# Tab 4: Slide 11 Reports & Live Slide 13 Test Runner
# ---------------------------------------------------------------------------

@app.get("/api/reports")
def api_reports():
    sql = "5 Slide 11 Analytical Queries (NOEXPAND, HIERARCHYID, Temporal, $PARTITION)"

    def _work():
        with get_conn() as conn:
            cur = conn.cursor()

            cur.execute("""
                SELECT p.product_id, p.product_title, prs.review_count,
                       CAST(CAST(prs.rating_sum AS DECIMAL(10,2)) / prs.review_count AS DECIMAL(3,2)) AS avg_rating
                FROM Ordering.vw_ProductRatingSummary AS prs WITH (NOEXPAND)
                INNER JOIN Catalog.Product AS p ON p.product_id = prs.product_id
                ORDER BY avg_rating DESC, prs.review_count DESC
            """)
            top_products = fetch_dicts(cur)

            cur.execute("""
                SELECT s.shop_id, s.shop_name, ISNULL(srs.review_count, 0) AS review_count,
                       CASE WHEN ISNULL(srs.review_count, 0) = 0 THEN NULL
                            ELSE CAST(CAST(srs.rating_sum AS DECIMAL(10,2)) / srs.review_count AS DECIMAL(3,2))
                       END AS avg_rating,
                       sw.available_balance
                FROM Seller.Shop AS s
                INNER JOIN Seller.ShopWallet AS sw ON sw.shop_id = s.shop_id
                LEFT JOIN Ordering.vw_ShopRatingSummary AS srs WITH (NOEXPAND) ON srs.shop_id = s.shop_id
                ORDER BY sw.available_balance DESC
            """)
            shop_summary = fetch_dicts(cur)

            cur.execute("""
                SELECT root.category_name AS root_category,
                       COUNT(p.product_id) AS product_count,
                       SUM(CASE WHEN p.status = 'Active' THEN 1 ELSE 0 END) AS active_count
                FROM Catalog.Category AS root
                INNER JOIN Catalog.Category AS leaf
                    ON leaf.category_path.IsDescendantOf(root.category_path) = 1
                LEFT JOIN Catalog.Product AS p ON p.category_id = leaf.category_id
                WHERE root.parent_category_id IS NULL
                GROUP BY root.category_name
                ORDER BY product_count DESC
            """)
            category_rollups = fetch_dicts(cur)

            cur.execute("""
                SELECT sku_code, base_price, sale_price, valid_from, valid_to
                FROM Catalog.ProductVariant FOR SYSTEM_TIME ALL
                WHERE sku_code = 'PULSE-ANC-WHT'
                ORDER BY valid_from ASC
            """)
            temporal_history = fetch_dicts(cur)

            cur.execute("""
                SELECT $PARTITION.pf_MonthlyOrder(order_timestamp) AS partition_number,
                       COUNT(*) AS suborder_count,
                       MIN(order_timestamp) AS min_ts,
                       MAX(order_timestamp) AS max_ts
                FROM Ordering.SubOrder
                GROUP BY $PARTITION.pf_MonthlyOrder(order_timestamp)
                ORDER BY partition_number
            """)
            partitions = fetch_dicts(cur)

            return {
                "topRatedProducts": top_products,
                "shopSummary": shop_summary,
                "categoryRollups": category_rollups,
                "temporalPriceHistory": temporal_history,
                "partitionDistribution": partitions,
            }

    return run_trace("Slide 11 Analytical Reports", sql, _work)


@app.post("/api/tests/run")
def api_tests_run():
    sql = "Non-destructive live Slide 13 constraint & rollback test suite"

    def _work():
        checks: list[dict[str, Any]] = []
        with get_conn() as conn:
            cur = conn.cursor()

            # 1. Duplicate Key (2627)
            try:
                cur.execute(
                    "INSERT INTO [Identity].[User] (user_name, email_address, phone_number, password_hash) "
                    "VALUES ('dup_live_test', 'minh.buyer@example.com', '0999999998', 'h')"
                )
                checks.append({"test": "Duplicate Email (UQ_User_Email)", "expected": 2627, "status": "FAIL", "detail": "Unexpected success"})
            except pyodbc.Error as exc:
                code, clean = parse_sql_err(exc)
                checks.append({"test": "Duplicate Email (UQ_User_Email)", "expected": 2627, "status": "PASS" if code == 2627 else "FAIL", "detail": f"Error {code}: {clean[:90]}"})

            # 2. Boundary Value: CartItem.quantity = 0 (547)
            cur.execute("SELECT user_id FROM [Identity].[User] WHERE user_name = 'hoa_buyer'")
            hoa_id = int(cur.fetchone()[0])
            cur.execute("SELECT address_id FROM [Identity].UserAddress WHERE user_id = ? AND is_default = 1", hoa_id)
            hoa_addr = int(cur.fetchone()[0])
            cur.execute("SELECT variant_id FROM Catalog.ProductVariant WHERE sku_code = 'CUP-SET-4'")
            v_cups = int(cur.fetchone()[0])
            cur.execute("SELECT variant_id FROM Catalog.ProductVariant WHERE sku_code = 'AERO14-16-512'")
            v_aero = int(cur.fetchone()[0])
            cur.execute("SELECT shipping_method_id FROM Ordering.ShippingMethod WHERE carrier_name = N'SPX' AND service_tier = 'Standard'")
            sm_std = int(cur.fetchone()[0])

            try:
                cur.execute("INSERT INTO Ordering.CartItem (buyer_id, variant_id, quantity) VALUES (?, ?, 0)", hoa_id, v_cups)
                checks.append({"test": "Boundary CartItem qty = 0", "expected": 547, "status": "FAIL", "detail": "Unexpected success"})
            except pyodbc.Error as exc:
                code, clean = parse_sql_err(exc)
                checks.append({"test": "Boundary CartItem qty = 0", "expected": 547, "status": "PASS" if code == 547 else "FAIL", "detail": f"Error {code}: CK_CartItem_Quantity"})

            # 3. Boundary Value: Review.rating = 6 (547)
            # Match by review_id (INT/BIGINT) so pyodbc's 6-digit microsecond
            # rounding never misses a DATETIME2(7) order_timestamp.
            cur.execute("SELECT TOP (1) review_id FROM Ordering.Review")
            rev_id = int(cur.fetchone()[0])
            try:
                cur.execute("UPDATE Ordering.Review SET rating = 6 WHERE review_id = ?", rev_id)
                checks.append({"test": "Boundary Review rating = 6", "expected": 547, "status": "FAIL", "detail": "Unexpected success"})
            except pyodbc.Error as exc:
                code, clean = parse_sql_err(exc)
                checks.append({"test": "Boundary Review rating = 6", "expected": 547, "status": "PASS" if code == 547 else "FAIL", "detail": f"Error {code}: CK_Review_Rating"})

            # 4. Multi-Item Failed Checkout Rollback (50006)
            cur.execute("DELETE FROM Ordering.CartItem WHERE buyer_id = ?", hoa_id)
            cur.execute("INSERT INTO Ordering.CartItem (buyer_id, variant_id, quantity) VALUES (?, ?, 1), (?, ?, 999999)", hoa_id, v_cups, hoa_id, v_aero)
            cur.execute("SELECT stock_reserved FROM Catalog.ProductVariant WHERE variant_id = ?", v_cups)
            res_before = int(cur.fetchone()[0])
            cur.execute("SELECT COUNT(*) FROM Ordering.FullOrder")
            fo_before = int(cur.fetchone()[0])

            err_code = None
            try:
                cur.execute(
                    "DECLARE @Fo BIGINT; EXEC Ordering.usp_Checkout @BuyerId=?, @ShippingAddressId=?, "
                    "@PaymentMethodType='COD', @DefaultShippingMethodId=?, @FullOrderId=@Fo OUTPUT;",
                    hoa_id, hoa_addr, sm_std,
                )
            except pyodbc.Error as exc:
                err_code, _ = parse_sql_err(exc)

            cur.execute("SELECT stock_reserved FROM Catalog.ProductVariant WHERE variant_id = ?", v_cups)
            res_after = int(cur.fetchone()[0])
            cur.execute("SELECT COUNT(*) FROM Ordering.FullOrder")
            fo_after = int(cur.fetchone()[0])
            cur.execute("DELETE FROM Ordering.CartItem WHERE buyer_id = ?", hoa_id)

            ok = (err_code == 50006 and res_after == res_before and fo_after == fo_before)
            checks.append({
                "test": "Failed Checkout Rollback (Atomicity)",
                "expected": 50006,
                "status": "PASS" if ok else "FAIL",
                "detail": f"Err={err_code}, reserved {res_before}->{res_after}, FullOrder {fo_before}->{fo_after}",
            })

            return checks

    return run_trace("Live Slide 13 Test Runner", sql, _work)
