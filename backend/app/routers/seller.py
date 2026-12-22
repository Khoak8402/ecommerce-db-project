"""
Seller Center Portal APIs (FR-06 through FR-09).

Security Guarantee:
Every database read/write executes under `EXECUTE AS USER = 'seller_center_user'`
with `SESSION_CONTEXT(N'shop_id')` and `SESSION_CONTEXT(N'user_id')` via
`as_seller_context(...)`, always calling `REVERT` in `finally`.
- Multi-shop isolation is enforced natively by `Seller.sp_SellerCenterRLS` and
  `Seller.vw_MyShopSubOrders`.
- Financial isolation (`Seller.ShopWallet`, `Seller.ShopPayout`) is enforced
  natively by `Seller.fn_rls_ShopWalletAccess` (`Owner` / `Finance` only).
"""

from __future__ import annotations

import json
from typing import Any

from fastapi import APIRouter, Depends, Query

from ..db import (
    APIError,
    as_seller_context,
    fetch_dicts,
    fetch_one_dict,
    get_conn,
    run_trace,
)
from ..deps import SellerContext, require_seller
from ..schemas.seller import (
    FlashSaleNominateReq,
    PayoutRequestReq,
    ProductSaveReq,
    ReviewReplyReq,
    SellerReturnRespondReq,
    ShopAddressCreateReq,
    ShopStaffAddReq,
    ShopStaffUpdateReq,
    ShopVoucherCreateReq,
    ShopVoucherUpdateReq,
    ShopWalletBankUpdateReq,
    StockAdjustReq,
    SubOrderAdvanceReq,
)

router = APIRouter(prefix="/api/seller", tags=["Seller Center (RLS)"])


# ---------------------------------------------------------------------------
# Dashboard & Shop Configuration (FR-06)
# ---------------------------------------------------------------------------

@router.get("/dashboard")
def seller_dashboard(seller: SellerContext = Depends(require_seller)):
    """RLS-scoped Seller dashboard showing visible products, orders, and wallet lock state."""
    sql = (
        f"EXECUTE AS USER = 'seller_center_user' (shop_id={seller.shop_id}, user_id={seller.user_id}); "
        "SELECT Shop, Product, vw_MyShopSubOrders, ShopWallet, ShopPayout; REVERT;"
    )

    def _work():
        with get_conn() as conn:
            with as_seller_context(conn, seller.shop_id, seller.user_id) as cur:
                cur.execute(
                    """
                    SELECT shop_id, shop_name, shop_slug, description, status, moderation_note, joined_date
                    FROM Seller.Shop
                    WHERE shop_id = ?
                    """,
                    seller.shop_id,
                )
                shop = fetch_one_dict(cur)

                cur.execute("SELECT COUNT(*) FROM Catalog.Product")
                total_products = int(cur.fetchone()[0])

                cur.execute("SELECT COUNT(*) FROM Catalog.Product WHERE product_title NOT LIKE N'Catalog Benchmark Item #%'")
                flagship_products = int(cur.fetchone()[0])

                cur.execute("""
                    SELECT order_status, COUNT(*) AS cnt
                    FROM Seller.vw_MyShopSubOrders
                    GROUP BY order_status
                """)
                order_counts = {str(r[0]): int(r[1]) for r in cur.fetchall()}

                cur.execute("""
                    SELECT shop_id, available_balance, payout_bank_name,
                           payout_account_masked, payout_holder_name, row_version, updated_timestamp
                    FROM Seller.ShopWallet
                """)
                wallets = fetch_dicts(cur)

                cur.execute("SELECT COUNT(*) FROM Seller.ShopPayout")
                payout_count = int(cur.fetchone()[0])

                return {
                    "actor": {
                        "user_id": seller.user_id,
                        "user_name": seller.user_name,
                        "shop_id": seller.shop_id,
                        "staff_role": seller.staff_role,
                    },
                    "shop": shop,
                    "productCount": total_products,
                    "curatedProductCount": flagship_products,
                    "orderStatusCounts": order_counts,
                    "walletVisible": len(wallets) > 0,
                    "wallet": wallets[0] if wallets else None,
                    "payoutCount": payout_count,
                }

    return run_trace(f"Seller Dashboard (RLS: {seller.staff_role})", sql, _work)


@router.get("/addresses")
def list_shop_addresses(seller: SellerContext = Depends(require_seller)):
    """List RLS-scoped shop pickup/return warehouses."""
    sql = "EXECUTE AS seller_center_user -> SELECT * FROM Seller.ShopAddress"

    def _work():
        with get_conn() as conn:
            with as_seller_context(conn, seller.shop_id, seller.user_id) as cur:
                cur.execute("""
                    SELECT shop_address_id, shop_id, country_id, contact_full_name,
                           phone_number, region_province, district_ward, detail_address,
                           postal_code, address_label, is_default_pickup, is_default_return
                    FROM Seller.ShopAddress
                    ORDER BY is_default_pickup DESC, shop_address_id DESC
                """)
                return fetch_dicts(cur)

    return run_trace("List Shop Warehouses (RLS)", sql, _work)


@router.post("/addresses")
def create_shop_address(req: ShopAddressCreateReq, seller: SellerContext = Depends(require_seller)):
    """Add a shop warehouse address under RLS (Owner / Manager only)."""
    sql = f"EXECUTE AS seller_center_user -> INSERT INTO Seller.ShopAddress (shop_id={seller.shop_id})"

    def _work():
        if seller.staff_role not in ("Owner", "Manager"):
            raise APIError(403, "Only Owner or Manager staff may manage shop addresses.", error_code=50030)
        with get_conn() as conn:
            with as_seller_context(conn, seller.shop_id, seller.user_id) as cur:
                cur.execute(
                    """
                    SET XACT_ABORT ON;
                    BEGIN TRAN;
                    IF ? = 1
                        UPDATE Seller.ShopAddress SET is_default_pickup = 0 WHERE shop_id = ? AND is_default_pickup = 1;
                    IF ? = 1
                        UPDATE Seller.ShopAddress SET is_default_return = 0 WHERE shop_id = ? AND is_default_return = 1;
                    INSERT INTO Seller.ShopAddress (
                        shop_id, country_id, contact_full_name, phone_number,
                        region_province, district_ward, detail_address, postal_code,
                        address_label, is_default_pickup, is_default_return
                    )
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);
                    DECLARE @NewId BIGINT = SCOPE_IDENTITY();
                    COMMIT;
                    SELECT shop_address_id, shop_id, country_id, contact_full_name,
                           phone_number, region_province, district_ward, detail_address,
                           postal_code, address_label, is_default_pickup, is_default_return
                    FROM Seller.ShopAddress WHERE shop_address_id = @NewId;
                    """,
                    1 if req.is_default_pickup else 0,
                    seller.shop_id,
                    1 if req.is_default_return else 0,
                    seller.shop_id,
                    seller.shop_id,
                    req.country_id,
                    req.contact_full_name,
                    req.phone_number,
                    req.region_province,
                    req.district_ward,
                    req.detail_address,
                    req.postal_code,
                    req.address_label,
                    1 if req.is_default_pickup else 0,
                    1 if req.is_default_return else 0,
                )
                return fetch_one_dict(cur)

    return run_trace("Add Shop Warehouse (RLS)", sql, _work)


@router.get("/staff")
def list_shop_staff(seller: SellerContext = Depends(require_seller)):
    """List Seller.ShopMember rows for the active shop."""
    sql = f"EXECUTE AS seller_center_user -> SELECT Seller.ShopMember WHERE shop_id={seller.shop_id}"

    def _work():
        with get_conn() as conn:
            with as_seller_context(conn, seller.shop_id, seller.user_id) as cur:
                cur.execute(
                    """
                    SELECT shop_id, user_id, staff_role, is_active, joined_timestamp
                    FROM Seller.ShopMember
                    WHERE shop_id = ?
                    ORDER BY joined_timestamp ASC
                    """,
                    seller.shop_id,
                )
                members = fetch_dicts(cur)

            if members:
                uids = [m["user_id"] for m in members]
                ph = ",".join("?" for _ in uids)
                cur_u = conn.cursor()
                try:
                    cur_u.execute(
                        f"SELECT user_id, user_name, email_address FROM [Identity].[User] WHERE user_id IN ({ph})",
                        *uids,
                    )
                    umap = {int(r[0]): {"user_name": r[1], "email_address": r[2]} for r in cur_u.fetchall()}
                    for m in members:
                        info = umap.get(m["user_id"], {})
                        m["user_name"] = info.get("user_name")
                        m["email_address"] = info.get("email_address")
                finally:
                    cur_u.close()
            return members

    return run_trace("List Shop Staff", sql, _work)


@router.post("/staff")
def add_shop_staff(req: ShopStaffAddReq, seller: SellerContext = Depends(require_seller)):
    """Add a staff member to Seller.ShopMember (verified active Owner via RLS context)."""
    sql = f"INSERT INTO Seller.ShopMember (shop_id={seller.shop_id}, user_id={req.user_id}, role='{req.staff_role}')"

    def _work():
        with get_conn() as conn:
            with as_seller_context(conn, seller.shop_id, seller.user_id) as cur:
                cur.execute(
                    """
                    SELECT 1 FROM Seller.ShopMember
                    WHERE shop_id = ? AND user_id = ? AND is_active = 1 AND staff_role = 'Owner'
                    """,
                    seller.shop_id,
                    seller.user_id,
                )
                if not cur.fetchone():
                    raise APIError(403, "Only an active Shop Owner may add staff members.", error_code=50030)

            cur_w = conn.cursor()
            try:
                cur_w.execute(
                    """
                    INSERT INTO Seller.ShopMember (shop_id, user_id, staff_role, is_active)
                    VALUES (?, ?, ?, 1);
                    SELECT shop_id, user_id, staff_role, is_active, joined_timestamp
                    FROM Seller.ShopMember WHERE shop_id = ? AND user_id = ?;
                    """,
                    seller.shop_id,
                    req.user_id,
                    req.staff_role,
                    seller.shop_id,
                    req.user_id,
                )
                return fetch_one_dict(cur_w)
            finally:
                cur_w.close()

    return run_trace("Add Shop Staff Member", sql, _work)


@router.patch("/staff/{staff_user_id}")
def update_shop_staff(
    staff_user_id: int,
    req: ShopStaffUpdateReq,
    seller: SellerContext = Depends(require_seller),
):
    """Update a staff member's role or active status (active Owner only)."""
    sql = f"UPDATE Seller.ShopMember WHERE shop_id={seller.shop_id} AND user_id={staff_user_id}"

    def _work():
        with get_conn() as conn:
            with as_seller_context(conn, seller.shop_id, seller.user_id) as cur:
                cur.execute(
                    """
                    SELECT 1 FROM Seller.ShopMember
                    WHERE shop_id = ? AND user_id = ? AND is_active = 1 AND staff_role = 'Owner'
                    """,
                    seller.shop_id,
                    seller.user_id,
                )
                if not cur.fetchone():
                    raise APIError(403, "Only an active Shop Owner may modify staff members.", error_code=50030)

            cur_w = conn.cursor()
            try:
                cur_w.execute(
                    """
                    UPDATE Seller.ShopMember
                    SET staff_role = COALESCE(?, staff_role),
                        is_active  = COALESCE(?, is_active)
                    WHERE shop_id = ? AND user_id = ?;
                    """,
                    req.staff_role,
                    (1 if req.is_active else 0) if req.is_active is not None else None,
                    seller.shop_id,
                    staff_user_id,
                )
                if cur_w.rowcount == 0:
                    raise APIError(404, f"Staff user {staff_user_id} not found in shop {seller.shop_id}.")
                cur_w.execute(
                    "SELECT shop_id, user_id, staff_role, is_active, joined_timestamp FROM Seller.ShopMember WHERE shop_id = ? AND user_id = ?",
                    seller.shop_id,
                    staff_user_id,
                )
                return fetch_one_dict(cur_w)
            finally:
                cur_w.close()

    return run_trace("Update Shop Staff Member", sql, _work)


# ---------------------------------------------------------------------------
# FR-07: Product & Variant Matrix Management + Stock Adjustment (SP 13 & SP 14)
# ---------------------------------------------------------------------------

@router.get("/products")
def list_seller_products(
    includeBench: bool = False,
    limit: int = Query(50, ge=1, le=200),
    seller: SellerContext = Depends(require_seller),
):
    """List RLS-scoped shop products with SKU counts and stock summaries."""
    sql = "EXECUTE AS seller_center_user -> SELECT Catalog.Product (RLS filtered by shop_id)"

    def _work():
        with get_conn() as conn:
            with as_seller_context(conn, seller.shop_id, seller.user_id) as cur:
                bench_filter = "" if includeBench else "WHERE p.product_title NOT LIKE N'Catalog Benchmark Item #%'"
                cur.execute(f"""
                    SELECT TOP ({limit})
                           p.product_id, p.shop_id, p.category_id, c.category_name,
                           p.product_title, p.brand, p.thumbnail_img_key,
                           p.min_display_price, p.total_sold_count,
                           p.status, p.moderation_note, p.updated_timestamp,
                           (SELECT COUNT(*) FROM Catalog.ProductVariant pv WHERE pv.product_id = p.product_id AND pv.is_active = 1) AS active_sku_count,
                           (SELECT ISNULL(SUM(pv.stock_on_hand - pv.stock_reserved), 0) FROM Catalog.ProductVariant pv WHERE pv.product_id = p.product_id AND pv.is_active = 1) AS available_stock
                    FROM Catalog.Product p
                    INNER JOIN Catalog.Category c ON c.category_id = p.category_id
                    {bench_filter}
                    ORDER BY p.product_id DESC
                """)
                return fetch_dicts(cur)

    return run_trace("List Seller Products (RLS)", sql, _work)


@router.get("/products/{product_id}")
def get_seller_product(product_id: int, seller: SellerContext = Depends(require_seller)):
    """Load an RLS-scoped product for editing (cross-shop product returns 404 via RLS)."""
    sql = f"EXECUTE AS seller_center_user -> SELECT Catalog.Product + Detail + Variants WHERE product_id={product_id}"

    def _work():
        with get_conn() as conn:
            with as_seller_context(conn, seller.shop_id, seller.user_id) as cur:
                cur.execute("""
                    SELECT p.product_id, p.shop_id, p.category_id, p.product_title, p.brand,
                           p.thumbnail_img_key, p.min_display_price, p.total_sold_count,
                           p.status, p.moderation_note,
                           pd.rich_description_json, pd.plain_description_text, pd.full_specs_json
                    FROM Catalog.Product p
                    LEFT JOIN Catalog.ProductDetail pd ON pd.product_id = p.product_id
                    WHERE p.product_id = ?
                """, product_id)
                product = fetch_one_dict(cur)
                if not product:
                    raise APIError(404, f"Product {product_id} not found for this shop (or hidden by RLS).")

                cur.execute("""
                    SELECT attribute_id, attribute_value
                    FROM Catalog.ProductAttributeValue
                    WHERE product_id = ?
                """, product_id)
                attributes = fetch_dicts(cur)

                cur.execute("""
                    SELECT pog.option_group_id, pog.group_name, pog.display_order,
                           pov.option_value_id, pov.value_label
                    FROM Catalog.ProductOptionGroup pog
                    INNER JOIN Catalog.ProductOptionValue pov ON pov.option_group_id = pog.option_group_id
                    WHERE pog.product_id = ?
                    ORDER BY pog.display_order, pov.display_order
                """, product_id)
                axes_rows = fetch_dicts(cur)

                cur.execute("""
                    SELECT variant_id, sku_code, option_summary, combination_key,
                           variant_img_key, base_price, sale_price,
                           stock_on_hand, stock_reserved, weight_grams, dimensions_cm, is_active
                    FROM Catalog.ProductVariant
                    WHERE product_id = ?
                    ORDER BY variant_id
                """, product_id)
                variants = fetch_dicts(cur)

                return {
                    "product": product,
                    "attributes": attributes,
                    "axesRows": axes_rows,
                    "variants": variants,
                }

    return run_trace("Load Seller Product Detail (RLS)", sql, _work)


def _save_product_common(
    product_id: int | None,
    req: ProductSaveReq,
    seller: SellerContext,
) -> dict[str, Any]:
    attrs_json = (
        json.dumps([a.model_dump() for a in req.attributes])
        if req.attributes is not None
        else None
    )
    axes_json = (
        json.dumps([ax.model_dump() for ax in req.axes])
        if req.axes is not None
        else None
    )
    variants_payload = []
    for v in req.variants:
        d = v.model_dump()
        d["is_active"] = 1 if v.is_active else 0
        variants_payload.append(d)
    variants_json = json.dumps(variants_payload)

    with get_conn() as conn:
        with as_seller_context(conn, seller.shop_id, seller.user_id) as cur:
            cur.execute(
                """
                DECLARE @Pid BIGINT = ?;
                EXEC Catalog.usp_SaveProductWithVariants
                    @ShopId               = ?,
                    @StaffUserId          = ?,
                    @ProductId            = @Pid OUTPUT,
                    @CategoryId           = ?,
                    @ProductTitle         = ?,
                    @Brand                = ?,
                    @ThumbnailImgKey      = ?,
                    @TargetStatus         = ?,
                    @PlainDescriptionText = ?,
                    @RichDescriptionJson  = ?,
                    @FullSpecsJson        = ?,
                    @AttributesJson       = ?,
                    @AxesJson             = ?,
                    @VariantsJson         = ?;
                SELECT p.product_id, p.shop_id, p.category_id, p.product_title,
                       p.min_display_price, p.status
                FROM Catalog.Product p
                WHERE p.product_id = @Pid;
                """,
                product_id,
                seller.shop_id,
                seller.user_id,
                req.category_id,
                req.product_title,
                req.brand,
                req.thumbnail_img_key,
                req.target_status,
                req.plain_description_text,
                req.rich_description_json,
                req.full_specs_json,
                attrs_json,
                axes_json,
                variants_json,
            )
            saved = fetch_one_dict(cur)
            cur.execute(
                """
                SELECT variant_id, sku_code, option_summary, combination_key,
                       base_price, sale_price, stock_on_hand, stock_reserved, is_active
                FROM Catalog.ProductVariant
                WHERE product_id = ?
                ORDER BY variant_id
                """,
                saved["product_id"],
            )
            variants = fetch_dicts(cur)
            return {"product": saved, "variants": variants}


@router.post("/products")
def create_seller_product(req: ProductSaveReq, seller: SellerContext = Depends(require_seller)):
    """Create a product with optional multi-axis SKU matrix via Catalog.usp_SaveProductWithVariants (SP 13)."""
    sql = f"EXECUTE AS seller_center_user -> EXEC Catalog.usp_SaveProductWithVariants @ShopId={seller.shop_id}, @ProductId=NULL"
    return run_trace("Catalog.usp_SaveProductWithVariants (Create)", sql, lambda: _save_product_common(None, req, seller))


@router.put("/products/{product_id}")
def update_seller_product(
    product_id: int,
    req: ProductSaveReq,
    seller: SellerContext = Depends(require_seller),
):
    """Update an existing product & SKU matrix via Catalog.usp_SaveProductWithVariants (SP 13)."""
    sql = f"EXECUTE AS seller_center_user -> EXEC Catalog.usp_SaveProductWithVariants @ShopId={seller.shop_id}, @ProductId={product_id}"
    return run_trace("Catalog.usp_SaveProductWithVariants (Update)", sql, lambda: _save_product_common(product_id, req, seller))


@router.post("/variants/{variant_id}/stock")
def adjust_variant_stock(
    variant_id: int,
    req: StockAdjustReq,
    seller: SellerContext = Depends(require_seller),
):
    """Adjust SKU stock_on_hand safely via Catalog.usp_AdjustVariantStock (SP 14)."""
    sql = (
        f"EXECUTE AS seller_center_user -> EXEC Catalog.usp_AdjustVariantStock "
        f"@ShopId={seller.shop_id}, @VariantId={variant_id}, @QuantityDelta={req.quantity_delta}"
    )

    def _work():
        with get_conn() as conn:
            with as_seller_context(conn, seller.shop_id, seller.user_id) as cur:
                cur.execute(
                    """
                    EXEC Catalog.usp_AdjustVariantStock
                        @ShopId          = ?,
                        @StaffUserId     = ?,
                        @VariantId       = ?,
                        @QuantityDelta   = ?,
                        @TransactionType = ?;
                    SELECT variant_id, sku_code, stock_on_hand, stock_reserved,
                           (stock_on_hand - stock_reserved) AS available_stock
                    FROM Catalog.ProductVariant
                    WHERE variant_id = ?;
                    """,
                    seller.shop_id,
                    seller.user_id,
                    variant_id,
                    req.quantity_delta,
                    req.transaction_type,
                    variant_id,
                )
                return fetch_one_dict(cur)

    return run_trace("Catalog.usp_AdjustVariantStock", sql, _work)


# ---------------------------------------------------------------------------
# FR-07: Shop Vouchers & Flash Sale Nominations
# ---------------------------------------------------------------------------

@router.get("/vouchers")
def list_shop_vouchers(seller: SellerContext = Depends(require_seller)):
    """List shop-scoped vouchers issued by this shop."""
    sql = f"EXECUTE AS seller_center_user -> SELECT Promotion.Voucher WHERE issue_shop_id={seller.shop_id}"

    def _work():
        with get_conn() as conn:
            with as_seller_context(conn, seller.shop_id, seller.user_id) as cur:
                cur.execute("""
                    SELECT voucher_id, issue_shop_id, voucher_code, discount_mode,
                           discount_value, max_discount_cap, min_spend, usage_quota,
                           used_count, limit_per_user, valid_start_timestamp,
                           valid_end_timestamp, is_active
                    FROM Promotion.Voucher
                    WHERE issue_shop_id = ?
                    ORDER BY voucher_id DESC
                """, seller.shop_id)
                return fetch_dicts(cur)

    return run_trace("List Shop Vouchers", sql, _work)


@router.post("/vouchers")
def create_shop_voucher(req: ShopVoucherCreateReq, seller: SellerContext = Depends(require_seller)):
    """Create a shop voucher (satisfies CK_Voucher_IssuerXor: issue_shop_id NOT NULL, admin NULL)."""
    code = req.voucher_code.strip().upper()
    sql = f"EXECUTE AS seller_center_user -> INSERT INTO Promotion.Voucher (issue_shop_id={seller.shop_id}, code='{code}')"

    def _work():
        if seller.staff_role not in ("Owner", "Manager"):
            raise APIError(403, "Only Owner or Manager staff may create shop vouchers.", error_code=50030)
        with get_conn() as conn:
            with as_seller_context(conn, seller.shop_id, seller.user_id) as cur:
                cur.execute(
                    """
                    INSERT INTO Promotion.Voucher (
                        issue_shop_id, created_by_admin_id, voucher_code, discount_mode,
                        discount_value, max_discount_cap, min_spend, usage_quota,
                        limit_per_user, valid_start_timestamp, valid_end_timestamp
                    )
                    VALUES (?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?);
                    DECLARE @Vid BIGINT = SCOPE_IDENTITY();
                    SELECT voucher_id, issue_shop_id, voucher_code, discount_mode,
                           discount_value, max_discount_cap, min_spend, usage_quota,
                           used_count, limit_per_user, valid_start_timestamp,
                           valid_end_timestamp, is_active
                    FROM Promotion.Voucher WHERE voucher_id = @Vid;
                    """,
                    seller.shop_id,
                    code,
                    req.discount_mode,
                    req.discount_value,
                    req.max_discount_cap,
                    req.min_spend,
                    req.usage_quota,
                    req.limit_per_user,
                    req.valid_start_timestamp,
                    req.valid_end_timestamp,
                )
                return fetch_one_dict(cur)

    return run_trace("Create Shop Voucher", sql, _work)


@router.patch("/vouchers/{voucher_id}")
def update_shop_voucher(
    voucher_id: int,
    req: ShopVoucherUpdateReq,
    seller: SellerContext = Depends(require_seller),
):
    """Toggle active state or update quota of a shop's own voucher."""
    sql = f"EXECUTE AS seller_center_user -> UPDATE Promotion.Voucher WHERE voucher_id={voucher_id} AND issue_shop_id={seller.shop_id}"

    def _work():
        if seller.staff_role not in ("Owner", "Manager"):
            raise APIError(403, "Only Owner or Manager staff may modify shop vouchers.", error_code=50030)
        with get_conn() as conn:
            with as_seller_context(conn, seller.shop_id, seller.user_id) as cur:
                cur.execute(
                    """
                    UPDATE Promotion.Voucher
                    SET is_active   = COALESCE(?, is_active),
                        usage_quota = COALESCE(?, usage_quota)
                    WHERE voucher_id = ? AND issue_shop_id = ?;
                    """,
                    (1 if req.is_active else 0) if req.is_active is not None else None,
                    req.usage_quota,
                    voucher_id,
                    seller.shop_id,
                )
                if cur.rowcount == 0:
                    raise APIError(404, f"Shop voucher {voucher_id} not found.")
                cur.execute(
                    "SELECT voucher_id, voucher_code, usage_quota, used_count, is_active FROM Promotion.Voucher WHERE voucher_id = ?",
                    voucher_id,
                )
                return fetch_one_dict(cur)

    return run_trace("Update Shop Voucher", sql, _work)


@router.get("/flash-sales")
def list_seller_flash_nominations(seller: SellerContext = Depends(require_seller)):
    """List open FlashSaleCampaigns and this shop's RLS-scoped FlashSaleItem nominations."""
    sql = "EXECUTE AS seller_center_user -> SELECT FlashSaleCampaign + FlashSaleItem JOIN RLS Product"

    def _work():
        with get_conn() as conn:
            with as_seller_context(conn, seller.shop_id, seller.user_id) as cur:
                cur.execute("""
                    SELECT campaign_id, campaign_name, start_time, end_time, status
                    FROM Promotion.FlashSaleCampaign
                    WHERE status IN ('Scheduled', 'Active')
                    ORDER BY start_time
                """)
                campaigns = fetch_dicts(cur)

                cur.execute("""
                    SELECT fsi.flash_item_id, fsi.campaign_id, fsc.campaign_name,
                           fsi.variant_id, p.product_id, p.product_title, pv.sku_code,
                           pv.sale_price, fsi.flash_price, fsi.allocated_stock,
                           fsi.sold_count, fsi.limit_per_user, fsi.approval_status
                    FROM Promotion.FlashSaleItem fsi
                    INNER JOIN Promotion.FlashSaleCampaign fsc ON fsc.campaign_id = fsi.campaign_id
                    INNER JOIN Catalog.ProductVariant pv ON pv.variant_id = fsi.variant_id
                    INNER JOIN Catalog.Product p ON p.product_id = pv.product_id
                    ORDER BY fsi.flash_item_id DESC
                """)
                nominations = fetch_dicts(cur)

                return {"campaigns": campaigns, "nominations": nominations}

    return run_trace("List Seller Flash Nominations (RLS)", sql, _work)


@router.post("/flash-sales/nominate")
def nominate_flash_sale_item(req: FlashSaleNominateReq, seller: SellerContext = Depends(require_seller)):
    """Nominate a shop-owned SKU to a FlashSaleCampaign (Pending admin approval)."""
    sql = f"EXECUTE AS seller_center_user -> INSERT INTO Promotion.FlashSaleItem (campaign_id={req.campaign_id}, variant_id={req.variant_id})"

    def _work():
        if seller.staff_role not in ("Owner", "Manager"):
            raise APIError(403, "Only Owner or Manager staff may nominate flash sale items.", error_code=50030)
        with get_conn() as conn:
            with as_seller_context(conn, seller.shop_id, seller.user_id) as cur:
                # RLS on Catalog.Product guarantees variant belongs to seller.shop_id
                cur.execute(
                    """
                    SELECT pv.variant_id
                    FROM Catalog.ProductVariant pv
                    INNER JOIN Catalog.Product p ON p.product_id = pv.product_id
                    WHERE pv.variant_id = ? AND pv.is_active = 1
                    """,
                    req.variant_id,
                )
                if not cur.fetchone():
                    raise APIError(404, f"Active variant {req.variant_id} not found for this shop (RLS).")

                cur.execute(
                    """
                    INSERT INTO Promotion.FlashSaleItem (
                        campaign_id, variant_id, flash_price, allocated_stock, limit_per_user, approval_status
                    )
                    VALUES (?, ?, ?, ?, ?, 'Pending');
                    DECLARE @Fid BIGINT = SCOPE_IDENTITY();
                    SELECT flash_item_id, campaign_id, variant_id, flash_price,
                           allocated_stock, sold_count, limit_per_user, approval_status
                    FROM Promotion.FlashSaleItem WHERE flash_item_id = @Fid;
                    """,
                    req.campaign_id,
                    req.variant_id,
                    req.flash_price,
                    req.allocated_stock,
                    req.limit_per_user,
                )
                return fetch_one_dict(cur)

    return run_trace("Nominate Flash Sale SKU (RLS)", sql, _work)


# ---------------------------------------------------------------------------
# FR-08: Orders, Fulfillment, Reviews & Returns (SP 4, SP 16, SP 17)
# ---------------------------------------------------------------------------

@router.get("/orders")
def list_seller_orders(
    status: str | None = None,
    limit: int = Query(30, ge=1, le=100),
    seller: SellerContext = Depends(require_seller),
):
    """List RLS-scoped SubOrders via Seller.vw_MyShopSubOrders with items and status logs."""
    sql = "EXECUTE AS seller_center_user -> SELECT Seller.vw_MyShopSubOrders + OrderItem + OrderStatusLog"

    def _work():
        with get_conn() as conn:
            with as_seller_context(conn, seller.shop_id, seller.user_id) as cur:
                if status:
                    cur.execute(
                        f"""
                        SELECT TOP ({limit})
                               suborder_id, full_order_id, order_timestamp, shop_id,
                               shipping_method_id, merchandise_subtotal, shipping_fee,
                               shop_discount_amount, allocated_platform_discount,
                               buyer_paid_subtotal, commission_rate_snapshot,
                               net_seller_payout, settlement_status, order_status,
                               tracking_number, shipping_address_snapshot_json, completed_timestamp
                        FROM Seller.vw_MyShopSubOrders
                        WHERE order_status = ?
                        ORDER BY suborder_id DESC
                        """,
                        status,
                    )
                else:
                    cur.execute(
                        f"""
                        SELECT TOP ({limit})
                               suborder_id, full_order_id, order_timestamp, shop_id,
                               shipping_method_id, merchandise_subtotal, shipping_fee,
                               shop_discount_amount, allocated_platform_discount,
                               buyer_paid_subtotal, commission_rate_snapshot,
                               net_seller_payout, settlement_status, order_status,
                               tracking_number, shipping_address_snapshot_json, completed_timestamp
                        FROM Seller.vw_MyShopSubOrders
                        ORDER BY suborder_id DESC
                        """
                    )
                suborders = fetch_dicts(cur)
                if not suborders:
                    return []

                so_ids = [s["suborder_id"] for s in suborders]
                ph = ",".join("?" for _ in so_ids)

                cur.execute(
                    f"""
                    SELECT oi.order_item_id, oi.suborder_id, oi.variant_id, oi.quantity,
                           oi.snapshot_product_title, oi.snapshot_option_summary,
                           oi.snapshot_sku_code, oi.unit_price_at_purchase, oi.line_total
                    FROM Ordering.OrderItem oi
                    INNER JOIN Seller.vw_MyShopSubOrders so
                        ON so.suborder_id = oi.suborder_id AND so.order_timestamp = oi.order_timestamp
                    WHERE oi.suborder_id IN ({ph})
                    ORDER BY oi.order_item_id
                    """,
                    *so_ids,
                )
                items = fetch_dicts(cur)

                cur.execute(
                    f"""
                    SELECT osl.log_id, osl.suborder_id, osl.from_status, osl.to_status,
                           osl.actor_type, osl.actor_id, osl.reason_note, osl.changed_timestamp
                    FROM Ordering.OrderStatusLog osl
                    INNER JOIN Seller.vw_MyShopSubOrders so
                        ON so.suborder_id = osl.suborder_id AND so.order_timestamp = osl.order_timestamp
                    WHERE osl.suborder_id IN ({ph})
                    ORDER BY osl.log_id
                    """,
                    *so_ids,
                )
                logs = fetch_dicts(cur)

                items_map: dict[int, list] = {}
                for it in items:
                    items_map.setdefault(it["suborder_id"], []).append(it)
                logs_map: dict[int, list] = {}
                for lg in logs:
                    logs_map.setdefault(lg["suborder_id"], []).append(lg)
                for so in suborders:
                    so["items"] = items_map.get(so["suborder_id"], [])
                    so["statusLogs"] = logs_map.get(so["suborder_id"], [])

                return suborders

    return run_trace("List Seller SubOrders (vw_MyShopSubOrders)", sql, _work)


@router.post("/orders/{suborder_id}/advance")
def advance_seller_suborder(
    suborder_id: int,
    req: SubOrderAdvanceReq,
    seller: SellerContext = Depends(require_seller),
):
    """Advance SubOrder (Confirmed -> Packed -> Shipped -> Delivered) via Seller.usp_AdvanceSubOrderStatus (SP 4)."""
    sql = (
        f"EXECUTE AS seller_center_user -> EXEC Seller.usp_AdvanceSubOrderStatus "
        f"@SubOrderId={suborder_id}, @ToStatus='{req.to_status}'"
    )

    def _work():
        with get_conn() as conn:
            with as_seller_context(conn, seller.shop_id, seller.user_id) as cur:
                cur.execute(
                    """
                    DECLARE @Ts DATETIME2(7);
                    SELECT @Ts = order_timestamp
                    FROM Seller.vw_MyShopSubOrders
                    WHERE suborder_id = ?;

                    IF @Ts IS NULL
                        THROW 50030, N'SubOrder does not exist for the specified shop (RLS).', 1;

                    EXEC Seller.usp_AdvanceSubOrderStatus
                        @SubOrderId     = ?,
                        @OrderTimestamp = @Ts,
                        @ShopId         = ?,
                        @StaffUserId    = ?,
                        @ToStatus       = ?,
                        @TrackingNumber = ?;

                    SELECT suborder_id, full_order_id, shop_id, order_status, tracking_number
                    FROM Seller.vw_MyShopSubOrders
                    WHERE suborder_id = ? AND order_timestamp = @Ts;
                    """,
                    suborder_id,
                    suborder_id,
                    seller.shop_id,
                    seller.user_id,
                    req.to_status,
                    req.tracking_number,
                    suborder_id,
                )
                return fetch_one_dict(cur)

    return run_trace("Seller.usp_AdvanceSubOrderStatus (RLS)", sql, _work)


@router.get("/reviews")
def list_seller_reviews(seller: SellerContext = Depends(require_seller)):
    """List verified reviews for this shop's orders (scoped via Seller.vw_MyShopSubOrders)."""
    sql = "EXECUTE AS seller_center_user -> SELECT Ordering.Review JOIN Seller.vw_MyShopSubOrders"

    def _work():
        with get_conn() as conn:
            with as_seller_context(conn, seller.shop_id, seller.user_id) as cur:
                cur.execute("""
                    SELECT r.review_id, r.order_item_id, oi.suborder_id,
                           oi.snapshot_product_title, oi.snapshot_sku_code,
                           r.rating, r.comment, r.seller_reply,
                           r.replied_timestamp, r.is_hidden_by_admin, r.created_timestamp
                    FROM Ordering.Review r
                    INNER JOIN Ordering.OrderItem oi
                        ON oi.order_item_id = r.order_item_id AND oi.order_timestamp = r.order_timestamp
                    INNER JOIN Seller.vw_MyShopSubOrders so
                        ON so.suborder_id = oi.suborder_id AND so.order_timestamp = oi.order_timestamp
                    ORDER BY r.review_id DESC
                """)
                return fetch_dicts(cur)

    return run_trace("List Seller Reviews (RLS)", sql, _work)


@router.post("/reviews/{review_id}/reply")
def reply_seller_review(
    review_id: int,
    req: ReviewReplyReq,
    seller: SellerContext = Depends(require_seller),
):
    """Reply to a shop's buyer review via Seller.usp_ReplyReview (SP 16)."""
    sql = f"EXECUTE AS seller_center_user -> EXEC Seller.usp_ReplyReview @ShopId={seller.shop_id}, @ReviewId={review_id}"

    def _work():
        with get_conn() as conn:
            with as_seller_context(conn, seller.shop_id, seller.user_id) as cur:
                cur.execute(
                    """
                    EXEC Seller.usp_ReplyReview
                        @ShopId      = ?,
                        @StaffUserId = ?,
                        @ReviewId    = ?,
                        @SellerReply = ?;
                    SELECT review_id, rating, comment, seller_reply, replied_timestamp
                    FROM Ordering.Review
                    WHERE review_id = ?;
                    """,
                    seller.shop_id,
                    seller.user_id,
                    review_id,
                    req.seller_reply,
                    review_id,
                )
                return fetch_one_dict(cur)

    return run_trace("Seller.usp_ReplyReview (RLS)", sql, _work)


@router.get("/returns")
def list_seller_returns(seller: SellerContext = Depends(require_seller)):
    """List return requests scoped to this shop via Seller.vw_MyShopSubOrders."""
    sql = "EXECUTE AS seller_center_user -> SELECT Ordering.ReturnRequest JOIN Seller.vw_MyShopSubOrders"

    def _work():
        with get_conn() as conn:
            with as_seller_context(conn, seller.shop_id, seller.user_id) as cur:
                cur.execute("""
                    SELECT rr.return_request_id, rr.order_item_id, oi.suborder_id,
                           oi.snapshot_product_title, oi.snapshot_sku_code,
                           rr.return_quantity, rr.request_type, rr.reason_category,
                           rr.description, rr.requested_refund_amount, rr.approved_refund_amount,
                           rr.resolution_status, rr.resolution_note,
                           rr.created_timestamp, rr.resolved_timestamp
                    FROM Ordering.ReturnRequest rr
                    INNER JOIN Ordering.OrderItem oi
                        ON oi.order_item_id = rr.order_item_id AND oi.order_timestamp = rr.order_timestamp
                    INNER JOIN Seller.vw_MyShopSubOrders so
                        ON so.suborder_id = oi.suborder_id AND so.order_timestamp = oi.order_timestamp
                    ORDER BY rr.return_request_id DESC
                """)
                return fetch_dicts(cur)

    return run_trace("List Seller Return Requests (RLS)", sql, _work)


@router.post("/returns/{return_request_id}/respond")
def respond_seller_return(
    return_request_id: int,
    req: SellerReturnRespondReq,
    seller: SellerContext = Depends(require_seller),
):
    """Respond to a shop's return request via Seller.usp_RespondReturnRequest (SP 17)."""
    sql = (
        f"EXECUTE AS seller_center_user -> EXEC Seller.usp_RespondReturnRequest "
        f"@ShopId={seller.shop_id}, @ReturnRequestId={return_request_id}, @Action='{req.action}'"
    )

    def _work():
        with get_conn() as conn:
            with as_seller_context(conn, seller.shop_id, seller.user_id) as cur:
                cur.execute(
                    """
                    EXEC Seller.usp_RespondReturnRequest
                        @ShopId                = ?,
                        @StaffUserId           = ?,
                        @ReturnRequestId       = ?,
                        @Action                = ?,
                        @ApprovedRefundAmount  = ?,
                        @ResolutionNote        = ?,
                        @RefundMethodType      = ?,
                        @RefundDestinationNote = ?;
                    SELECT return_request_id, resolution_status, approved_refund_amount,
                           resolution_note, resolved_timestamp
                    FROM Ordering.ReturnRequest
                    WHERE return_request_id = ?;
                    """,
                    seller.shop_id,
                    seller.user_id,
                    return_request_id,
                    req.action,
                    req.approved_refund_amount,
                    req.resolution_note,
                    req.refund_method_type,
                    req.refund_destination_note,
                    return_request_id,
                )
                return fetch_one_dict(cur)

    return run_trace("Seller.usp_RespondReturnRequest (RLS)", sql, _work)


# ---------------------------------------------------------------------------
# FR-09: ShopWallet & Payout Requests (Owner / Finance RLS + SP 6)
# ---------------------------------------------------------------------------

@router.get("/wallet")
def get_seller_wallet(seller: SellerContext = Depends(require_seller)):
    """
    Read Seller.ShopWallet & Seller.ShopPayout under RLS.
    Packer/Manager/Support staff receive 0 rows (`walletVisible: False`) natively
    from `Seller.fn_rls_ShopWalletAccess`!
    """
    sql = "EXECUTE AS seller_center_user -> SELECT Seller.ShopWallet, Seller.ShopPayout (RLS Owner/Finance)"

    def _work():
        with get_conn() as conn:
            with as_seller_context(conn, seller.shop_id, seller.user_id) as cur:
                cur.execute("""
                    SELECT shop_id, available_balance, payout_bank_name,
                           payout_account_masked, payout_holder_name,
                           row_version, updated_timestamp
                    FROM Seller.ShopWallet
                """)
                wallets = fetch_dicts(cur)

                cur.execute("""
                    SELECT payout_id, shop_id, requested_by_user_id, reviewed_by_admin_id,
                           payout_amount, external_transfer_ref, payout_status,
                           requested_timestamp, processed_timestamp
                    FROM Seller.ShopPayout
                    ORDER BY payout_id DESC
                """)
                payouts = fetch_dicts(cur)

                return {
                    "walletVisible": len(wallets) > 0,
                    "wallet": wallets[0] if wallets else None,
                    "payouts": payouts,
                }

    return run_trace("Read ShopWallet & Payouts (RLS)", sql, _work)


@router.patch("/wallet")
def update_seller_wallet_bank(
    req: ShopWalletBankUpdateReq,
    seller: SellerContext = Depends(require_seller),
):
    """Update ShopWallet payout bank fields under RLS (blocked for non-Owner/Finance)."""
    sql = f"EXECUTE AS seller_center_user -> UPDATE Seller.ShopWallet WHERE shop_id={seller.shop_id}"

    def _work():
        with get_conn() as conn:
            with as_seller_context(conn, seller.shop_id, seller.user_id) as cur:
                cur.execute(
                    """
                    UPDATE Seller.ShopWallet
                    SET payout_bank_name      = ?,
                        payout_account_masked = ?,
                        payout_holder_name    = ?,
                        updated_timestamp     = SYSDATETIME()
                    WHERE shop_id = ?;
                    """,
                    req.payout_bank_name,
                    req.payout_account_masked,
                    req.payout_holder_name,
                    seller.shop_id,
                )
                if cur.rowcount == 0:
                    raise APIError(
                        403,
                        "Only active Owner or Finance staff may update ShopWallet bank details (RLS).",
                        error_code=50040,
                    )
                cur.execute("""
                    SELECT shop_id, available_balance, payout_bank_name,
                           payout_account_masked, payout_holder_name, row_version, updated_timestamp
                    FROM Seller.ShopWallet
                """)
                return fetch_one_dict(cur)

    return run_trace("Update ShopWallet Bank Config (RLS)", sql, _work)


@router.post("/payouts")
def request_seller_payout(req: PayoutRequestReq, seller: SellerContext = Depends(require_seller)):
    """Request a shop wallet payout via Seller.usp_RequestShopPayout (SP 6, Owner/Finance only)."""
    sql = (
        f"EXECUTE AS seller_center_user -> EXEC Seller.usp_RequestShopPayout "
        f"@ShopId={seller.shop_id}, @PayoutAmount={req.payout_amount}"
    )
    rv_bytes: bytes | None = None
    if req.expected_row_version:
        clean_hex = req.expected_row_version.strip().removeprefix("0x").removeprefix("0X")
        try:
            rv_bytes = bytes.fromhex(clean_hex)
        except ValueError as exc:
            raise APIError(400, "expected_row_version must be a valid hex string.") from exc

    def _work():
        with get_conn() as conn:
            with as_seller_context(conn, seller.shop_id, seller.user_id) as cur:
                cur.execute(
                    """
                    DECLARE @Pid BIGINT;
                    EXEC Seller.usp_RequestShopPayout
                        @ShopId             = ?,
                        @RequestedByUserId  = ?,
                        @PayoutAmount       = ?,
                        @ExpectedRowVersion = ?,
                        @PayoutId           = @Pid OUTPUT;
                    SELECT p.payout_id, p.shop_id, p.payout_amount, p.payout_status,
                           p.requested_timestamp, w.available_balance AS available_balance_after,
                           w.row_version AS row_version_after
                    FROM Seller.ShopPayout p
                    INNER JOIN Seller.ShopWallet w ON w.shop_id = p.shop_id
                    WHERE p.payout_id = @Pid;
                    """,
                    seller.shop_id,
                    seller.user_id,
                    req.payout_amount,
                    rv_bytes,
                )
                return fetch_one_dict(cur)

    return run_trace("Seller.usp_RequestShopPayout (RLS + ROWVERSION)", sql, _work)
