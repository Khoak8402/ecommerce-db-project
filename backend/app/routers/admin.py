"""
Admin Console APIs (FR-10 and FR-11).

Security Guarantee:
Every operational admin endpoint executes under the loginless database principal
mapped to the caller's `AdminAccount.admin_role` via `as_admin_role(conn, admin.admin_role)`:
  - CatalogAdmin    -> catalog_admin_user    (role_catalog_admin)
  - OperationsAdmin -> operations_admin_user (role_operations_admin)
  - FinanceAdmin    -> finance_admin_user    (role_finance_admin)
  - SupportAdmin    -> support_admin_user    (role_support_admin)
  - SuperAdmin      -> super_admin_user      (all 4 roles)
Unauthorized cross-role calls are denied natively by SQL Server (Error 229 -> HTTP 403),
and `REVERT` always runs in `finally`.
"""

from __future__ import annotations

import json

from fastapi import APIRouter, Depends, Query

from ..db import (
    ADMIN_PRINCIPAL_MAP,
    APIError,
    as_admin_role,
    fetch_dicts,
    fetch_one_dict,
    get_conn,
    run_trace,
)
from ..deps import AdminContext, require_admin
from ..schemas.admin import (
    CategoryAttributeCreateReq,
    CategoryCreateReq,
    CategoryUpdateReq,
    FlashCampaignCreateReq,
    FlashCampaignUpdateReq,
    FlashItemApprovalReq,
    KycReviewReq,
    PayoutReviewReq,
    PlatformVoucherCreateReq,
    ProductModerateReq,
    ReturnArbitrateReq,
    ReviewModerateReq,
    ShippingMethodCreateReq,
    ShippingMethodUpdateReq,
    ShopModerateReq,
)

router = APIRouter(prefix="/api/admin", tags=["Admin Console (Role Principals)"])


def _principal(admin: AdminContext) -> str:
    return ADMIN_PRINCIPAL_MAP.get(admin.admin_role, admin.admin_role)


# ---------------------------------------------------------------------------
# CatalogAdmin: Categories, Attributes & Product Moderation
# ---------------------------------------------------------------------------

@router.get("/categories")
def admin_list_categories(admin: AdminContext = Depends(require_admin)):
    """List all categories under caller's Admin principal (CatalogAdmin / SuperAdmin)."""
    sql = f"EXECUTE AS {_principal(admin)} -> SELECT * FROM Catalog.Category ORDER BY category_path"

    def _work():
        with get_conn() as conn:
            with as_admin_role(conn, admin.admin_role) as cur:
                cur.execute("""
                    SELECT category_id, parent_category_id, category_name, illustration_img_key,
                           category_path.ToString() AS path,
                           category_path.GetLevel() AS level,
                           is_active
                    FROM Catalog.Category
                    ORDER BY category_path
                """)
                return fetch_dicts(cur)

    return run_trace("Admin List Categories", sql, _work)


@router.post("/categories")
def admin_create_category(req: CategoryCreateReq, admin: AdminContext = Depends(require_admin)):
    """Insert a new HIERARCHYID category node (CatalogAdmin / SuperAdmin)."""
    sql = f"EXECUTE AS {_principal(admin)} -> INSERT INTO Catalog.Category (parent={req.parent_category_id}, name='{req.category_name}')"

    def _work():
        with get_conn() as conn:
            with as_admin_role(conn, admin.admin_role) as cur:
                cur.execute(
                    """
                    SET XACT_ABORT ON;
                    BEGIN TRAN;
                    DECLARE @ParentPath HIERARCHYID;
                    DECLARE @LastChild  HIERARCHYID;
                    DECLARE @NewPath    HIERARCHYID;

                    IF ? IS NULL
                    BEGIN
                        SET @ParentPath = HIERARCHYID::GetRoot();
                        SELECT @LastChild = MAX(category_path)
                        FROM Catalog.Category WITH (UPDLOCK, HOLDLOCK)
                        WHERE parent_category_id IS NULL;
                    END
                    ELSE
                    BEGIN
                        SELECT @ParentPath = category_path
                        FROM Catalog.Category WITH (UPDLOCK, HOLDLOCK)
                        WHERE category_id = ?;
                        IF @ParentPath IS NULL
                            THROW 50091, N'Parent category not found.', 1;
                        SELECT @LastChild = MAX(category_path)
                        FROM Catalog.Category WITH (UPDLOCK, HOLDLOCK)
                        WHERE parent_category_id = ?;
                    END;

                    SET @NewPath = @ParentPath.GetDescendant(@LastChild, NULL);

                    INSERT INTO Catalog.Category (parent_category_id, category_path, category_name, illustration_img_key)
                    VALUES (?, @NewPath, ?, ?);
                    DECLARE @NewId INT = SCOPE_IDENTITY();
                    COMMIT;

                    SELECT category_id, parent_category_id, category_name, illustration_img_key,
                           category_path.ToString() AS path,
                           category_path.GetLevel() AS level,
                           is_active
                    FROM Catalog.Category WHERE category_id = @NewId;
                    """,
                    req.parent_category_id,
                    req.parent_category_id,
                    req.parent_category_id,
                    req.parent_category_id,
                    req.category_name,
                    req.illustration_img_key,
                )
                return fetch_one_dict(cur)

    return run_trace("Admin Create Category (HIERARCHYID)", sql, _work)


@router.patch("/categories/{category_id}")
def admin_update_category(
    category_id: int,
    req: CategoryUpdateReq,
    admin: AdminContext = Depends(require_admin),
):
    """Update category name, icon, or active state (CatalogAdmin / SuperAdmin)."""
    sql = f"EXECUTE AS {_principal(admin)} -> UPDATE Catalog.Category WHERE category_id={category_id}"

    def _work():
        with get_conn() as conn:
            with as_admin_role(conn, admin.admin_role) as cur:
                cur.execute(
                    """
                    UPDATE Catalog.Category
                    SET category_name        = COALESCE(?, category_name),
                        illustration_img_key = COALESCE(?, illustration_img_key),
                        is_active            = COALESCE(?, is_active)
                    WHERE category_id = ?;
                    """,
                    req.category_name,
                    req.illustration_img_key,
                    (1 if req.is_active else 0) if req.is_active is not None else None,
                    category_id,
                )
                if cur.rowcount == 0:
                    raise APIError(404, f"Category {category_id} not found.")
                cur.execute(
                    """
                    SELECT category_id, parent_category_id, category_name, illustration_img_key,
                           category_path.ToString() AS path, is_active
                    FROM Catalog.Category WHERE category_id = ?
                    """,
                    category_id,
                )
                return fetch_one_dict(cur)

    return run_trace("Admin Update Category", sql, _work)


@router.get("/attributes")
def admin_list_attributes(
    categoryId: int | None = None,
    admin: AdminContext = Depends(require_admin),
):
    """List CategoryAttribute definitions (CatalogAdmin / SuperAdmin)."""
    sql = f"EXECUTE AS {_principal(admin)} -> SELECT Catalog.CategoryAttribute"

    def _work():
        with get_conn() as conn:
            with as_admin_role(conn, admin.admin_role) as cur:
                if categoryId is not None:
                    cur.execute("""
                        SELECT ca.attribute_id, ca.category_id, c.category_name,
                               ca.attribute_code, ca.attribute_name, ca.data_type,
                               ca.unit, ca.allowed_values_json, ca.is_required, ca.is_filterable
                        FROM Catalog.CategoryAttribute ca
                        INNER JOIN Catalog.Category c ON c.category_id = ca.category_id
                        WHERE ca.category_id = ?
                        ORDER BY ca.attribute_id
                    """, categoryId)
                else:
                    cur.execute("""
                        SELECT ca.attribute_id, ca.category_id, c.category_name,
                               ca.attribute_code, ca.attribute_name, ca.data_type,
                               ca.unit, ca.allowed_values_json, ca.is_required, ca.is_filterable
                        FROM Catalog.CategoryAttribute ca
                        INNER JOIN Catalog.Category c ON c.category_id = ca.category_id
                        ORDER BY ca.category_id, ca.attribute_id
                    """)
                return fetch_dicts(cur)

    return run_trace("Admin List Category Attributes", sql, _work)


@router.post("/attributes")
def admin_create_attribute(req: CategoryAttributeCreateReq, admin: AdminContext = Depends(require_admin)):
    """Create a CategoryAttribute rule (CatalogAdmin / SuperAdmin)."""
    sql = f"EXECUTE AS {_principal(admin)} -> INSERT INTO Catalog.CategoryAttribute (code='{req.attribute_code}')"
    allowed_json = json.dumps(req.allowed_values) if req.allowed_values is not None else None

    def _work():
        with get_conn() as conn:
            with as_admin_role(conn, admin.admin_role) as cur:
                cur.execute(
                    """
                    INSERT INTO Catalog.CategoryAttribute (
                        category_id, attribute_code, attribute_name, data_type,
                        unit, allowed_values_json, is_required, is_filterable
                    )
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?);
                    DECLARE @Aid INT = SCOPE_IDENTITY();
                    SELECT attribute_id, category_id, attribute_code, attribute_name,
                           data_type, unit, allowed_values_json, is_required, is_filterable
                    FROM Catalog.CategoryAttribute WHERE attribute_id = @Aid;
                    """,
                    req.category_id,
                    req.attribute_code.strip(),
                    req.attribute_name.strip(),
                    req.data_type,
                    req.unit,
                    allowed_json,
                    1 if req.is_required else 0,
                    1 if req.is_filterable else 0,
                )
                return fetch_one_dict(cur)

    return run_trace("Admin Create CategoryAttribute", sql, _work)


@router.get("/products")
def admin_list_products(
    status: str | None = None,
    includeBench: bool = False,
    limit: int = Query(50, ge=1, le=100),
    admin: AdminContext = Depends(require_admin),
):
    """List products for catalog moderation (CatalogAdmin / SuperAdmin)."""
    sql = f"EXECUTE AS {_principal(admin)} -> SELECT Catalog.Product"

    def _work():
        with get_conn() as conn:
            with as_admin_role(conn, admin.admin_role) as cur:
                clauses = []
                params = []
                if not includeBench:
                    clauses.append("product_title NOT LIKE N'Catalog Benchmark Item #%'")
                if status:
                    clauses.append("status = ?")
                    params.append(status)
                where = ("WHERE " + " AND ".join(clauses)) if clauses else ""
                cur.execute(
                    f"""
                    SELECT TOP ({limit})
                           product_id, shop_id, category_id, product_title, brand,
                           min_display_price, total_sold_count, status, moderation_note, updated_timestamp
                    FROM Catalog.Product
                    {where}
                    ORDER BY product_id DESC
                    """,
                    *params,
                )
                return fetch_dicts(cur)

    return run_trace("Admin List Products for Moderation", sql, _work)


@router.patch("/products/{product_id}/moderate")
def admin_moderate_product(
    product_id: int,
    req: ProductModerateReq,
    admin: AdminContext = Depends(require_admin),
):
    """Moderate product status (Active / Hidden / Banned) using column-level UPDATE grant."""
    sql = f"EXECUTE AS {_principal(admin)} -> UPDATE Catalog.Product SET status='{req.status}' WHERE product_id={product_id}"

    def _work():
        with get_conn() as conn:
            with as_admin_role(conn, admin.admin_role) as cur:
                cur.execute(
                    """
                    UPDATE Catalog.Product
                    SET status = ?, moderation_note = ?
                    WHERE product_id = ?;
                    """,
                    req.status,
                    req.moderation_note,
                    product_id,
                )
                if cur.rowcount == 0:
                    raise APIError(404, f"Product {product_id} not found.")
                cur.execute(
                    "SELECT product_id, shop_id, product_title, status, moderation_note FROM Catalog.Product WHERE product_id = ?",
                    product_id,
                )
                return fetch_one_dict(cur)

    return run_trace("Admin Moderate Product", sql, _work)


# ---------------------------------------------------------------------------
# OperationsAdmin: Seller KYC, Shops, Flash Sales & Shipping Rate Cards
# ---------------------------------------------------------------------------

@router.get("/kyc")
def admin_list_kyc(
    status: str | None = None,
    admin: AdminContext = Depends(require_admin),
):
    """List Seller KYC queue (OperationsAdmin / SuperAdmin)."""
    sql = f"EXECUTE AS {_principal(admin)} -> SELECT * FROM [Identity].UserPersonalInfo"

    def _work():
        with get_conn() as conn:
            with as_admin_role(conn, admin.admin_role) as cur:
                if status:
                    cur.execute("""
                        SELECT user_id, nationality, legal_full_name, id_type,
                               national_id_number, id_front_img_key, id_back_img_key,
                               permanent_address, kyc_status, verified_by_admin_id, verified_timestamp
                        FROM [Identity].UserPersonalInfo
                        WHERE kyc_status = ?
                        ORDER BY user_id DESC
                    """, status)
                else:
                    cur.execute("""
                        SELECT user_id, nationality, legal_full_name, id_type,
                               national_id_number, id_front_img_key, id_back_img_key,
                               permanent_address, kyc_status, verified_by_admin_id, verified_timestamp
                        FROM [Identity].UserPersonalInfo
                        ORDER BY CASE kyc_status WHEN 'Pending' THEN 0 ELSE 1 END, user_id DESC
                    """)
                return fetch_dicts(cur)

    return run_trace("Admin List KYC Queue", sql, _work)


@router.post("/kyc/{target_user_id}/review")
def admin_review_kyc(
    target_user_id: int,
    req: KycReviewReq,
    admin: AdminContext = Depends(require_admin),
):
    """Approve or Reject Seller KYC via [Identity].usp_ReviewSellerKyc (SP 12)."""
    sql = (
        f"EXECUTE AS {_principal(admin)} -> EXEC [Identity].usp_ReviewSellerKyc "
        f"@TargetUserId={target_user_id}, @AdminId={admin.admin_id}, @Decision='{req.decision}'"
    )

    def _work():
        with get_conn() as conn:
            with as_admin_role(conn, admin.admin_role) as cur:
                cur.execute(
                    """
                    EXEC [Identity].usp_ReviewSellerKyc
                        @TargetUserId   = ?,
                        @AdminId        = ?,
                        @Decision       = ?,
                        @ModerationNote = ?;
                    SELECT user_id, legal_full_name, kyc_status, verified_by_admin_id, verified_timestamp
                    FROM [Identity].UserPersonalInfo
                    WHERE user_id = ?;
                    """,
                    target_user_id,
                    admin.admin_id,
                    req.decision,
                    req.moderation_note,
                    target_user_id,
                )
                return fetch_one_dict(cur)

    return run_trace("[Identity].usp_ReviewSellerKyc", sql, _work)


@router.get("/shops")
def admin_list_shops(admin: AdminContext = Depends(require_admin)):
    """List marketplace shops (OperationsAdmin / SuperAdmin)."""
    sql = f"EXECUTE AS {_principal(admin)} -> SELECT * FROM Seller.Shop"

    def _work():
        with get_conn() as conn:
            with as_admin_role(conn, admin.admin_role) as cur:
                cur.execute("""
                    SELECT shop_id, shop_name, shop_slug, description,
                           status, moderation_note, joined_date
                    FROM Seller.Shop
                    ORDER BY shop_id DESC
                """)
                return fetch_dicts(cur)

    return run_trace("Admin List Shops", sql, _work)


@router.patch("/shops/{shop_id}/moderate")
def admin_moderate_shop(
    shop_id: int,
    req: ShopModerateReq,
    admin: AdminContext = Depends(require_admin),
):
    """Moderate shop status (OperationsAdmin / SuperAdmin)."""
    sql = f"EXECUTE AS {_principal(admin)} -> UPDATE Seller.Shop SET status='{req.status}' WHERE shop_id={shop_id}"

    def _work():
        with get_conn() as conn:
            with as_admin_role(conn, admin.admin_role) as cur:
                cur.execute(
                    "UPDATE Seller.Shop SET status = ?, moderation_note = ? WHERE shop_id = ?",
                    req.status,
                    req.moderation_note,
                    shop_id,
                )
                if cur.rowcount == 0:
                    raise APIError(404, f"Shop {shop_id} not found.")
                cur.execute(
                    "SELECT shop_id, shop_name, shop_slug, status, moderation_note FROM Seller.Shop WHERE shop_id = ?",
                    shop_id,
                )
                return fetch_one_dict(cur)

    return run_trace("Admin Moderate Shop", sql, _work)


@router.get("/flash-sales")
def admin_list_flash_sales(admin: AdminContext = Depends(require_admin)):
    """List FlashSaleCampaigns and FlashSaleItems moderation queue (OperationsAdmin / SuperAdmin)."""
    sql = f"EXECUTE AS {_principal(admin)} -> SELECT FlashSaleCampaign, FlashSaleItem"

    def _work():
        with get_conn() as conn:
            with as_admin_role(conn, admin.admin_role) as cur:
                cur.execute("""
                    SELECT campaign_id, campaign_name, start_time, end_time, status
                    FROM Promotion.FlashSaleCampaign
                    ORDER BY campaign_id DESC
                """)
                campaigns = fetch_dicts(cur)

                cur.execute("""
                    SELECT flash_item_id, campaign_id, variant_id, flash_price,
                           allocated_stock, sold_count, limit_per_user, approval_status
                    FROM Promotion.FlashSaleItem
                    ORDER BY CASE approval_status WHEN 'Pending' THEN 0 ELSE 1 END, flash_item_id DESC
                """)
                items = fetch_dicts(cur)

                return {"campaigns": campaigns, "items": items}

    return run_trace("Admin List Flash Sale Queue", sql, _work)


@router.post("/flash-sales/campaigns")
def admin_create_flash_campaign(req: FlashCampaignCreateReq, admin: AdminContext = Depends(require_admin)):
    """Create a FlashSaleCampaign (OperationsAdmin / SuperAdmin)."""
    sql = f"EXECUTE AS {_principal(admin)} -> INSERT INTO Promotion.FlashSaleCampaign ('{req.campaign_name}')"

    def _work():
        with get_conn() as conn:
            with as_admin_role(conn, admin.admin_role) as cur:
                cur.execute(
                    """
                    INSERT INTO Promotion.FlashSaleCampaign (campaign_name, start_time, end_time, status)
                    VALUES (?, ?, ?, ?);
                    DECLARE @Cid INT = SCOPE_IDENTITY();
                    SELECT campaign_id, campaign_name, start_time, end_time, status
                    FROM Promotion.FlashSaleCampaign WHERE campaign_id = @Cid;
                    """,
                    req.campaign_name,
                    req.start_time,
                    req.end_time,
                    req.status,
                )
                return fetch_one_dict(cur)

    return run_trace("Admin Create FlashSaleCampaign", sql, _work)


@router.patch("/flash-sales/campaigns/{campaign_id}")
def admin_update_flash_campaign(
    campaign_id: int,
    req: FlashCampaignUpdateReq,
    admin: AdminContext = Depends(require_admin),
):
    """Update FlashSaleCampaign status (OperationsAdmin / SuperAdmin)."""
    sql = f"EXECUTE AS {_principal(admin)} -> UPDATE Promotion.FlashSaleCampaign SET status='{req.status}' WHERE campaign_id={campaign_id}"

    def _work():
        with get_conn() as conn:
            with as_admin_role(conn, admin.admin_role) as cur:
                cur.execute(
                    "UPDATE Promotion.FlashSaleCampaign SET status = ? WHERE campaign_id = ?",
                    req.status,
                    campaign_id,
                )
                if cur.rowcount == 0:
                    raise APIError(404, f"FlashSaleCampaign {campaign_id} not found.")
                cur.execute(
                    "SELECT campaign_id, campaign_name, start_time, end_time, status FROM Promotion.FlashSaleCampaign WHERE campaign_id = ?",
                    campaign_id,
                )
                return fetch_one_dict(cur)

    return run_trace("Admin Update FlashSaleCampaign", sql, _work)


@router.patch("/flash-sales/items/{flash_item_id}")
def admin_approve_flash_item(
    flash_item_id: int,
    req: FlashItemApprovalReq,
    admin: AdminContext = Depends(require_admin),
):
    """Approve or Reject a FlashSaleItem nomination (OperationsAdmin / SuperAdmin)."""
    sql = f"EXECUTE AS {_principal(admin)} -> UPDATE Promotion.FlashSaleItem SET approval_status='{req.approval_status}' WHERE flash_item_id={flash_item_id}"

    def _work():
        with get_conn() as conn:
            with as_admin_role(conn, admin.admin_role) as cur:
                cur.execute(
                    "UPDATE Promotion.FlashSaleItem SET approval_status = ? WHERE flash_item_id = ?",
                    req.approval_status,
                    flash_item_id,
                )
                if cur.rowcount == 0:
                    raise APIError(404, f"FlashSaleItem {flash_item_id} not found.")
                cur.execute(
                    "SELECT flash_item_id, campaign_id, variant_id, flash_price, allocated_stock, sold_count, approval_status FROM Promotion.FlashSaleItem WHERE flash_item_id = ?",
                    flash_item_id,
                )
                return fetch_one_dict(cur)

    return run_trace("Admin Approve FlashSaleItem", sql, _work)


@router.get("/shipping-methods")
def admin_list_shipping_methods(admin: AdminContext = Depends(require_admin)):
    """List platform shipping rate cards (OperationsAdmin / SuperAdmin)."""
    sql = f"EXECUTE AS {_principal(admin)} -> SELECT * FROM Ordering.ShippingMethod"

    def _work():
        with get_conn() as conn:
            with as_admin_role(conn, admin.admin_role) as cur:
                cur.execute("""
                    SELECT shipping_method_id, carrier_name, service_tier,
                           base_fee, fee_per_kg, max_weight_grams, supports_cod, is_active
                    FROM Ordering.ShippingMethod
                    ORDER BY shipping_method_id
                """)
                return fetch_dicts(cur)

    return run_trace("Admin List Shipping Methods", sql, _work)


@router.post("/shipping-methods")
def admin_create_shipping_method(req: ShippingMethodCreateReq, admin: AdminContext = Depends(require_admin)):
    """Create a shipping rate card (OperationsAdmin / SuperAdmin)."""
    sql = f"EXECUTE AS {_principal(admin)} -> INSERT INTO Ordering.ShippingMethod ('{req.carrier_name}', '{req.service_tier}')"

    def _work():
        with get_conn() as conn:
            with as_admin_role(conn, admin.admin_role) as cur:
                cur.execute(
                    """
                    INSERT INTO Ordering.ShippingMethod (
                        carrier_name, service_tier, base_fee, fee_per_kg, max_weight_grams, supports_cod
                    )
                    VALUES (?, ?, ?, ?, ?, ?);
                    DECLARE @Sid INT = SCOPE_IDENTITY();
                    SELECT shipping_method_id, carrier_name, service_tier,
                           base_fee, fee_per_kg, max_weight_grams, supports_cod, is_active
                    FROM Ordering.ShippingMethod WHERE shipping_method_id = @Sid;
                    """,
                    req.carrier_name,
                    req.service_tier,
                    req.base_fee,
                    req.fee_per_kg,
                    req.max_weight_grams,
                    1 if req.supports_cod else 0,
                )
                return fetch_one_dict(cur)

    return run_trace("Admin Create ShippingMethod", sql, _work)


@router.patch("/shipping-methods/{shipping_method_id}")
def admin_update_shipping_method(
    shipping_method_id: int,
    req: ShippingMethodUpdateReq,
    admin: AdminContext = Depends(require_admin),
):
    """Update a shipping rate card (OperationsAdmin / SuperAdmin)."""
    sql = f"EXECUTE AS {_principal(admin)} -> UPDATE Ordering.ShippingMethod WHERE shipping_method_id={shipping_method_id}"

    def _work():
        with get_conn() as conn:
            with as_admin_role(conn, admin.admin_role) as cur:
                cur.execute(
                    """
                    UPDATE Ordering.ShippingMethod
                    SET base_fee         = COALESCE(?, base_fee),
                        fee_per_kg       = COALESCE(?, fee_per_kg),
                        max_weight_grams = COALESCE(?, max_weight_grams),
                        supports_cod     = COALESCE(?, supports_cod),
                        is_active        = COALESCE(?, is_active)
                    WHERE shipping_method_id = ?;
                    """,
                    req.base_fee,
                    req.fee_per_kg,
                    req.max_weight_grams,
                    (1 if req.supports_cod else 0) if req.supports_cod is not None else None,
                    (1 if req.is_active else 0) if req.is_active is not None else None,
                    shipping_method_id,
                )
                if cur.rowcount == 0:
                    raise APIError(404, f"ShippingMethod {shipping_method_id} not found.")
                cur.execute(
                    "SELECT shipping_method_id, carrier_name, service_tier, base_fee, fee_per_kg, max_weight_grams, supports_cod, is_active FROM Ordering.ShippingMethod WHERE shipping_method_id = ?",
                    shipping_method_id,
                )
                return fetch_one_dict(cur)

    return run_trace("Admin Update ShippingMethod", sql, _work)


# ---------------------------------------------------------------------------
# FinanceAdmin: Platform Vouchers, Shop Payouts, Payments & Refunds
# ---------------------------------------------------------------------------

@router.get("/vouchers")
def admin_list_vouchers(admin: AdminContext = Depends(require_admin)):
    """List all platform and shop vouchers (FinanceAdmin / SuperAdmin)."""
    sql = f"EXECUTE AS {_principal(admin)} -> SELECT * FROM Promotion.Voucher"

    def _work():
        with get_conn() as conn:
            with as_admin_role(conn, admin.admin_role) as cur:
                cur.execute("""
                    SELECT voucher_id, issue_shop_id, created_by_admin_id, voucher_code,
                           discount_mode, discount_value, max_discount_cap, min_spend,
                           usage_quota, used_count, limit_per_user,
                           valid_start_timestamp, valid_end_timestamp, is_active
                    FROM Promotion.Voucher
                    ORDER BY voucher_id DESC
                """)
                return fetch_dicts(cur)

    return run_trace("Admin List Vouchers", sql, _work)


@router.post("/vouchers")
def admin_create_platform_voucher(req: PlatformVoucherCreateReq, admin: AdminContext = Depends(require_admin)):
    """Create a platform-wide voucher (satisfies CK_Voucher_IssuerXor: shop NULL, admin NOT NULL)."""
    code = req.voucher_code.strip().upper()
    sql = f"EXECUTE AS {_principal(admin)} -> INSERT INTO Promotion.Voucher (created_by_admin_id={admin.admin_id}, code='{code}')"

    def _work():
        with get_conn() as conn:
            with as_admin_role(conn, admin.admin_role) as cur:
                cur.execute(
                    """
                    INSERT INTO Promotion.Voucher (
                        issue_shop_id, created_by_admin_id, voucher_code, discount_mode,
                        discount_value, max_discount_cap, min_spend, usage_quota,
                        limit_per_user, valid_start_timestamp, valid_end_timestamp
                    )
                    VALUES (NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);
                    DECLARE @Vid BIGINT = SCOPE_IDENTITY();
                    SELECT voucher_id, issue_shop_id, created_by_admin_id, voucher_code,
                           discount_mode, discount_value, max_discount_cap, min_spend,
                           usage_quota, used_count, limit_per_user,
                           valid_start_timestamp, valid_end_timestamp, is_active
                    FROM Promotion.Voucher WHERE voucher_id = @Vid;
                    """,
                    admin.admin_id,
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

    return run_trace("Admin Create Platform Voucher", sql, _work)


@router.get("/payouts")
def admin_list_payouts(admin: AdminContext = Depends(require_admin)):
    """List Seller.ShopPayout queue with ShopWallet balances (FinanceAdmin / SuperAdmin)."""
    sql = f"EXECUTE AS {_principal(admin)} -> SELECT Seller.ShopPayout JOIN Seller.ShopWallet"

    def _work():
        with get_conn() as conn:
            with as_admin_role(conn, admin.admin_role) as cur:
                cur.execute("""
                    SELECT p.payout_id, p.shop_id, p.requested_by_user_id,
                           p.reviewed_by_admin_id, p.payout_amount,
                           p.external_transfer_ref, p.payout_status,
                           p.requested_timestamp, p.processed_timestamp,
                           w.available_balance, w.payout_bank_name, w.payout_account_masked
                    FROM Seller.ShopPayout p
                    INNER JOIN Seller.ShopWallet w ON w.shop_id = p.shop_id
                    ORDER BY CASE p.payout_status WHEN 'Requested' THEN 0 WHEN 'Approved' THEN 1 ELSE 2 END, p.payout_id DESC
                """)
                return fetch_dicts(cur)

    return run_trace("Admin List Shop Payouts", sql, _work)


@router.post("/payouts/{payout_id}/review")
def admin_review_payout(
    payout_id: int,
    req: PayoutReviewReq,
    admin: AdminContext = Depends(require_admin),
):
    """Approve, Transfer, or Reject a ShopPayout via Seller.usp_ReviewShopPayout (SP 19)."""
    sql = (
        f"EXECUTE AS {_principal(admin)} -> EXEC Seller.usp_ReviewShopPayout "
        f"@PayoutId={payout_id}, @AdminId={admin.admin_id}, @Decision='{req.decision}'"
    )

    def _work():
        with get_conn() as conn:
            with as_admin_role(conn, admin.admin_role) as cur:
                cur.execute(
                    """
                    EXEC Seller.usp_ReviewShopPayout
                        @PayoutId            = ?,
                        @AdminId             = ?,
                        @Decision            = ?,
                        @ExternalTransferRef = ?;
                    SELECT p.payout_id, p.shop_id, p.payout_amount, p.payout_status,
                           p.reviewed_by_admin_id, p.external_transfer_ref, p.processed_timestamp,
                           w.available_balance AS shop_wallet_balance
                    FROM Seller.ShopPayout p
                    INNER JOIN Seller.ShopWallet w ON w.shop_id = p.shop_id
                    WHERE p.payout_id = ?;
                    """,
                    payout_id,
                    admin.admin_id,
                    req.decision,
                    req.external_transfer_ref,
                    payout_id,
                )
                return fetch_one_dict(cur)

    return run_trace("Seller.usp_ReviewShopPayout", sql, _work)


@router.get("/payments")
def admin_list_payments(
    limit: int = Query(50, ge=1, le=100),
    admin: AdminContext = Depends(require_admin),
):
    """List recent Ordering.Payment & Ordering.Refund ledger entries (FinanceAdmin / SuperAdmin)."""
    sql = f"EXECUTE AS {_principal(admin)} -> SELECT TOP ({limit}) Ordering.Payment, Ordering.Refund"

    def _work():
        with get_conn() as conn:
            with as_admin_role(conn, admin.admin_role) as cur:
                cur.execute(f"""
                    SELECT TOP ({limit})
                           payment_id, full_order_id, suborder_id, payment_method_type,
                           provider_name, payment_amount, payment_status,
                           external_transaction_ref, created_timestamp, processed_timestamp
                    FROM Ordering.Payment
                    ORDER BY payment_id DESC
                """)
                payments = fetch_dicts(cur)

                cur.execute(f"""
                    SELECT TOP ({limit})
                           refund_id, payment_id, suborder_id, return_request_id,
                           refund_method_type, refund_destination_note, trigger_type,
                           refund_amount, refund_status, created_timestamp, processed_timestamp
                    FROM Ordering.Refund
                    ORDER BY refund_id DESC
                """)
                refunds = fetch_dicts(cur)

                return {"payments": payments, "refunds": refunds}

    return run_trace("Admin List Payments & Refunds", sql, _work)


# ---------------------------------------------------------------------------
# SupportAdmin: Return Dispute Arbitration & Review Moderation
# ---------------------------------------------------------------------------

@router.get("/returns")
def admin_list_returns(
    status: str | None = None,
    admin: AdminContext = Depends(require_admin),
):
    """List return requests for SupportAdmin arbitration (SupportAdmin / SuperAdmin)."""
    sql = f"EXECUTE AS {_principal(admin)} -> SELECT Ordering.ReturnRequest JOIN OrderItem JOIN SubOrder"

    def _work():
        with get_conn() as conn:
            with as_admin_role(conn, admin.admin_role) as cur:
                if status:
                    cur.execute("""
                        SELECT rr.return_request_id, rr.order_item_id, oi.suborder_id,
                               so.shop_id, so.order_status AS suborder_status, so.settlement_status,
                               oi.snapshot_product_title, oi.snapshot_sku_code,
                               rr.return_quantity, rr.request_type, rr.reason_category,
                               rr.description, rr.requested_refund_amount, rr.approved_refund_amount,
                               rr.resolution_status, rr.arbitrated_by_admin_id, rr.resolution_note,
                               rr.created_timestamp, rr.resolved_timestamp
                        FROM Ordering.ReturnRequest rr
                        INNER JOIN Ordering.OrderItem oi
                            ON oi.order_item_id = rr.order_item_id AND oi.order_timestamp = rr.order_timestamp
                        INNER JOIN Ordering.SubOrder so
                            ON so.suborder_id = oi.suborder_id AND so.order_timestamp = oi.order_timestamp
                        WHERE rr.resolution_status = ?
                        ORDER BY rr.return_request_id DESC
                    """, status)
                else:
                    cur.execute("""
                        SELECT rr.return_request_id, rr.order_item_id, oi.suborder_id,
                               so.shop_id, so.order_status AS suborder_status, so.settlement_status,
                               oi.snapshot_product_title, oi.snapshot_sku_code,
                               rr.return_quantity, rr.request_type, rr.reason_category,
                               rr.description, rr.requested_refund_amount, rr.approved_refund_amount,
                               rr.resolution_status, rr.arbitrated_by_admin_id, rr.resolution_note,
                               rr.created_timestamp, rr.resolved_timestamp
                        FROM Ordering.ReturnRequest rr
                        INNER JOIN Ordering.OrderItem oi
                            ON oi.order_item_id = rr.order_item_id AND oi.order_timestamp = rr.order_timestamp
                        INNER JOIN Ordering.SubOrder so
                            ON so.suborder_id = oi.suborder_id AND so.order_timestamp = oi.order_timestamp
                        ORDER BY CASE rr.resolution_status WHEN 'EscalatedToAdmin' THEN 0 ELSE 1 END, rr.return_request_id DESC
                    """)
                return fetch_dicts(cur)

    return run_trace("Admin List Return Disputes", sql, _work)


@router.post("/returns/{return_request_id}/arbitrate")
def admin_arbitrate_return(
    return_request_id: int,
    req: ReturnArbitrateReq,
    admin: AdminContext = Depends(require_admin),
):
    """Arbitrate an EscalatedToAdmin return dispute via Ordering.usp_ArbitrateReturnRequest (SP 18)."""
    sql = (
        f"EXECUTE AS {_principal(admin)} -> EXEC Ordering.usp_ArbitrateReturnRequest "
        f"@ReturnRequestId={return_request_id}, @AdminId={admin.admin_id}, @Decision='{req.decision}'"
    )

    def _work():
        with get_conn() as conn:
            with as_admin_role(conn, admin.admin_role) as cur:
                cur.execute(
                    """
                    EXEC Ordering.usp_ArbitrateReturnRequest
                        @ReturnRequestId       = ?,
                        @AdminId               = ?,
                        @Decision              = ?,
                        @ApprovedRefundAmount  = ?,
                        @ResolutionNote        = ?,
                        @RefundMethodType      = ?,
                        @RefundDestinationNote = ?;
                    SELECT return_request_id, resolution_status, approved_refund_amount,
                           arbitrated_by_admin_id, resolution_note, resolved_timestamp
                    FROM Ordering.ReturnRequest
                    WHERE return_request_id = ?;
                    """,
                    return_request_id,
                    admin.admin_id,
                    req.decision,
                    req.approved_refund_amount,
                    req.resolution_note,
                    req.refund_method_type,
                    req.refund_destination_note,
                    return_request_id,
                )
                return fetch_one_dict(cur)

    return run_trace("Ordering.usp_ArbitrateReturnRequest", sql, _work)


@router.get("/reviews")
def admin_list_reviews(admin: AdminContext = Depends(require_admin)):
    """List reviews for SupportAdmin moderation (SupportAdmin / SuperAdmin)."""
    sql = f"EXECUTE AS {_principal(admin)} -> SELECT Ordering.Review JOIN OrderItem JOIN SubOrder"

    def _work():
        with get_conn() as conn:
            with as_admin_role(conn, admin.admin_role) as cur:
                cur.execute("""
                    SELECT r.review_id, r.order_item_id, oi.suborder_id, so.shop_id,
                           oi.snapshot_product_title, oi.snapshot_sku_code,
                           r.rating, r.comment, r.seller_reply,
                           r.is_hidden_by_admin, r.created_timestamp
                    FROM Ordering.Review r
                    INNER JOIN Ordering.OrderItem oi
                        ON oi.order_item_id = r.order_item_id AND oi.order_timestamp = r.order_timestamp
                    INNER JOIN Ordering.SubOrder so
                        ON so.suborder_id = oi.suborder_id AND so.order_timestamp = oi.order_timestamp
                    ORDER BY r.review_id DESC
                """)
                return fetch_dicts(cur)

    return run_trace("Admin List Reviews", sql, _work)


@router.patch("/reviews/{review_id}/moderate")
def admin_moderate_review(
    review_id: int,
    req: ReviewModerateReq,
    admin: AdminContext = Depends(require_admin),
):
    """Hide or restore a review (auto-updates Indexed Views vw_ProductRatingSummary & vw_ShopRatingSummary)."""
    sql = f"EXECUTE AS {_principal(admin)} -> UPDATE Ordering.Review SET is_hidden_by_admin={int(req.is_hidden_by_admin)} WHERE review_id={review_id}"

    def _work():
        with get_conn() as conn:
            with as_admin_role(conn, admin.admin_role) as cur:
                cur.execute(
                    "UPDATE Ordering.Review SET is_hidden_by_admin = ? WHERE review_id = ?",
                    1 if req.is_hidden_by_admin else 0,
                    review_id,
                )
                if cur.rowcount == 0:
                    raise APIError(404, f"Review {review_id} not found.")
                cur.execute(
                    "SELECT review_id, order_item_id, rating, comment, is_hidden_by_admin FROM Ordering.Review WHERE review_id = ?",
                    review_id,
                )
                return fetch_one_dict(cur)

    return run_trace("Admin Moderate Review (Updates Indexed Views)", sql, _work)


# ---------------------------------------------------------------------------
# FR-11: SQL Enterprise Analytics (Indexed Views, HIERARCHYID, Temporal, $PARTITION)
# ---------------------------------------------------------------------------

@router.get("/analytics")
def admin_sql_analytics(admin: AdminContext = Depends(require_admin)):
    """Run all 5 SQL Server enterprise analytics queries (NOEXPAND, HIERARCHYID, Temporal, $PARTITION)."""
    sql = "5 Enterprise SQL Analytics (vw_*RatingSummary WITH NOEXPAND, HIERARCHYID, FOR SYSTEM_TIME ALL, $PARTITION)"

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
                SELECT s.shop_id, s.shop_name, s.status,
                       ISNULL(srs.review_count, 0) AS review_count,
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
                SELECT TOP (25) variant_id, sku_code, base_price, sale_price, valid_from, valid_to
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
                "requestedBy": {"admin_id": admin.admin_id, "admin_role": admin.admin_role},
                "topRatedProducts": top_products,
                "shopSummary": shop_summary,
                "categoryRollups": category_rollups,
                "temporalPriceHistory": temporal_history,
                "partitionDistribution": partitions,
            }

    return run_trace("Admin SQL Analytics (NOEXPAND / Temporal / $PARTITION)", sql, _work)
