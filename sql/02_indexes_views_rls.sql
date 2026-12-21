/*
 * 02_indexes_views_rls.sql
 * Secondary/unique/filtered indexes, SCHEMABINDING indexed views,
 * conditional Full-Text Search, Admin Database Roles, and Seller Center RLS.
 *
 * Scope:
 *   - 45 non-PK DBML indexes (paired with 7 composite PKs from Phase 1 = 52 total)
 *   - All 7 secondary indexes on partitioned tables aligned on ps_MonthlyOrder
 *   - 2 SCHEMABINDING indexed views:
 *       Ordering.vw_ProductRatingSummary
 *       Ordering.vw_ShopRatingSummary
 *   - Conditional Full-Text catalog & indexes (runs when IsFullTextInstalled = 1)
 *   - 4 Admin DB Roles + role_seller_app + Seller.sp_SellerCenterRLS
 *
 * Usage:
 *   sqlcmd -S localhost -E -C -b -i sql\02_indexes_views_rls.sql
 */

USE EcommerceMarketplace;
GO

-- Required SET options for indexed views and filtered indexes
SET ANSI_NULLS ON;
SET ANSI_PADDING ON;
SET ANSI_WARNINGS ON;
SET ARITHABORT ON;
SET CONCAT_NULL_YIELDS_NULL ON;
SET QUOTED_IDENTIFIER ON;
SET NUMERIC_ROUNDABORT OFF;
GO

-- ============================================================================
-- SECTION A: 45 NON-PK SECONDARY, UNIQUE & FILTERED INDEXES
-- ============================================================================

-- Domain 1: [Identity].*
CREATE UNIQUE NONCLUSTERED INDEX UX_UserPersonalInfo_NationalId
    ON [Identity].UserPersonalInfo (nationality, id_type, national_id_number);
GO

CREATE NONCLUSTERED INDEX IX_UserAddress_User
    ON [Identity].UserAddress (user_id);
GO

CREATE UNIQUE NONCLUSTERED INDEX UX_UserAddress_Default
    ON [Identity].UserAddress (user_id)
    WHERE is_default = 1;
GO

CREATE NONCLUSTERED INDEX IX_UserPaymentMethod_UserActive
    ON [Identity].UserPaymentMethod (user_id, is_deleted);
GO

CREATE UNIQUE NONCLUSTERED INDEX UX_UserPaymentMethod_Default
    ON [Identity].UserPaymentMethod (user_id)
    WHERE is_default = 1 AND is_deleted = 0;
GO

-- Domain 2: Seller.*
CREATE NONCLUSTERED INDEX IX_ShopAddress_Shop
    ON Seller.ShopAddress (shop_id);
GO

CREATE UNIQUE NONCLUSTERED INDEX UX_ShopAddress_DefaultPickup
    ON Seller.ShopAddress (shop_id)
    INCLUDE (region_province)
    WHERE is_default_pickup = 1;
GO

CREATE UNIQUE NONCLUSTERED INDEX UX_ShopAddress_DefaultReturn
    ON Seller.ShopAddress (shop_id)
    WHERE is_default_return = 1;
GO

CREATE NONCLUSTERED INDEX IX_ShopMember_UserActive
    ON Seller.ShopMember (user_id, is_active);
GO

CREATE UNIQUE NONCLUSTERED INDEX UX_ShopMember_Owner
    ON Seller.ShopMember (shop_id)
    WHERE staff_role = 'Owner' AND is_active = 1;
GO

CREATE NONCLUSTERED INDEX IX_ShopPayout_ShopStatus
    ON Seller.ShopPayout (shop_id, payout_status, requested_timestamp);
GO

-- Domain 3: Catalog.*
CREATE UNIQUE NONCLUSTERED INDEX UX_CategoryAttribute_Code
    ON Catalog.CategoryAttribute (category_id, attribute_code);
GO

CREATE NONCLUSTERED INDEX IX_Product_ShopStatus
    ON Catalog.Product (shop_id, status);
GO

CREATE NONCLUSTERED INDEX IX_Product_ActiveBrowse
    ON Catalog.Product (category_id, min_display_price)
    INCLUDE (product_title, thumbnail_img_key, total_sold_count, shop_id)
    WHERE status = 'Active';
GO

CREATE NONCLUSTERED INDEX IX_Product_TopSales
    ON Catalog.Product (category_id, total_sold_count DESC)
    INCLUDE (product_title, thumbnail_img_key, min_display_price, shop_id)
    WHERE status = 'Active';
GO

CREATE NONCLUSTERED INDEX IX_ProductMedia_Gallery
    ON Catalog.ProductMedia (product_id, sort_order);
GO

CREATE UNIQUE NONCLUSTERED INDEX UX_ProductMedia_Primary
    ON Catalog.ProductMedia (product_id)
    WHERE is_primary = 1;
GO

CREATE NONCLUSTERED INDEX IX_ProductAttributeValue_Facet
    ON Catalog.ProductAttributeValue (attribute_id, attribute_value)
    INCLUDE (product_id);
GO

CREATE UNIQUE NONCLUSTERED INDEX UX_ProductOptionGroup_Name
    ON Catalog.ProductOptionGroup (product_id, group_name);
GO

CREATE UNIQUE NONCLUSTERED INDEX UX_ProductOptionValue_Label
    ON Catalog.ProductOptionValue (option_group_id, value_label);
GO

CREATE UNIQUE NONCLUSTERED INDEX UX_ProductVariant_Sku
    ON Catalog.ProductVariant (product_id, sku_code);
GO

CREATE UNIQUE NONCLUSTERED INDEX UX_ProductVariant_Combination
    ON Catalog.ProductVariant (product_id, combination_key);
GO

CREATE NONCLUSTERED INDEX IX_ProductVariant_ProductActive
    ON Catalog.ProductVariant (product_id, is_active);
GO

CREATE NONCLUSTERED INDEX IX_ProductVariantOption_Value
    ON Catalog.ProductVariantOption (option_value_id);
GO

CREATE NONCLUSTERED INDEX IX_InventoryTransaction_Variant
    ON Catalog.InventoryTransaction (variant_id, created_timestamp)
    ON ps_MonthlyOrder(created_timestamp);
GO

-- Domain 4: Promotion.*
CREATE NONCLUSTERED INDEX IX_UserVoucher_UserVoucherStatus
    ON Promotion.UserVoucher (user_id, voucher_id, usage_status);
GO

CREATE UNIQUE NONCLUSTERED INDEX UX_FlashSaleItem_CampaignVariant
    ON Promotion.FlashSaleItem (campaign_id, variant_id);
GO

CREATE NONCLUSTERED INDEX IX_FlashSaleItem_VariantStatus
    ON Promotion.FlashSaleItem (variant_id, approval_status);
GO

-- Domain 5: Ordering.*
CREATE UNIQUE NONCLUSTERED INDEX UX_ShippingMethod_CarrierTier
    ON Ordering.ShippingMethod (carrier_name, service_tier);
GO

CREATE NONCLUSTERED INDEX IX_FullOrder_BuyerCheckout
    ON Ordering.FullOrder (buyer_id, checkout_timestamp DESC);
GO

CREATE NONCLUSTERED INDEX IX_SubOrder_ShopStatus
    ON Ordering.SubOrder (shop_id, order_status, order_timestamp)
    ON ps_MonthlyOrder(order_timestamp);
GO

CREATE NONCLUSTERED INDEX IX_SubOrder_FullOrder
    ON Ordering.SubOrder (full_order_id)
    ON ps_MonthlyOrder(order_timestamp);
GO

CREATE UNIQUE NONCLUSTERED INDEX UX_SubOrder_FullOrderShop
    ON Ordering.SubOrder (full_order_id, shop_id, order_timestamp)
    ON ps_MonthlyOrder(order_timestamp);
GO

CREATE NONCLUSTERED INDEX IX_OrderItem_SubOrder
    ON Ordering.OrderItem (suborder_id, order_timestamp)
    ON ps_MonthlyOrder(order_timestamp);
GO

CREATE NONCLUSTERED INDEX IX_OrderItem_FlashItem
    ON Ordering.OrderItem (flash_item_id, order_timestamp)
    INCLUDE (suborder_id, quantity)
    WHERE flash_item_id IS NOT NULL
    ON ps_MonthlyOrder(order_timestamp);
GO

CREATE NONCLUSTERED INDEX IX_OrderItem_Variant
    ON Ordering.OrderItem (variant_id, order_timestamp)
    INCLUDE (quantity, line_total)
    ON ps_MonthlyOrder(order_timestamp);
GO

CREATE NONCLUSTERED INDEX IX_OrderStatusLog_SubOrder
    ON Ordering.OrderStatusLog (suborder_id, order_timestamp, changed_timestamp);
GO

CREATE NONCLUSTERED INDEX IX_Payment_FullOrder
    ON Ordering.Payment (full_order_id);
GO

CREATE UNIQUE NONCLUSTERED INDEX UX_Payment_FullOrder_Succeeded
    ON Ordering.Payment (full_order_id)
    WHERE payment_status = 'Succeeded' AND suborder_id IS NULL;
GO

CREATE UNIQUE NONCLUSTERED INDEX UX_Payment_SubOrder_Succeeded
    ON Ordering.Payment (suborder_id, order_timestamp)
    WHERE payment_status = 'Succeeded' AND suborder_id IS NOT NULL;
GO

CREATE NONCLUSTERED INDEX IX_ReturnRequest_OrderItem
    ON Ordering.ReturnRequest (order_item_id, order_timestamp);
GO

CREATE NONCLUSTERED INDEX IX_Refund_SubOrder
    ON Ordering.Refund (suborder_id, order_timestamp);
GO

CREATE NONCLUSTERED INDEX IX_Refund_Payment
    ON Ordering.Refund (payment_id);
GO

CREATE UNIQUE NONCLUSTERED INDEX UX_Refund_ReturnRequest
    ON Ordering.Refund (return_request_id)
    WHERE return_request_id IS NOT NULL;
GO

CREATE UNIQUE NONCLUSTERED INDEX UX_Review_OrderItem
    ON Ordering.Review (order_item_id, order_timestamp);
GO

-- ============================================================================
-- SECTION B: INDEXED VIEWS (WITH SCHEMABINDING)
-- Query with WITH (NOEXPAND) for deterministic plans on Standard Developer Edition.
-- ============================================================================

CREATE VIEW Ordering.vw_ProductRatingSummary
WITH SCHEMABINDING
AS
SELECT
    pv.product_id,
    COUNT_BIG(*) AS review_count,
    SUM(CAST(r.rating AS BIGINT)) AS rating_sum
FROM Ordering.Review AS r
INNER JOIN Ordering.OrderItem AS oi
    ON oi.order_item_id = r.order_item_id
   AND oi.order_timestamp = r.order_timestamp
INNER JOIN Catalog.ProductVariant AS pv
    ON pv.variant_id = oi.variant_id
WHERE r.is_hidden_by_admin = 0
GROUP BY pv.product_id;
GO

CREATE UNIQUE CLUSTERED INDEX UX_vw_ProductRatingSummary_Product
    ON Ordering.vw_ProductRatingSummary (product_id);
GO

CREATE VIEW Ordering.vw_ShopRatingSummary
WITH SCHEMABINDING
AS
SELECT
    so.shop_id,
    COUNT_BIG(*) AS review_count,
    SUM(CAST(r.rating AS BIGINT)) AS rating_sum
FROM Ordering.Review AS r
INNER JOIN Ordering.OrderItem AS oi
    ON oi.order_item_id = r.order_item_id
   AND oi.order_timestamp = r.order_timestamp
INNER JOIN Ordering.SubOrder AS so
    ON so.suborder_id = oi.suborder_id
   AND so.order_timestamp = oi.order_timestamp
WHERE r.is_hidden_by_admin = 0
GROUP BY so.shop_id;
GO

CREATE UNIQUE CLUSTERED INDEX UX_vw_ShopRatingSummary_Shop
    ON Ordering.vw_ShopRatingSummary (shop_id);
GO

-- ============================================================================
-- SECTION C: CONDITIONAL FULL-TEXT SEARCH
-- ============================================================================

IF FULLTEXTSERVICEPROPERTY('IsFullTextInstalled') = 1
BEGIN
    EXEC(N'CREATE FULLTEXT CATALOG ftc_MarketplaceCatalog AS DEFAULT;');
    EXEC(N'
        CREATE FULLTEXT INDEX ON Catalog.Product (product_title LANGUAGE 1033)
        KEY INDEX PK_Product
        ON ftc_MarketplaceCatalog
        WITH CHANGE_TRACKING AUTO;
    ');
    EXEC(N'
        CREATE FULLTEXT INDEX ON Catalog.ProductDetail (plain_description_text LANGUAGE 1033)
        KEY INDEX PK_ProductDetail
        ON ftc_MarketplaceCatalog
        WITH CHANGE_TRACKING AUTO;
    ');
    PRINT N'Full-Text catalog and indexes created successfully.';
END
ELSE
BEGIN
    PRINT N'Full-Text Search not installed (IsFullTextInstalled = 0); skipped FTS catalog/index creation.';
END;
GO

-- ============================================================================
-- SECTION D: ADMIN DATABASE ROLES & SELLER CENTER ROW-LEVEL SECURITY (RLS)
-- ============================================================================

CREATE ROLE role_catalog_admin;
CREATE ROLE role_operations_admin;
CREATE ROLE role_finance_admin;
CREATE ROLE role_support_admin;
CREATE ROLE role_seller_app;
GO

-- Admin object-level least-privilege grants (BR-01)
GRANT SELECT, INSERT, UPDATE, DELETE ON Catalog.Category TO role_catalog_admin;
GRANT SELECT, INSERT, UPDATE, DELETE ON Catalog.CategoryAttribute TO role_catalog_admin;
GRANT SELECT, UPDATE (status, moderation_note) ON Catalog.Product TO role_catalog_admin;

GRANT SELECT, INSERT, UPDATE, DELETE ON Ordering.ShippingMethod TO role_operations_admin;
GRANT SELECT, INSERT, UPDATE ON Promotion.FlashSaleCampaign TO role_operations_admin;
GRANT SELECT, UPDATE (approval_status) ON Promotion.FlashSaleItem TO role_operations_admin;
GRANT SELECT, UPDATE (status, moderation_note) ON Seller.Shop TO role_operations_admin;
GRANT SELECT, UPDATE (kyc_status, verified_by_admin_id, verified_timestamp) ON [Identity].UserPersonalInfo TO role_operations_admin;

GRANT SELECT, INSERT, UPDATE ON Promotion.Voucher TO role_finance_admin;
GRANT SELECT, UPDATE (reviewed_by_admin_id, external_transfer_ref, payout_status, processed_timestamp) ON Seller.ShopPayout TO role_finance_admin;
GRANT SELECT ON Seller.ShopWallet TO role_finance_admin;
GRANT SELECT ON Ordering.Payment TO role_finance_admin;
GRANT SELECT, INSERT, UPDATE ON Ordering.Refund TO role_finance_admin;

GRANT SELECT, UPDATE (resolution_status, approved_refund_amount, arbitrated_by_admin_id, resolution_note, resolved_timestamp) ON Ordering.ReturnRequest TO role_support_admin;
GRANT SELECT, UPDATE (is_hidden_by_admin) ON Ordering.Review TO role_support_admin;
GRANT SELECT ON Ordering.SubOrder TO role_support_admin;
GRANT SELECT ON Ordering.OrderItem TO role_support_admin;
GRANT SELECT ON Ordering.OrderStatusLog TO role_support_admin;
GO

-- Loginless demo/verification principal for Seller Center RLS
CREATE USER seller_center_user WITHOUT LOGIN;
ALTER ROLE role_seller_app ADD MEMBER seller_center_user;

GRANT SELECT ON Seller.Shop TO role_seller_app;
GRANT SELECT ON Seller.ShopMember TO role_seller_app;
GRANT SELECT, INSERT, UPDATE ON Seller.ShopAddress TO role_seller_app;
GRANT SELECT, INSERT, UPDATE ON Seller.ShopWallet TO role_seller_app;
GRANT SELECT, INSERT, UPDATE ON Seller.ShopPayout TO role_seller_app;
GRANT SELECT, INSERT, UPDATE ON Catalog.Product TO role_seller_app;
-- Note: Direct access to Ordering.SubOrder is intentionally withheld because
-- SQL Server forbids RLS predicates on tables referenced by an indexed view
-- (Ordering.vw_ShopRatingSummary, Msg 33265). Seller Center reads SubOrders
-- via Seller.vw_MyShopSubOrders and mutates them via stored procedures.
GO

-- Inline TVF predicates for Seller Center RLS (fail-closed when in role_seller_app
-- or when SESSION_CONTEXT(N'rls_scope') = N'Seller')
CREATE FUNCTION Seller.fn_rls_ShopAccess (@shop_id BIGINT)
RETURNS TABLE
WITH SCHEMABINDING
AS
RETURN
    SELECT 1 AS fn_access_result
    WHERE (
        ISNULL(IS_MEMBER(N'role_seller_app'), 0) = 0
        AND ISNULL(CAST(SESSION_CONTEXT(N'rls_scope') AS NVARCHAR(32)), N'') <> N'Seller'
    )
    OR EXISTS (
        SELECT 1
        FROM Seller.ShopMember AS sm
        WHERE sm.shop_id = @shop_id
          AND sm.shop_id = TRY_CAST(SESSION_CONTEXT(N'shop_id') AS BIGINT)
          AND sm.user_id = TRY_CAST(SESSION_CONTEXT(N'user_id') AS BIGINT)
          AND sm.is_active = 1
    );
GO

CREATE FUNCTION Seller.fn_rls_ShopWalletAccess (@shop_id BIGINT)
RETURNS TABLE
WITH SCHEMABINDING
AS
RETURN
    SELECT 1 AS fn_access_result
    WHERE (
        ISNULL(IS_MEMBER(N'role_seller_app'), 0) = 0
        AND ISNULL(CAST(SESSION_CONTEXT(N'rls_scope') AS NVARCHAR(32)), N'') <> N'Seller'
    )
    OR EXISTS (
        SELECT 1
        FROM Seller.ShopMember AS sm
        WHERE sm.shop_id = @shop_id
          AND sm.shop_id = TRY_CAST(SESSION_CONTEXT(N'shop_id') AS BIGINT)
          AND sm.user_id = TRY_CAST(SESSION_CONTEXT(N'user_id') AS BIGINT)
          AND sm.is_active = 1
          AND sm.staff_role IN ('Owner', 'Finance')
    );
GO

CREATE SECURITY POLICY Seller.sp_SellerCenterRLS
    ADD FILTER PREDICATE Seller.fn_rls_ShopAccess(shop_id) ON Seller.ShopAddress,
    ADD BLOCK  PREDICATE Seller.fn_rls_ShopAccess(shop_id) ON Seller.ShopAddress,
    ADD FILTER PREDICATE Seller.fn_rls_ShopAccess(shop_id) ON Catalog.Product,
    ADD BLOCK  PREDICATE Seller.fn_rls_ShopAccess(shop_id) ON Catalog.Product,
    ADD FILTER PREDICATE Seller.fn_rls_ShopWalletAccess(shop_id) ON Seller.ShopWallet,
    ADD BLOCK  PREDICATE Seller.fn_rls_ShopWalletAccess(shop_id) ON Seller.ShopWallet,
    ADD FILTER PREDICATE Seller.fn_rls_ShopWalletAccess(shop_id) ON Seller.ShopPayout,
    ADD BLOCK  PREDICATE Seller.fn_rls_ShopWalletAccess(shop_id) ON Seller.ShopPayout
WITH (STATE = ON);
GO

CREATE VIEW Seller.vw_MyShopSubOrders
AS
SELECT so.*
FROM Ordering.SubOrder AS so
CROSS APPLY Seller.fn_rls_ShopAccess(so.shop_id);
GO

GRANT SELECT ON Seller.vw_MyShopSubOrders TO role_seller_app;
GO
