"""
Buyer Portal APIs (FR-01 through FR-05):
- Profile, Seller KYC onboarding (`[Identity].usp_SubmitSellerKycAndShop`)
- UserAddress CRUD (hard DELETE safe because SubOrder freezes JSON snapshots)
- UserPaymentMethod CRUD (soft DELETE `is_deleted=1` to protect Payment FK)
- Vouchers (`Promotion.usp_ClaimVoucher`)
- Cart (`Ordering.CartItem`)
- Multi-Shop Checkout (`Ordering.usp_Checkout`), Payment confirm
  (`Ordering.usp_ConfirmPayment`), Cancel/Expire (`Ordering.usp_ExpireOrCancelUnpaidOrder`)
- Orders, Complete (`Ordering.usp_CompleteSubOrder`), Verified Review
  (`Ordering.usp_SubmitReview`), Return Request (`Ordering.usp_CreateReturnRequest`)
"""

from __future__ import annotations

import json
from typing import Any

from fastapi import APIRouter, Depends, Query

from ..db import APIError, fetch_dicts, fetch_one_dict, get_conn, run_trace
from ..deps import BuyerContext, require_buyer
from ..schemas.buyer import (
    CartItemPatchReq,
    CartItemUpsertReq,
    CheckoutReq,
    OrderCancelReq,
    PaymentConfirmReq,
    PaymentMethodCreateReq,
    ProfileUpdateReq,
    ReturnCreateReq,
    ReviewSubmitReq,
    SellerKycApplyReq,
    UserAddressCreateReq,
    UserAddressUpdateReq,
    VoucherClaimReq,
)

router = APIRouter(prefix="/api/buyer", tags=["Buyer Portal"])


# ---------------------------------------------------------------------------
# FR-01: Profile, KYC Onboarding, Addresses & Saved Payment Methods
# ---------------------------------------------------------------------------

@router.get("/profile")
def get_buyer_profile(buyer: BuyerContext = Depends(require_buyer)):
    """Load buyer account profile, optional 0..1 Seller KYC status, and shop affiliations."""
    sql = f"SELECT [Identity].[User] LEFT JOIN [Identity].UserPersonalInfo WHERE user_id={buyer.user_id}"

    def _work():
        with get_conn() as conn:
            cur = conn.cursor()
            cur.execute("""
                SELECT u.user_id, u.user_name, u.email_address, u.phone_number,
                       u.gender, u.dob, u.profile_img_key, u.account_status,
                       u.created_timestamp, u.updated_timestamp,
                       upi.nationality, upi.legal_full_name, upi.id_type,
                       upi.national_id_number, upi.permanent_address,
                       upi.kyc_status, upi.verified_by_admin_id, upi.verified_timestamp
                FROM [Identity].[User] u
                LEFT JOIN [Identity].UserPersonalInfo upi ON upi.user_id = u.user_id
                WHERE u.user_id = ?
            """, buyer.user_id)
            profile = fetch_one_dict(cur)

            cur.execute("""
                SELECT sm.shop_id, s.shop_name, s.shop_slug, s.status, sm.staff_role
                FROM Seller.ShopMember sm
                INNER JOIN Seller.Shop s ON s.shop_id = sm.shop_id
                WHERE sm.user_id = ? AND sm.is_active = 1
                ORDER BY sm.shop_id
            """, buyer.user_id)
            shops = fetch_dicts(cur)

            return {"profile": profile, "shops": shops}

    return run_trace("Load Buyer Profile & KYC", sql, _work)


@router.patch("/profile")
def update_buyer_profile(req: ProfileUpdateReq, buyer: BuyerContext = Depends(require_buyer)):
    """Update buyer profile fields."""
    sql = f"UPDATE [Identity].[User] WHERE user_id={buyer.user_id}"

    def _work():
        with get_conn() as conn:
            cur = conn.cursor()
            cur.execute("""
                UPDATE [Identity].[User]
                SET phone_number      = COALESCE(?, phone_number),
                    gender            = COALESCE(?, gender),
                    dob               = COALESCE(?, dob),
                    profile_img_key   = COALESCE(?, profile_img_key),
                    updated_timestamp = SYSDATETIME()
                WHERE user_id = ?
            """, req.phone_number, req.gender, req.dob, req.profile_img_key, buyer.user_id)
            cur.execute("""
                SELECT user_id, user_name, email_address, phone_number,
                       gender, dob, profile_img_key, updated_timestamp
                FROM [Identity].[User]
                WHERE user_id = ?
            """, buyer.user_id)
            return fetch_one_dict(cur)

    return run_trace("Update Buyer Profile", sql, _work)


@router.post("/seller-kyc")
def submit_seller_kyc(req: SellerKycApplyReq, buyer: BuyerContext = Depends(require_buyer)):
    """Apply to become a Seller via [Identity].usp_SubmitSellerKycAndShop (SP 11)."""
    sql = f"EXEC [Identity].usp_SubmitSellerKycAndShop @UserId={buyer.user_id}, @ShopSlug='{req.shop_slug}'"

    def _work():
        with get_conn() as conn:
            cur = conn.cursor()
            cur.execute(
                """
                DECLARE @ShopId BIGINT;
                EXEC [Identity].usp_SubmitSellerKycAndShop
                    @UserId            = ?,
                    @Nationality       = ?,
                    @LegalFullName     = ?,
                    @IdType            = ?,
                    @NationalIdNumber  = ?,
                    @IdFrontImgKey     = ?,
                    @IdBackImgKey      = ?,
                    @PermanentAddress  = ?,
                    @ShopName          = ?,
                    @ShopSlug          = ?,
                    @ShopDescription   = ?,
                    @CountryId         = ?,
                    @WarehouseProvince = ?,
                    @WarehouseDistrict = ?,
                    @WarehouseDetail   = ?,
                    @WarehousePhone    = ?,
                    @ShopId            = @ShopId OUTPUT;
                SELECT s.shop_id, s.shop_name, s.shop_slug, s.status AS shop_status,
                       upi.kyc_status
                FROM Seller.Shop s
                INNER JOIN [Identity].UserPersonalInfo upi ON upi.user_id = ?
                WHERE s.shop_id = @ShopId;
                """,
                buyer.user_id,
                req.nationality,
                req.legal_full_name,
                req.id_type,
                req.national_id_number,
                req.id_front_img_key,
                req.id_back_img_key,
                req.permanent_address,
                req.shop_name,
                req.shop_slug,
                req.shop_description,
                req.country_id,
                req.warehouse_province,
                req.warehouse_district,
                req.warehouse_detail,
                req.warehouse_phone,
                buyer.user_id,
            )
            return fetch_one_dict(cur)

    return run_trace("[Identity].usp_SubmitSellerKycAndShop", sql, _work)


@router.get("/addresses")
def list_addresses(buyer: BuyerContext = Depends(require_buyer)):
    """List buyer delivery addresses."""
    sql = f"SELECT * FROM [Identity].UserAddress WHERE user_id={buyer.user_id}"

    def _work():
        with get_conn() as conn:
            cur = conn.cursor()
            cur.execute("""
                SELECT ua.address_id, ua.user_id, ua.country_id, c.country_name,
                       ua.recipient_full_name, ua.phone_number,
                       ua.region_province, ua.district_ward, ua.detail_address,
                       ua.postal_code, ua.label, ua.is_default
                FROM [Identity].UserAddress ua
                INNER JOIN [Identity].Country c ON c.country_id = ua.country_id
                WHERE ua.user_id = ?
                ORDER BY ua.is_default DESC, ua.address_id DESC
            """, buyer.user_id)
            return fetch_dicts(cur)

    return run_trace("List Buyer Addresses", sql, _work)


@router.post("/addresses")
def create_address(req: UserAddressCreateReq, buyer: BuyerContext = Depends(require_buyer)):
    """Add a delivery address (respecting UX_UserAddress_Default filtered unique index)."""
    sql = f"INSERT INTO [Identity].UserAddress (user_id={buyer.user_id}, is_default={int(req.is_default)})"

    def _work():
        with get_conn() as conn:
            cur = conn.cursor()
            cur.execute(
                """
                SET XACT_ABORT ON;
                BEGIN TRAN;
                IF ? = 1
                    UPDATE [Identity].UserAddress SET is_default = 0 WHERE user_id = ? AND is_default = 1;
                INSERT INTO [Identity].UserAddress (
                    user_id, country_id, recipient_full_name, phone_number,
                    region_province, district_ward, detail_address, postal_code, label, is_default
                )
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?);
                DECLARE @NewId BIGINT = SCOPE_IDENTITY();
                COMMIT;
                SELECT address_id, user_id, country_id, recipient_full_name, phone_number,
                       region_province, district_ward, detail_address, postal_code, label, is_default
                FROM [Identity].UserAddress WHERE address_id = @NewId;
                """,
                1 if req.is_default else 0,
                buyer.user_id,
                buyer.user_id,
                req.country_id,
                req.recipient_full_name,
                req.phone_number,
                req.region_province,
                req.district_ward,
                req.detail_address,
                req.postal_code,
                req.label,
                1 if req.is_default else 0,
            )
            return fetch_one_dict(cur)

    return run_trace("Create Buyer Address", sql, _work)


@router.patch("/addresses/{address_id}")
def update_address(
    address_id: int,
    req: UserAddressUpdateReq,
    buyer: BuyerContext = Depends(require_buyer),
):
    """Update an existing buyer delivery address (including switching default atomically)."""
    sql = f"UPDATE [Identity].UserAddress WHERE address_id={address_id} AND user_id={buyer.user_id}"

    def _work():
        with get_conn() as conn:
            cur = conn.cursor()
            cur.execute(
                "SELECT address_id FROM [Identity].UserAddress WHERE address_id = ? AND user_id = ?",
                address_id,
                buyer.user_id,
            )
            if not cur.fetchone():
                raise APIError(404, f"Address {address_id} not found.")

            cur.execute(
                """
                SET XACT_ABORT ON;
                BEGIN TRAN;
                IF ? = 1
                    UPDATE [Identity].UserAddress SET is_default = 0 WHERE user_id = ? AND address_id <> ? AND is_default = 1;
                UPDATE [Identity].UserAddress
                SET recipient_full_name = COALESCE(?, recipient_full_name),
                    phone_number        = COALESCE(?, phone_number),
                    region_province     = COALESCE(?, region_province),
                    district_ward       = COALESCE(?, district_ward),
                    detail_address      = COALESCE(?, detail_address),
                    postal_code         = COALESCE(?, postal_code),
                    label               = COALESCE(?, label),
                    is_default          = COALESCE(?, is_default)
                WHERE address_id = ? AND user_id = ?;
                COMMIT;
                SELECT address_id, user_id, country_id, recipient_full_name, phone_number,
                       region_province, district_ward, detail_address, postal_code, label, is_default
                FROM [Identity].UserAddress WHERE address_id = ?;
                """,
                1 if req.is_default else 0,
                buyer.user_id,
                address_id,
                req.recipient_full_name,
                req.phone_number,
                req.region_province,
                req.district_ward,
                req.detail_address,
                req.postal_code,
                req.label,
                (1 if req.is_default else 0) if req.is_default is not None else None,
                address_id,
                buyer.user_id,
                address_id,
            )
            return fetch_one_dict(cur)

    return run_trace("Update Buyer Address", sql, _work)


@router.delete("/addresses/{address_id}")
def delete_address(address_id: int, buyer: BuyerContext = Depends(require_buyer)):
    """Hard-delete a buyer address (safe because Ordering.SubOrder freezes JSON snapshots)."""
    sql = f"DELETE FROM [Identity].UserAddress WHERE address_id={address_id} AND user_id={buyer.user_id}"

    def _work():
        with get_conn() as conn:
            cur = conn.cursor()
            cur.execute(
                "DELETE FROM [Identity].UserAddress WHERE address_id = ? AND user_id = ?",
                address_id,
                buyer.user_id,
            )
            if cur.rowcount == 0:
                raise APIError(404, f"Address {address_id} not found.")
            return {"deleted": True, "addressId": address_id}

    return run_trace("Hard-Delete Buyer Address", sql, _work)


@router.get("/payment-methods")
def list_payment_methods(buyer: BuyerContext = Depends(require_buyer)):
    """List buyer's non-deleted saved payment methods (PCI-DSS tokenized/masked)."""
    sql = f"SELECT * FROM [Identity].UserPaymentMethod WHERE user_id={buyer.user_id} AND is_deleted = 0"

    def _work():
        with get_conn() as conn:
            cur = conn.cursor()
            cur.execute("""
                SELECT user_payment_method_id, user_id, method_type, provider_name,
                       account_display, holder_name, expiry_month, expiry_year,
                       is_default, created_timestamp
                FROM [Identity].UserPaymentMethod
                WHERE user_id = ? AND is_deleted = 0
                ORDER BY is_default DESC, user_payment_method_id DESC
            """, buyer.user_id)
            return fetch_dicts(cur)

    return run_trace("List Saved Payment Methods", sql, _work)


@router.post("/payment-methods")
def create_payment_method(req: PaymentMethodCreateReq, buyer: BuyerContext = Depends(require_buyer)):
    """Save a tokenized payment method (respecting UX_UserPaymentMethod_Default)."""
    sql = f"INSERT INTO [Identity].UserPaymentMethod (user_id={buyer.user_id}, method_type='{req.method_type}')"

    def _work():
        with get_conn() as conn:
            cur = conn.cursor()
            cur.execute(
                """
                SET XACT_ABORT ON;
                BEGIN TRAN;
                IF ? = 1
                    UPDATE [Identity].UserPaymentMethod
                    SET is_default = 0
                    WHERE user_id = ? AND is_default = 1 AND is_deleted = 0;
                INSERT INTO [Identity].UserPaymentMethod (
                    user_id, method_type, provider_name, gateway_token,
                    account_display, holder_name, expiry_month, expiry_year, is_default
                )
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?);
                DECLARE @NewId BIGINT = SCOPE_IDENTITY();
                COMMIT;
                SELECT user_payment_method_id, user_id, method_type, provider_name,
                       account_display, holder_name, expiry_month, expiry_year, is_default
                FROM [Identity].UserPaymentMethod WHERE user_payment_method_id = @NewId;
                """,
                1 if req.is_default else 0,
                buyer.user_id,
                buyer.user_id,
                req.method_type,
                req.provider_name,
                req.gateway_token,
                req.account_display,
                req.holder_name,
                req.expiry_month,
                req.expiry_year,
                1 if req.is_default else 0,
            )
            return fetch_one_dict(cur)

    return run_trace("Add Saved Payment Method", sql, _work)


@router.delete("/payment-methods/{payment_method_id}")
def soft_delete_payment_method(payment_method_id: int, buyer: BuyerContext = Depends(require_buyer)):
    """Soft-delete a saved payment method (`is_deleted = 1`) to preserve Ordering.Payment FK."""
    sql = f"UPDATE [Identity].UserPaymentMethod SET is_deleted=1, is_default=0 WHERE user_payment_method_id={payment_method_id}"

    def _work():
        with get_conn() as conn:
            cur = conn.cursor()
            cur.execute(
                """
                UPDATE [Identity].UserPaymentMethod
                SET is_deleted = 1, is_default = 0
                WHERE user_payment_method_id = ? AND user_id = ? AND is_deleted = 0
                """,
                payment_method_id,
                buyer.user_id,
            )
            if cur.rowcount == 0:
                raise APIError(404, f"Payment method {payment_method_id} not found.")
            return {"softDeleted": True, "userPaymentMethodId": payment_method_id}

    return run_trace("Soft-Delete Payment Method", sql, _work)


# ---------------------------------------------------------------------------
# FR-03: Vouchers & Cart
# ---------------------------------------------------------------------------

@router.get("/vouchers")
def list_buyer_vouchers(buyer: BuyerContext = Depends(require_buyer)):
    """Return active marketplace vouchers and buyer's claimed UserVoucher wallet."""
    sql = f"SELECT Promotion.Voucher + Promotion.UserVoucher WHERE user_id={buyer.user_id}"

    def _work():
        with get_conn() as conn:
            cur = conn.cursor()
            cur.execute("""
                SELECT v.voucher_id, v.voucher_code, v.issue_shop_id, s.shop_name,
                       CASE WHEN v.issue_shop_id IS NULL THEN 'Platform' ELSE 'Shop' END AS scope,
                       v.discount_mode, v.discount_value, v.max_discount_cap,
                       v.min_spend, v.usage_quota, v.used_count, v.limit_per_user,
                       v.valid_start_timestamp, v.valid_end_timestamp
                FROM Promotion.Voucher v
                LEFT JOIN Seller.Shop s ON s.shop_id = v.issue_shop_id
                WHERE v.is_active = 1
                  AND SYSDATETIME() BETWEEN v.valid_start_timestamp AND v.valid_end_timestamp
                ORDER BY v.issue_shop_id, v.voucher_id
            """)
            available = fetch_dicts(cur)

            cur.execute("""
                SELECT uv.user_voucher_id, uv.voucher_id, v.voucher_code,
                       v.issue_shop_id, s.shop_name,
                       CASE WHEN v.issue_shop_id IS NULL THEN 'Platform' ELSE 'Shop' END AS scope,
                       v.discount_mode, v.discount_value, v.max_discount_cap,
                       v.min_spend, uv.usage_status, uv.claimed_timestamp, uv.used_timestamp
                FROM Promotion.UserVoucher uv
                INNER JOIN Promotion.Voucher v ON v.voucher_id = uv.voucher_id
                LEFT JOIN Seller.Shop s ON s.shop_id = v.issue_shop_id
                WHERE uv.user_id = ?
                ORDER BY uv.user_voucher_id DESC
            """, buyer.user_id)
            claimed = fetch_dicts(cur)

            return {"available": available, "claimed": claimed}

    return run_trace("List Buyer Vouchers", sql, _work)


@router.post("/vouchers/claim")
def claim_voucher(req: VoucherClaimReq, buyer: BuyerContext = Depends(require_buyer)):
    """Claim a voucher via Promotion.usp_ClaimVoucher (SP 7)."""
    code = req.voucher_code.strip().upper()
    sql = f"EXEC Promotion.usp_ClaimVoucher @UserId={buyer.user_id}, @VoucherCode='{code}'"

    def _work():
        with get_conn() as conn:
            cur = conn.cursor()
            cur.execute(
                """
                DECLARE @UvId BIGINT;
                EXEC Promotion.usp_ClaimVoucher
                    @UserId = ?,
                    @VoucherCode = ?,
                    @UserVoucherId = @UvId OUTPUT;
                SELECT uv.user_voucher_id, v.voucher_code, v.discount_mode,
                       v.discount_value, uv.usage_status, uv.claimed_timestamp
                FROM Promotion.UserVoucher uv
                INNER JOIN Promotion.Voucher v ON v.voucher_id = uv.voucher_id
                WHERE uv.user_voucher_id = @UvId;
                """,
                buyer.user_id,
                code,
            )
            return fetch_one_dict(cur)

    return run_trace("Promotion.usp_ClaimVoucher", sql, _work)


@router.get("/cart")
def get_cart(buyer: BuyerContext = Depends(require_buyer)):
    """Load buyer's CartItem rows with shop grouping, effective flash pricing, and stock."""
    sql = f"SELECT Ordering.CartItem JOIN ProductVariant JOIN Product JOIN Shop (buyer_id={buyer.user_id})"

    def _work():
        with get_conn() as conn:
            cur = conn.cursor()
            cur.execute("""
                SELECT ci.variant_id, ci.quantity, ci.is_selected,
                       p.product_id, p.product_title, p.thumbnail_img_key,
                       s.shop_id, s.shop_name, s.shop_slug,
                       pv.sku_code, pv.option_summary, pv.base_price, pv.sale_price,
                       fsi.flash_item_id, fsi.flash_price,
                       COALESCE(fsi.flash_price, pv.sale_price) AS effective_unit_price,
                       CAST(COALESCE(fsi.flash_price, pv.sale_price) * ci.quantity AS DECIMAL(18,2)) AS line_subtotal,
                       (pv.stock_on_hand - pv.stock_reserved) AS available_stock,
                       pv.weight_grams
                FROM Ordering.CartItem ci
                INNER JOIN Catalog.ProductVariant pv ON pv.variant_id = ci.variant_id
                INNER JOIN Catalog.Product p ON p.product_id = pv.product_id
                INNER JOIN Seller.Shop s ON s.shop_id = p.shop_id
                OUTER APPLY (
                    SELECT TOP (1) f.flash_item_id, f.flash_price
                    FROM Promotion.FlashSaleItem f
                    INNER JOIN Promotion.FlashSaleCampaign c ON c.campaign_id = f.campaign_id
                    WHERE f.variant_id = pv.variant_id
                      AND f.approval_status = 'Approved'
                      AND c.status = 'Active'
                      AND SYSDATETIME() BETWEEN c.start_time AND c.end_time
                      AND f.sold_count < f.allocated_stock
                    ORDER BY f.flash_price ASC
                ) fsi
                WHERE ci.buyer_id = ?
                ORDER BY s.shop_id, ci.variant_id
            """, buyer.user_id)
            return fetch_dicts(cur)

    return run_trace("Load Buyer Cart", sql, _work)


@router.post("/cart/items")
def add_cart_item(req: CartItemUpsertReq, buyer: BuyerContext = Depends(require_buyer)):
    """Add or increment a variant in Ordering.CartItem."""
    sql = f"UPSERT Ordering.CartItem (buyer_id={buyer.user_id}, variant_id={req.variant_id}, qty+={req.quantity})"

    def _work():
        with get_conn() as conn:
            cur = conn.cursor()
            cur.execute(
                """
                UPDATE Ordering.CartItem
                SET quantity = quantity + ?,
                    is_selected = ?,
                    updated_timestamp = SYSDATETIME()
                WHERE buyer_id = ? AND variant_id = ?;
                IF @@ROWCOUNT = 0
                    INSERT INTO Ordering.CartItem (buyer_id, variant_id, quantity, is_selected)
                    VALUES (?, ?, ?, ?);
                SELECT buyer_id, variant_id, quantity, is_selected
                FROM Ordering.CartItem
                WHERE buyer_id = ? AND variant_id = ?;
                """,
                req.quantity,
                1 if req.is_selected else 0,
                buyer.user_id,
                req.variant_id,
                buyer.user_id,
                req.variant_id,
                req.quantity,
                1 if req.is_selected else 0,
                buyer.user_id,
                req.variant_id,
            )
            return fetch_one_dict(cur)

    return run_trace("Add Cart Item", sql, _work)


@router.patch("/cart/items/{variant_id}")
def update_cart_item(
    variant_id: int,
    req: CartItemPatchReq,
    buyer: BuyerContext = Depends(require_buyer),
):
    """Update quantity or selection flag on CartItem (CHECK quantity > 0 enforced by SQL Server)."""
    sql = f"UPDATE Ordering.CartItem WHERE buyer_id={buyer.user_id} AND variant_id={variant_id}"

    def _work():
        with get_conn() as conn:
            cur = conn.cursor()
            cur.execute(
                """
                UPDATE Ordering.CartItem
                SET quantity = COALESCE(?, quantity),
                    is_selected = COALESCE(?, is_selected),
                    updated_timestamp = SYSDATETIME()
                WHERE buyer_id = ? AND variant_id = ?;
                """,
                req.quantity,
                (1 if req.is_selected else 0) if req.is_selected is not None else None,
                buyer.user_id,
                variant_id,
            )
            if cur.rowcount == 0:
                raise APIError(404, f"Cart item for variant_id={variant_id} not found.")
            cur.execute(
                "SELECT buyer_id, variant_id, quantity, is_selected FROM Ordering.CartItem WHERE buyer_id = ? AND variant_id = ?",
                buyer.user_id,
                variant_id,
            )
            return fetch_one_dict(cur)

    return run_trace("Update Cart Item", sql, _work)


@router.delete("/cart/items/{variant_id}")
def remove_cart_item(variant_id: int, buyer: BuyerContext = Depends(require_buyer)):
    """Remove an item from Ordering.CartItem."""
    sql = f"DELETE FROM Ordering.CartItem WHERE buyer_id={buyer.user_id} AND variant_id={variant_id}"

    def _work():
        with get_conn() as conn:
            cur = conn.cursor()
            cur.execute(
                "DELETE FROM Ordering.CartItem WHERE buyer_id = ? AND variant_id = ?",
                buyer.user_id,
                variant_id,
            )
            if cur.rowcount == 0:
                raise APIError(404, f"Cart item for variant_id={variant_id} not found.")
            return {"deleted": True, "variantId": variant_id}

    return run_trace("Remove Cart Item", sql, _work)


# ---------------------------------------------------------------------------
# FR-04: Checkout, Payment Confirmation, Cancel & Order History
# ---------------------------------------------------------------------------

@router.post("/checkout")
def checkout(req: CheckoutReq, buyer: BuyerContext = Depends(require_buyer)):
    """
    Execute Ordering.usp_Checkout (SP 1):
    - Multi-shop split (1 FullOrder -> N monthly-partitioned SubOrders)
    - Proportional platform voucher allocation + per-shop voucher & shipping options
    - Deadlock-safe ascending variant_id UPDLOCK stock reservation
    - 1 FullOrder-level Payment (online) or N SubOrder-level Payments (COD)
    """
    sql = (
        f"EXEC Ordering.usp_Checkout @BuyerId={buyer.user_id}, "
        f"@PaymentMethodType='{req.payment_method_type}', "
        f"@PlatformUserVoucherId={req.platform_user_voucher_id}"
    )

    def _work():
        with get_conn() as conn:
            cur = conn.cursor()

            addr_id = req.shipping_address_id
            if addr_id is None:
                cur.execute(
                    "SELECT TOP (1) address_id FROM [Identity].UserAddress WHERE user_id = ? ORDER BY is_default DESC, address_id ASC",
                    buyer.user_id,
                )
                row = cur.fetchone()
                if not row:
                    raise APIError(400, "No shipping address found for buyer.")
                addr_id = int(row[0])

            pay_method_id = req.user_payment_method_id
            if pay_method_id is None and req.payment_method_type in ("EWallet", "CreditCard", "DebitCard"):
                cur.execute(
                    """
                    SELECT TOP (1) user_payment_method_id
                    FROM [Identity].UserPaymentMethod
                    WHERE user_id = ? AND method_type = ? AND is_deleted = 0
                    ORDER BY is_default DESC, user_payment_method_id ASC
                    """,
                    buyer.user_id,
                    req.payment_method_type,
                )
                pm = cur.fetchone()
                pay_method_id = int(pm[0]) if pm else None

            default_sm_id = req.default_shipping_method_id
            if default_sm_id is None and not req.shop_options:
                cur.execute(
                    "SELECT TOP (1) shipping_method_id FROM Ordering.ShippingMethod WHERE is_active = 1 ORDER BY shipping_method_id"
                )
                sm = cur.fetchone()
                default_sm_id = int(sm[0]) if sm else None

            params: list[Any] = []
            tvp_sql = "DECLARE @Opts Ordering.ShopCheckoutOptionType;\n"
            if req.shop_options:
                for opt in req.shop_options:
                    tvp_sql += (
                        "INSERT INTO @Opts (shop_id, shipping_method_id, shop_user_voucher_id) "
                        "VALUES (?, ?, ?);\n"
                    )
                    params.extend([opt.shop_id, opt.shipping_method_id, opt.shop_user_voucher_id])

            batch = (
                tvp_sql
                + """
                DECLARE @FoId BIGINT;
                EXEC Ordering.usp_Checkout
                    @BuyerId = ?,
                    @ShippingAddressId = ?,
                    @PaymentMethodType = ?,
                    @UserPaymentMethodId = ?,
                    @PlatformUserVoucherId = ?,
                    @DefaultShippingMethodId = ?,
                    @ShopOptions = @Opts,
                    @FullOrderId = @FoId OUTPUT;
                """
            )
            params.extend([
                buyer.user_id,
                addr_id,
                req.payment_method_type,
                pay_method_id,
                req.platform_user_voucher_id,
                default_sm_id,
            ])

            cur.execute(batch, *params)
            suborders = fetch_dicts(cur)
            fo_id = suborders[0]["full_order_id"] if suborders else None

            full_order = None
            payments: list[dict[str, Any]] = []
            inv_txns: list[dict[str, Any]] = []
            if fo_id is not None:
                cur.execute(
                    """
                    SELECT full_order_id, buyer_id, total_merchandise_amount, total_shipping_fee,
                           total_shop_discount, total_platform_discount, final_payable_amount,
                           payment_method_type, payment_status, checkout_timestamp
                    FROM Ordering.FullOrder WHERE full_order_id = ?
                    """,
                    fo_id,
                )
                full_order = fetch_one_dict(cur)

                cur.execute(
                    """
                    SELECT payment_id, full_order_id, suborder_id, payment_method_type,
                           provider_name, payment_amount, payment_status
                    FROM Ordering.Payment
                    WHERE full_order_id = ?
                    ORDER BY payment_id
                    """,
                    fo_id,
                )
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
                "fullOrder": full_order,
                "subOrders": suborders,
                "payments": payments,
                "inventoryTransactions": inv_txns,
            }

    return run_trace("Ordering.usp_Checkout", sql, _work)


@router.post("/payments/{payment_id}/confirm")
def confirm_payment(
    payment_id: int,
    req: PaymentConfirmReq | None = None,
    buyer: BuyerContext = Depends(require_buyer),
):
    """Confirm a pending Payment via Ordering.usp_ConfirmPayment (SP 2)."""
    ext_ref = (req.external_transaction_ref if req else None) or f"PAY_CONF_{payment_id}"
    sql = f"EXEC Ordering.usp_ConfirmPayment @PaymentId={payment_id}, @ExternalTransactionRef='{ext_ref}'"

    def _work():
        with get_conn() as conn:
            cur = conn.cursor()
            cur.execute(
                """
                SELECT fo.buyer_id
                FROM Ordering.Payment p
                INNER JOIN Ordering.FullOrder fo ON fo.full_order_id = p.full_order_id
                WHERE p.payment_id = ?
                """,
                payment_id,
            )
            owner = cur.fetchone()
            if not owner or int(owner[0]) != buyer.user_id:
                raise APIError(404, f"Payment {payment_id} not found for buyer.")

            cur.execute(
                "EXEC Ordering.usp_ConfirmPayment @PaymentId = ?, @ExternalTransactionRef = ?",
                payment_id,
                ext_ref,
            )
            cur.execute(
                """
                SELECT p.payment_id, p.full_order_id, p.suborder_id, p.payment_status,
                       p.external_transaction_ref, p.processed_timestamp,
                       fo.payment_status AS full_order_status
                FROM Ordering.Payment p
                INNER JOIN Ordering.FullOrder fo ON fo.full_order_id = p.full_order_id
                WHERE p.payment_id = ?
                """,
                payment_id,
            )
            return fetch_one_dict(cur)

    return run_trace("Ordering.usp_ConfirmPayment", sql, _work)


@router.post("/orders/{full_order_id}/cancel")
def cancel_unpaid_order(
    full_order_id: int,
    req: OrderCancelReq,
    buyer: BuyerContext = Depends(require_buyer),
):
    """Cancel or expire an Unpaid online FullOrder via Ordering.usp_ExpireOrCancelUnpaidOrder (SP 3)."""
    sql = f"EXEC Ordering.usp_ExpireOrCancelUnpaidOrder @FullOrderId={full_order_id}, @TargetStatus='{req.target_status}'"

    def _work():
        with get_conn() as conn:
            cur = conn.cursor()
            cur.execute(
                "SELECT buyer_id FROM Ordering.FullOrder WHERE full_order_id = ?",
                full_order_id,
            )
            row = cur.fetchone()
            if not row or int(row[0]) != buyer.user_id:
                raise APIError(404, f"FullOrder {full_order_id} not found for buyer.")

            cur.execute(
                """
                EXEC Ordering.usp_ExpireOrCancelUnpaidOrder
                    @FullOrderId = ?,
                    @TargetStatus = ?,
                    @ActorType = ?,
                    @ActorId = ?,
                    @ReasonNote = ?
                """,
                full_order_id,
                req.target_status,
                "Buyer" if req.target_status == "Cancelled" else "System",
                buyer.user_id if req.target_status == "Cancelled" else None,
                req.reason_note,
            )
            cur.execute(
                "SELECT full_order_id, payment_status FROM Ordering.FullOrder WHERE full_order_id = ?",
                full_order_id,
            )
            fo = fetch_one_dict(cur)
            cur.execute(
                "SELECT suborder_id, shop_id, order_status FROM Ordering.SubOrder WHERE full_order_id = ? ORDER BY suborder_id",
                full_order_id,
            )
            suborders = fetch_dicts(cur)
            return {"fullOrder": fo, "subOrders": suborders}

    return run_trace("Ordering.usp_ExpireOrCancelUnpaidOrder", sql, _work)


@router.get("/orders")
def list_buyer_orders(
    limit: int = Query(20, ge=1, le=50),
    buyer: BuyerContext = Depends(require_buyer),
):
    """List buyer's FullOrders with nested SubOrders, OrderItems, Payments, and StatusLogs."""
    sql = f"SELECT TOP ({limit}) FullOrder + SubOrder + OrderItem + Payment + OrderStatusLog WHERE buyer_id={buyer.user_id}"

    def _work():
        with get_conn() as conn:
            cur = conn.cursor()
            cur.execute(
                f"""
                SELECT TOP ({limit}) full_order_id, buyer_id, platform_user_voucher_id,
                       total_merchandise_amount, total_shipping_fee,
                       total_shop_discount, total_platform_discount,
                       final_payable_amount, payment_method_type,
                       payment_status, checkout_timestamp
                FROM Ordering.FullOrder
                WHERE buyer_id = ?
                ORDER BY full_order_id DESC
                """,
                buyer.user_id,
            )
            orders = fetch_dicts(cur)
            if not orders:
                return []

            fo_ids = [o["full_order_id"] for o in orders]
            ph = ",".join("?" for _ in fo_ids)

            cur.execute(
                f"""
                SELECT so.suborder_id, so.full_order_id, so.order_timestamp,
                       so.shop_id, s.shop_name, s.shop_slug,
                       so.merchandise_subtotal, so.shipping_fee,
                       so.shop_discount_amount, so.allocated_platform_discount,
                       so.buyer_paid_subtotal, so.commission_rate_snapshot,
                       so.net_seller_payout, so.settlement_status,
                       so.order_status, so.tracking_number,
                       so.shipping_address_snapshot_json, so.completed_timestamp
                FROM Ordering.SubOrder so
                INNER JOIN Seller.Shop s ON s.shop_id = so.shop_id
                WHERE so.full_order_id IN ({ph})
                ORDER BY so.suborder_id
                """,
                *fo_ids,
            )
            suborders = fetch_dicts(cur)

            cur.execute(
                f"""
                SELECT oi.order_item_id, oi.suborder_id, oi.variant_id, oi.quantity,
                       oi.snapshot_product_title, oi.snapshot_option_summary,
                       oi.snapshot_sku_code, oi.unit_price_at_purchase, oi.line_total,
                       r.review_id, r.rating AS review_rating
                FROM Ordering.OrderItem oi
                INNER JOIN Ordering.SubOrder so
                    ON so.suborder_id = oi.suborder_id AND so.order_timestamp = oi.order_timestamp
                LEFT JOIN Ordering.Review r
                    ON r.order_item_id = oi.order_item_id AND r.order_timestamp = oi.order_timestamp
                WHERE so.full_order_id IN ({ph})
                ORDER BY oi.order_item_id
                """,
                *fo_ids,
            )
            items = fetch_dicts(cur)

            cur.execute(
                f"""
                SELECT payment_id, full_order_id, suborder_id, payment_method_type,
                       provider_name, payment_amount, payment_status, external_transaction_ref
                FROM Ordering.Payment
                WHERE full_order_id IN ({ph})
                ORDER BY payment_id
                """,
                *fo_ids,
            )
            payments = fetch_dicts(cur)

            cur.execute(
                f"""
                SELECT osl.log_id, osl.suborder_id, osl.from_status, osl.to_status,
                       osl.actor_type, osl.actor_id, osl.reason_note, osl.changed_timestamp
                FROM Ordering.OrderStatusLog osl
                INNER JOIN Ordering.SubOrder so
                    ON so.suborder_id = osl.suborder_id AND so.order_timestamp = osl.order_timestamp
                WHERE so.full_order_id IN ({ph})
                ORDER BY osl.log_id
                """,
                *fo_ids,
            )
            logs = fetch_dicts(cur)

            items_by_so: dict[int, list] = {}
            for it in items:
                items_by_so.setdefault(it["suborder_id"], []).append(it)
            logs_by_so: dict[int, list] = {}
            for lg in logs:
                logs_by_so.setdefault(lg["suborder_id"], []).append(lg)
            so_by_fo: dict[int, list] = {}
            for so in suborders:
                so["items"] = items_by_so.get(so["suborder_id"], [])
                so["statusLogs"] = logs_by_so.get(so["suborder_id"], [])
                so_by_fo.setdefault(so["full_order_id"], []).append(so)
            pay_by_fo: dict[int, list] = {}
            for p in payments:
                pay_by_fo.setdefault(p["full_order_id"], []).append(p)

            for o in orders:
                o["subOrders"] = so_by_fo.get(o["full_order_id"], [])
                o["payments"] = pay_by_fo.get(o["full_order_id"], [])

            return orders

    return run_trace("List Buyer Orders", sql, _work)


@router.post("/suborders/{suborder_id}/complete")
def complete_suborder(suborder_id: int, buyer: BuyerContext = Depends(require_buyer)):
    """Confirm receipt & settle ShopWallet via Ordering.usp_CompleteSubOrder (SP 5)."""
    sql = f"EXEC Ordering.usp_CompleteSubOrder @SubOrderId={suborder_id}, @ActorType='Buyer', @ActorId={buyer.user_id}"

    def _work():
        with get_conn() as conn:
            cur = conn.cursor()
            cur.execute(
                """
                DECLARE @Ts DATETIME2(7), @OwnerId BIGINT;
                SELECT @Ts = so.order_timestamp, @OwnerId = fo.buyer_id
                FROM Ordering.SubOrder so
                INNER JOIN Ordering.FullOrder fo ON fo.full_order_id = so.full_order_id
                WHERE so.suborder_id = ?;

                IF @Ts IS NULL OR @OwnerId <> ?
                    THROW 50035, N'SubOrder not found for buyer.', 1;

                EXEC Ordering.usp_CompleteSubOrder
                    @SubOrderId = ?,
                    @OrderTimestamp = @Ts,
                    @ActorType = 'Buyer',
                    @ActorId = ?;

                SELECT suborder_id, shop_id, order_status, settlement_status,
                       net_seller_payout, completed_timestamp
                FROM Ordering.SubOrder
                WHERE suborder_id = ? AND order_timestamp = @Ts;
                """,
                suborder_id,
                buyer.user_id,
                suborder_id,
                buyer.user_id,
                suborder_id,
            )
            return fetch_one_dict(cur)

    return run_trace("Ordering.usp_CompleteSubOrder", sql, _work)


# ---------------------------------------------------------------------------
# FR-05: Verified Reviews & Return Requests
# ---------------------------------------------------------------------------

@router.post("/reviews")
def submit_review(req: ReviewSubmitReq, buyer: BuyerContext = Depends(require_buyer)):
    """Submit a verified 1:0..1 review via Ordering.usp_SubmitReview (SP 15)."""
    sql = f"EXEC Ordering.usp_SubmitReview @BuyerId={buyer.user_id}, @OrderItemId={req.order_item_id}, @Rating={req.rating}"
    media_json = json.dumps(req.media_keys) if req.media_keys else None

    def _work():
        with get_conn() as conn:
            cur = conn.cursor()
            cur.execute(
                """
                DECLARE @Ts DATETIME2(7), @RevId BIGINT;
                SELECT @Ts = order_timestamp FROM Ordering.OrderItem WHERE order_item_id = ?;
                IF @Ts IS NULL
                    THROW 50110, N'OrderItem not found or does not belong to buyer.', 1;

                EXEC Ordering.usp_SubmitReview
                    @BuyerId = ?,
                    @OrderItemId = ?,
                    @OrderTimestamp = @Ts,
                    @Rating = ?,
                    @Comment = ?,
                    @MediaKeysJson = ?,
                    @ReviewId = @RevId OUTPUT;

                SELECT review_id, order_item_id, rating, comment, media_keys_json, created_timestamp
                FROM Ordering.Review
                WHERE review_id = @RevId;
                """,
                req.order_item_id,
                buyer.user_id,
                req.order_item_id,
                req.rating,
                req.comment,
                media_json,
            )
            return fetch_one_dict(cur)

    return run_trace("Ordering.usp_SubmitReview", sql, _work)


@router.get("/returns")
def list_buyer_returns(buyer: BuyerContext = Depends(require_buyer)):
    """List buyer's return requests and associated refunds."""
    sql = f"SELECT Ordering.ReturnRequest LEFT JOIN Ordering.Refund WHERE buyer_id={buyer.user_id}"

    def _work():
        with get_conn() as conn:
            cur = conn.cursor()
            cur.execute("""
                SELECT rr.return_request_id, rr.order_item_id, oi.suborder_id,
                       s.shop_name, oi.snapshot_product_title, oi.snapshot_sku_code,
                       rr.return_quantity, rr.request_type, rr.reason_category,
                       rr.description, rr.requested_refund_amount, rr.approved_refund_amount,
                       rr.resolution_status, rr.resolution_note,
                       rr.created_timestamp, rr.resolved_timestamp,
                       rf.refund_id, rf.refund_amount, rf.refund_status
                FROM Ordering.ReturnRequest rr
                INNER JOIN Ordering.OrderItem oi
                    ON oi.order_item_id = rr.order_item_id AND oi.order_timestamp = rr.order_timestamp
                INNER JOIN Ordering.SubOrder so
                    ON so.suborder_id = oi.suborder_id AND so.order_timestamp = oi.order_timestamp
                INNER JOIN Ordering.FullOrder fo ON fo.full_order_id = so.full_order_id
                INNER JOIN Seller.Shop s ON s.shop_id = so.shop_id
                LEFT JOIN Ordering.Refund rf ON rf.return_request_id = rr.return_request_id
                WHERE fo.buyer_id = ?
                ORDER BY rr.return_request_id DESC
            """, buyer.user_id)
            return fetch_dicts(cur)

    return run_trace("List Buyer Return Requests", sql, _work)


@router.post("/returns")
def create_return_request(req: ReturnCreateReq, buyer: BuyerContext = Depends(require_buyer)):
    """Open a ReturnRequest via Ordering.usp_CreateReturnRequest (SP 8)."""
    sql = f"EXEC Ordering.usp_CreateReturnRequest @OrderItemId={req.order_item_id}, @ReturnQuantity={req.return_quantity}"
    evidence_json = json.dumps(req.evidence_media_keys) if req.evidence_media_keys else None

    def _work():
        with get_conn() as conn:
            cur = conn.cursor()
            cur.execute(
                """
                DECLARE @Ts DATETIME2(7), @OwnerId BIGINT, @RrId BIGINT;
                SELECT @Ts = oi.order_timestamp, @OwnerId = fo.buyer_id
                FROM Ordering.OrderItem oi
                INNER JOIN Ordering.SubOrder so
                    ON so.suborder_id = oi.suborder_id AND so.order_timestamp = oi.order_timestamp
                INNER JOIN Ordering.FullOrder fo ON fo.full_order_id = so.full_order_id
                WHERE oi.order_item_id = ?;

                IF @Ts IS NULL OR @OwnerId <> ?
                    THROW 50061, N'OrderItem not found for buyer.', 1;

                EXEC Ordering.usp_CreateReturnRequest
                    @OrderItemId = ?,
                    @OrderTimestamp = @Ts,
                    @ReturnQuantity = ?,
                    @RequestType = ?,
                    @ReasonCategory = ?,
                    @Description = ?,
                    @RequestedRefundAmount = ?,
                    @EvidenceMediaKeysJson = ?,
                    @ReturnRequestId = @RrId OUTPUT;

                SELECT return_request_id, order_item_id, return_quantity, request_type,
                       reason_category, requested_refund_amount, resolution_status, created_timestamp
                FROM Ordering.ReturnRequest
                WHERE return_request_id = @RrId;
                """,
                req.order_item_id,
                buyer.user_id,
                req.order_item_id,
                req.return_quantity,
                req.request_type,
                req.reason_category,
                req.description,
                req.requested_refund_amount,
                evidence_json,
            )
            return fetch_one_dict(cur)

    return run_trace("Ordering.usp_CreateReturnRequest", sql, _work)
