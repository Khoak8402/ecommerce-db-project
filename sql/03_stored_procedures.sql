/*
 * 03_stored_procedures.sql
 * Core transactional, fulfillment, payout, promotion, after-sales, and search
 * stored procedures for EcommerceMarketplace (MS SQL Server 2019/2022/2025).
 *
 * Objects created:
 *   - Type: Ordering.ShopCheckoutOptionType
 *   - SP 1: Ordering.usp_Checkout
 *   - SP 2: Ordering.usp_ConfirmPayment
 *   - SP 3: Ordering.usp_ExpireOrCancelUnpaidOrder
 *   - SP 4: Seller.usp_AdvanceSubOrderStatus
 *   - SP 5: Ordering.usp_CompleteSubOrder
 *   - SP 6: Seller.usp_RequestShopPayout
 *   - SP 7: Promotion.usp_ClaimVoucher
 *   - SP 8: Ordering.usp_CreateReturnRequest
 *   - SP 9: Ordering.usp_CreateRefund
 *   - SP 10: Catalog.usp_SearchProducts
 *
 * Usage:
 *   sqlcmd -S localhost -E -C -b -I -i sql\03_stored_procedures.sql
 */

USE EcommerceMarketplace;
GO

SET ANSI_NULLS ON;
SET ANSI_PADDING ON;
SET ANSI_WARNINGS ON;
SET ARITHABORT ON;
SET CONCAT_NULL_YIELDS_NULL ON;
SET QUOTED_IDENTIFIER ON;
SET NUMERIC_ROUNDABORT OFF;
GO

-- ============================================================================
-- TVP: Per-shop shipping method and optional shop voucher selection at checkout
-- ============================================================================

IF TYPE_ID(N'Ordering.ShopCheckoutOptionType') IS NOT NULL
    DROP TYPE Ordering.ShopCheckoutOptionType;
GO

CREATE TYPE Ordering.ShopCheckoutOptionType AS TABLE (
    shop_id              BIGINT NOT NULL PRIMARY KEY,
    shipping_method_id   INT    NOT NULL,
    shop_user_voucher_id BIGINT NULL
);
GO

-- ============================================================================
-- SP 1: Ordering.usp_Checkout
-- Multi-shop atomic split checkout with:
--   - BR-08 self-buy ban
--   - Deterministic ascending lock order (ProductVariant -> FlashSaleItem ->
--     Voucher -> UserVoucher) to prevent deadlocks
--   - Flash-sale approved window, per-user cap (IX_OrderItem_FlashItem), & quota
--   - Two-phase stock reservation (stock_reserved) + CHECK safety net
--   - Platform/Shop UserVoucher binding & SUM() OVER () proration
--   - Online (1 FullOrder-level Payment) vs COD (1 per-SubOrder Payment)
-- ============================================================================

CREATE OR ALTER PROCEDURE Ordering.usp_Checkout
    @BuyerId                 BIGINT,
    @ShippingAddressId       BIGINT,
    @PaymentMethodType       VARCHAR(24),
    @UserPaymentMethodId     BIGINT = NULL,
    @PlatformUserVoucherId   BIGINT = NULL,
    @DefaultShippingMethodId INT    = NULL,
    @ShopOptions             Ordering.ShopCheckoutOptionType READONLY,
    @FullOrderId             BIGINT OUTPUT
AS
BEGIN
    SET NOCOUNT ON;
    SET XACT_ABORT ON;

    DECLARE @Now               DATETIME2(7) = SYSDATETIME();
    DECLARE @CommissionRate    DECIMAL(5,4) = 0.0500;
    DECLARE @ShippingJson      NVARCHAR(MAX);
    DECLARE @ProviderName      NVARCHAR(60) = NULL;
    DECLARE @MethodSnapshot    NVARCHAR(120) = NULL;
    DECLARE @CurrencyCode      CHAR(3) = 'VND';
    DECLARE @TotalMerch        DECIMAL(18,2) = 0;
    DECLARE @TotalShipping     DECIMAL(18,2) = 0;
    DECLARE @TotalShopDisc     DECIMAL(18,2) = 0;
    DECLARE @TotalPlatformDisc DECIMAL(18,2) = 0;
    DECLARE @FinalPayable      DECIMAL(18,2) = 0;
    DECLARE @ErrMsg            NVARCHAR(400);

    DECLARE @Cart TABLE (
        variant_id          BIGINT        NOT NULL PRIMARY KEY,
        product_id          BIGINT        NOT NULL,
        shop_id             BIGINT        NOT NULL,
        quantity            INT           NOT NULL,
        weight_grams        INT           NOT NULL,
        regular_price       DECIMAL(18,2) NOT NULL,
        flash_item_id       BIGINT        NULL,
        effective_price     DECIMAL(18,2) NOT NULL,
        product_title       NVARCHAR(255) NOT NULL,
        option_summary      NVARCHAR(255) NULL,
        sku_code            VARCHAR(64)   NOT NULL,
        variant_img_key     VARCHAR(255)  NULL
    );

    DECLARE @ShopSummary TABLE (
        shop_id                     BIGINT        NOT NULL PRIMARY KEY,
        shipping_method_id          INT           NOT NULL,
        carrier_name                NVARCHAR(80)  NOT NULL,
        supports_cod                BIT           NOT NULL,
        max_weight_grams            INT           NOT NULL,
        shop_user_voucher_id        BIGINT        NULL,
        merchandise_subtotal        DECIMAL(18,2) NOT NULL,
        total_weight_grams          INT           NOT NULL,
        shipping_fee                DECIMAL(18,2) NOT NULL,
        shop_discount_amount        DECIMAL(18,2) NOT NULL DEFAULT 0,
        allocated_platform_discount DECIMAL(18,2) NOT NULL DEFAULT 0,
        buyer_paid_subtotal         DECIMAL(18,2) NOT NULL DEFAULT 0,
        net_seller_payout           DECIMAL(18,2) NOT NULL DEFAULT 0,
        pickup_json                 NVARCHAR(MAX) NOT NULL,
        suborder_id                 BIGINT        NULL
    );

    DECLARE @VoucherClaims TABLE (
        user_voucher_id BIGINT        NOT NULL PRIMARY KEY,
        voucher_id      BIGINT        NOT NULL,
        scope_shop_id   BIGINT        NULL, -- NULL = platform, NOT NULL = shop
        discount_mode   VARCHAR(20)   NOT NULL,
        discount_value  DECIMAL(18,2) NOT NULL,
        max_discount_cap DECIMAL(18,2) NULL,
        min_spend       DECIMAL(18,2) NOT NULL,
        computed_disc   DECIMAL(18,2) NOT NULL DEFAULT 0
    );

    BEGIN TRY
        -- 1. Validate buyer, payment method type, and shipping address
        IF NOT EXISTS (
            SELECT 1 FROM [Identity].[User]
            WHERE user_id = @BuyerId AND account_status = 'Active'
        )
            THROW 50001, N'Buyer account does not exist or is not active.', 1;

        IF @PaymentMethodType NOT IN ('COD', 'CreditCard', 'DebitCard', 'EWallet', 'BankTransferQR')
            THROW 50001, N'Invalid payment method type.', 1;

        IF @PaymentMethodType IN ('COD', 'BankTransferQR')
        BEGIN
            IF @UserPaymentMethodId IS NOT NULL
                THROW 50001, N'COD and BankTransferQR checkouts must not specify a saved UserPaymentMethod.', 1;
            SET @MethodSnapshot = CASE
                WHEN @PaymentMethodType = 'COD' THEN N'Cash on Delivery'
                ELSE N'Dynamic Bank Transfer QR'
            END;
        END
        ELSE IF @UserPaymentMethodId IS NOT NULL
        BEGIN
            SELECT
                @ProviderName = upm.provider_name,
                @MethodSnapshot = upm.provider_name + N' ' + upm.account_display
            FROM [Identity].UserPaymentMethod AS upm
            WHERE upm.user_payment_method_id = @UserPaymentMethodId
              AND upm.user_id = @BuyerId
              AND upm.is_deleted = 0
              AND upm.method_type = @PaymentMethodType;

            IF @MethodSnapshot IS NULL
                THROW 50001, N'Saved payment method not found, deleted, or type mismatch.', 1;
        END
        ELSE
        BEGIN
            SET @MethodSnapshot = @PaymentMethodType + N' (One-Time)';
        END;

        SELECT @ShippingJson = (
            SELECT
                ua.recipient_full_name,
                ua.phone_number,
                c.iso_code AS country_iso_code,
                ua.region_province,
                ua.district_ward,
                ua.detail_address,
                ua.postal_code,
                ua.label
            FROM [Identity].UserAddress AS ua
            INNER JOIN [Identity].Country AS c
                ON c.country_id = ua.country_id
            WHERE ua.address_id = @ShippingAddressId
              AND ua.user_id = @BuyerId
            FOR JSON PATH, WITHOUT_ARRAY_WRAPPER
        );

        IF @ShippingJson IS NULL
            THROW 50001, N'Shipping address not found or does not belong to buyer.', 1;

        BEGIN TRAN;

        -- 2. Snapshot selected cart items (active SKU, product, and shop)
        INSERT INTO @Cart (
            variant_id, product_id, shop_id, quantity, weight_grams,
            regular_price, flash_item_id, effective_price,
            product_title, option_summary, sku_code, variant_img_key
        )
        SELECT
            ci.variant_id,
            p.product_id,
            p.shop_id,
            ci.quantity,
            pv.weight_grams,
            pv.sale_price,
            fs.flash_item_id,
            ISNULL(fs.flash_price, pv.sale_price),
            p.product_title,
            pv.option_summary,
            pv.sku_code,
            COALESCE(pv.variant_img_key, p.thumbnail_img_key)
        FROM Ordering.CartItem AS ci
        INNER JOIN Catalog.ProductVariant AS pv
            ON pv.variant_id = ci.variant_id
        INNER JOIN Catalog.Product AS p
            ON p.product_id = pv.product_id
        INNER JOIN Seller.Shop AS s
            ON s.shop_id = p.shop_id
        OUTER APPLY (
            SELECT TOP (1)
                fsi.flash_item_id,
                fsi.flash_price
            FROM Promotion.FlashSaleItem AS fsi
            INNER JOIN Promotion.FlashSaleCampaign AS fsc
                ON fsc.campaign_id = fsi.campaign_id
            WHERE fsi.variant_id = ci.variant_id
              AND fsi.approval_status = 'Approved'
              AND fsc.status = 'Active'
              AND @Now BETWEEN fsc.start_time AND fsc.end_time
            ORDER BY fsi.flash_price ASC, fsi.flash_item_id ASC
        ) AS fs
        WHERE ci.buyer_id = @BuyerId
          AND ci.is_selected = 1
          AND pv.is_active = 1
          AND p.status = 'Active'
          AND s.status = 'Active';

        IF NOT EXISTS (SELECT 1 FROM @Cart)
            THROW 50001, N'No active selected items found in cart.', 1;

        -- 3. BR-08: Block self-buy from any shop where buyer is an active member
        IF EXISTS (
            SELECT 1
            FROM @Cart AS c
            INNER JOIN Seller.ShopMember AS sm
                ON sm.shop_id = c.shop_id
               AND sm.user_id = @BuyerId
               AND sm.is_active = 1
        )
            THROW 50002, N'Buyers cannot purchase from a shop where they are an active member.', 1;

        -- 4. Lock target ProductVariant rows in ASC order (Lock Step 1)
        DECLARE @LastLockId BIGINT;
        SELECT @LastLockId = pv.variant_id
        FROM Catalog.ProductVariant AS pv WITH (UPDLOCK, ROWLOCK)
        INNER JOIN @Cart AS c ON c.variant_id = pv.variant_id
        ORDER BY pv.variant_id ASC;

        -- 5. Lock target FlashSaleItem rows in ASC order (Lock Step 2), verify
        --    per-user limit via IX_OrderItem_FlashItem, and reserve flash quota
        DECLARE @FlashLock TABLE (
            flash_item_id  BIGINT NOT NULL PRIMARY KEY,
            quantity       INT    NOT NULL,
            limit_per_user INT    NOT NULL
        );

        INSERT INTO @FlashLock (flash_item_id, quantity, limit_per_user)
        SELECT
            fsi.flash_item_id,
            SUM(c.quantity),
            fsi.limit_per_user
        FROM Promotion.FlashSaleItem AS fsi WITH (UPDLOCK, ROWLOCK)
        INNER JOIN @Cart AS c ON c.flash_item_id = fsi.flash_item_id
        GROUP BY fsi.flash_item_id, fsi.limit_per_user
        ORDER BY fsi.flash_item_id ASC;

        IF EXISTS (SELECT 1 FROM @FlashLock)
        BEGIN
            IF EXISTS (
                SELECT 1
                FROM @FlashLock AS fl
                OUTER APPLY (
                    SELECT ISNULL(SUM(oi.quantity), 0) AS already_bought
                    FROM Ordering.OrderItem AS oi
                    INNER JOIN Ordering.SubOrder AS so
                        ON so.suborder_id = oi.suborder_id
                       AND so.order_timestamp = oi.order_timestamp
                    INNER JOIN Ordering.FullOrder AS fo
                        ON fo.full_order_id = so.full_order_id
                    WHERE oi.flash_item_id = fl.flash_item_id
                      AND fo.buyer_id = @BuyerId
                      AND so.order_status <> 'Cancelled'
                ) AS prior
                WHERE prior.already_bought + fl.quantity > fl.limit_per_user
            )
                THROW 50004, N'Flash sale per-user purchase limit exceeded.', 1;

            UPDATE fsi WITH (ROWLOCK)
            SET fsi.sold_count = fsi.sold_count + fl.quantity
            FROM Promotion.FlashSaleItem AS fsi
            INNER JOIN @FlashLock AS fl ON fl.flash_item_id = fsi.flash_item_id
            WHERE fsi.approval_status = 'Approved'
              AND fsi.sold_count + fl.quantity <= fsi.allocated_stock;

            IF @@ROWCOUNT <> (SELECT COUNT(*) FROM @FlashLock)
                THROW 50005, N'Flash sale item sold out.', 1;
        END;

        -- 6. Guarded stock reservation on ProductVariant (ASC order already locked)
        UPDATE pv WITH (ROWLOCK)
        SET pv.stock_reserved = pv.stock_reserved + c.quantity
        FROM Catalog.ProductVariant AS pv
        INNER JOIN @Cart AS c ON c.variant_id = pv.variant_id
        WHERE pv.is_active = 1
          AND pv.stock_on_hand - pv.stock_reserved >= c.quantity;

        IF @@ROWCOUNT <> (SELECT COUNT(*) FROM @Cart)
            THROW 50006, N'Insufficient SKU stock for one or more cart items.', 1;

        -- 7. Build per-shop totals, shipping fees, and pickup address snapshots
        ;WITH ShopAgg AS (
            SELECT
                c.shop_id,
                SUM(CAST(c.effective_price * c.quantity AS DECIMAL(18,2))) AS merchandise_subtotal,
                SUM(c.weight_grams * c.quantity) AS total_weight_grams
            FROM @Cart AS c
            GROUP BY c.shop_id
        )
        INSERT INTO @ShopSummary (
            shop_id, shipping_method_id, carrier_name, supports_cod,
            max_weight_grams, shop_user_voucher_id, merchandise_subtotal,
            total_weight_grams, shipping_fee, pickup_json
        )
        SELECT
            sa.shop_id,
            sm.shipping_method_id,
            sm.carrier_name,
            sm.supports_cod,
            sm.max_weight_grams,
            opt.shop_user_voucher_id,
            sa.merchandise_subtotal,
            sa.total_weight_grams,
            CAST(sm.base_fee + CEILING(sa.total_weight_grams / 1000.0) * sm.fee_per_kg AS DECIMAL(18,2)),
            pickup.pickup_json
        FROM ShopAgg AS sa
        LEFT JOIN @ShopOptions AS opt
            ON opt.shop_id = sa.shop_id
        INNER JOIN Ordering.ShippingMethod AS sm
            ON sm.shipping_method_id = COALESCE(opt.shipping_method_id, @DefaultShippingMethodId)
           AND sm.is_active = 1
        CROSS APPLY (
            SELECT (
                SELECT
                    pa.contact_full_name,
                    pa.phone_number,
                    pc.iso_code AS country_iso_code,
                    pa.region_province,
                    pa.district_ward,
                    pa.detail_address,
                    pa.postal_code,
                    pa.address_label
                FROM Seller.ShopAddress AS pa
                INNER JOIN [Identity].Country AS pc
                    ON pc.country_id = pa.country_id
                WHERE pa.shop_id = sa.shop_id
                  AND pa.is_default_pickup = 1
                FOR JSON PATH, WITHOUT_ARRAY_WRAPPER
            ) AS pickup_json
        ) AS pickup
        WHERE pickup.pickup_json IS NOT NULL;

        IF (SELECT COUNT(*) FROM @ShopSummary) <> (SELECT COUNT(DISTINCT shop_id) FROM @Cart)
            THROW 50003, N'Missing active shipping method or default pickup address for one or more shops.', 1;

        IF EXISTS (SELECT 1 FROM @ShopSummary WHERE total_weight_grams > max_weight_grams)
            THROW 50003, N'Order weight exceeds selected shipping method limit.', 1;

        IF @PaymentMethodType = 'COD' AND EXISTS (SELECT 1 FROM @ShopSummary WHERE supports_cod = 0)
            THROW 50003, N'One or more selected shipping methods do not support COD.', 1;

        -- 8. Validate and lock Vouchers & UserVouchers (Lock Steps 3 & 4, ASC order)
        DECLARE @RequestedVouchers TABLE (
            user_voucher_id BIGINT NOT NULL,
            scope_shop_id   BIGINT NULL
        );

        IF @PlatformUserVoucherId IS NOT NULL
            INSERT INTO @RequestedVouchers (user_voucher_id, scope_shop_id)
            VALUES (@PlatformUserVoucherId, NULL);

        INSERT INTO @RequestedVouchers (user_voucher_id, scope_shop_id)
        SELECT shop_user_voucher_id, shop_id
        FROM @ShopSummary
        WHERE shop_user_voucher_id IS NOT NULL;

        IF EXISTS (
            SELECT 1 FROM @RequestedVouchers
            GROUP BY user_voucher_id
            HAVING COUNT(*) > 1
        )
            THROW 50007, N'The same claimed UserVoucher cannot be applied more than once in a checkout.', 1;

        IF EXISTS (SELECT 1 FROM @RequestedVouchers)
        BEGIN
            -- Lock Voucher rows in ASC order first
            DECLARE @VoucherIds TABLE (voucher_id BIGINT NOT NULL PRIMARY KEY, use_cnt INT NOT NULL);
            INSERT INTO @VoucherIds (voucher_id, use_cnt)
            SELECT uv.voucher_id, COUNT(*)
            FROM Promotion.UserVoucher AS uv
            INNER JOIN @RequestedVouchers AS rv ON rv.user_voucher_id = uv.user_voucher_id
            GROUP BY uv.voucher_id
            ORDER BY uv.voucher_id ASC;

            SELECT @LastLockId = v.voucher_id
            FROM Promotion.Voucher AS v WITH (UPDLOCK, ROWLOCK)
            INNER JOIN @VoucherIds AS vi ON vi.voucher_id = v.voucher_id
            ORDER BY v.voucher_id ASC;

            -- Lock UserVoucher rows in ASC order
            INSERT INTO @VoucherClaims (
                user_voucher_id, voucher_id, scope_shop_id, discount_mode,
                discount_value, max_discount_cap, min_spend
            )
            SELECT
                uv.user_voucher_id,
                v.voucher_id,
                rv.scope_shop_id,
                v.discount_mode,
                v.discount_value,
                v.max_discount_cap,
                v.min_spend
            FROM Promotion.UserVoucher AS uv WITH (UPDLOCK, ROWLOCK)
            INNER JOIN @RequestedVouchers AS rv ON rv.user_voucher_id = uv.user_voucher_id
            INNER JOIN Promotion.Voucher AS v ON v.voucher_id = uv.voucher_id
            WHERE uv.user_id = @BuyerId
              AND uv.usage_status = 'Available'
              AND v.is_active = 1
              AND @Now BETWEEN v.valid_start_timestamp AND v.valid_end_timestamp
              AND (
                  (rv.scope_shop_id IS NULL AND v.issue_shop_id IS NULL)
                  OR (rv.scope_shop_id IS NOT NULL AND v.issue_shop_id = rv.scope_shop_id)
              )
            ORDER BY uv.user_voucher_id ASC;

            IF (SELECT COUNT(*) FROM @VoucherClaims) <> (SELECT COUNT(*) FROM @RequestedVouchers)
                THROW 50007, N'One or more vouchers are invalid, expired, wrong scope, or already used.', 1;

            -- Increment Voucher.used_count atomically
            UPDATE v WITH (ROWLOCK)
            SET v.used_count = v.used_count + vi.use_cnt
            FROM Promotion.Voucher AS v
            INNER JOIN @VoucherIds AS vi ON vi.voucher_id = v.voucher_id
            WHERE v.used_count + vi.use_cnt <= v.usage_quota;

            IF @@ROWCOUNT <> (SELECT COUNT(*) FROM @VoucherIds)
                THROW 50007, N'One or more vouchers have exhausted their usage quota.', 1;

            -- Mark UserVoucher rows Used
            UPDATE uv WITH (ROWLOCK)
            SET uv.usage_status = 'Used',
                uv.used_timestamp = @Now
            FROM Promotion.UserVoucher AS uv
            INNER JOIN @VoucherClaims AS vc ON vc.user_voucher_id = uv.user_voucher_id;
        END;

        -- 9. Compute Shop discounts
        SELECT @TotalMerch = SUM(merchandise_subtotal),
               @TotalShipping = SUM(shipping_fee)
        FROM @ShopSummary;

        -- Validate min_spend for shop vouchers and compute discounts
        IF EXISTS (
            SELECT 1
            FROM @VoucherClaims AS vc
            INNER JOIN @ShopSummary AS ss ON ss.shop_id = vc.scope_shop_id
            WHERE ss.merchandise_subtotal < vc.min_spend
        )
            THROW 50007, N'Shop subtotal does not meet shop voucher minimum spend.', 1;

        UPDATE vc
        SET vc.computed_disc = CASE
            WHEN vc.discount_mode = 'FixedAmount' THEN
                CASE WHEN vc.discount_value > ss.merchandise_subtotal THEN ss.merchandise_subtotal ELSE vc.discount_value END
            WHEN vc.discount_mode = 'Percentage' THEN
                CAST(
                    CASE
                        WHEN vc.max_discount_cap IS NOT NULL
                         AND ROUND(ss.merchandise_subtotal * vc.discount_value / 100.0, 2) > vc.max_discount_cap
                            THEN vc.max_discount_cap
                        ELSE ROUND(ss.merchandise_subtotal * vc.discount_value / 100.0, 2)
                    END
                AS DECIMAL(18,2))
            WHEN vc.discount_mode = 'FreeShipping' THEN
                CAST(
                    CASE
                        WHEN (CASE WHEN vc.discount_value = 0 AND vc.max_discount_cap IS NOT NULL THEN vc.max_discount_cap ELSE vc.discount_value END) > ss.shipping_fee
                            THEN ss.shipping_fee
                        ELSE (CASE WHEN vc.discount_value = 0 AND vc.max_discount_cap IS NOT NULL THEN vc.max_discount_cap ELSE vc.discount_value END)
                    END
                AS DECIMAL(18,2))
            ELSE 0
        END
        FROM @VoucherClaims AS vc
        INNER JOIN @ShopSummary AS ss ON ss.shop_id = vc.scope_shop_id;

        UPDATE ss
        SET ss.shop_discount_amount = ISNULL(vc.computed_disc, 0)
        FROM @ShopSummary AS ss
        LEFT JOIN @VoucherClaims AS vc ON vc.scope_shop_id = ss.shop_id;

        SELECT @TotalShopDisc = SUM(shop_discount_amount) FROM @ShopSummary;

        -- 10. Validate & compute Platform voucher discount + exact proration
        IF EXISTS (SELECT 1 FROM @VoucherClaims WHERE scope_shop_id IS NULL)
        BEGIN
            IF EXISTS (
                SELECT 1 FROM @VoucherClaims
                WHERE scope_shop_id IS NULL AND @TotalMerch < min_spend
            )
                THROW 50007, N'Order total does not meet platform voucher minimum spend.', 1;

            SELECT @TotalPlatformDisc = CASE
                WHEN vc.discount_mode = 'FixedAmount' THEN
                    CASE WHEN vc.discount_value > (@TotalMerch - @TotalShopDisc) THEN (@TotalMerch - @TotalShopDisc) ELSE vc.discount_value END
                WHEN vc.discount_mode = 'Percentage' THEN
                    CAST(
                        CASE
                            WHEN vc.max_discount_cap IS NOT NULL
                             AND ROUND(@TotalMerch * vc.discount_value / 100.0, 2) > vc.max_discount_cap
                                THEN vc.max_discount_cap
                            ELSE ROUND(@TotalMerch * vc.discount_value / 100.0, 2)
                        END
                    AS DECIMAL(18,2))
                WHEN vc.discount_mode = 'FreeShipping' THEN
                    CAST(
                        CASE
                            WHEN (CASE WHEN vc.discount_value = 0 AND vc.max_discount_cap IS NOT NULL THEN vc.max_discount_cap ELSE vc.discount_value END) > @TotalShipping
                                THEN @TotalShipping
                            ELSE (CASE WHEN vc.discount_value = 0 AND vc.max_discount_cap IS NOT NULL THEN vc.max_discount_cap ELSE vc.discount_value END)
                        END
                    AS DECIMAL(18,2))
                ELSE 0
            END
            FROM @VoucherClaims AS vc
            WHERE vc.scope_shop_id IS NULL;

            IF @TotalPlatformDisc > 0
            BEGIN
                ;WITH Prorated AS (
                    SELECT
                        shop_id,
                        CAST(ROUND(
                            @TotalPlatformDisc * (merchandise_subtotal / NULLIF(SUM(merchandise_subtotal) OVER (), 0)),
                            2
                        ) AS DECIMAL(18,2)) AS alloc_disc
                    FROM @ShopSummary
                )
                UPDATE ss
                SET ss.allocated_platform_discount = p.alloc_disc
                FROM @ShopSummary AS ss
                INNER JOIN Prorated AS p ON p.shop_id = ss.shop_id;

                -- Assign rounding remainder to the largest-subtotal shop (tie-break shop_id ASC)
                DECLARE @RemShopId BIGINT;
                DECLARE @Remainder DECIMAL(18,2) = @TotalPlatformDisc - (SELECT SUM(allocated_platform_discount) FROM @ShopSummary);
                IF @Remainder <> 0
                BEGIN
                    SELECT TOP (1) @RemShopId = shop_id
                    FROM @ShopSummary
                    ORDER BY merchandise_subtotal DESC, shop_id ASC;

                    UPDATE @ShopSummary
                    SET allocated_platform_discount = allocated_platform_discount + @Remainder
                    WHERE shop_id = @RemShopId;
                END;
            END;
        END;

        -- Compute buyer_paid_subtotal and net_seller_payout per SubOrder
        UPDATE @ShopSummary
        SET buyer_paid_subtotal = CASE
                WHEN merchandise_subtotal + shipping_fee - shop_discount_amount - allocated_platform_discount < 0 THEN 0
                ELSE merchandise_subtotal + shipping_fee - shop_discount_amount - allocated_platform_discount
            END,
            net_seller_payout = CAST(
                ROUND(
                    CASE WHEN merchandise_subtotal - shop_discount_amount < 0 THEN 0 ELSE merchandise_subtotal - shop_discount_amount END
                    * (1.0 - @CommissionRate),
                    2
                ) AS DECIMAL(18,2)
            );

        SELECT @FinalPayable = SUM(buyer_paid_subtotal) FROM @ShopSummary;

        -- 11. Insert FullOrder, partitioned SubOrders, OrderItems, StatusLogs,
        --     Payments, and InventoryTransactions
        DECLARE @InitSubStatus VARCHAR(24) = CASE WHEN @PaymentMethodType = 'COD' THEN 'Confirmed' ELSE 'PendingPayment' END;
        DECLARE @InitPayStatus VARCHAR(24) = CASE WHEN @PaymentMethodType = 'COD' THEN 'CODPending' ELSE 'Unpaid' END;

        INSERT INTO Ordering.FullOrder (
            buyer_id, platform_user_voucher_id, total_merchandise_amount,
            total_shipping_fee, total_shop_discount, total_platform_discount,
            final_payable_amount, payment_method_type, payment_status,
            checkout_timestamp
        )
        VALUES (
            @BuyerId, @PlatformUserVoucherId, @TotalMerch,
            @TotalShipping, @TotalShopDisc, @TotalPlatformDisc,
            @FinalPayable, @PaymentMethodType, @InitPayStatus,
            @Now
        );

        SET @FullOrderId = SCOPE_IDENTITY();

        DECLARE @InsertedSubOrders TABLE (
            suborder_id BIGINT NOT NULL,
            shop_id     BIGINT NOT NULL
        );

        INSERT INTO Ordering.SubOrder (
            order_timestamp, full_order_id, shop_id, shipping_method_id,
            shop_user_voucher_id, merchandise_subtotal, total_weight_grams,
            shipping_fee, shop_discount_amount, allocated_platform_discount,
            buyer_paid_subtotal, commission_rate_snapshot, net_seller_payout,
            settlement_status, order_status, pickup_address_snapshot_json,
            shipping_address_snapshot_json
        )
        OUTPUT inserted.suborder_id, inserted.shop_id
            INTO @InsertedSubOrders (suborder_id, shop_id)
        SELECT
            @Now, @FullOrderId, ss.shop_id, ss.shipping_method_id,
            ss.shop_user_voucher_id, ss.merchandise_subtotal, ss.total_weight_grams,
            ss.shipping_fee, ss.shop_discount_amount, ss.allocated_platform_discount,
            ss.buyer_paid_subtotal, @CommissionRate, ss.net_seller_payout,
            'Pending', @InitSubStatus, ss.pickup_json,
            @ShippingJson
        FROM @ShopSummary AS ss
        ORDER BY ss.shop_id ASC;

        UPDATE ss
        SET ss.suborder_id = iso.suborder_id
        FROM @ShopSummary AS ss
        INNER JOIN @InsertedSubOrders AS iso ON iso.shop_id = ss.shop_id;

        INSERT INTO Ordering.OrderItem (
            order_timestamp, suborder_id, variant_id, flash_item_id, quantity,
            snapshot_product_title, snapshot_option_summary, snapshot_sku_code,
            snapshot_variant_img_key, unit_price_at_purchase
        )
        SELECT
            @Now, ss.suborder_id, c.variant_id, c.flash_item_id, c.quantity,
            c.product_title, c.option_summary, c.sku_code,
            c.variant_img_key, c.effective_price
        FROM @Cart AS c
        INNER JOIN @ShopSummary AS ss ON ss.shop_id = c.shop_id
        ORDER BY c.variant_id ASC;

        INSERT INTO Ordering.OrderStatusLog (
            suborder_id, order_timestamp, from_status, to_status,
            actor_type, actor_id, reason_note, changed_timestamp
        )
        SELECT
            ss.suborder_id, @Now, NULL, @InitSubStatus,
            'Buyer', @BuyerId,
            CASE WHEN @PaymentMethodType = 'COD' THEN N'COD order placed' ELSE N'Order placed; awaiting payment' END,
            @Now
        FROM @ShopSummary AS ss;

        IF @PaymentMethodType = 'COD'
        BEGIN
            INSERT INTO Ordering.Payment (
                full_order_id, suborder_id, order_timestamp, user_payment_method_id,
                payment_method_type, provider_name, payment_method_snapshot,
                payment_amount, currency_code, payment_status, created_timestamp
            )
            SELECT
                @FullOrderId, ss.suborder_id, @Now, NULL,
                'COD', ss.carrier_name + N'_COD', N'Cash on Delivery',
                ss.buyer_paid_subtotal, @CurrencyCode, 'Pending', @Now
            FROM @ShopSummary AS ss
            WHERE ss.buyer_paid_subtotal > 0;
        END
        ELSE IF @FinalPayable > 0
        BEGIN
            INSERT INTO Ordering.Payment (
                full_order_id, suborder_id, order_timestamp, user_payment_method_id,
                payment_method_type, provider_name, payment_method_snapshot,
                payment_amount, currency_code, payment_status, created_timestamp
            )
            VALUES (
                @FullOrderId, NULL, NULL, @UserPaymentMethodId,
                @PaymentMethodType, @ProviderName, @MethodSnapshot,
                @FinalPayable, @CurrencyCode, 'Pending', @Now
            );
        END;

        INSERT INTO Catalog.InventoryTransaction (
            created_timestamp, variant_id, reference_suborder_id,
            quantity_delta, transaction_type, actor_type
        )
        SELECT
            @Now, c.variant_id, ss.suborder_id,
            -c.quantity, 'CheckoutReserve', 'System'
        FROM @Cart AS c
        INNER JOIN @ShopSummary AS ss ON ss.shop_id = c.shop_id;

        -- 12. Remove checked-out items from CartItem
        DELETE ci
        FROM Ordering.CartItem AS ci
        INNER JOIN @Cart AS c ON c.variant_id = ci.variant_id
        WHERE ci.buyer_id = @BuyerId;

        COMMIT;

        SELECT
            @FullOrderId AS full_order_id,
            @Now AS order_timestamp,
            @FinalPayable AS final_payable_amount,
            @InitPayStatus AS payment_status,
            ss.suborder_id,
            ss.shop_id,
            ss.buyer_paid_subtotal,
            ss.allocated_platform_discount,
            ss.order_status_out
        FROM (
            SELECT
                suborder_id,
                shop_id,
                buyer_paid_subtotal,
                allocated_platform_discount,
                @InitSubStatus AS order_status_out
            FROM @ShopSummary
        ) AS ss
        ORDER BY ss.shop_id ASC;
    END TRY
    BEGIN CATCH
        IF @@TRANCOUNT > 0
            ROLLBACK;
        THROW;
    END CATCH;
END;
GO

-- ============================================================================
-- SP 2: Ordering.usp_ConfirmPayment
-- Confirms an online FullOrder-level Payment or a per-SubOrder COD Payment.
-- ============================================================================

CREATE OR ALTER PROCEDURE Ordering.usp_ConfirmPayment
    @PaymentId              BIGINT,
    @ExternalTransactionRef VARCHAR(120) = NULL
AS
BEGIN
    SET NOCOUNT ON;
    SET XACT_ABORT ON;

    DECLARE @Now         DATETIME2(7) = SYSDATETIME();
    DECLARE @FullOrderId BIGINT;
    DECLARE @SubOrderId  BIGINT;
    DECLARE @OrderTs     DATETIME2(7);
    DECLARE @PayMethod   VARCHAR(24);
    DECLARE @PayStatus   VARCHAR(20);

    BEGIN TRY
        BEGIN TRAN;

        SELECT
            @FullOrderId = full_order_id,
            @SubOrderId  = suborder_id,
            @OrderTs     = order_timestamp,
            @PayMethod   = payment_method_type,
            @PayStatus   = payment_status
        FROM Ordering.Payment WITH (UPDLOCK, ROWLOCK)
        WHERE payment_id = @PaymentId;

        IF @FullOrderId IS NULL
            THROW 50015, N'Payment not found.', 1;
        IF @PayStatus <> 'Pending'
            THROW 50015, N'Only Pending payments can be confirmed.', 1;

        -- Lock parent FullOrder
        SELECT @FullOrderId = full_order_id
        FROM Ordering.FullOrder WITH (UPDLOCK, ROWLOCK)
        WHERE full_order_id = @FullOrderId;

        UPDATE Ordering.Payment
        SET payment_status = 'Succeeded',
            external_transaction_ref = COALESCE(@ExternalTransactionRef, external_transaction_ref),
            processed_timestamp = @Now
        WHERE payment_id = @PaymentId;

        IF @SubOrderId IS NULL
        BEGIN
            -- Unified online payment -> mark FullOrder Paid and confirm child SubOrders
            UPDATE Ordering.FullOrder
            SET payment_status = 'Paid'
            WHERE full_order_id = @FullOrderId;

            INSERT INTO Ordering.OrderStatusLog (
                suborder_id, order_timestamp, from_status, to_status,
                actor_type, actor_id, reason_note, changed_timestamp
            )
            SELECT
                so.suborder_id, so.order_timestamp, so.order_status, 'Confirmed',
                'System', NULL, N'Online payment succeeded', @Now
            FROM Ordering.SubOrder AS so WITH (UPDLOCK, ROWLOCK)
            WHERE so.full_order_id = @FullOrderId
              AND so.order_status = 'PendingPayment';

            UPDATE Ordering.SubOrder
            SET order_status = 'Confirmed'
            WHERE full_order_id = @FullOrderId
              AND order_status = 'PendingPayment';
        END
        ELSE
        BEGIN
            -- Per-SubOrder COD payment -> mark FullOrder Paid only when all
            -- non-cancelled COD suborders have a Succeeded payment
            IF NOT EXISTS (
                SELECT 1
                FROM Ordering.SubOrder AS so
                WHERE so.full_order_id = @FullOrderId
                  AND so.order_status <> 'Cancelled'
                  AND so.buyer_paid_subtotal > 0
                  AND NOT EXISTS (
                      SELECT 1
                      FROM Ordering.Payment AS p
                      WHERE p.suborder_id = so.suborder_id
                        AND p.order_timestamp = so.order_timestamp
                        AND p.payment_status = 'Succeeded'
                  )
            )
            BEGIN
                UPDATE Ordering.FullOrder
                SET payment_status = 'Paid'
                WHERE full_order_id = @FullOrderId;
            END;
        END;

        COMMIT;
    END TRY
    BEGIN CATCH
        IF @@TRANCOUNT > 0
            ROLLBACK;
        THROW;
    END CATCH;
END;
GO

-- ============================================================================
-- SP 3: Ordering.usp_ExpireOrCancelUnpaidOrder
-- Releases stock_reserved, FlashSaleItem.sold_count, Voucher.used_count, and
-- restores UserVoucher rows using the exact same ascending lock order as
-- Ordering.usp_Checkout (prevents checkout-vs-expiry deadlocks).
-- ============================================================================

CREATE OR ALTER PROCEDURE Ordering.usp_ExpireOrCancelUnpaidOrder
    @FullOrderId  BIGINT,
    @TargetStatus VARCHAR(24)  = 'Expired',
    @ActorType    VARCHAR(20)  = 'System',
    @ActorId      BIGINT       = NULL,
    @ReasonNote   NVARCHAR(500) = NULL
AS
BEGIN
    SET NOCOUNT ON;
    SET XACT_ABORT ON;

    DECLARE @Now        DATETIME2(7) = SYSDATETIME();
    DECLARE @PayStat    VARCHAR(24);
    DECLARE @LastLockId BIGINT;

    IF @TargetStatus NOT IN ('Expired', 'Cancelled')
        THROW 50020, N'TargetStatus must be Expired or Cancelled.', 1;

    BEGIN TRY
        BEGIN TRAN;

        SELECT @PayStat = payment_status
        FROM Ordering.FullOrder WITH (UPDLOCK, ROWLOCK)
        WHERE full_order_id = @FullOrderId;

        IF @PayStat IS NULL
            THROW 50020, N'FullOrder not found.', 1;
        IF @PayStat <> 'Unpaid'
            THROW 50020, N'Only Unpaid online orders can be expired or cancelled via this procedure.', 1;

        DECLARE @Items TABLE (
            variant_id    BIGINT       NOT NULL,
            suborder_id   BIGINT       NOT NULL,
            order_ts      DATETIME2(7) NOT NULL,
            flash_item_id BIGINT       NULL,
            quantity      INT          NOT NULL
        );

        INSERT INTO @Items (variant_id, suborder_id, order_ts, flash_item_id, quantity)
        SELECT oi.variant_id, oi.suborder_id, oi.order_timestamp, oi.flash_item_id, oi.quantity
        FROM Ordering.OrderItem AS oi
        INNER JOIN Ordering.SubOrder AS so
            ON so.suborder_id = oi.suborder_id
           AND so.order_timestamp = oi.order_timestamp
        WHERE so.full_order_id = @FullOrderId;

        -- Lock Step 1: ProductVariant (ASC)
        SELECT @LastLockId = pv.variant_id
        FROM Catalog.ProductVariant AS pv WITH (UPDLOCK, ROWLOCK)
        INNER JOIN (SELECT DISTINCT variant_id FROM @Items) AS i ON i.variant_id = pv.variant_id
        ORDER BY pv.variant_id ASC;

        -- Lock Step 2: FlashSaleItem (ASC) and decrement sold_count
        DECLARE @FlashRel TABLE (flash_item_id BIGINT NOT NULL PRIMARY KEY, qty INT NOT NULL);
        INSERT INTO @FlashRel (flash_item_id, qty)
        SELECT flash_item_id, SUM(quantity)
        FROM @Items
        WHERE flash_item_id IS NOT NULL
        GROUP BY flash_item_id
        ORDER BY flash_item_id ASC;

        IF EXISTS (SELECT 1 FROM @FlashRel)
        BEGIN
            UPDATE fsi WITH (UPDLOCK, ROWLOCK)
            SET fsi.sold_count = CASE WHEN fsi.sold_count >= fr.qty THEN fsi.sold_count - fr.qty ELSE 0 END
            FROM Promotion.FlashSaleItem AS fsi
            INNER JOIN @FlashRel AS fr ON fr.flash_item_id = fsi.flash_item_id;
        END;

        -- Release stock_reserved and write CancelRelease audit entries
        UPDATE pv WITH (ROWLOCK)
        SET pv.stock_reserved = pv.stock_reserved - agg.qty
        FROM Catalog.ProductVariant AS pv
        INNER JOIN (SELECT variant_id, SUM(quantity) AS qty FROM @Items GROUP BY variant_id) AS agg
            ON agg.variant_id = pv.variant_id;

        INSERT INTO Catalog.InventoryTransaction (
            created_timestamp, variant_id, reference_suborder_id,
            quantity_delta, transaction_type, actor_type
        )
        SELECT @Now, variant_id, suborder_id, quantity, 'CancelRelease',
               CASE WHEN @ActorType IN ('System', 'Shop', 'Admin') THEN @ActorType ELSE 'System' END
        FROM @Items;

        -- Lock Steps 3 & 4: Voucher (ASC) -> UserVoucher (ASC)
        DECLARE @UsedUserVouchers TABLE (user_voucher_id BIGINT NOT NULL PRIMARY KEY, voucher_id BIGINT NOT NULL);
        INSERT INTO @UsedUserVouchers (user_voucher_id, voucher_id)
        SELECT DISTINCT uv.user_voucher_id, uv.voucher_id
        FROM (
            SELECT platform_user_voucher_id AS uvid
            FROM Ordering.FullOrder
            WHERE full_order_id = @FullOrderId AND platform_user_voucher_id IS NOT NULL
            UNION
            SELECT shop_user_voucher_id AS uvid
            FROM Ordering.SubOrder
            WHERE full_order_id = @FullOrderId AND shop_user_voucher_id IS NOT NULL
        ) AS u
        INNER JOIN Promotion.UserVoucher AS uv ON uv.user_voucher_id = u.uvid;

        IF EXISTS (SELECT 1 FROM @UsedUserVouchers)
        BEGIN
            DECLARE @VRel TABLE (voucher_id BIGINT NOT NULL PRIMARY KEY, cnt INT NOT NULL);
            INSERT INTO @VRel (voucher_id, cnt)
            SELECT voucher_id, COUNT(*)
            FROM @UsedUserVouchers
            GROUP BY voucher_id
            ORDER BY voucher_id ASC;

            UPDATE v WITH (UPDLOCK, ROWLOCK)
            SET v.used_count = CASE WHEN v.used_count >= vr.cnt THEN v.used_count - vr.cnt ELSE 0 END
            FROM Promotion.Voucher AS v
            INNER JOIN @VRel AS vr ON vr.voucher_id = v.voucher_id;

            UPDATE uv WITH (UPDLOCK, ROWLOCK)
            SET uv.usage_status = 'Available',
                uv.used_timestamp = NULL
            FROM Promotion.UserVoucher AS uv
            INNER JOIN @UsedUserVouchers AS uu ON uu.user_voucher_id = uv.user_voucher_id;
        END;

        UPDATE Ordering.Payment
        SET payment_status = 'Cancelled'
        WHERE full_order_id = @FullOrderId
          AND payment_status = 'Pending';

        INSERT INTO Ordering.OrderStatusLog (
            suborder_id, order_timestamp, from_status, to_status,
            actor_type, actor_id, reason_note, changed_timestamp
        )
        SELECT
            so.suborder_id, so.order_timestamp, so.order_status, 'Cancelled',
            @ActorType, @ActorId, COALESCE(@ReasonNote, N'Unpaid order ' + @TargetStatus), @Now
        FROM Ordering.SubOrder AS so
        WHERE so.full_order_id = @FullOrderId
          AND so.order_status <> 'Cancelled';

        UPDATE Ordering.SubOrder
        SET order_status = 'Cancelled'
        WHERE full_order_id = @FullOrderId
          AND order_status <> 'Cancelled';

        UPDATE Ordering.FullOrder
        SET payment_status = @TargetStatus
        WHERE full_order_id = @FullOrderId;

        COMMIT;
    END TRY
    BEGIN CATCH
        IF @@TRANCOUNT > 0
            ROLLBACK;
        THROW;
    END CATCH;
END;
GO

-- ============================================================================
-- SP 4: Seller.usp_AdvanceSubOrderStatus
-- Authorized Seller Center state transitions (Confirmed -> Packed -> Shipped -> Delivered).
-- ============================================================================

CREATE OR ALTER PROCEDURE Seller.usp_AdvanceSubOrderStatus
    @SubOrderId     BIGINT,
    @OrderTimestamp DATETIME2(7),
    @ShopId         BIGINT,
    @StaffUserId    BIGINT,
    @ToStatus       VARCHAR(24),
    @TrackingNumber VARCHAR(80) = NULL
AS
BEGIN
    SET NOCOUNT ON;
    SET XACT_ABORT ON;

    DECLARE @Now        DATETIME2(7) = SYSDATETIME();
    DECLARE @FromStatus VARCHAR(24);
    DECLARE @SoShopId   BIGINT;

    BEGIN TRY
        IF NOT EXISTS (
            SELECT 1 FROM Seller.ShopMember
            WHERE shop_id = @ShopId
              AND user_id = @StaffUserId
              AND is_active = 1
              AND staff_role IN ('Owner', 'Manager', 'Packer')
        )
            THROW 50030, N'Unauthorized shop staff member for fulfillment transition.', 1;

        BEGIN TRAN;

        SELECT @FromStatus = order_status, @SoShopId = shop_id
        FROM Ordering.SubOrder WITH (UPDLOCK, ROWLOCK)
        WHERE suborder_id = @SubOrderId
          AND order_timestamp = @OrderTimestamp;

        IF @SoShopId IS NULL OR @SoShopId <> @ShopId
            THROW 50030, N'SubOrder does not exist for the specified shop.', 1;

        IF NOT (
            (@FromStatus = 'Confirmed' AND @ToStatus = 'Packed')
            OR (@FromStatus = 'Packed' AND @ToStatus = 'Shipped')
            OR (@FromStatus = 'Shipped' AND @ToStatus = 'Delivered')
        )
            THROW 50031, N'Invalid SubOrder fulfillment status transition.', 1;

        UPDATE Ordering.SubOrder
        SET order_status = @ToStatus,
            tracking_number = COALESCE(@TrackingNumber, tracking_number)
        WHERE suborder_id = @SubOrderId
          AND order_timestamp = @OrderTimestamp;

        INSERT INTO Ordering.OrderStatusLog (
            suborder_id, order_timestamp, from_status, to_status,
            actor_type, actor_id, reason_note, changed_timestamp
        )
        VALUES (
            @SubOrderId, @OrderTimestamp, @FromStatus, @ToStatus,
            'Shop', @StaffUserId, N'Fulfillment status updated', @Now
        );

        COMMIT;
    END TRY
    BEGIN CATCH
        IF @@TRANCOUNT > 0
            ROLLBACK;
        THROW;
    END CATCH;
END;
GO

-- ============================================================================
-- SP 5: Ordering.usp_CompleteSubOrder
-- Commits stock_on_hand/stock_reserved, increments Product.total_sold_count,
-- and settles net_seller_payout into Seller.ShopWallet.available_balance.
-- ============================================================================

CREATE OR ALTER PROCEDURE Ordering.usp_CompleteSubOrder
    @SubOrderId     BIGINT,
    @OrderTimestamp DATETIME2(7),
    @ActorType      VARCHAR(20) = 'Buyer',
    @ActorId        BIGINT      = NULL
AS
BEGIN
    SET NOCOUNT ON;
    SET XACT_ABORT ON;

    DECLARE @Now         DATETIME2(7) = SYSDATETIME();
    DECLARE @ShopId      BIGINT;
    DECLARE @FullOrderId BIGINT;
    DECLARE @Status      VARCHAR(24);
    DECLARE @Settlement  VARCHAR(24);
    DECLARE @NetPayout   DECIMAL(18,2);
    DECLARE @PaidSub     DECIMAL(18,2);
    DECLARE @PayMethod   VARCHAR(24);
    DECLARE @LastLockId  BIGINT;

    BEGIN TRY
        BEGIN TRAN;

        SELECT
            @ShopId = so.shop_id,
            @FullOrderId = so.full_order_id,
            @Status = so.order_status,
            @Settlement = so.settlement_status,
            @NetPayout = so.net_seller_payout,
            @PaidSub = so.buyer_paid_subtotal,
            @PayMethod = fo.payment_method_type
        FROM Ordering.SubOrder AS so WITH (UPDLOCK, ROWLOCK)
        INNER JOIN Ordering.FullOrder AS fo ON fo.full_order_id = so.full_order_id
        WHERE so.suborder_id = @SubOrderId
          AND so.order_timestamp = @OrderTimestamp;

        IF @ShopId IS NULL
            THROW 50035, N'SubOrder not found.', 1;
        IF @Status <> 'Delivered' OR @Settlement <> 'Pending'
            THROW 50035, N'SubOrder must be Delivered with Pending settlement to complete.', 1;

        IF @PayMethod = 'COD' AND @PaidSub > 0 AND NOT EXISTS (
            SELECT 1 FROM Ordering.Payment
            WHERE suborder_id = @SubOrderId
              AND order_timestamp = @OrderTimestamp
              AND payment_status = 'Succeeded'
        )
            THROW 50036, N'COD SubOrder cannot complete until its Payment is Succeeded.', 1;

        DECLARE @Lines TABLE (
            variant_id BIGINT NOT NULL,
            product_id BIGINT NOT NULL,
            quantity   INT    NOT NULL
        );

        INSERT INTO @Lines (variant_id, product_id, quantity)
        SELECT oi.variant_id, pv.product_id, oi.quantity
        FROM Ordering.OrderItem AS oi
        INNER JOIN Catalog.ProductVariant AS pv ON pv.variant_id = oi.variant_id
        WHERE oi.suborder_id = @SubOrderId
          AND oi.order_timestamp = @OrderTimestamp;

        -- Lock ProductVariant (ASC) and commit stock_on_hand & stock_reserved
        SELECT @LastLockId = pv.variant_id
        FROM Catalog.ProductVariant AS pv WITH (UPDLOCK, ROWLOCK)
        INNER JOIN (SELECT DISTINCT variant_id FROM @Lines) AS l ON l.variant_id = pv.variant_id
        ORDER BY pv.variant_id ASC;

        UPDATE pv WITH (ROWLOCK)
        SET pv.stock_on_hand = pv.stock_on_hand - agg.qty,
            pv.stock_reserved = pv.stock_reserved - agg.qty
        FROM Catalog.ProductVariant AS pv
        INNER JOIN (SELECT variant_id, SUM(quantity) AS qty FROM @Lines GROUP BY variant_id) AS agg
            ON agg.variant_id = pv.variant_id;

        INSERT INTO Catalog.InventoryTransaction (
            created_timestamp, variant_id, reference_suborder_id,
            quantity_delta, transaction_type, actor_type
        )
        SELECT @Now, variant_id, @SubOrderId, -quantity, 'OrderCommit',
               CASE WHEN @ActorType IN ('System', 'Shop', 'Admin') THEN @ActorType ELSE 'System' END
        FROM @Lines;

        -- Increment cached Product.total_sold_count (ASC product_id order)
        SELECT @LastLockId = p.product_id
        FROM Catalog.Product AS p WITH (UPDLOCK, ROWLOCK)
        INNER JOIN (SELECT DISTINCT product_id FROM @Lines) AS l ON l.product_id = p.product_id
        ORDER BY p.product_id ASC;

        UPDATE p WITH (ROWLOCK)
        SET p.total_sold_count = p.total_sold_count + agg.qty,
            p.updated_timestamp = @Now
        FROM Catalog.Product AS p
        INNER JOIN (SELECT product_id, SUM(quantity) AS qty FROM @Lines GROUP BY product_id) AS agg
            ON agg.product_id = p.product_id;

        -- Credit ShopWallet
        UPDATE Seller.ShopWallet WITH (UPDLOCK, ROWLOCK)
        SET available_balance = available_balance + @NetPayout,
            updated_timestamp = @Now
        WHERE shop_id = @ShopId;

        UPDATE Ordering.SubOrder
        SET order_status = 'Completed',
            settlement_status = 'SettledToShopBalance',
            completed_timestamp = @Now
        WHERE suborder_id = @SubOrderId
          AND order_timestamp = @OrderTimestamp;

        INSERT INTO Ordering.OrderStatusLog (
            suborder_id, order_timestamp, from_status, to_status,
            actor_type, actor_id, reason_note, changed_timestamp
        )
        VALUES (
            @SubOrderId, @OrderTimestamp, 'Delivered', 'Completed',
            @ActorType, @ActorId, N'Order completed; net payout settled to ShopWallet', @Now
        );

        COMMIT;
    END TRY
    BEGIN CATCH
        IF @@TRANCOUNT > 0
            ROLLBACK;
        THROW;
    END CATCH;
END;
GO

-- ============================================================================
-- SP 6: Seller.usp_RequestShopPayout
-- Owner/Finance withdrawal request with UPDLOCK + optional ROWVERSION check.
-- ============================================================================

CREATE OR ALTER PROCEDURE Seller.usp_RequestShopPayout
    @ShopId             BIGINT,
    @RequestedByUserId  BIGINT,
    @PayoutAmount       DECIMAL(18,2),
    @ExpectedRowVersion BINARY(8) = NULL,
    @PayoutId           BIGINT OUTPUT
AS
BEGIN
    SET NOCOUNT ON;
    SET XACT_ABORT ON;

    DECLARE @Now          DATETIME2(7) = SYSDATETIME();
    DECLARE @Balance      DECIMAL(18,2);
    DECLARE @RowVer       BINARY(8);
    DECLARE @BankName     NVARCHAR(100);
    DECLARE @BankMasked   VARCHAR(32);
    DECLARE @BankHolder   NVARCHAR(150);
    DECLARE @BankSnapshot NVARCHAR(300);

    BEGIN TRY
        IF @PayoutAmount <= 0
            THROW 50042, N'Payout amount must be greater than zero.', 1;

        IF NOT EXISTS (
            SELECT 1 FROM Seller.ShopMember
            WHERE shop_id = @ShopId
              AND user_id = @RequestedByUserId
              AND is_active = 1
              AND staff_role IN ('Owner', 'Finance')
        )
            THROW 50040, N'Only active Owner or Finance staff may request a shop payout.', 1;

        BEGIN TRAN;

        SELECT
            @Balance = available_balance,
            @RowVer = row_version,
            @BankName = payout_bank_name,
            @BankMasked = payout_account_masked,
            @BankHolder = payout_holder_name
        FROM Seller.ShopWallet WITH (UPDLOCK, ROWLOCK)
        WHERE shop_id = @ShopId;

        IF @Balance IS NULL
            THROW 50040, N'ShopWallet not found or access denied by RLS.', 1;

        IF @ExpectedRowVersion IS NOT NULL AND @RowVer <> @ExpectedRowVersion
            THROW 50041, N'ShopWallet was modified concurrently (ROWVERSION mismatch).', 1;

        IF @BankName IS NULL OR @BankMasked IS NULL OR @BankHolder IS NULL
            THROW 50043, N'Shop payout bank details must be configured before withdrawal.', 1;

        IF @Balance < @PayoutAmount
            THROW 50042, N'Insufficient available balance in ShopWallet.', 1;

        UPDATE Seller.ShopWallet
        SET available_balance = available_balance - @PayoutAmount,
            updated_timestamp = @Now
        WHERE shop_id = @ShopId;

        SET @BankSnapshot = LEFT(@BankName + N' | ' + @BankMasked + N' | ' + @BankHolder, 300);

        INSERT INTO Seller.ShopPayout (
            shop_id, requested_by_user_id, payout_amount, bank_snapshot,
            payout_status, requested_timestamp
        )
        VALUES (
            @ShopId, @RequestedByUserId, @PayoutAmount, @BankSnapshot,
            'Requested', @Now
        );

        SET @PayoutId = SCOPE_IDENTITY();

        COMMIT;
    END TRY
    BEGIN CATCH
        IF @@TRANCOUNT > 0
            ROLLBACK;
        THROW;
    END CATCH;
END;
GO

-- ============================================================================
-- SP 7: Promotion.usp_ClaimVoucher
-- Enforces Voucher.limit_per_user > 1 safely under UPDLOCK, ROWLOCK.
-- ============================================================================

CREATE OR ALTER PROCEDURE Promotion.usp_ClaimVoucher
    @UserId        BIGINT,
    @VoucherCode   VARCHAR(32),
    @UserVoucherId BIGINT OUTPUT
AS
BEGIN
    SET NOCOUNT ON;
    SET XACT_ABORT ON;

    DECLARE @Now          DATETIME2(7) = SYSDATETIME();
    DECLARE @VoucherId    BIGINT;
    DECLARE @LimitPerUser INT;
    DECLARE @Quota        INT;
    DECLARE @UsedCount    INT;
    DECLARE @ExistingCnt  INT;

    BEGIN TRY
        BEGIN TRAN;

        SELECT
            @VoucherId = voucher_id,
            @LimitPerUser = limit_per_user,
            @Quota = usage_quota,
            @UsedCount = used_count
        FROM Promotion.Voucher WITH (UPDLOCK, ROWLOCK)
        WHERE voucher_code = @VoucherCode
          AND is_active = 1
          AND @Now BETWEEN valid_start_timestamp AND valid_end_timestamp;

        IF @VoucherId IS NULL
            THROW 50051, N'Voucher not found, inactive, or outside valid window.', 1;

        IF @UsedCount >= @Quota
            THROW 50051, N'Voucher usage quota is exhausted.', 1;

        SELECT @ExistingCnt = COUNT(*)
        FROM Promotion.UserVoucher WITH (UPDLOCK, ROWLOCK)
        WHERE user_id = @UserId
          AND voucher_id = @VoucherId;

        IF @ExistingCnt >= @LimitPerUser
            THROW 50050, N'User has already reached the claim limit for this voucher.', 1;

        INSERT INTO Promotion.UserVoucher (user_id, voucher_id, claimed_timestamp, usage_status)
        VALUES (@UserId, @VoucherId, @Now, 'Available');

        SET @UserVoucherId = SCOPE_IDENTITY();

        COMMIT;
    END TRY
    BEGIN CATCH
        IF @@TRANCOUNT > 0
            ROLLBACK;
        THROW;
    END CATCH;
END;
GO

-- ============================================================================
-- SP 8: Ordering.usp_CreateReturnRequest
-- Enforces cumulative SUM(return_quantity) <= OrderItem.quantity (BR-07).
-- ============================================================================

CREATE OR ALTER PROCEDURE Ordering.usp_CreateReturnRequest
    @OrderItemId           BIGINT,
    @OrderTimestamp        DATETIME2(7),
    @ReturnQuantity        INT,
    @RequestType           VARCHAR(20),
    @ReasonCategory        VARCHAR(40),
    @Description           NVARCHAR(1000),
    @RequestedRefundAmount DECIMAL(18,2),
    @EvidenceMediaKeysJson NVARCHAR(MAX) = NULL,
    @ReturnRequestId       BIGINT OUTPUT
AS
BEGIN
    SET NOCOUNT ON;
    SET XACT_ABORT ON;

    DECLARE @Now              DATETIME2(7) = SYSDATETIME();
    DECLARE @SubOrderId       BIGINT;
    DECLARE @OrderItemQty     INT;
    DECLARE @LineTotal        DECIMAL(18,2);
    DECLARE @SubOrderStatus   VARCHAR(24);
    DECLARE @AlreadyRequested INT;

    BEGIN TRY
        BEGIN TRAN;

        SELECT
            @SubOrderId = oi.suborder_id,
            @OrderItemQty = oi.quantity,
            @LineTotal = oi.line_total
        FROM Ordering.OrderItem AS oi WITH (UPDLOCK, ROWLOCK)
        WHERE oi.order_item_id = @OrderItemId
          AND oi.order_timestamp = @OrderTimestamp;

        IF @SubOrderId IS NULL
            THROW 50061, N'OrderItem not found.', 1;

        SELECT @SubOrderStatus = order_status
        FROM Ordering.SubOrder WITH (UPDLOCK, ROWLOCK)
        WHERE suborder_id = @SubOrderId
          AND order_timestamp = @OrderTimestamp;

        IF @SubOrderStatus NOT IN ('Delivered', 'Completed', 'ReturnInProgress')
            THROW 50061, N'Return requests are only allowed on Delivered or Completed suborders.', 1;

        SELECT @AlreadyRequested = ISNULL(SUM(return_quantity), 0)
        FROM Ordering.ReturnRequest
        WHERE order_item_id = @OrderItemId
          AND order_timestamp = @OrderTimestamp
          AND resolution_status <> 'Rejected';

        IF @AlreadyRequested + @ReturnQuantity > @OrderItemQty
            THROW 50060, N'Cumulative return quantity exceeds OrderItem quantity.', 1;

        IF @RequestedRefundAmount > @LineTotal
            THROW 50062, N'Requested refund amount exceeds OrderItem line_total.', 1;

        INSERT INTO Ordering.ReturnRequest (
            order_item_id, order_timestamp, return_quantity, request_type,
            reason_category, description, evidence_media_keys_json,
            requested_refund_amount, resolution_status, created_timestamp
        )
        VALUES (
            @OrderItemId, @OrderTimestamp, @ReturnQuantity, @RequestType,
            @ReasonCategory, @Description, @EvidenceMediaKeysJson,
            @RequestedRefundAmount, 'PendingShop', @Now
        );

        SET @ReturnRequestId = SCOPE_IDENTITY();

        IF @SubOrderStatus <> 'ReturnInProgress'
        BEGIN
            UPDATE Ordering.SubOrder
            SET order_status = 'ReturnInProgress'
            WHERE suborder_id = @SubOrderId
              AND order_timestamp = @OrderTimestamp;

            INSERT INTO Ordering.OrderStatusLog (
                suborder_id, order_timestamp, from_status, to_status,
                actor_type, actor_id, reason_note, changed_timestamp
            )
            VALUES (
                @SubOrderId, @OrderTimestamp, @SubOrderStatus, 'ReturnInProgress',
                'Buyer', NULL, N'Return request opened', @Now
            );
        END;

        COMMIT;
    END TRY
    BEGIN CATCH
        IF @@TRANCOUNT > 0
            ROLLBACK;
        THROW;
    END CATCH;
END;
GO

-- ============================================================================
-- SP 9: Ordering.usp_CreateRefund
-- Enforces cross-FK alignment & cumulative SUM(refund_amount) over
-- refund_status <> 'Failed' <= SubOrder.buyer_paid_subtotal (BR-07).
-- ============================================================================

CREATE OR ALTER PROCEDURE Ordering.usp_CreateRefund
    @PaymentId             BIGINT,
    @SubOrderId            BIGINT,
    @OrderTimestamp        DATETIME2(7),
    @ReturnRequestId       BIGINT        = NULL,
    @RefundMethodType      VARCHAR(24)   = 'OriginalMethod',
    @RefundDestinationNote NVARCHAR(200) = NULL,
    @TriggerType           VARCHAR(24),
    @RefundAmount          DECIMAL(18,2),
    @RefundId              BIGINT OUTPUT
AS
BEGIN
    SET NOCOUNT ON;
    SET XACT_ABORT ON;

    DECLARE @Now              DATETIME2(7) = SYSDATETIME();
    DECLARE @SoFullOrderId    BIGINT;
    DECLARE @BuyerPaidSub     DECIMAL(18,2);
    DECLARE @PayFullOrderId   BIGINT;
    DECLARE @PaySubOrderId    BIGINT;
    DECLARE @PayOrderTs       DATETIME2(7);
    DECLARE @PayMethod        VARCHAR(24);
    DECLARE @PayStatus        VARCHAR(20);
    DECLARE @AlreadyRefunded  DECIMAL(18,2);
    DECLARE @RrSubOrderId     BIGINT;
    DECLARE @RrOrderTs        DATETIME2(7);
    DECLARE @RrStatus         VARCHAR(24);

    BEGIN TRY
        BEGIN TRAN;

        SELECT
            @SoFullOrderId = full_order_id,
            @BuyerPaidSub = buyer_paid_subtotal
        FROM Ordering.SubOrder WITH (UPDLOCK, ROWLOCK)
        WHERE suborder_id = @SubOrderId
          AND order_timestamp = @OrderTimestamp;

        IF @SoFullOrderId IS NULL
            THROW 50070, N'SubOrder not found.', 1;

        SELECT
            @PayFullOrderId = full_order_id,
            @PaySubOrderId = suborder_id,
            @PayOrderTs = order_timestamp,
            @PayMethod = payment_method_type,
            @PayStatus = payment_status
        FROM Ordering.Payment
        WHERE payment_id = @PaymentId;

        IF @PayFullOrderId IS NULL OR @PayStatus <> 'Succeeded'
            THROW 50070, N'Refund requires a Succeeded Payment.', 1;

        IF @PayFullOrderId <> @SoFullOrderId
            THROW 50070, N'Payment.full_order_id does not match SubOrder.full_order_id.', 1;

        IF @PayMethod = 'COD' AND (@PaySubOrderId <> @SubOrderId OR @PayOrderTs <> @OrderTimestamp)
            THROW 50070, N'COD Payment must match the target SubOrder.', 1;

        IF @ReturnRequestId IS NOT NULL
        BEGIN
            SELECT
                @RrSubOrderId = oi.suborder_id,
                @RrOrderTs = oi.order_timestamp,
                @RrStatus = rr.resolution_status
            FROM Ordering.ReturnRequest AS rr
            INNER JOIN Ordering.OrderItem AS oi
                ON oi.order_item_id = rr.order_item_id
               AND oi.order_timestamp = rr.order_timestamp
            WHERE rr.return_request_id = @ReturnRequestId;

            IF @RrSubOrderId IS NULL OR @RrSubOrderId <> @SubOrderId OR @RrOrderTs <> @OrderTimestamp
                THROW 50071, N'ReturnRequest does not belong to the target SubOrder.', 1;

            IF @RrStatus <> 'Approved'
                THROW 50071, N'ReturnRequest must be Approved before issuing a refund.', 1;
        END;

        SELECT @AlreadyRefunded = ISNULL(SUM(refund_amount), 0)
        FROM Ordering.Refund
        WHERE suborder_id = @SubOrderId
          AND order_timestamp = @OrderTimestamp
          AND refund_status <> 'Failed';

        IF @AlreadyRefunded + @RefundAmount > @BuyerPaidSub
            THROW 50072, N'Cumulative non-failed refunds exceed SubOrder.buyer_paid_subtotal.', 1;

        INSERT INTO Ordering.Refund (
            payment_id, suborder_id, order_timestamp, return_request_id,
            refund_method_type, refund_destination_note, trigger_type,
            refund_amount, refund_status, created_timestamp
        )
        VALUES (
            @PaymentId, @SubOrderId, @OrderTimestamp, @ReturnRequestId,
            @RefundMethodType, @RefundDestinationNote, @TriggerType,
            @RefundAmount, 'Pending', @Now
        );

        SET @RefundId = SCOPE_IDENTITY();

        COMMIT;
    END TRY
    BEGIN CATCH
        IF @@TRANCOUNT > 0
            ROLLBACK;
        THROW;
    END CATCH;
END;
GO

-- ============================================================================
-- SP 10: Catalog.usp_SearchProducts
-- HIERARCHYID subtree + covering browse/top-sales indexes +
-- vw_ProductRatingSummary WITH (NOEXPAND) + conditional Full-Text CONTAINSTABLE
-- (cleanly falls back to LIKE when FTS is not installed).
-- ============================================================================

CREATE OR ALTER PROCEDURE Catalog.usp_SearchProducts
    @CategoryId       INT           = NULL,
    @Keyword          NVARCHAR(200) = NULL,
    @MinPrice         DECIMAL(18,2) = NULL,
    @MaxPrice         DECIMAL(18,2) = NULL,
    @ShipFromProvince NVARCHAR(100) = NULL,
    @SortBy           VARCHAR(20)   = 'TopSales', -- TopSales | PriceAsc | PriceDesc | Rating
    @PageNumber       INT           = 1,
    @PageSize         INT           = 20
AS
BEGIN
    SET NOCOUNT ON;

    IF @PageNumber < 1 SET @PageNumber = 1;
    IF @PageSize < 1 SET @PageSize = 20;
    IF @PageSize > 100 SET @PageSize = 100;

    DECLARE @Offset INT = (@PageNumber - 1) * @PageSize;
    DECLARE @CatPath HIERARCHYID = NULL;
    DECLARE @UseFts BIT = 0;

    IF @CategoryId IS NOT NULL
        SELECT @CatPath = category_path FROM Catalog.Category WHERE category_id = @CategoryId;

    IF @Keyword IS NOT NULL AND LTRIM(RTRIM(@Keyword)) <> N''
       AND FULLTEXTSERVICEPROPERTY('IsFullTextInstalled') = 1
       AND EXISTS (SELECT 1 FROM sys.fulltext_indexes WHERE object_id = OBJECT_ID(N'Catalog.Product'))
        SET @UseFts = 1;

    DECLARE @Sql NVARCHAR(MAX) = N'
        SELECT
            p.product_id,
            p.shop_id,
            p.category_id,
            p.product_title,
            p.brand,
            p.thumbnail_img_key,
            p.min_display_price,
            p.total_sold_count,
            sa.region_province AS ship_from_province,
            ISNULL(prs.review_count, 0) AS review_count,
            CASE WHEN ISNULL(prs.review_count, 0) = 0 THEN NULL
                 ELSE CAST(CAST(prs.rating_sum AS DECIMAL(10,2)) / prs.review_count AS DECIMAL(3,2))
            END AS avg_rating
        FROM Catalog.Product AS p
        INNER JOIN Catalog.Category AS c
            ON c.category_id = p.category_id
        LEFT JOIN Seller.ShopAddress AS sa
            ON sa.shop_id = p.shop_id
           AND sa.is_default_pickup = 1
        LEFT JOIN Ordering.vw_ProductRatingSummary AS prs WITH (NOEXPAND)
            ON prs.product_id = p.product_id ';

    IF @UseFts = 1
        SET @Sql += N'INNER JOIN CONTAINSTABLE(Catalog.Product, product_title, @FtsQuery) AS ft ON ft.[KEY] = p.product_id ';

    SET @Sql += N'
        WHERE p.status = ''Active''
          AND (@CatPath IS NULL OR c.category_path.IsDescendantOf(@CatPath) = 1)
          AND (@MinPrice IS NULL OR p.min_display_price >= @MinPrice)
          AND (@MaxPrice IS NULL OR p.min_display_price <= @MaxPrice)
          AND (@ShipFromProvince IS NULL OR sa.region_province = @ShipFromProvince) ';

    IF @UseFts = 0 AND @Keyword IS NOT NULL AND LTRIM(RTRIM(@Keyword)) <> N''
        SET @Sql += N'AND p.product_title LIKE N''%'' + @Keyword + N''%'' ';

    SET @Sql += N'
        ORDER BY ' +
        CASE @SortBy
            WHEN 'PriceAsc'  THEN N'p.min_display_price ASC, p.product_id ASC'
            WHEN 'PriceDesc' THEN N'p.min_display_price DESC, p.product_id ASC'
            WHEN 'Rating'    THEN N'CASE WHEN ISNULL(prs.review_count, 0) = 0 THEN 0 ELSE CAST(prs.rating_sum AS DECIMAL(10,2)) / prs.review_count END DESC, ISNULL(prs.review_count, 0) DESC, p.product_id ASC'
            ELSE N'p.total_sold_count DESC, p.product_id ASC'
        END + N'
        OFFSET @Offset ROWS FETCH NEXT @PageSize ROWS ONLY
        OPTION (RECOMPILE);';

    DECLARE @FtsQuery NVARCHAR(400) = NULL;
    IF @UseFts = 1
        SET @FtsQuery = N'"' + REPLACE(LTRIM(RTRIM(@Keyword)), N'"', N'""') + N'*"';

    EXEC sys.sp_executesql
        @Sql,
        N'@CatPath HIERARCHYID, @Keyword NVARCHAR(200), @FtsQuery NVARCHAR(400), @MinPrice DECIMAL(18,2), @MaxPrice DECIMAL(18,2), @ShipFromProvince NVARCHAR(100), @Offset INT, @PageSize INT',
        @CatPath = @CatPath,
        @Keyword = @Keyword,
        @FtsQuery = @FtsQuery,
        @MinPrice = @MinPrice,
        @MaxPrice = @MaxPrice,
        @ShipFromProvince = @ShipFromProvince,
        @Offset = @Offset,
        @PageSize = @PageSize;
END;
GO

-- ============================================================================
-- ROLE EXECUTE GRANTS
-- ============================================================================

GRANT EXECUTE ON Seller.usp_AdvanceSubOrderStatus TO role_seller_app;
GRANT EXECUTE ON Seller.usp_RequestShopPayout TO role_seller_app;
GO
