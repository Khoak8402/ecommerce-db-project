/*
 * 05_test_cases.sql
 * Reproducible Slide 13 Mandatory Test Suite (4 categories) +
 * Slide 11 Analytical SQL Reports (5 enterprise-pattern queries).
 *
 * Requires sql/04_seed_and_benchmark.sql to have been executed first.
 *
 * Usage:
 *   sqlcmd -S localhost -E -C -b -I -i sql\05_test_cases.sql
 */

USE EcommerceMarketplace;
GO

SET ANSI_NULLS ON;
SET QUOTED_IDENTIFIER ON;
SET NOCOUNT ON;
GO

DECLARE @TestResults TABLE (
    test_id     INT IDENTITY(1,1),
    category    VARCHAR(30),
    test_case   VARCHAR(50),
    status      VARCHAR(10),
    detail      NVARCHAR(300)
);

DECLARE @MinhBuyer BIGINT = (SELECT user_id FROM [Identity].[User] WHERE user_name = 'minh_buyer');
DECLARE @HoaBuyer  BIGINT = (SELECT user_id FROM [Identity].[User] WHERE user_name = 'hoa_buyer');
DECLARE @MinhAddr  BIGINT = (SELECT address_id FROM [Identity].UserAddress WHERE user_id = @MinhBuyer AND is_default = 1);
DECLARE @HoaAddr   BIGINT = (SELECT address_id FROM [Identity].UserAddress WHERE user_id = @HoaBuyer AND is_default = 1);
DECLARE @MinhMomo  BIGINT = (SELECT user_payment_method_id FROM [Identity].UserPaymentMethod WHERE user_id = @MinhBuyer AND method_type = 'EWallet');
DECLARE @UvMinh    BIGINT = (SELECT TOP (1) user_voucher_id FROM Promotion.UserVoucher WHERE user_id = @MinhBuyer AND usage_status = 'Available');
DECLARE @ShopTech  BIGINT = (SELECT shop_id FROM Seller.Shop WHERE shop_slug = 'techzone-official');
DECLARE @ShopHome  BIGINT = (SELECT shop_id FROM Seller.Shop WHERE shop_slug = 'homecraft-living');
DECLARE @SmStd     INT    = (SELECT shipping_method_id FROM Ordering.ShippingMethod WHERE carrier_name = N'SPX' AND service_tier = 'Standard');
DECLARE @V_Nova256 BIGINT = (SELECT variant_id FROM Catalog.ProductVariant WHERE sku_code = 'NOVA-BLK-256');
DECLARE @V_Cups    BIGINT = (SELECT variant_id FROM Catalog.ProductVariant WHERE sku_code = 'CUP-SET-4');
DECLARE @V_Aero    BIGINT = (SELECT variant_id FROM Catalog.ProductVariant WHERE sku_code = 'AERO14-16-512');

-- ============================================================================
-- SLIDE 13 - TEST 1: VALID REQUEST (Multi-Shop Checkout + Platform Voucher)
-- ============================================================================
DECLARE @Opts Ordering.ShopCheckoutOptionType;
INSERT INTO @Opts (shop_id, shipping_method_id) VALUES (@ShopTech, @SmStd), (@ShopHome, @SmStd);

DECLARE @FoId BIGINT;
EXEC Ordering.usp_Checkout
    @BuyerId = @MinhBuyer,
    @ShippingAddressId = @MinhAddr,
    @PaymentMethodType = 'EWallet',
    @UserPaymentMethodId = @MinhMomo,
    @PlatformUserVoucherId = @UvMinh,
    @ShopOptions = @Opts,
    @FullOrderId = @FoId OUTPUT;

DECLARE @SubCnt INT = (SELECT COUNT(*) FROM Ordering.SubOrder WHERE full_order_id = @FoId);
DECLARE @PlatSum DECIMAL(18,2) = (SELECT SUM(allocated_platform_discount) FROM Ordering.SubOrder WHERE full_order_id = @FoId);
DECLARE @PayCnt INT = (SELECT COUNT(*) FROM Ordering.Payment WHERE full_order_id = @FoId AND suborder_id IS NULL);
DECLARE @CartLeft INT = (SELECT COUNT(*) FROM Ordering.CartItem WHERE buyer_id = @MinhBuyer);

INSERT INTO @TestResults (category, test_case, status, detail)
VALUES (
    '1_ValidRequest', 'MultiShop_Checkout_SAVE50K',
    CASE WHEN @FoId IS NOT NULL AND @SubCnt = 2 AND @PlatSum = 50000.00 AND @PayCnt = 1 AND @CartLeft = 0 THEN 'PASS' ELSE 'FAIL' END,
    CONCAT(N'FullOrder=', @FoId, N' SubOrders=', @SubCnt, N' PlatSum=', @PlatSum, N' PayCnt=', @PayCnt, N' CartLeft=', @CartLeft)
);

-- ============================================================================
-- SLIDE 13 - TEST 2: DUPLICATE KEY (Error 2627 / 2601)
-- ============================================================================
BEGIN TRY
    INSERT INTO [Identity].[User] (user_name, email_address, phone_number, password_hash)
    VALUES ('dup_user_test', 'minh.buyer@example.com', '0999999999', 'hash');
    INSERT INTO @TestResults (category, test_case, status, detail)
    VALUES ('2_DuplicateKey', 'Duplicate_User_Email', 'FAIL', N'Expected Error 2627');
END TRY
BEGIN CATCH
    INSERT INTO @TestResults (category, test_case, status, detail)
    VALUES ('2_DuplicateKey', 'Duplicate_User_Email', CASE WHEN ERROR_NUMBER() = 2627 THEN 'PASS' ELSE 'FAIL' END,
            CONCAT(N'Error ', ERROR_NUMBER(), N': ', LEFT(ERROR_MESSAGE(), 120)));
END CATCH;

DECLARE @RevOi BIGINT, @RevTs DATETIME2(7);
SELECT TOP (1) @RevOi = order_item_id, @RevTs = order_timestamp FROM Ordering.Review;

BEGIN TRY
    INSERT INTO Ordering.Review (order_item_id, order_timestamp, rating, comment)
    VALUES (@RevOi, @RevTs, 5, N'Duplicate review attempt');
    INSERT INTO @TestResults (category, test_case, status, detail)
    VALUES ('2_DuplicateKey', 'Duplicate_OrderItem_Review', 'FAIL', N'Expected Error 2601');
END TRY
BEGIN CATCH
    INSERT INTO @TestResults (category, test_case, status, detail)
    VALUES ('2_DuplicateKey', 'Duplicate_OrderItem_Review', CASE WHEN ERROR_NUMBER() = 2601 THEN 'PASS' ELSE 'FAIL' END,
            CONCAT(N'Error ', ERROR_NUMBER(), N': ', LEFT(ERROR_MESSAGE(), 120)));
END CATCH;

-- ============================================================================
-- SLIDE 13 - TEST 3: BOUNDARY VALUES (Error 547 CHECK Constraints)
-- ============================================================================
BEGIN TRY
    INSERT INTO Ordering.CartItem (buyer_id, variant_id, quantity) VALUES (@HoaBuyer, @V_Cups, 0);
    INSERT INTO @TestResults (category, test_case, status, detail)
    VALUES ('3_BoundaryValue', 'CartItem_Quantity_Zero', 'FAIL', N'Expected Error 547');
END TRY
BEGIN CATCH
    INSERT INTO @TestResults (category, test_case, status, detail)
    VALUES ('3_BoundaryValue', 'CartItem_Quantity_Zero', CASE WHEN ERROR_NUMBER() = 547 THEN 'PASS' ELSE 'FAIL' END,
            CONCAT(N'Error ', ERROR_NUMBER(), N': CK_CartItem_Quantity'));
END CATCH;

BEGIN TRY
    UPDATE Ordering.Review SET rating = 6 WHERE order_item_id = @RevOi AND order_timestamp = @RevTs;
    INSERT INTO @TestResults (category, test_case, status, detail)
    VALUES ('3_BoundaryValue', 'Review_Rating_Six', 'FAIL', N'Expected Error 547');
END TRY
BEGIN CATCH
    INSERT INTO @TestResults (category, test_case, status, detail)
    VALUES ('3_BoundaryValue', 'Review_Rating_Six', CASE WHEN ERROR_NUMBER() = 547 THEN 'PASS' ELSE 'FAIL' END,
            CONCAT(N'Error ', ERROR_NUMBER(), N': CK_Review_Rating'));
END CATCH;

BEGIN TRY
    UPDATE Catalog.ProductVariant SET sale_price = base_price + 1000 WHERE variant_id = @V_Cups;
    INSERT INTO @TestResults (category, test_case, status, detail)
    VALUES ('3_BoundaryValue', 'Variant_SalePrice_Gt_Base', 'FAIL', N'Expected Error 547');
END TRY
BEGIN CATCH
    INSERT INTO @TestResults (category, test_case, status, detail)
    VALUES ('3_BoundaryValue', 'Variant_SalePrice_Gt_Base', CASE WHEN ERROR_NUMBER() = 547 THEN 'PASS' ELSE 'FAIL' END,
            CONCAT(N'Error ', ERROR_NUMBER(), N': CK_ProductVariant_SalePrice'));
END CATCH;

-- ============================================================================
-- SLIDE 13 - TEST 4: FAILED MULTI-ITEM TRANSACTION ROLLBACK (Atomicity)
-- ============================================================================
DELETE FROM Ordering.CartItem WHERE buyer_id = @HoaBuyer;
INSERT INTO Ordering.CartItem (buyer_id, variant_id, quantity)
VALUES (@HoaBuyer, @V_Cups, 1),       -- In stock (valid)
       (@HoaBuyer, @V_Aero, 999999);  -- Exceeds stock (triggers rollback)

DECLARE @ResBefore INT = (SELECT stock_reserved FROM Catalog.ProductVariant WHERE variant_id = @V_Cups);
DECLARE @FoBefore  INT = (SELECT COUNT(*) FROM Ordering.FullOrder);
DECLARE @ErrNo INT = 0;

BEGIN TRY
    DECLARE @BadFo BIGINT;
    EXEC Ordering.usp_Checkout
        @BuyerId = @HoaBuyer,
        @ShippingAddressId = @HoaAddr,
        @PaymentMethodType = 'COD',
        @DefaultShippingMethodId = @SmStd,
        @FullOrderId = @BadFo OUTPUT;
END TRY
BEGIN CATCH
    SET @ErrNo = ERROR_NUMBER();
END CATCH;

DECLARE @ResAfter INT = (SELECT stock_reserved FROM Catalog.ProductVariant WHERE variant_id = @V_Cups);
DECLARE @FoAfter  INT = (SELECT COUNT(*) FROM Ordering.FullOrder);
DELETE FROM Ordering.CartItem WHERE buyer_id = @HoaBuyer;

INSERT INTO @TestResults (category, test_case, status, detail)
VALUES (
    '4_RollbackAtomicity', 'MultiItem_Checkout_Rollback',
    CASE WHEN @ErrNo = 50006 AND @ResAfter = @ResBefore AND @FoAfter = @FoBefore THEN 'PASS' ELSE 'FAIL' END,
    CONCAT(N'Err=', @ErrNo, N' ResBefore=', @ResBefore, N' ResAfter=', @ResAfter, N' FoBefore=', @FoBefore, N' FoAfter=', @FoAfter)
);

-- Restore clean demo cart for minh_buyer (and leave Test 1 order intact for inspection)
INSERT INTO Ordering.CartItem (buyer_id, variant_id, quantity)
VALUES (@MinhBuyer, @V_Nova256, 1),
       (@MinhBuyer, @V_Cups,    2);

-- ============================================================================
-- SLIDE 13 SUMMARY TABLE
-- ============================================================================
PRINT N'=== SLIDE 13 TEST RESULTS ===';
SELECT test_id, category, test_case, status, detail FROM @TestResults ORDER BY test_id;

IF EXISTS (SELECT 1 FROM @TestResults WHERE status <> 'PASS')
    THROW 50999, N'One or more Slide 13 test cases FAILED.', 1;
GO

-- ============================================================================
-- SLIDE 11 ANALYTICAL SQL REPORTS
-- ============================================================================

PRINT N'=== REPORT 1: Top-Rated Products (vw_ProductRatingSummary WITH (NOEXPAND)) ===';
SELECT
    p.product_id,
    p.product_title,
    prs.review_count,
    CAST(CAST(prs.rating_sum AS DECIMAL(10,2)) / prs.review_count AS DECIMAL(3,2)) AS avg_rating
FROM Ordering.vw_ProductRatingSummary AS prs WITH (NOEXPAND)
INNER JOIN Catalog.Product AS p ON p.product_id = prs.product_id
ORDER BY avg_rating DESC, prs.review_count DESC;
GO

PRINT N'=== REPORT 2: Shop Rating & Wallet Settlement Summary ===';
SELECT
    s.shop_id,
    s.shop_name,
    ISNULL(srs.review_count, 0) AS review_count,
    CASE WHEN ISNULL(srs.review_count, 0) = 0 THEN NULL
         ELSE CAST(CAST(srs.rating_sum AS DECIMAL(10,2)) / srs.review_count AS DECIMAL(3,2))
    END AS avg_rating,
    sw.available_balance
FROM Seller.Shop AS s
INNER JOIN Seller.ShopWallet AS sw ON sw.shop_id = s.shop_id
LEFT JOIN Ordering.vw_ShopRatingSummary AS srs WITH (NOEXPAND) ON srs.shop_id = s.shop_id
ORDER BY sw.available_balance DESC;
GO

PRINT N'=== REPORT 3: Category Subtree Rollups (HIERARCHYID) ===';
SELECT
    root.category_name AS root_category,
    COUNT(p.product_id) AS product_count,
    SUM(CASE WHEN p.status = 'Active' THEN 1 ELSE 0 END) AS active_count
FROM Catalog.Category AS root
INNER JOIN Catalog.Category AS leaf
    ON leaf.category_path.IsDescendantOf(root.category_path) = 1
LEFT JOIN Catalog.Product AS p
    ON p.category_id = leaf.category_id
WHERE root.parent_category_id IS NULL
GROUP BY root.category_name
ORDER BY product_count DESC;
GO

PRINT N'=== REPORT 4: Temporal Price History (FOR SYSTEM_TIME ALL) ===';
SELECT
    sku_code,
    base_price,
    sale_price,
    valid_from,
    valid_to
FROM Catalog.ProductVariant FOR SYSTEM_TIME ALL
WHERE sku_code = 'PULSE-ANC-WHT'
ORDER BY valid_from ASC;
GO

PRINT N'=== REPORT 5: Monthly Partition Distribution ($PARTITION.pf_MonthlyOrder) ===';
SELECT
    $PARTITION.pf_MonthlyOrder(order_timestamp) AS partition_number,
    COUNT(*) AS suborder_count,
    MIN(order_timestamp) AS min_ts,
    MAX(order_timestamp) AS max_ts
FROM Ordering.SubOrder
GROUP BY $PARTITION.pf_MonthlyOrder(order_timestamp)
ORDER BY partition_number;
GO
