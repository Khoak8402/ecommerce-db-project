/*
 * 06_app_procedures.sql
 * Additive Phase 1 stored procedures, role grants, loginless Admin principals,
 * and idempotent pending-queue seed data for the full 3-portal application.
 *
 * Leaves sql/00_reset_database.sql through sql/05_test_cases.sql and demo/
 * completely untouched.
 *
 * Objects created / configured:
 *   - SP 11: [Identity].usp_SubmitSellerKycAndShop   (Errors 50080-50084)
 *   - SP 12: [Identity].usp_ReviewSellerKyc         (Errors 50085-50089)
 *   - SP 13: Catalog.usp_SaveProductWithVariants    (Errors 50090-50099)
 *   - SP 14: Catalog.usp_AdjustVariantStock         (Errors 50100-50104)
 *   - SP 15: Ordering.usp_SubmitReview              (Errors 50110-50114)
 *   - SP 16: Seller.usp_ReplyReview                 (Errors 50115-50119)
 *   - SP 17: Seller.usp_RespondReturnRequest        (Errors 50120-50125)
 *   - SP 18: Ordering.usp_ArbitrateReturnRequest    (Errors 50130-50135)
 *   - SP 19: Seller.usp_ReviewShopPayout            (Errors 50140-50145)
 *   - Extended grants for role_seller_app
 *   - Loginless Admin principals: catalog_admin_user, operations_admin_user,
 *     finance_admin_user, support_admin_user, super_admin_user
 *   - Idempotent queue seed (pending KYC/Shop, FlashSaleItem nomination,
 *     Requested ShopPayout, EscalatedToAdmin ReturnRequest)
 *
 * Usage:
 *   sqlcmd -S localhost -E -C -b -I -i sql\06_app_procedures.sql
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
-- SP 11: [Identity].usp_SubmitSellerKycAndShop (Errors 50080-50084)
-- Submits/resubmits Seller KYC and creates a Shop, ShopWallet, default
-- ShopAddress (pickup & return), and Owner ShopMember row atomically.
-- ============================================================================

CREATE OR ALTER PROCEDURE [Identity].usp_SubmitSellerKycAndShop
    @UserId            BIGINT,
    @Nationality       NVARCHAR(60),
    @LegalFullName     NVARCHAR(150),
    @IdType            VARCHAR(20),     -- 'CCCD' | 'Passport' | 'NationalID'
    @NationalIdNumber  VARCHAR(50),
    @IdFrontImgKey     VARCHAR(255),
    @IdBackImgKey      VARCHAR(255),
    @PermanentAddress  NVARCHAR(500),
    @ShopName          NVARCHAR(150),
    @ShopSlug          VARCHAR(150),
    @ShopDescription   NVARCHAR(1000) = NULL,
    @CountryId         INT,
    @WarehouseProvince NVARCHAR(100),
    @WarehouseDistrict NVARCHAR(150),
    @WarehouseDetail   NVARCHAR(300),
    @WarehousePhone    VARCHAR(20),
    @ShopId            BIGINT OUTPUT
AS
BEGIN
    SET NOCOUNT ON;
    SET XACT_ABORT ON;

    DECLARE @ExistingKycStatus VARCHAR(20);
    DECLARE @NewShopStatus     VARCHAR(20);

    BEGIN TRY
        IF NOT EXISTS (
            SELECT 1
            FROM [Identity].[User]
            WHERE user_id = @UserId
              AND account_status = 'Active'
        )
            THROW 50080, N'User account does not exist or is not active.', 1;

        IF @IdType NOT IN ('CCCD', 'Passport', 'NationalID')
            THROW 50082, N'Invalid national ID type. Must be CCCD, Passport, or NationalID.', 1;

        IF NOT EXISTS (
            SELECT 1
            FROM [Identity].Country
            WHERE country_id = @CountryId
        )
            THROW 50082, N'Country does not exist.', 1;

        IF LTRIM(RTRIM(ISNULL(@ShopName, N''))) = N''
           OR LTRIM(RTRIM(ISNULL(@ShopSlug, ''))) = ''
            THROW 50082, N'Shop name and slug are required.', 1;

        BEGIN TRAN;

        IF EXISTS (
            SELECT 1
            FROM Seller.ShopMember
            WHERE user_id = @UserId
              AND staff_role = 'Owner'
              AND is_active = 1
        )
            THROW 50081, N'User already owns an active or pending shop.', 1;

        IF EXISTS (
            SELECT 1
            FROM Seller.Shop
            WHERE shop_name = @ShopName OR shop_slug = @ShopSlug
        )
            THROW 50083, N'Shop name or slug is already taken.', 1;

        IF EXISTS (
            SELECT 1
            FROM [Identity].UserPersonalInfo
            WHERE nationality = @Nationality
              AND id_type = @IdType
              AND national_id_number = @NationalIdNumber
              AND user_id <> @UserId
        )
            THROW 50084, N'National ID document is already registered to another user.', 1;

        SELECT @ExistingKycStatus = kyc_status
        FROM [Identity].UserPersonalInfo WITH (UPDLOCK, ROWLOCK)
        WHERE user_id = @UserId;

        IF @ExistingKycStatus IS NULL
        BEGIN
            INSERT INTO [Identity].UserPersonalInfo (
                user_id, nationality, legal_full_name, national_id_number,
                id_type, id_front_img_key, id_back_img_key, permanent_address,
                kyc_status, verified_by_admin_id, verified_timestamp
            )
            VALUES (
                @UserId, @Nationality, @LegalFullName, @NationalIdNumber,
                @IdType, @IdFrontImgKey, @IdBackImgKey, @PermanentAddress,
                'Pending', NULL, NULL
            );
            SET @NewShopStatus = 'Pending';
        END
        ELSE IF @ExistingKycStatus = 'Verified'
        BEGIN
            SET @NewShopStatus = 'Active';
        END
        ELSE
        BEGIN
            -- Reset Pending or Rejected KYC for re-verification
            UPDATE [Identity].UserPersonalInfo
            SET nationality          = @Nationality,
                legal_full_name      = @LegalFullName,
                national_id_number   = @NationalIdNumber,
                id_type              = @IdType,
                id_front_img_key     = @IdFrontImgKey,
                id_back_img_key      = @IdBackImgKey,
                permanent_address    = @PermanentAddress,
                kyc_status           = 'Pending',
                verified_by_admin_id = NULL,
                verified_timestamp   = NULL
            WHERE user_id = @UserId;
            SET @NewShopStatus = 'Pending';
        END;

        INSERT INTO Seller.Shop (shop_name, shop_slug, description, status)
        VALUES (@ShopName, @ShopSlug, @ShopDescription, @NewShopStatus);

        SET @ShopId = SCOPE_IDENTITY();

        INSERT INTO Seller.ShopWallet (shop_id, available_balance)
        VALUES (@ShopId, 0.00);

        INSERT INTO Seller.ShopAddress (
            shop_id, country_id, contact_full_name, phone_number,
            region_province, district_ward, detail_address, address_label,
            is_default_pickup, is_default_return
        )
        VALUES (
            @ShopId, @CountryId, @LegalFullName, @WarehousePhone,
            @WarehouseProvince, @WarehouseDistrict, @WarehouseDetail, N'Main Warehouse',
            1, 1
        );

        INSERT INTO Seller.ShopMember (shop_id, user_id, staff_role, is_active)
        VALUES (@ShopId, @UserId, 'Owner', 1);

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
-- SP 12: [Identity].usp_ReviewSellerKyc (Errors 50085-50089)
-- Admin KYC verification (OperationsAdmin / SuperAdmin). Transitions the
-- applicant's Pending shop to Active (Verified) or Suspended (Rejected).
-- ============================================================================

CREATE OR ALTER PROCEDURE [Identity].usp_ReviewSellerKyc
    @TargetUserId   BIGINT,
    @AdminId        BIGINT,
    @Decision       VARCHAR(20),         -- 'Verified' | 'Rejected'
    @ModerationNote NVARCHAR(500) = NULL
AS
BEGIN
    SET NOCOUNT ON;
    SET XACT_ABORT ON;

    DECLARE @Now           DATETIME2(7) = SYSDATETIME();
    DECLARE @CurrentStatus VARCHAR(20);
    DECLARE @PendingShopId BIGINT;

    BEGIN TRY
        IF NOT EXISTS (
            SELECT 1
            FROM [Identity].AdminAccount
            WHERE admin_id = @AdminId
              AND account_status = 'Active'
              AND admin_role IN ('SuperAdmin', 'OperationsAdmin')
        )
            THROW 50085, N'Active SuperAdmin or OperationsAdmin account required to review KYC.', 1;

        IF @Decision NOT IN ('Verified', 'Rejected')
            THROW 50086, N'KYC decision must be Verified or Rejected.', 1;

        BEGIN TRAN;

        SELECT @CurrentStatus = kyc_status
        FROM [Identity].UserPersonalInfo WITH (UPDLOCK, ROWLOCK)
        WHERE user_id = @TargetUserId;

        IF @CurrentStatus IS NULL
            THROW 50086, N'Seller KYC record not found for the specified user.', 1;

        IF @CurrentStatus <> 'Pending'
            THROW 50087, N'Only Pending KYC records can be reviewed.', 1;

        UPDATE [Identity].UserPersonalInfo
        SET kyc_status           = @Decision,
            verified_by_admin_id = @AdminId,
            verified_timestamp   = @Now
        WHERE user_id = @TargetUserId;

        SELECT @PendingShopId = s.shop_id
        FROM Seller.Shop AS s WITH (UPDLOCK, ROWLOCK)
        INNER JOIN Seller.ShopMember AS sm
            ON sm.shop_id = s.shop_id
           AND sm.user_id = @TargetUserId
           AND sm.staff_role = 'Owner'
           AND sm.is_active = 1
        WHERE s.status = 'Pending';

        IF @PendingShopId IS NOT NULL
        BEGIN
            UPDATE Seller.Shop
            SET status          = CASE WHEN @Decision = 'Verified' THEN 'Active' ELSE 'Suspended' END,
                moderation_note = COALESCE(@ModerationNote, moderation_note)
            WHERE shop_id = @PendingShopId;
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
-- SP 13: Catalog.usp_SaveProductWithVariants (Errors 50090-50099)
-- Creates/updates Product, 1:1 ProductDetail, primary ProductMedia,
-- ProductAttributeValue (enforcing BR-04 inherited required attributes on
-- Active publish), and multi-axis SKU matrix (enforcing BR-03 exact 1 value
-- per axis, sorted combination_key, or 'DEFAULT' for simple products).
-- ============================================================================

CREATE OR ALTER PROCEDURE Catalog.usp_SaveProductWithVariants
    @ShopId               BIGINT,
    @StaffUserId          BIGINT,
    @ProductId            BIGINT        = NULL OUTPUT,
    @CategoryId           INT,
    @ProductTitle         NVARCHAR(255),
    @Brand                NVARCHAR(100) = NULL,
    @ThumbnailImgKey      VARCHAR(255)  = NULL,
    @TargetStatus         VARCHAR(20)   = 'Active',   -- 'Draft' | 'Active' | 'Hidden'
    @PlainDescriptionText NVARCHAR(MAX) = NULL,
    @RichDescriptionJson  NVARCHAR(MAX) = NULL,
    @FullSpecsJson        NVARCHAR(MAX) = NULL,
    @AttributesJson       NVARCHAR(MAX) = NULL,       -- [{"attribute_id":1,"attribute_value":"256"}]
    @AxesJson             NVARCHAR(MAX) = NULL,       -- [{"group_name":"Color","display_order":1,"values":["Black","Silver"]}]
    @VariantsJson         NVARCHAR(MAX)               -- [{"sku_code":"...","base_price":100,"sale_price":90,"stock_on_hand":10,"weight_grams":300,"dimensions_cm":null,"variant_img_key":null,"is_active":1,"options":[{"group_name":"Color","value_label":"Black"}]}]
AS
BEGIN
    SET NOCOUNT ON;
    SET XACT_ABORT ON;

    DECLARE @Now          DATETIME2(7) = SYSDATETIME();
    DECLARE @CatPath      HIERARCHYID;
    DECLARE @CurShopId    BIGINT;
    DECLARE @CurStatus    VARCHAR(20);
    DECLARE @AxisCount    INT = 0;
    DECLARE @MinPrice     DECIMAL(18,2) = 0;

    DECLARE @Attrs TABLE (
        attribute_id    INT           NOT NULL PRIMARY KEY,
        attribute_value NVARCHAR(255) NOT NULL
    );

    DECLARE @Axes TABLE (
        group_name    NVARCHAR(80) NOT NULL PRIMARY KEY,
        display_order TINYINT      NOT NULL
    );

    DECLARE @AxisValues TABLE (
        group_name    NVARCHAR(80)  NOT NULL,
        value_label   NVARCHAR(100) NOT NULL,
        display_order SMALLINT      NOT NULL,
        PRIMARY KEY (group_name, value_label)
    );

    DECLARE @IncomingVariants TABLE (
        row_idx         INT           IDENTITY(1,1) NOT NULL PRIMARY KEY,
        sku_code        VARCHAR(64)   NOT NULL,
        base_price      DECIMAL(18,2) NOT NULL,
        sale_price      DECIMAL(18,2) NOT NULL,
        stock_on_hand   INT           NOT NULL,
        weight_grams    INT           NOT NULL,
        dimensions_cm   VARCHAR(50)   NULL,
        variant_img_key VARCHAR(255)  NULL,
        is_active       BIT           NOT NULL,
        options_json    NVARCHAR(MAX) NULL,
        combination_key VARCHAR(255)  NULL,
        option_summary  NVARCHAR(255) NULL,
        matched_vid     BIGINT        NULL
    );

    DECLARE @ResolvedVariantOpts TABLE (
        row_idx         INT           NOT NULL,
        group_name      NVARCHAR(80)  NOT NULL,
        value_label     NVARCHAR(100) NOT NULL,
        option_group_id BIGINT        NOT NULL,
        option_value_id BIGINT        NOT NULL,
        group_order     TINYINT       NOT NULL,
        PRIMARY KEY (row_idx, option_value_id)
    );

    BEGIN TRY
        -- BR-02: Only active Owner or Manager may create/update products
        IF NOT EXISTS (
            SELECT 1
            FROM Seller.ShopMember
            WHERE shop_id = @ShopId
              AND user_id = @StaffUserId
              AND is_active = 1
              AND staff_role IN ('Owner', 'Manager')
        )
            THROW 50090, N'Only active Owner or Manager staff may create or edit products.', 1;

        IF @TargetStatus NOT IN ('Draft', 'Active', 'Hidden')
            THROW 50091, N'TargetStatus must be Draft, Active, or Hidden.', 1;

        IF LTRIM(RTRIM(ISNULL(@ProductTitle, N''))) = N''
            THROW 50091, N'ProductTitle is required.', 1;

        SELECT @CatPath = category_path
        FROM Catalog.Category
        WHERE category_id = @CategoryId
          AND is_active = 1;

        IF @CatPath IS NULL
            THROW 50091, N'Active category not found.', 1;

        IF @RichDescriptionJson IS NOT NULL AND ISJSON(@RichDescriptionJson) <> 1
            THROW 50091, N'RichDescriptionJson must be valid JSON.', 1;

        IF @FullSpecsJson IS NOT NULL AND ISJSON(@FullSpecsJson) <> 1
            THROW 50091, N'FullSpecsJson must be valid JSON.', 1;

        IF @VariantsJson IS NULL OR ISJSON(@VariantsJson) <> 1
            THROW 50095, N'VariantsJson must be a valid non-empty JSON array.', 1;

        -- Parse attributes JSON
        IF @AttributesJson IS NOT NULL AND LTRIM(RTRIM(@AttributesJson)) <> N''
        BEGIN
            IF ISJSON(@AttributesJson) <> 1
                THROW 50092, N'AttributesJson must be valid JSON.', 1;

            INSERT INTO @Attrs (attribute_id, attribute_value)
            SELECT attribute_id, LTRIM(RTRIM(attribute_value))
            FROM OPENJSON(@AttributesJson)
            WITH (
                attribute_id    INT           '$.attribute_id',
                attribute_value NVARCHAR(255) '$.attribute_value'
            )
            WHERE attribute_id IS NOT NULL
              AND LTRIM(RTRIM(ISNULL(attribute_value, N''))) <> N'';
        END;

        -- Parse variation axes JSON
        IF @AxesJson IS NOT NULL AND LTRIM(RTRIM(@AxesJson)) <> N''
        BEGIN
            IF ISJSON(@AxesJson) <> 1
                THROW 50093, N'AxesJson must be valid JSON.', 1;

            INSERT INTO @Axes (group_name, display_order)
            SELECT
                LTRIM(RTRIM(j.group_name)),
                ISNULL(j.display_order, CAST(ROW_NUMBER() OVER (ORDER BY (SELECT NULL)) AS TINYINT))
            FROM OPENJSON(@AxesJson)
            WITH (
                group_name    NVARCHAR(80)  '$.group_name',
                display_order TINYINT       '$.display_order',
                [values]      NVARCHAR(MAX) '$.values' AS JSON
            ) AS j
            WHERE LTRIM(RTRIM(ISNULL(j.group_name, N''))) <> N'';

            INSERT INTO @AxisValues (group_name, value_label, display_order)
            SELECT
                LTRIM(RTRIM(g.group_name)),
                LTRIM(RTRIM(v.[value])),
                CAST(CAST(v.[key] AS INT) + 1 AS SMALLINT)
            FROM OPENJSON(@AxesJson)
            WITH (
                group_name NVARCHAR(80)  '$.group_name',
                [values]   NVARCHAR(MAX) '$.values' AS JSON
            ) AS g
            CROSS APPLY OPENJSON(g.[values]) AS v
            WHERE LTRIM(RTRIM(ISNULL(g.group_name, N''))) <> N''
              AND LTRIM(RTRIM(ISNULL(v.[value], N''))) <> N'';

            IF EXISTS (
                SELECT 1
                FROM @Axes AS a
                LEFT JOIN @AxisValues AS av ON av.group_name = a.group_name
                WHERE av.value_label IS NULL
            )
                THROW 50093, N'Every variation axis must define at least one option value.', 1;
        END;

        SELECT @AxisCount = COUNT(*) FROM @Axes;

        -- Parse variants JSON
        INSERT INTO @IncomingVariants (
            sku_code, base_price, sale_price, stock_on_hand, weight_grams,
            dimensions_cm, variant_img_key, is_active, options_json
        )
        SELECT
            LTRIM(RTRIM(sku_code)),
            base_price,
            sale_price,
            ISNULL(stock_on_hand, 0),
            ISNULL(weight_grams, 100),
            dimensions_cm,
            variant_img_key,
            ISNULL(is_active, 1),
            options_json
        FROM OPENJSON(@VariantsJson)
        WITH (
            sku_code        VARCHAR(64)   '$.sku_code',
            base_price      DECIMAL(18,2) '$.base_price',
            sale_price      DECIMAL(18,2) '$.sale_price',
            stock_on_hand   INT           '$.stock_on_hand',
            weight_grams    INT           '$.weight_grams',
            dimensions_cm   VARCHAR(50)   '$.dimensions_cm',
            variant_img_key VARCHAR(255)  '$.variant_img_key',
            is_active       BIT           '$.is_active',
            options_json    NVARCHAR(MAX) '$.options' AS JSON
        );

        IF NOT EXISTS (SELECT 1 FROM @IncomingVariants)
            THROW 50095, N'At least one SKU variant must be provided.', 1;

        IF EXISTS (
            SELECT 1
            FROM @IncomingVariants
            WHERE ISNULL(sku_code, '') = ''
               OR base_price < 0
               OR sale_price < 0
               OR sale_price > base_price
               OR stock_on_hand < 0
               OR weight_grams <= 0
        )
            THROW 50095, N'Invalid SKU price, stock, weight, or empty sku_code.', 1;

        IF EXISTS (
            SELECT 1
            FROM @IncomingVariants
            GROUP BY sku_code
            HAVING COUNT(*) > 1
        )
            THROW 50094, N'Duplicate sku_code found in VariantsJson.', 1;

        -- BR-03: Simple product (no axes) requires exactly 1 DEFAULT SKU
        IF @AxisCount = 0 AND (SELECT COUNT(*) FROM @IncomingVariants) <> 1
            THROW 50093, N'Simple products without variation axes must define exactly one default SKU.', 1;

        -- BR-04: Validate required ancestor CategoryAttributes when publishing Active
        IF @TargetStatus = 'Active' AND EXISTS (
            SELECT 1
            FROM Catalog.CategoryAttribute AS ca
            INNER JOIN Catalog.Category AS anc
                ON anc.category_id = ca.category_id
            WHERE @CatPath.IsDescendantOf(anc.category_path) = 1
              AND ca.is_required = 1
              AND NOT EXISTS (
                  SELECT 1
                  FROM @Attrs AS a
                  WHERE a.attribute_id = ca.attribute_id
              )
        )
            THROW 50092, N'Missing one or more required category attributes to publish product as Active.', 1;

        BEGIN TRAN;

        -- Create or update Catalog.Product header
        IF @ProductId IS NULL
        BEGIN
            INSERT INTO Catalog.Product (
                shop_id, category_id, product_title, brand,
                thumbnail_img_key, min_display_price, status,
                created_timestamp, updated_timestamp
            )
            VALUES (
                @ShopId, @CategoryId, @ProductTitle, @Brand,
                @ThumbnailImgKey, 0.00, @TargetStatus,
                @Now, @Now
            );

            SET @ProductId = SCOPE_IDENTITY();
        END
        ELSE
        BEGIN
            SELECT
                @CurShopId = shop_id,
                @CurStatus = status
            FROM Catalog.Product WITH (UPDLOCK, ROWLOCK)
            WHERE product_id = @ProductId;

            IF @CurShopId IS NULL OR @CurShopId <> @ShopId
                THROW 50090, N'Product not found for this shop or denied by RLS.', 1;

            IF @CurStatus = 'Banned'
                THROW 50091, N'Banned products cannot be modified or republished by a seller.', 1;

            UPDATE Catalog.Product
            SET category_id       = @CategoryId,
                product_title     = @ProductTitle,
                brand             = @Brand,
                thumbnail_img_key = COALESCE(@ThumbnailImgKey, thumbnail_img_key),
                status            = @TargetStatus,
                updated_timestamp = @Now
            WHERE product_id = @ProductId;
        END;

        -- Upsert 1:1 Catalog.ProductDetail (out-of-row LOB)
        IF EXISTS (SELECT 1 FROM Catalog.ProductDetail WHERE product_id = @ProductId)
        BEGIN
            UPDATE Catalog.ProductDetail
            SET rich_description_json  = COALESCE(@RichDescriptionJson, rich_description_json),
                plain_description_text = COALESCE(@PlainDescriptionText, plain_description_text),
                full_specs_json        = COALESCE(@FullSpecsJson, full_specs_json)
            WHERE product_id = @ProductId;
        END
        ELSE
        BEGIN
            INSERT INTO Catalog.ProductDetail (
                product_id, rich_description_json, plain_description_text, full_specs_json
            )
            VALUES (
                @ProductId, @RichDescriptionJson, @PlainDescriptionText, @FullSpecsJson
            );
        END;

        -- Upsert primary Catalog.ProductMedia (UX_ProductMedia_Primary safe)
        IF @ThumbnailImgKey IS NOT NULL AND LTRIM(RTRIM(@ThumbnailImgKey)) <> ''
        BEGIN
            IF EXISTS (
                SELECT 1
                FROM Catalog.ProductMedia
                WHERE product_id = @ProductId
                  AND is_primary = 1
            )
            BEGIN
                UPDATE Catalog.ProductMedia
                SET media_key = @ThumbnailImgKey
                WHERE product_id = @ProductId
                  AND is_primary = 1;
            END
            ELSE
            BEGIN
                INSERT INTO Catalog.ProductMedia (product_id, media_key, media_type, sort_order, is_primary)
                VALUES (@ProductId, @ThumbnailImgKey, 'Image', 0, 1);
            END;
        END;

        -- Sync Catalog.ProductAttributeValue when @AttributesJson is supplied
        IF @AttributesJson IS NOT NULL AND LTRIM(RTRIM(@AttributesJson)) <> N''
        BEGIN
            DELETE FROM Catalog.ProductAttributeValue
            WHERE product_id = @ProductId;

            INSERT INTO Catalog.ProductAttributeValue (product_id, attribute_id, attribute_value)
            SELECT @ProductId, a.attribute_id, a.attribute_value
            FROM @Attrs AS a
            INNER JOIN Catalog.CategoryAttribute AS ca
                ON ca.attribute_id = a.attribute_id;
        END;

        -- Upsert Option Groups & Option Values and resolve BR-03 combination keys
        IF @AxisCount = 0
        BEGIN
            UPDATE @IncomingVariants
            SET combination_key = 'DEFAULT',
                option_summary  = COALESCE(option_summary, N'Standard');
        END
        ELSE
        BEGIN
            -- Upsert ProductOptionGroup
            UPDATE pog
            SET pog.display_order = a.display_order
            FROM Catalog.ProductOptionGroup AS pog
            INNER JOIN @Axes AS a ON a.group_name = pog.group_name
            WHERE pog.product_id = @ProductId;

            INSERT INTO Catalog.ProductOptionGroup (product_id, group_name, display_order)
            SELECT @ProductId, a.group_name, a.display_order
            FROM @Axes AS a
            WHERE NOT EXISTS (
                SELECT 1
                FROM Catalog.ProductOptionGroup AS pog
                WHERE pog.product_id = @ProductId
                  AND pog.group_name = a.group_name
            );

            -- Upsert ProductOptionValue
            UPDATE pov
            SET pov.display_order = av.display_order
            FROM Catalog.ProductOptionValue AS pov
            INNER JOIN Catalog.ProductOptionGroup AS pog
                ON pog.option_group_id = pov.option_group_id
            INNER JOIN @AxisValues AS av
                ON av.group_name = pog.group_name
               AND av.value_label = pov.value_label
            WHERE pog.product_id = @ProductId;

            INSERT INTO Catalog.ProductOptionValue (option_group_id, value_label, display_order)
            SELECT pog.option_group_id, av.value_label, av.display_order
            FROM @AxisValues AS av
            INNER JOIN Catalog.ProductOptionGroup AS pog
                ON pog.product_id = @ProductId
               AND pog.group_name = av.group_name
            WHERE NOT EXISTS (
                SELECT 1
                FROM Catalog.ProductOptionValue AS pov
                WHERE pov.option_group_id = pog.option_group_id
                  AND pov.value_label = av.value_label
            );

            -- Resolve each incoming variant's options against this product's axes
            IF EXISTS (
                SELECT 1
                FROM @IncomingVariants
                WHERE options_json IS NULL OR ISJSON(options_json) <> 1
            )
                THROW 50093, N'Each variant must specify an options array matching every variation axis.', 1;

            INSERT INTO @ResolvedVariantOpts (
                row_idx, group_name, value_label, option_group_id, option_value_id, group_order
            )
            SELECT DISTINCT
                iv.row_idx,
                pog.group_name,
                pov.value_label,
                pog.option_group_id,
                pov.option_value_id,
                pog.display_order
            FROM @IncomingVariants AS iv
            CROSS APPLY OPENJSON(iv.options_json)
            WITH (
                group_name  NVARCHAR(80)  '$.group_name',
                value_label NVARCHAR(100) '$.value_label'
            ) AS opt
            INNER JOIN Catalog.ProductOptionGroup AS pog
                ON pog.product_id = @ProductId
               AND pog.group_name = LTRIM(RTRIM(opt.group_name))
            INNER JOIN @Axes AS ax
                ON ax.group_name = pog.group_name
            INNER JOIN Catalog.ProductOptionValue AS pov
                ON pov.option_group_id = pog.option_group_id
               AND pov.value_label = LTRIM(RTRIM(opt.value_label));

            -- Require exact count = @AxisCount AND 1 value per axis (no duplicates / missing / unknown)
            IF EXISTS (
                SELECT 1
                FROM @IncomingVariants AS iv
                LEFT JOIN @ResolvedVariantOpts AS rvo ON rvo.row_idx = iv.row_idx
                GROUP BY iv.row_idx
                HAVING COUNT(rvo.option_value_id) <> @AxisCount
                    OR COUNT(DISTINCT rvo.option_group_id) <> @AxisCount
            )
                THROW 50093, N'Each variant must select exactly one valid option value per variation axis.', 1;

            -- Reject any variant specifying extra/unknown options beyond @AxisCount
            IF EXISTS (
                SELECT 1
                FROM @IncomingVariants AS iv
                CROSS APPLY (SELECT COUNT(*) AS raw_cnt FROM OPENJSON(iv.options_json)) AS rc
                WHERE rc.raw_cnt <> @AxisCount
            )
                THROW 50093, N'Variant options contain unknown or duplicate axis entries.', 1;

            -- Build canonical sorted combination_key & human-readable option_summary
            -- (Separate aggregations because T-SQL disallows distinct WITHIN GROUP orderings in one scope)
            UPDATE iv
            SET iv.combination_key = agg.combo_key
            FROM @IncomingVariants AS iv
            INNER JOIN (
                SELECT
                    row_idx,
                    STRING_AGG(CAST(option_value_id AS VARCHAR(20)), '-')
                        WITHIN GROUP (ORDER BY option_value_id ASC) AS combo_key
                FROM @ResolvedVariantOpts
                GROUP BY row_idx
            ) AS agg ON agg.row_idx = iv.row_idx;

            UPDATE iv
            SET iv.option_summary = agg.opt_summary
            FROM @IncomingVariants AS iv
            INNER JOIN (
                SELECT
                    row_idx,
                    STRING_AGG(value_label, N' - ')
                        WITHIN GROUP (ORDER BY group_order ASC, option_value_id ASC) AS opt_summary
                FROM @ResolvedVariantOpts
                GROUP BY row_idx
            ) AS agg ON agg.row_idx = iv.row_idx;
        END;

        IF EXISTS (
            SELECT 1
            FROM @IncomingVariants
            GROUP BY combination_key
            HAVING COUNT(*) > 1
        )
            THROW 50094, N'Duplicate variation combination_key found in VariantsJson.', 1;

        -- Match incoming variants to existing rows (combination_key first, then sku_code)
        UPDATE iv
        SET iv.matched_vid = pv.variant_id
        FROM @IncomingVariants AS iv
        INNER JOIN Catalog.ProductVariant AS pv
            ON pv.product_id = @ProductId
           AND pv.combination_key = iv.combination_key;

        UPDATE iv
        SET iv.matched_vid = pv.variant_id
        FROM @IncomingVariants AS iv
        INNER JOIN Catalog.ProductVariant AS pv
            ON pv.product_id = @ProductId
           AND pv.sku_code = iv.sku_code
        WHERE iv.matched_vid IS NULL
          AND NOT EXISTS (
              SELECT 1 FROM @IncomingVariants AS iv2 WHERE iv2.matched_vid = pv.variant_id
          );

        -- Detect sku_code conflict with another unmatched existing variant
        IF EXISTS (
            SELECT 1
            FROM @IncomingVariants AS iv
            INNER JOIN Catalog.ProductVariant AS pv
                ON pv.product_id = @ProductId
               AND pv.sku_code = iv.sku_code
               AND (iv.matched_vid IS NULL OR pv.variant_id <> iv.matched_vid)
        )
            THROW 50094, N'sku_code conflicts with another existing variant on this product.', 1;

        -- Detect stock_on_hand < stock_reserved on matched existing variants
        IF EXISTS (
            SELECT 1
            FROM @IncomingVariants AS iv
            INNER JOIN Catalog.ProductVariant AS pv
                ON pv.variant_id = iv.matched_vid
            WHERE iv.stock_on_hand < pv.stock_reserved
        )
            THROW 50095, N'Updated stock_on_hand cannot be less than stock_reserved.', 1;

        -- Soft-deactivate existing variants omitted from the incoming set
        UPDATE pv
        SET pv.is_active = 0
        FROM Catalog.ProductVariant AS pv
        WHERE pv.product_id = @ProductId
          AND pv.is_active = 1
          AND NOT EXISTS (
              SELECT 1 FROM @IncomingVariants AS iv WHERE iv.matched_vid = pv.variant_id
          );

        -- Update matched existing variants
        UPDATE pv
        SET pv.sku_code        = iv.sku_code,
            pv.option_summary  = iv.option_summary,
            pv.combination_key = iv.combination_key,
            pv.variant_img_key = COALESCE(iv.variant_img_key, pv.variant_img_key),
            pv.base_price      = iv.base_price,
            pv.sale_price      = iv.sale_price,
            pv.stock_on_hand   = iv.stock_on_hand,
            pv.weight_grams    = iv.weight_grams,
            pv.dimensions_cm   = COALESCE(iv.dimensions_cm, pv.dimensions_cm),
            pv.is_active       = iv.is_active
        FROM Catalog.ProductVariant AS pv
        INNER JOIN @IncomingVariants AS iv
            ON iv.matched_vid = pv.variant_id;

        -- Insert newly created variants
        DECLARE @NewVariants TABLE (
            variant_id      BIGINT      NOT NULL PRIMARY KEY,
            combination_key VARCHAR(255) NOT NULL,
            stock_on_hand   INT         NOT NULL
        );

        INSERT INTO Catalog.ProductVariant (
            product_id, sku_code, option_summary, combination_key,
            variant_img_key, base_price, sale_price, stock_on_hand,
            stock_reserved, weight_grams, dimensions_cm, is_active
        )
        OUTPUT inserted.variant_id, inserted.combination_key, inserted.stock_on_hand
            INTO @NewVariants (variant_id, combination_key, stock_on_hand)
        SELECT
            @ProductId, iv.sku_code, iv.option_summary, iv.combination_key,
            iv.variant_img_key, iv.base_price, iv.sale_price, iv.stock_on_hand,
            0, iv.weight_grams, iv.dimensions_cm, iv.is_active
        FROM @IncomingVariants AS iv
        WHERE iv.matched_vid IS NULL;

        UPDATE iv
        SET iv.matched_vid = nv.variant_id
        FROM @IncomingVariants AS iv
        INNER JOIN @NewVariants AS nv
            ON nv.combination_key = iv.combination_key
        WHERE iv.matched_vid IS NULL;

        -- Initial Restock ledger entry for newly created SKUs with stock > 0
        INSERT INTO Catalog.InventoryTransaction (
            created_timestamp, variant_id, reference_suborder_id,
            quantity_delta, transaction_type, actor_type
        )
        SELECT @Now, nv.variant_id, NULL, nv.stock_on_hand, 'Restock', 'Shop'
        FROM @NewVariants AS nv
        WHERE nv.stock_on_hand > 0;

        -- Sync ProductVariantOption BCNF bridge for incoming variants
        IF @AxisCount > 0
        BEGIN
            DELETE pvo
            FROM Catalog.ProductVariantOption AS pvo
            INNER JOIN @IncomingVariants AS iv
                ON iv.matched_vid = pvo.variant_id;

            INSERT INTO Catalog.ProductVariantOption (variant_id, option_value_id)
            SELECT iv.matched_vid, rvo.option_value_id
            FROM @ResolvedVariantOpts AS rvo
            INNER JOIN @IncomingVariants AS iv
                ON iv.row_idx = rvo.row_idx;
        END;

        -- Refresh cached Product.min_display_price from active SKUs
        SELECT @MinPrice = ISNULL(MIN(sale_price), 0.00)
        FROM Catalog.ProductVariant
        WHERE product_id = @ProductId
          AND is_active = 1;

        UPDATE Catalog.Product
        SET min_display_price = @MinPrice,
            updated_timestamp = @Now
        WHERE product_id = @ProductId;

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
-- SP 14: Catalog.usp_AdjustVariantStock (Errors 50100-50104)
-- Adjusts SKU stock_on_hand safely (>= stock_reserved) and writes an entry
-- to Catalog.InventoryTransaction.
-- ============================================================================

CREATE OR ALTER PROCEDURE Catalog.usp_AdjustVariantStock
    @ShopId          BIGINT,
    @StaffUserId     BIGINT,
    @VariantId       BIGINT,
    @QuantityDelta   INT,
    @TransactionType VARCHAR(24) = 'Restock' -- 'Restock' | 'ManualAdjust'
AS
BEGIN
    SET NOCOUNT ON;
    SET XACT_ABORT ON;

    DECLARE @Now          DATETIME2(7) = SYSDATETIME();
    DECLARE @VarShopId    BIGINT;
    DECLARE @StockOnHand  INT;
    DECLARE @StockResv    INT;

    BEGIN TRY
        IF NOT EXISTS (
            SELECT 1
            FROM Seller.ShopMember
            WHERE shop_id = @ShopId
              AND user_id = @StaffUserId
              AND is_active = 1
              AND staff_role IN ('Owner', 'Manager', 'Packer')
        )
            THROW 50100, N'Only active Owner, Manager, or Packer staff may adjust stock.', 1;

        IF @TransactionType NOT IN ('Restock', 'ManualAdjust')
            THROW 50103, N'TransactionType must be Restock or ManualAdjust.', 1;

        IF @QuantityDelta = 0
            THROW 50102, N'QuantityDelta must be non-zero.', 1;

        BEGIN TRAN;

        SELECT
            @VarShopId   = p.shop_id,
            @StockOnHand = pv.stock_on_hand,
            @StockResv   = pv.stock_reserved
        FROM Catalog.ProductVariant AS pv WITH (UPDLOCK, ROWLOCK)
        INNER JOIN Catalog.Product AS p
            ON p.product_id = pv.product_id
        WHERE pv.variant_id = @VariantId;

        IF @VarShopId IS NULL OR @VarShopId <> @ShopId
            THROW 50101, N'Variant does not belong to the specified shop or denied by RLS.', 1;

        IF @StockOnHand + @QuantityDelta < @StockResv
            THROW 50102, N'Stock adjustment would drop stock_on_hand below stock_reserved.', 1;

        UPDATE Catalog.ProductVariant
        SET stock_on_hand = stock_on_hand + @QuantityDelta
        WHERE variant_id = @VariantId;

        INSERT INTO Catalog.InventoryTransaction (
            created_timestamp, variant_id, reference_suborder_id,
            quantity_delta, transaction_type, actor_type
        )
        VALUES (
            @Now, @VariantId, NULL,
            @QuantityDelta, @TransactionType, 'Shop'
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
-- SP 15: Ordering.usp_SubmitReview (Errors 50110-50114)
-- Verified 1:0..1 buyer review on a Completed OrderItem (BR-08).
-- ============================================================================

CREATE OR ALTER PROCEDURE Ordering.usp_SubmitReview
    @BuyerId        BIGINT,
    @OrderItemId    BIGINT,
    @OrderTimestamp DATETIME2(7),
    @Rating         TINYINT,
    @Comment        NVARCHAR(1000) = NULL,
    @MediaKeysJson  NVARCHAR(MAX)  = NULL,
    @ReviewId       BIGINT OUTPUT
AS
BEGIN
    SET NOCOUNT ON;
    SET XACT_ABORT ON;

    DECLARE @OwnerBuyerId BIGINT;
    DECLARE @OrderStatus  VARCHAR(24);

    BEGIN TRY
        IF @Rating NOT BETWEEN 1 AND 5
            THROW 50113, N'Rating must be between 1 and 5.', 1;

        IF @MediaKeysJson IS NOT NULL AND ISJSON(@MediaKeysJson) <> 1
            THROW 50113, N'MediaKeysJson must be valid JSON.', 1;

        BEGIN TRAN;

        SELECT
            @OwnerBuyerId = fo.buyer_id,
            @OrderStatus  = so.order_status
        FROM Ordering.OrderItem AS oi WITH (UPDLOCK, ROWLOCK)
        INNER JOIN Ordering.SubOrder AS so
            ON so.suborder_id = oi.suborder_id
           AND so.order_timestamp = oi.order_timestamp
        INNER JOIN Ordering.FullOrder AS fo
            ON fo.full_order_id = so.full_order_id
        WHERE oi.order_item_id = @OrderItemId
          AND oi.order_timestamp = @OrderTimestamp;

        IF @OwnerBuyerId IS NULL OR @OwnerBuyerId <> @BuyerId
            THROW 50110, N'OrderItem not found or does not belong to buyer.', 1;

        IF @OrderStatus <> 'Completed'
            THROW 50111, N'Reviews may only be submitted for Completed orders.', 1;

        IF EXISTS (
            SELECT 1
            FROM Ordering.Review
            WHERE order_item_id = @OrderItemId
              AND order_timestamp = @OrderTimestamp
        )
            THROW 50112, N'A review has already been submitted for this OrderItem.', 1;

        INSERT INTO Ordering.Review (
            order_item_id, order_timestamp, rating, comment, media_keys_json
        )
        VALUES (
            @OrderItemId, @OrderTimestamp, @Rating, @Comment, @MediaKeysJson
        );

        SET @ReviewId = SCOPE_IDENTITY();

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
-- SP 16: Seller.usp_ReplyReview (Errors 50115-50119)
-- Scoped Seller reply on a review belonging to the shop's SubOrder.
-- ============================================================================

CREATE OR ALTER PROCEDURE Seller.usp_ReplyReview
    @ShopId      BIGINT,
    @StaffUserId BIGINT,
    @ReviewId    BIGINT,
    @SellerReply NVARCHAR(1000)
AS
BEGIN
    SET NOCOUNT ON;
    SET XACT_ABORT ON;

    DECLARE @RevShopId BIGINT;

    BEGIN TRY
        IF NOT EXISTS (
            SELECT 1
            FROM Seller.ShopMember
            WHERE shop_id = @ShopId
              AND user_id = @StaffUserId
              AND is_active = 1
              AND staff_role IN ('Owner', 'Manager', 'Support')
        )
            THROW 50115, N'Only active Owner, Manager, or Support staff may reply to reviews.', 1;

        IF LTRIM(RTRIM(ISNULL(@SellerReply, N''))) = N''
            THROW 50117, N'Seller reply text cannot be empty.', 1;

        BEGIN TRAN;

        SELECT @RevShopId = so.shop_id
        FROM Ordering.Review AS r WITH (UPDLOCK, ROWLOCK)
        INNER JOIN Ordering.OrderItem AS oi
            ON oi.order_item_id = r.order_item_id
           AND oi.order_timestamp = r.order_timestamp
        INNER JOIN Ordering.SubOrder AS so
            ON so.suborder_id = oi.suborder_id
           AND so.order_timestamp = oi.order_timestamp
        WHERE r.review_id = @ReviewId;

        IF @RevShopId IS NULL OR @RevShopId <> @ShopId
            THROW 50116, N'Review does not exist for the specified shop.', 1;

        UPDATE Ordering.Review
        SET seller_reply      = @SellerReply,
            replied_timestamp = SYSDATETIME()
        WHERE review_id = @ReviewId;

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
-- SP 17: Seller.usp_RespondReturnRequest (Errors 50120-50125)
-- Seller handles PendingShop/AwaitingReturnShipment/Inspecting returns.
-- On 'Approved', marks Approved first, chains Ordering.usp_CreateRefund,
-- marks Refund Succeeded, settles/forfeits SubOrder, and restocks if
-- request_type = 'ReturnAndRefund'.
-- ============================================================================

CREATE OR ALTER PROCEDURE Seller.usp_RespondReturnRequest
    @ShopId                BIGINT,
    @StaffUserId           BIGINT,
    @ReturnRequestId       BIGINT,
    @Action                VARCHAR(24),   -- 'AwaitingReturnShipment' | 'Approved' | 'EscalatedToAdmin'
    @ApprovedRefundAmount  DECIMAL(18,2) = NULL,
    @ResolutionNote        NVARCHAR(500) = NULL,
    @RefundMethodType      VARCHAR(24)   = 'OriginalMethod',
    @RefundDestinationNote NVARCHAR(200) = NULL
AS
BEGIN
    SET NOCOUNT ON;
    SET XACT_ABORT ON;

    DECLARE @Now              DATETIME2(7) = SYSDATETIME();
    DECLARE @RrShopId         BIGINT;
    DECLARE @RrStatus         VARCHAR(24);
    DECLARE @ReqType          VARCHAR(20);
    DECLARE @ReqAmount        DECIMAL(18,2);
    DECLARE @ReturnQty        INT;
    DECLARE @SubOrderId       BIGINT;
    DECLARE @OrderTimestamp   DATETIME2(7);
    DECLARE @FullOrderId      BIGINT;
    DECLARE @VariantId        BIGINT;
    DECLARE @SettlementStatus VARCHAR(24);
    DECLARE @SoStatus         VARCHAR(24);
    DECLARE @PayMethod        VARCHAR(24);
    DECLARE @PaymentId        BIGINT;
    DECLARE @FinalAmt         DECIMAL(18,2);
    DECLARE @RefundId         BIGINT;
    DECLARE @WalletBalance    DECIMAL(18,2);

    BEGIN TRY
        IF NOT EXISTS (
            SELECT 1
            FROM Seller.ShopMember
            WHERE shop_id = @ShopId
              AND user_id = @StaffUserId
              AND is_active = 1
              AND staff_role IN ('Owner', 'Manager', 'Support')
        )
            THROW 50120, N'Only active Owner, Manager, or Support staff may respond to return requests.', 1;

        IF @Action NOT IN ('AwaitingReturnShipment', 'Approved', 'EscalatedToAdmin')
            THROW 50123, N'Action must be AwaitingReturnShipment, Approved, or EscalatedToAdmin.', 1;

        BEGIN TRAN;

        SELECT
            @RrShopId         = so.shop_id,
            @RrStatus         = rr.resolution_status,
            @ReqType          = rr.request_type,
            @ReqAmount        = rr.requested_refund_amount,
            @ReturnQty        = rr.return_quantity,
            @SubOrderId       = oi.suborder_id,
            @OrderTimestamp   = oi.order_timestamp,
            @FullOrderId      = so.full_order_id,
            @VariantId        = oi.variant_id,
            @SettlementStatus = so.settlement_status,
            @SoStatus         = so.order_status,
            @PayMethod        = fo.payment_method_type
        FROM Ordering.ReturnRequest AS rr WITH (UPDLOCK, ROWLOCK)
        INNER JOIN Ordering.OrderItem AS oi
            ON oi.order_item_id = rr.order_item_id
           AND oi.order_timestamp = rr.order_timestamp
        INNER JOIN Ordering.SubOrder AS so WITH (UPDLOCK, ROWLOCK)
            ON so.suborder_id = oi.suborder_id
           AND so.order_timestamp = oi.order_timestamp
        INNER JOIN Ordering.FullOrder AS fo
            ON fo.full_order_id = so.full_order_id
        WHERE rr.return_request_id = @ReturnRequestId;

        IF @RrShopId IS NULL OR @RrShopId <> @ShopId
            THROW 50121, N'Return request not found for the specified shop.', 1;

        IF @RrStatus NOT IN ('PendingShop', 'AwaitingReturnShipment', 'Inspecting')
            THROW 50121, N'Return request is not in a seller-actionable status.', 1;

        IF @Action IN ('AwaitingReturnShipment', 'EscalatedToAdmin')
        BEGIN
            UPDATE Ordering.ReturnRequest
            SET resolution_status = @Action,
                resolution_note   = COALESCE(@ResolutionNote, resolution_note)
            WHERE return_request_id = @ReturnRequestId;

            COMMIT;
            RETURN;
        END;

        -- @Action = 'Approved'
        SET @FinalAmt = COALESCE(@ApprovedRefundAmount, @ReqAmount);
        IF @FinalAmt <= 0 OR @FinalAmt > @ReqAmount
            THROW 50123, N'ApprovedRefundAmount must be > 0 and <= requested_refund_amount.', 1;

        IF @PayMethod = 'COD'
            SELECT @PaymentId = payment_id
            FROM Ordering.Payment
            WHERE suborder_id = @SubOrderId
              AND order_timestamp = @OrderTimestamp
              AND payment_status = 'Succeeded';
        ELSE
            SELECT @PaymentId = payment_id
            FROM Ordering.Payment
            WHERE full_order_id = @FullOrderId
              AND suborder_id IS NULL
              AND payment_status = 'Succeeded';

        IF @PaymentId IS NULL
            THROW 50124, N'No Succeeded Payment found to issue refund against.', 1;

        -- Handle wallet clawback BEFORE finalizing refund if already settled
        IF @SettlementStatus = 'SettledToShopBalance'
        BEGIN
            SELECT @WalletBalance = available_balance
            FROM Seller.ShopWallet WITH (UPDLOCK, ROWLOCK)
            WHERE shop_id = @ShopId;

            IF @WalletBalance IS NULL OR @WalletBalance < @FinalAmt
                THROW 50122, N'Insufficient ShopWallet balance (or Finance/Owner role required) to approve settled refund.', 1;

            UPDATE Seller.ShopWallet
            SET available_balance = available_balance - @FinalAmt,
                updated_timestamp = @Now
            WHERE shop_id = @ShopId;
        END;

        -- Update ReturnRequest to Approved BEFORE calling usp_CreateRefund
        UPDATE Ordering.ReturnRequest
        SET resolution_status      = 'Approved',
            approved_refund_amount = @FinalAmt,
            resolution_note        = COALESCE(@ResolutionNote, resolution_note),
            resolved_timestamp     = @Now
        WHERE return_request_id = @ReturnRequestId;

        EXEC Ordering.usp_CreateRefund
            @PaymentId             = @PaymentId,
            @SubOrderId            = @SubOrderId,
            @OrderTimestamp        = @OrderTimestamp,
            @ReturnRequestId       = @ReturnRequestId,
            @RefundMethodType      = @RefundMethodType,
            @RefundDestinationNote = @RefundDestinationNote,
            @TriggerType           = 'ApprovedReturn',
            @RefundAmount          = @FinalAmt,
            @RefundId              = @RefundId OUTPUT;

        UPDATE Ordering.Refund
        SET refund_status       = 'Succeeded',
            processed_timestamp = @Now
        WHERE refund_id = @RefundId;

        IF @SettlementStatus = 'Pending'
        BEGIN
            UPDATE Ordering.SubOrder
            SET settlement_status = 'ForfeitedByRefund',
                order_status      = 'Refunded'
            WHERE suborder_id = @SubOrderId
              AND order_timestamp = @OrderTimestamp;
        END
        ELSE
        BEGIN
            UPDATE Ordering.SubOrder
            SET order_status = 'Refunded'
            WHERE suborder_id = @SubOrderId
              AND order_timestamp = @OrderTimestamp;
        END;

        -- Restock physical inventory on ReturnAndRefund
        IF @ReqType = 'ReturnAndRefund'
        BEGIN
            UPDATE Catalog.ProductVariant WITH (UPDLOCK, ROWLOCK)
            SET stock_on_hand = stock_on_hand + @ReturnQty
            WHERE variant_id = @VariantId;

            INSERT INTO Catalog.InventoryTransaction (
                created_timestamp, variant_id, reference_suborder_id,
                quantity_delta, transaction_type, actor_type
            )
            VALUES (
                @Now, @VariantId, @SubOrderId,
                @ReturnQty, 'ReturnRestock', 'Shop'
            );
        END;

        INSERT INTO Ordering.OrderStatusLog (
            suborder_id, order_timestamp, from_status, to_status,
            actor_type, actor_id, reason_note, changed_timestamp
        )
        VALUES (
            @SubOrderId, @OrderTimestamp, @SoStatus, 'Refunded',
            'Shop', @StaffUserId, N'Seller approved return request and issued refund', @Now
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
-- SP 18: Ordering.usp_ArbitrateReturnRequest (Errors 50130-50135)
-- SupportAdmin / SuperAdmin arbitration for EscalatedToAdmin return disputes.
-- ============================================================================

CREATE OR ALTER PROCEDURE Ordering.usp_ArbitrateReturnRequest
    @ReturnRequestId       BIGINT,
    @AdminId               BIGINT,
    @Decision              VARCHAR(20),   -- 'Approved' | 'Rejected'
    @ApprovedRefundAmount  DECIMAL(18,2) = NULL,
    @ResolutionNote        NVARCHAR(500) = NULL,
    @RefundMethodType      VARCHAR(24)   = 'OriginalMethod',
    @RefundDestinationNote NVARCHAR(200) = NULL
AS
BEGIN
    SET NOCOUNT ON;
    SET XACT_ABORT ON;

    DECLARE @Now              DATETIME2(7) = SYSDATETIME();
    DECLARE @RrStatus         VARCHAR(24);
    DECLARE @ReqType          VARCHAR(20);
    DECLARE @ReqAmount        DECIMAL(18,2);
    DECLARE @ReturnQty        INT;
    DECLARE @SubOrderId       BIGINT;
    DECLARE @OrderTimestamp   DATETIME2(7);
    DECLARE @FullOrderId      BIGINT;
    DECLARE @ShopId           BIGINT;
    DECLARE @VariantId        BIGINT;
    DECLARE @SettlementStatus VARCHAR(24);
    DECLARE @SoStatus         VARCHAR(24);
    DECLARE @PayMethod        VARCHAR(24);
    DECLARE @PaymentId        BIGINT;
    DECLARE @FinalAmt         DECIMAL(18,2);
    DECLARE @RefundId         BIGINT;
    DECLARE @RestoredStatus   VARCHAR(24);
    DECLARE @WalletBalance    DECIMAL(18,2);

    BEGIN TRY
        IF NOT EXISTS (
            SELECT 1
            FROM [Identity].AdminAccount
            WHERE admin_id = @AdminId
              AND account_status = 'Active'
              AND admin_role IN ('SuperAdmin', 'SupportAdmin')
        )
            THROW 50130, N'Active SuperAdmin or SupportAdmin account required to arbitrate return requests.', 1;

        IF @Decision NOT IN ('Approved', 'Rejected')
            THROW 50132, N'Arbitration decision must be Approved or Rejected.', 1;

        BEGIN TRAN;

        SELECT
            @RrStatus         = rr.resolution_status,
            @ReqType          = rr.request_type,
            @ReqAmount        = rr.requested_refund_amount,
            @ReturnQty        = rr.return_quantity,
            @SubOrderId       = oi.suborder_id,
            @OrderTimestamp   = oi.order_timestamp,
            @FullOrderId      = so.full_order_id,
            @ShopId           = so.shop_id,
            @VariantId        = oi.variant_id,
            @SettlementStatus = so.settlement_status,
            @SoStatus         = so.order_status,
            @PayMethod        = fo.payment_method_type
        FROM Ordering.ReturnRequest AS rr WITH (UPDLOCK, ROWLOCK)
        INNER JOIN Ordering.OrderItem AS oi
            ON oi.order_item_id = rr.order_item_id
           AND oi.order_timestamp = rr.order_timestamp
        INNER JOIN Ordering.SubOrder AS so WITH (UPDLOCK, ROWLOCK)
            ON so.suborder_id = oi.suborder_id
           AND so.order_timestamp = oi.order_timestamp
        INNER JOIN Ordering.FullOrder AS fo
            ON fo.full_order_id = so.full_order_id
        WHERE rr.return_request_id = @ReturnRequestId;

        IF @RrStatus IS NULL
            THROW 50131, N'Return request not found.', 1;

        IF @RrStatus <> 'EscalatedToAdmin'
            THROW 50131, N'Only EscalatedToAdmin return requests can be arbitrated.', 1;

        IF @Decision = 'Rejected'
        BEGIN
            UPDATE Ordering.ReturnRequest
            SET resolution_status      = 'Rejected',
                arbitrated_by_admin_id = @AdminId,
                resolution_note        = COALESCE(@ResolutionNote, resolution_note),
                resolved_timestamp     = @Now
            WHERE return_request_id = @ReturnRequestId;

            -- Restore SubOrder status if no other active return exists
            IF NOT EXISTS (
                SELECT 1
                FROM Ordering.ReturnRequest AS rr2
                INNER JOIN Ordering.OrderItem AS oi2
                    ON oi2.order_item_id = rr2.order_item_id
                   AND oi2.order_timestamp = rr2.order_timestamp
                WHERE oi2.suborder_id = @SubOrderId
                  AND oi2.order_timestamp = @OrderTimestamp
                  AND rr2.return_request_id <> @ReturnRequestId
                  AND rr2.resolution_status IN ('PendingShop', 'AwaitingReturnShipment', 'Inspecting', 'EscalatedToAdmin')
            )
            BEGIN
                SET @RestoredStatus = CASE WHEN @SettlementStatus = 'SettledToShopBalance' THEN 'Completed' ELSE 'Delivered' END;

                UPDATE Ordering.SubOrder
                SET order_status = @RestoredStatus
                WHERE suborder_id = @SubOrderId
                  AND order_timestamp = @OrderTimestamp;

                INSERT INTO Ordering.OrderStatusLog (
                    suborder_id, order_timestamp, from_status, to_status,
                    actor_type, actor_id, reason_note, changed_timestamp
                )
                VALUES (
                    @SubOrderId, @OrderTimestamp, @SoStatus, @RestoredStatus,
                    'Admin', @AdminId, N'Admin rejected escalated return request', @Now
                );
            END;

            COMMIT;
            RETURN;
        END;

        -- @Decision = 'Approved'
        SET @FinalAmt = COALESCE(@ApprovedRefundAmount, @ReqAmount);
        IF @FinalAmt <= 0 OR @FinalAmt > @ReqAmount
            THROW 50132, N'ApprovedRefundAmount must be > 0 and <= requested_refund_amount.', 1;

        IF @PayMethod = 'COD'
            SELECT @PaymentId = payment_id
            FROM Ordering.Payment
            WHERE suborder_id = @SubOrderId
              AND order_timestamp = @OrderTimestamp
              AND payment_status = 'Succeeded';
        ELSE
            SELECT @PaymentId = payment_id
            FROM Ordering.Payment
            WHERE full_order_id = @FullOrderId
              AND suborder_id IS NULL
              AND payment_status = 'Succeeded';

        IF @PaymentId IS NULL
            THROW 50134, N'No Succeeded Payment found to issue refund against.', 1;

        IF @SettlementStatus = 'SettledToShopBalance'
        BEGIN
            SELECT @WalletBalance = available_balance
            FROM Seller.ShopWallet WITH (UPDLOCK, ROWLOCK)
            WHERE shop_id = @ShopId;

            IF @WalletBalance < @FinalAmt
                THROW 50133, N'Insufficient ShopWallet balance to claw back settled refund amount.', 1;

            UPDATE Seller.ShopWallet
            SET available_balance = available_balance - @FinalAmt,
                updated_timestamp = @Now
            WHERE shop_id = @ShopId;
        END;

        -- Update ReturnRequest to Approved BEFORE calling usp_CreateRefund
        UPDATE Ordering.ReturnRequest
        SET resolution_status      = 'Approved',
            approved_refund_amount = @FinalAmt,
            arbitrated_by_admin_id = @AdminId,
            resolution_note        = COALESCE(@ResolutionNote, resolution_note),
            resolved_timestamp     = @Now
        WHERE return_request_id = @ReturnRequestId;

        EXEC Ordering.usp_CreateRefund
            @PaymentId             = @PaymentId,
            @SubOrderId            = @SubOrderId,
            @OrderTimestamp        = @OrderTimestamp,
            @ReturnRequestId       = @ReturnRequestId,
            @RefundMethodType      = @RefundMethodType,
            @RefundDestinationNote = @RefundDestinationNote,
            @TriggerType           = 'ApprovedReturn',
            @RefundAmount          = @FinalAmt,
            @RefundId              = @RefundId OUTPUT;

        UPDATE Ordering.Refund
        SET refund_status       = 'Succeeded',
            processed_timestamp = @Now
        WHERE refund_id = @RefundId;

        IF @SettlementStatus = 'Pending'
        BEGIN
            UPDATE Ordering.SubOrder
            SET settlement_status = 'ForfeitedByRefund',
                order_status      = 'Refunded'
            WHERE suborder_id = @SubOrderId
              AND order_timestamp = @OrderTimestamp;
        END
        ELSE
        BEGIN
            UPDATE Ordering.SubOrder
            SET order_status = 'Refunded'
            WHERE suborder_id = @SubOrderId
              AND order_timestamp = @OrderTimestamp;
        END;

        IF @ReqType = 'ReturnAndRefund'
        BEGIN
            UPDATE Catalog.ProductVariant WITH (UPDLOCK, ROWLOCK)
            SET stock_on_hand = stock_on_hand + @ReturnQty
            WHERE variant_id = @VariantId;

            INSERT INTO Catalog.InventoryTransaction (
                created_timestamp, variant_id, reference_suborder_id,
                quantity_delta, transaction_type, actor_type
            )
            VALUES (
                @Now, @VariantId, @SubOrderId,
                @ReturnQty, 'ReturnRestock', 'Admin'
            );
        END;

        INSERT INTO Ordering.OrderStatusLog (
            suborder_id, order_timestamp, from_status, to_status,
            actor_type, actor_id, reason_note, changed_timestamp
        )
        VALUES (
            @SubOrderId, @OrderTimestamp, @SoStatus, 'Refunded',
            'Admin', @AdminId, N'Admin approved escalated return request and issued refund', @Now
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
-- SP 19: Seller.usp_ReviewShopPayout (Errors 50140-50145)
-- FinanceAdmin / SuperAdmin payout review. Refunds ShopWallet.available_balance
-- on Rejected; requires @ExternalTransferRef on Transferred.
-- ============================================================================

CREATE OR ALTER PROCEDURE Seller.usp_ReviewShopPayout
    @PayoutId            BIGINT,
    @AdminId             BIGINT,
    @Decision            VARCHAR(20),     -- 'Approved' | 'Transferred' | 'Rejected'
    @ExternalTransferRef VARCHAR(100) = NULL
AS
BEGIN
    SET NOCOUNT ON;
    SET XACT_ABORT ON;

    DECLARE @Now          DATETIME2(7) = SYSDATETIME();
    DECLARE @ShopId       BIGINT;
    DECLARE @CurStatus    VARCHAR(20);
    DECLARE @PayoutAmount DECIMAL(18,2);

    BEGIN TRY
        IF NOT EXISTS (
            SELECT 1
            FROM [Identity].AdminAccount
            WHERE admin_id = @AdminId
              AND account_status = 'Active'
              AND admin_role IN ('SuperAdmin', 'FinanceAdmin')
        )
            THROW 50140, N'Active SuperAdmin or FinanceAdmin account required to review shop payouts.', 1;

        IF @Decision NOT IN ('Approved', 'Transferred', 'Rejected')
            THROW 50141, N'Decision must be Approved, Transferred, or Rejected.', 1;

        IF @Decision = 'Transferred' AND LTRIM(RTRIM(ISNULL(@ExternalTransferRef, ''))) = ''
            THROW 50142, N'ExternalTransferRef is required when marking a payout as Transferred.', 1;

        BEGIN TRAN;

        SELECT
            @ShopId       = shop_id,
            @CurStatus    = payout_status,
            @PayoutAmount = payout_amount
        FROM Seller.ShopPayout WITH (UPDLOCK, ROWLOCK)
        WHERE payout_id = @PayoutId;

        IF @CurStatus IS NULL
            THROW 50141, N'ShopPayout record not found.', 1;

        IF NOT (
            (@CurStatus = 'Requested' AND @Decision IN ('Approved', 'Transferred', 'Rejected'))
            OR (@CurStatus = 'Approved' AND @Decision IN ('Transferred', 'Rejected'))
        )
            THROW 50141, N'Invalid ShopPayout status transition.', 1;

        IF @Decision = 'Rejected'
        BEGIN
            UPDATE Seller.ShopWallet WITH (UPDLOCK, ROWLOCK)
            SET available_balance = available_balance + @PayoutAmount,
                updated_timestamp = @Now
            WHERE shop_id = @ShopId;
        END;

        UPDATE Seller.ShopPayout
        SET payout_status         = @Decision,
            reviewed_by_admin_id  = @AdminId,
            external_transfer_ref = CASE WHEN @Decision = 'Transferred' THEN @ExternalTransferRef ELSE external_transfer_ref END,
            processed_timestamp   = @Now
        WHERE payout_id = @PayoutId;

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
-- ROLE GRANTS & LOGINLESS ADMIN PRINCIPALS (Idempotent)
-- ============================================================================

-- Extended grants for role_seller_app
GRANT SELECT ON Catalog.Category TO role_seller_app;
GRANT SELECT ON Catalog.CategoryAttribute TO role_seller_app;
GRANT SELECT ON Promotion.FlashSaleCampaign TO role_seller_app;
GRANT SELECT ON Ordering.OrderItem TO role_seller_app;
GRANT SELECT ON Ordering.OrderStatusLog TO role_seller_app;
GRANT SELECT ON Ordering.Review TO role_seller_app;
GRANT SELECT ON Ordering.ReturnRequest TO role_seller_app;

GRANT SELECT, INSERT, UPDATE, DELETE ON Catalog.ProductDetail TO role_seller_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON Catalog.ProductMedia TO role_seller_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON Catalog.ProductAttributeValue TO role_seller_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON Catalog.ProductOptionGroup TO role_seller_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON Catalog.ProductOptionValue TO role_seller_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON Catalog.ProductVariant TO role_seller_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON Catalog.ProductVariantOption TO role_seller_app;

GRANT SELECT, INSERT ON Catalog.InventoryTransaction TO role_seller_app;
GRANT SELECT, INSERT ON Promotion.FlashSaleItem TO role_seller_app;
GRANT SELECT, INSERT, UPDATE ON Promotion.Voucher TO role_seller_app;

GRANT EXECUTE ON Catalog.usp_SaveProductWithVariants TO role_seller_app;
GRANT EXECUTE ON Catalog.usp_AdjustVariantStock TO role_seller_app;
GRANT EXECUTE ON Seller.usp_ReplyReview TO role_seller_app;
GRANT EXECUTE ON Seller.usp_RespondReturnRequest TO role_seller_app;
GO

-- Loginless Admin principals mapped to the 4 DB roles from 02_indexes_views_rls.sql
IF DATABASE_PRINCIPAL_ID(N'catalog_admin_user') IS NULL
    CREATE USER catalog_admin_user WITHOUT LOGIN;
IF IS_ROLEMEMBER(N'role_catalog_admin', N'catalog_admin_user') = 0
    ALTER ROLE role_catalog_admin ADD MEMBER catalog_admin_user;

IF DATABASE_PRINCIPAL_ID(N'operations_admin_user') IS NULL
    CREATE USER operations_admin_user WITHOUT LOGIN;
IF IS_ROLEMEMBER(N'role_operations_admin', N'operations_admin_user') = 0
    ALTER ROLE role_operations_admin ADD MEMBER operations_admin_user;

IF DATABASE_PRINCIPAL_ID(N'finance_admin_user') IS NULL
    CREATE USER finance_admin_user WITHOUT LOGIN;
IF IS_ROLEMEMBER(N'role_finance_admin', N'finance_admin_user') = 0
    ALTER ROLE role_finance_admin ADD MEMBER finance_admin_user;

IF DATABASE_PRINCIPAL_ID(N'support_admin_user') IS NULL
    CREATE USER support_admin_user WITHOUT LOGIN;
IF IS_ROLEMEMBER(N'role_support_admin', N'support_admin_user') = 0
    ALTER ROLE role_support_admin ADD MEMBER support_admin_user;

IF DATABASE_PRINCIPAL_ID(N'super_admin_user') IS NULL
    CREATE USER super_admin_user WITHOUT LOGIN;
IF IS_ROLEMEMBER(N'role_catalog_admin', N'super_admin_user') = 0
    ALTER ROLE role_catalog_admin ADD MEMBER super_admin_user;
IF IS_ROLEMEMBER(N'role_operations_admin', N'super_admin_user') = 0
    ALTER ROLE role_operations_admin ADD MEMBER super_admin_user;
IF IS_ROLEMEMBER(N'role_finance_admin', N'super_admin_user') = 0
    ALTER ROLE role_finance_admin ADD MEMBER super_admin_user;
IF IS_ROLEMEMBER(N'role_support_admin', N'super_admin_user') = 0
    ALTER ROLE role_support_admin ADD MEMBER super_admin_user;

GRANT EXECUTE ON [Identity].usp_ReviewSellerKyc TO role_operations_admin;
GRANT EXECUTE ON [Identity].usp_ReviewSellerKyc TO super_admin_user;

GRANT EXECUTE ON Seller.usp_ReviewShopPayout TO role_finance_admin;
GRANT EXECUTE ON Seller.usp_ReviewShopPayout TO super_admin_user;

GRANT EXECUTE ON Ordering.usp_ArbitrateReturnRequest TO role_support_admin;
GRANT EXECUTE ON Ordering.usp_ArbitrateReturnRequest TO super_admin_user;
GO

-- ============================================================================
-- IDEMPOTENT PENDING-QUEUE SEED DATA (Safe for sql/05_test_cases.sql)
-- Never touches minh_buyer / hoa_buyer carts or CUP-SET-4 / AERO14-16-512 stock
-- ============================================================================

DECLARE @SeedVN INT = (SELECT country_id FROM [Identity].Country WHERE iso_code = 'VN');

-- 1. Pending KYC applicant + Pending Shop (GlowBeauty Mart)
IF NOT EXISTS (SELECT 1 FROM [Identity].[User] WHERE user_name = 'glow_owner')
BEGIN
    INSERT INTO [Identity].[User] (user_name, email_address, phone_number, password_hash, gender)
    VALUES ('glow_owner', 'glow.owner@example.com', '0902000099', 'pbkdf2$demo$glow', 'Female');
END;

DECLARE @GlowOwner BIGINT = (SELECT user_id FROM [Identity].[User] WHERE user_name = 'glow_owner');

IF @GlowOwner IS NOT NULL
   AND @SeedVN IS NOT NULL
   AND NOT EXISTS (SELECT 1 FROM Seller.Shop WHERE shop_slug = 'glowbeauty-mart')
BEGIN
    DECLARE @GlowShopId BIGINT;
    EXEC [Identity].usp_SubmitSellerKycAndShop
        @UserId            = @GlowOwner,
        @Nationality       = N'Vietnamese',
        @LegalFullName     = N'Bui Ngoc Anh',
        @IdType            = 'CCCD',
        @NationalIdNumber  = '079199008877',
        @IdFrontImgKey     = 'kyc/glow_f.jpg',
        @IdBackImgKey      = 'kyc/glow_b.jpg',
        @PermanentAddress  = N'77 Pasteurs St, District 1, Ho Chi Minh',
        @ShopName          = N'GlowBeauty Mart',
        @ShopSlug          = 'glowbeauty-mart',
        @ShopDescription   = N'Curated skincare and everyday beauty essentials.',
        @CountryId         = @SeedVN,
        @WarehouseProvince = N'Ho Chi Minh',
        @WarehouseDistrict = N'District 1',
        @WarehouseDetail   = N'77 Pasteurs St',
        @WarehousePhone    = '0902000099',
        @ShopId            = @GlowShopId OUTPUT;
END;

-- 2. Pending FlashSaleItem nomination (KTL-BLK-900 in 12.12 Mega Flash Sale)
DECLARE @SeedCampId INT = (
    SELECT TOP (1) campaign_id
    FROM Promotion.FlashSaleCampaign
    WHERE status = 'Active'
    ORDER BY campaign_id
);
DECLARE @SeedKettleVid BIGINT = (
    SELECT variant_id
    FROM Catalog.ProductVariant
    WHERE sku_code = 'KTL-BLK-900'
);

IF @SeedCampId IS NOT NULL
   AND @SeedKettleVid IS NOT NULL
   AND NOT EXISTS (
       SELECT 1
       FROM Promotion.FlashSaleItem
       WHERE campaign_id = @SeedCampId
         AND variant_id = @SeedKettleVid
   )
BEGIN
    INSERT INTO Promotion.FlashSaleItem (
        campaign_id, variant_id, flash_price, allocated_stock, limit_per_user, approval_status
    )
    VALUES (@SeedCampId, @SeedKettleVid, 690000.00, 15, 1, 'Pending');
END;

-- 3. Requested ShopPayout (50,000 VND from techzone-official by tech_finance)
DECLARE @SeedTechShop BIGINT = (SELECT shop_id FROM Seller.Shop WHERE shop_slug = 'techzone-official');
DECLARE @SeedTechFin  BIGINT = (SELECT user_id FROM [Identity].[User] WHERE user_name = 'tech_finance');

IF @SeedTechShop IS NOT NULL
   AND @SeedTechFin IS NOT NULL
   AND NOT EXISTS (
       SELECT 1
       FROM Seller.ShopPayout
       WHERE shop_id = @SeedTechShop
         AND payout_status = 'Requested'
   )
BEGIN
    DECLARE @SeedWalletBal DECIMAL(18,2) = (
        SELECT available_balance
        FROM Seller.ShopWallet
        WHERE shop_id = @SeedTechShop
    );
    IF ISNULL(@SeedWalletBal, 0) >= 50000.00
    BEGIN
        DECLARE @SeedPayoutId BIGINT;
        EXEC Seller.usp_RequestShopPayout
            @ShopId            = @SeedTechShop,
            @RequestedByUserId = @SeedTechFin,
            @PayoutAmount      = 50000.00,
            @PayoutId          = @SeedPayoutId OUTPUT;
    END;
END;

-- 4. EscalatedToAdmin ReturnRequest on linh_buyer's completed KTL-BLK-900 OrderItem
DECLARE @SeedKettleOi BIGINT;
DECLARE @SeedKettleTs DATETIME2(7);
DECLARE @SeedKettleSub BIGINT;
DECLARE @SeedKettlePrice DECIMAL(18,2);

SELECT TOP (1)
    @SeedKettleOi    = oi.order_item_id,
    @SeedKettleTs    = oi.order_timestamp,
    @SeedKettleSub   = oi.suborder_id,
    @SeedKettlePrice = oi.line_total
FROM Ordering.OrderItem AS oi
INNER JOIN Ordering.SubOrder AS so
    ON so.suborder_id = oi.suborder_id
   AND so.order_timestamp = oi.order_timestamp
INNER JOIN Ordering.FullOrder AS fo
    ON fo.full_order_id = so.full_order_id
INNER JOIN [Identity].[User] AS u
    ON u.user_id = fo.buyer_id
INNER JOIN Catalog.ProductVariant AS pv
    ON pv.variant_id = oi.variant_id
WHERE u.user_name = 'linh_buyer'
  AND pv.sku_code = 'KTL-BLK-900'
  AND so.order_status = 'Completed'
ORDER BY oi.order_item_id;

IF @SeedKettleOi IS NOT NULL
   AND NOT EXISTS (
       SELECT 1
       FROM Ordering.ReturnRequest
       WHERE order_item_id = @SeedKettleOi
         AND order_timestamp = @SeedKettleTs
   )
BEGIN
    DECLARE @SeedRrId BIGINT;
    EXEC Ordering.usp_CreateReturnRequest
        @OrderItemId           = @SeedKettleOi,
        @OrderTimestamp        = @SeedKettleTs,
        @ReturnQuantity        = 1,
        @RequestType           = 'RefundOnly',
        @ReasonCategory        = 'DefectiveItem',
        @Description           = N'Gooseneck lid arrived slightly dented during transit.',
        @RequestedRefundAmount = @SeedKettlePrice,
        @ReturnRequestId       = @SeedRrId OUTPUT;

    UPDATE Ordering.ReturnRequest
    SET resolution_status = 'EscalatedToAdmin',
        resolution_note   = N'Escalated by shop for carrier-damage dispute arbitration.'
    WHERE return_request_id = @SeedRrId;

    INSERT INTO Ordering.OrderStatusLog (
        suborder_id, order_timestamp, from_status, to_status,
        actor_type, actor_id, reason_note
    )
    VALUES (
        @SeedKettleSub, @SeedKettleTs, 'ReturnInProgress', 'ReturnInProgress',
        'System', NULL, N'Return request escalated to platform admin queue'
    );
END;

PRINT N'06_app_procedures.sql completed successfully.';
GO
