/*
 * 01_schemas_and_tables.sql
 * Full physical DDL for EcommerceMarketplace (MS SQL Server 2019/2022/2025).
 *
 * Canonical Scope (synced 1-for-1 with design/ecommerce_marketplace.dbml):
 *   - 5 schemas:  [Identity], Seller, Catalog, Promotion, Ordering
 *   - 36 base tables + 1 temporal history table (Catalog.ProductVariantHistory)
 *   - 54 foreign keys (all ON DELETE NO ACTION ON UPDATE NO ACTION)
 *   - 36 PKs + 11 single-column inline UNIQUE constraints
 *   - 45 non-PK secondary / composite-unique / filtered indexes are deferred to
 *     sql/02_indexes_views_rls.sql so Phase 1 and Phase 2 have zero collisions.
 *   - Monthly range partitioning: pf_MonthlyOrder / ps_MonthlyOrder (36 boundaries)
 *   - System-Versioned Temporal Table: Catalog.ProductVariant
 *   - Out-of-row LOB storage: Catalog.ProductDetail
 *   - Computed PERSISTED column: Ordering.OrderItem.line_total DECIMAL(18,2)
 *
 * Usage:
 *   sqlcmd -S localhost -E -C -b -i sql\00_reset_database.sql
 *   sqlcmd -S localhost -E -C -b -i sql\01_schemas_and_tables.sql
 */

USE EcommerceMarketplace;
GO

SET ANSI_NULLS ON;
SET QUOTED_IDENTIFIER ON;
GO

-- ============================================================================
-- 1. SCHEMAS (Acyclic DAG: Identity <- Seller <- Catalog <- Promotion <- Ordering)
-- ============================================================================

CREATE SCHEMA [Identity];
GO
CREATE SCHEMA Seller;
GO
CREATE SCHEMA Catalog;
GO
CREATE SCHEMA Promotion;
GO
CREATE SCHEMA Ordering;
GO

-- ============================================================================
-- 2. MONTHLY RANGE PARTITION FUNCTION & SCHEME (36 boundaries -> 37 partitions)
-- ============================================================================

CREATE PARTITION FUNCTION pf_MonthlyOrder (DATETIME2(7))
AS RANGE RIGHT FOR VALUES (
    '2025-01-01', '2025-02-01', '2025-03-01', '2025-04-01',
    '2025-05-01', '2025-06-01', '2025-07-01', '2025-08-01',
    '2025-09-01', '2025-10-01', '2025-11-01', '2025-12-01',
    '2026-01-01', '2026-02-01', '2026-03-01', '2026-04-01',
    '2026-05-01', '2026-06-01', '2026-07-01', '2026-08-01',
    '2026-09-01', '2026-10-01', '2026-11-01', '2026-12-01',
    '2027-01-01', '2027-02-01', '2027-03-01', '2027-04-01',
    '2027-05-01', '2027-06-01', '2027-07-01', '2027-08-01',
    '2027-09-01', '2027-10-01', '2027-11-01', '2027-12-01'
);
GO

CREATE PARTITION SCHEME ps_MonthlyOrder
AS PARTITION pf_MonthlyOrder
ALL TO ([PRIMARY]);
GO

-- ============================================================================
-- DOMAIN 1: USER IDENTITY & MINIMAL SEPARATED ADMIN ([Identity].* - 6 Tables)
-- ============================================================================

CREATE TABLE [Identity].Country (
    country_id    INT IDENTITY(1,1) NOT NULL,
    iso_code      CHAR(2)           NOT NULL,
    country_name  NVARCHAR(100)     NOT NULL,
    phone_code    VARCHAR(10)       NOT NULL,
    currency_code CHAR(3)           NOT NULL,
    CONSTRAINT PK_Country PRIMARY KEY CLUSTERED (country_id),
    CONSTRAINT UQ_Country_IsoCode UNIQUE (iso_code),
    CONSTRAINT UQ_Country_Name UNIQUE (country_name)
);
GO

CREATE TABLE [Identity].AdminAccount (
    admin_id          BIGINT IDENTITY(1,1) NOT NULL,
    employee_code     VARCHAR(32)          NOT NULL,
    corporate_email   VARCHAR(255)         NOT NULL,
    password_hash     VARCHAR(255)         NOT NULL,
    full_name         NVARCHAR(150)        NOT NULL,
    admin_role        VARCHAR(30)          NOT NULL,
    account_status    VARCHAR(20)          NOT NULL CONSTRAINT DF_AdminAccount_Status DEFAULT ('Active'),
    created_timestamp DATETIME2(7)         NOT NULL CONSTRAINT DF_AdminAccount_Created DEFAULT (SYSDATETIME()),
    CONSTRAINT PK_AdminAccount PRIMARY KEY CLUSTERED (admin_id),
    CONSTRAINT UQ_AdminAccount_EmployeeCode UNIQUE (employee_code),
    CONSTRAINT UQ_AdminAccount_CorporateEmail UNIQUE (corporate_email),
    CONSTRAINT CK_AdminAccount_Role CHECK (admin_role IN ('SuperAdmin', 'CatalogAdmin', 'OperationsAdmin', 'FinanceAdmin', 'SupportAdmin')),
    CONSTRAINT CK_AdminAccount_Status CHECK (account_status IN ('Active', 'Suspended'))
);
GO

CREATE TABLE [Identity].[User] (
    user_id           BIGINT IDENTITY(1,1) NOT NULL,
    user_name         VARCHAR(64)          NOT NULL,
    email_address     VARCHAR(255)         NOT NULL,
    phone_number      VARCHAR(20)          NOT NULL,
    password_hash     VARCHAR(255)         NOT NULL,
    gender            VARCHAR(16)          NULL,
    dob               DATE                 NULL,
    profile_img_key   VARCHAR(255)         NULL,
    account_status    VARCHAR(20)          NOT NULL CONSTRAINT DF_User_Status DEFAULT ('Active'),
    created_timestamp DATETIME2(7)         NOT NULL CONSTRAINT DF_User_Created DEFAULT (SYSDATETIME()),
    updated_timestamp DATETIME2(7)         NOT NULL CONSTRAINT DF_User_Updated DEFAULT (SYSDATETIME()),
    CONSTRAINT PK_User PRIMARY KEY CLUSTERED (user_id),
    CONSTRAINT UQ_User_UserName UNIQUE (user_name),
    CONSTRAINT UQ_User_Email UNIQUE (email_address),
    CONSTRAINT UQ_User_Phone UNIQUE (phone_number),
    CONSTRAINT CK_User_Gender CHECK (gender IS NULL OR gender IN ('Male', 'Female', 'Other')),
    CONSTRAINT CK_User_Status CHECK (account_status IN ('Active', 'Locked', 'Banned'))
);
GO

CREATE TABLE [Identity].UserPersonalInfo (
    user_id              BIGINT        NOT NULL,
    nationality          NVARCHAR(60)  NOT NULL,
    legal_full_name      NVARCHAR(150) NOT NULL,
    national_id_number   VARCHAR(50)   NOT NULL,
    id_type              VARCHAR(20)   NOT NULL,
    id_front_img_key     VARCHAR(255)  NOT NULL,
    id_back_img_key      VARCHAR(255)  NOT NULL,
    permanent_address    NVARCHAR(500) NOT NULL,
    kyc_status           VARCHAR(20)   NOT NULL CONSTRAINT DF_UserPersonalInfo_KycStatus DEFAULT ('Pending'),
    verified_by_admin_id BIGINT        NULL,
    verified_timestamp   DATETIME2(7)  NULL,
    CONSTRAINT PK_UserPersonalInfo PRIMARY KEY CLUSTERED (user_id),
    CONSTRAINT FK_UserPersonalInfo_User FOREIGN KEY (user_id)
        REFERENCES [Identity].[User] (user_id) ON DELETE NO ACTION ON UPDATE NO ACTION,
    CONSTRAINT FK_UserPersonalInfo_Admin FOREIGN KEY (verified_by_admin_id)
        REFERENCES [Identity].AdminAccount (admin_id) ON DELETE NO ACTION ON UPDATE NO ACTION,
    CONSTRAINT CK_UserPersonalInfo_IdType CHECK (id_type IN ('CCCD', 'Passport', 'NationalID')),
    CONSTRAINT CK_UserPersonalInfo_KycStatus CHECK (kyc_status IN ('Pending', 'Verified', 'Rejected')),
    CONSTRAINT CK_UserPersonalInfo_KycAdminState CHECK (
        (kyc_status = 'Pending' AND verified_by_admin_id IS NULL AND verified_timestamp IS NULL)
        OR (kyc_status IN ('Verified', 'Rejected') AND verified_by_admin_id IS NOT NULL AND verified_timestamp IS NOT NULL)
    )
);
GO

CREATE TABLE [Identity].UserAddress (
    address_id          BIGINT IDENTITY(1,1) NOT NULL,
    user_id             BIGINT               NOT NULL,
    country_id          INT                  NOT NULL,
    recipient_full_name NVARCHAR(150)        NOT NULL,
    phone_number        VARCHAR(20)          NOT NULL,
    region_province     NVARCHAR(100)        NOT NULL,
    district_ward       NVARCHAR(150)        NOT NULL,
    detail_address      NVARCHAR(300)        NOT NULL,
    postal_code         VARCHAR(20)          NULL,
    label               VARCHAR(30)          NOT NULL CONSTRAINT DF_UserAddress_Label DEFAULT ('Home'),
    map_location        GEOGRAPHY            NULL,
    is_default          BIT                  NOT NULL CONSTRAINT DF_UserAddress_IsDefault DEFAULT (0),
    CONSTRAINT PK_UserAddress PRIMARY KEY CLUSTERED (address_id),
    CONSTRAINT FK_UserAddress_User FOREIGN KEY (user_id)
        REFERENCES [Identity].[User] (user_id) ON DELETE NO ACTION ON UPDATE NO ACTION,
    CONSTRAINT FK_UserAddress_Country FOREIGN KEY (country_id)
        REFERENCES [Identity].Country (country_id) ON DELETE NO ACTION ON UPDATE NO ACTION,
    CONSTRAINT CK_UserAddress_Label CHECK (label IN ('Home', 'Office', 'Other'))
);
GO

CREATE TABLE [Identity].UserPaymentMethod (
    user_payment_method_id BIGINT IDENTITY(1,1) NOT NULL,
    user_id                BIGINT               NOT NULL,
    method_type            VARCHAR(24)          NOT NULL,
    provider_name          NVARCHAR(60)         NOT NULL,
    gateway_token          VARCHAR(255)         NULL,
    account_display        NVARCHAR(120)        NOT NULL,
    holder_name            NVARCHAR(150)        NULL,
    expiry_month           TINYINT              NULL,
    expiry_year            SMALLINT             NULL,
    is_default             BIT                  NOT NULL CONSTRAINT DF_UserPaymentMethod_IsDefault DEFAULT (0),
    is_deleted             BIT                  NOT NULL CONSTRAINT DF_UserPaymentMethod_IsDeleted DEFAULT (0),
    created_timestamp      DATETIME2(7)         NOT NULL CONSTRAINT DF_UserPaymentMethod_Created DEFAULT (SYSDATETIME()),
    CONSTRAINT PK_UserPaymentMethod PRIMARY KEY CLUSTERED (user_payment_method_id),
    CONSTRAINT FK_UserPaymentMethod_User FOREIGN KEY (user_id)
        REFERENCES [Identity].[User] (user_id) ON DELETE NO ACTION ON UPDATE NO ACTION,
    CONSTRAINT CK_UserPaymentMethod_Type CHECK (method_type IN ('CreditCard', 'DebitCard', 'EWallet', 'BankAccount')),
    CONSTRAINT CK_UserPaymentMethod_ExpiryMonth CHECK (expiry_month IS NULL OR expiry_month BETWEEN 1 AND 12)
);
GO

-- ============================================================================
-- DOMAIN 2: SHOP OPERATIONS & SELLER PAYOUTS (Seller.* - 5 Tables)
-- ============================================================================

CREATE TABLE Seller.Shop (
    shop_id         BIGINT IDENTITY(1,1) NOT NULL,
    shop_name       NVARCHAR(150)        NOT NULL,
    shop_slug       VARCHAR(150)         NOT NULL,
    description     NVARCHAR(1000)       NULL,
    logo_img_key    VARCHAR(255)         NULL,
    banner_img_key  VARCHAR(255)         NULL,
    status          VARCHAR(20)          NOT NULL CONSTRAINT DF_Shop_Status DEFAULT ('Pending'),
    moderation_note NVARCHAR(500)        NULL,
    joined_date     DATETIME2(7)         NOT NULL CONSTRAINT DF_Shop_JoinedDate DEFAULT (SYSDATETIME()),
    CONSTRAINT PK_Shop PRIMARY KEY CLUSTERED (shop_id),
    CONSTRAINT UQ_Shop_Name UNIQUE (shop_name),
    CONSTRAINT UQ_Shop_Slug UNIQUE (shop_slug),
    CONSTRAINT CK_Shop_Status CHECK (status IN ('Pending', 'Active', 'Vacation', 'Suspended'))
);
GO

CREATE TABLE Seller.ShopWallet (
    shop_id               BIGINT        NOT NULL,
    available_balance     DECIMAL(18,2) NOT NULL CONSTRAINT DF_ShopWallet_Balance DEFAULT (0),
    payout_bank_name      NVARCHAR(100) NULL,
    payout_account_masked VARCHAR(32)   NULL,
    payout_holder_name    NVARCHAR(150) NULL,
    row_version           ROWVERSION    NOT NULL,
    updated_timestamp     DATETIME2(7)  NOT NULL CONSTRAINT DF_ShopWallet_Updated DEFAULT (SYSDATETIME()),
    CONSTRAINT PK_ShopWallet PRIMARY KEY CLUSTERED (shop_id),
    CONSTRAINT FK_ShopWallet_Shop FOREIGN KEY (shop_id)
        REFERENCES Seller.Shop (shop_id) ON DELETE NO ACTION ON UPDATE NO ACTION,
    CONSTRAINT CK_ShopWallet_Balance CHECK (available_balance >= 0)
);
GO

CREATE TABLE Seller.ShopAddress (
    shop_address_id   BIGINT IDENTITY(1,1) NOT NULL,
    shop_id           BIGINT               NOT NULL,
    country_id        INT                  NOT NULL,
    contact_full_name NVARCHAR(150)        NOT NULL,
    phone_number      VARCHAR(20)          NOT NULL,
    region_province   NVARCHAR(100)        NOT NULL,
    district_ward     NVARCHAR(150)        NOT NULL,
    detail_address    NVARCHAR(300)        NOT NULL,
    postal_code       VARCHAR(20)          NULL,
    address_label     NVARCHAR(60)         NOT NULL CONSTRAINT DF_ShopAddress_Label DEFAULT (N'Main Warehouse'),
    map_location      GEOGRAPHY            NULL,
    is_default_pickup BIT                  NOT NULL CONSTRAINT DF_ShopAddress_DefaultPickup DEFAULT (0),
    is_default_return BIT                  NOT NULL CONSTRAINT DF_ShopAddress_DefaultReturn DEFAULT (0),
    CONSTRAINT PK_ShopAddress PRIMARY KEY CLUSTERED (shop_address_id),
    CONSTRAINT FK_ShopAddress_Shop FOREIGN KEY (shop_id)
        REFERENCES Seller.Shop (shop_id) ON DELETE NO ACTION ON UPDATE NO ACTION,
    CONSTRAINT FK_ShopAddress_Country FOREIGN KEY (country_id)
        REFERENCES [Identity].Country (country_id) ON DELETE NO ACTION ON UPDATE NO ACTION
);
GO

CREATE TABLE Seller.ShopMember (
    shop_id          BIGINT       NOT NULL,
    user_id          BIGINT       NOT NULL,
    staff_role       VARCHAR(20)  NOT NULL,
    is_active        BIT          NOT NULL CONSTRAINT DF_ShopMember_IsActive DEFAULT (1),
    joined_timestamp DATETIME2(7) NOT NULL CONSTRAINT DF_ShopMember_Joined DEFAULT (SYSDATETIME()),
    CONSTRAINT PK_ShopMember PRIMARY KEY CLUSTERED (shop_id, user_id),
    CONSTRAINT FK_ShopMember_Shop FOREIGN KEY (shop_id)
        REFERENCES Seller.Shop (shop_id) ON DELETE NO ACTION ON UPDATE NO ACTION,
    CONSTRAINT FK_ShopMember_User FOREIGN KEY (user_id)
        REFERENCES [Identity].[User] (user_id) ON DELETE NO ACTION ON UPDATE NO ACTION,
    CONSTRAINT CK_ShopMember_Role CHECK (staff_role IN ('Owner', 'Manager', 'Packer', 'Finance', 'Support'))
);
GO

CREATE TABLE Seller.ShopPayout (
    payout_id             BIGINT IDENTITY(1,1) NOT NULL,
    shop_id               BIGINT               NOT NULL,
    requested_by_user_id  BIGINT               NOT NULL,
    reviewed_by_admin_id  BIGINT               NULL,
    payout_amount         DECIMAL(18,2)        NOT NULL,
    bank_snapshot         NVARCHAR(300)        NOT NULL,
    external_transfer_ref VARCHAR(100)         NULL,
    payout_status         VARCHAR(20)          NOT NULL CONSTRAINT DF_ShopPayout_Status DEFAULT ('Requested'),
    requested_timestamp   DATETIME2(7)         NOT NULL CONSTRAINT DF_ShopPayout_Requested DEFAULT (SYSDATETIME()),
    processed_timestamp   DATETIME2(7)         NULL,
    CONSTRAINT PK_ShopPayout PRIMARY KEY CLUSTERED (payout_id),
    CONSTRAINT FK_ShopPayout_Wallet FOREIGN KEY (shop_id)
        REFERENCES Seller.ShopWallet (shop_id) ON DELETE NO ACTION ON UPDATE NO ACTION,
    CONSTRAINT FK_ShopPayout_Requester FOREIGN KEY (shop_id, requested_by_user_id)
        REFERENCES Seller.ShopMember (shop_id, user_id) ON DELETE NO ACTION ON UPDATE NO ACTION,
    CONSTRAINT FK_ShopPayout_Admin FOREIGN KEY (reviewed_by_admin_id)
        REFERENCES [Identity].AdminAccount (admin_id) ON DELETE NO ACTION ON UPDATE NO ACTION,
    CONSTRAINT CK_ShopPayout_Amount CHECK (payout_amount > 0),
    CONSTRAINT CK_ShopPayout_Status CHECK (payout_status IN ('Requested', 'Approved', 'Transferred', 'Rejected'))
);
GO

-- ============================================================================
-- DOMAIN 3: CATALOG, SPECIALIZATION, VARIATIONS & INVENTORY (Catalog.* - 11 Tables)
-- ============================================================================

CREATE TABLE Catalog.Category (
    category_id          INT IDENTITY(1,1) NOT NULL,
    parent_category_id   INT               NULL,
    category_path        HIERARCHYID       NOT NULL,
    category_name        NVARCHAR(120)     NOT NULL,
    illustration_img_key VARCHAR(255)      NULL,
    is_active            BIT               NOT NULL CONSTRAINT DF_Category_IsActive DEFAULT (1),
    CONSTRAINT PK_Category PRIMARY KEY CLUSTERED (category_id),
    CONSTRAINT UQ_Category_Path UNIQUE (category_path),
    CONSTRAINT FK_Category_Parent FOREIGN KEY (parent_category_id)
        REFERENCES Catalog.Category (category_id) ON DELETE NO ACTION ON UPDATE NO ACTION
);
GO

CREATE TABLE Catalog.CategoryAttribute (
    attribute_id        INT IDENTITY(1,1) NOT NULL,
    category_id         INT               NOT NULL,
    attribute_code      VARCHAR(64)       NOT NULL,
    attribute_name      NVARCHAR(120)     NOT NULL,
    data_type           VARCHAR(16)       NOT NULL,
    unit                NVARCHAR(20)      NULL,
    allowed_values_json NVARCHAR(MAX)     NULL,
    is_required         BIT               NOT NULL CONSTRAINT DF_CategoryAttribute_Required DEFAULT (0),
    is_filterable       BIT               NOT NULL CONSTRAINT DF_CategoryAttribute_Filterable DEFAULT (0),
    CONSTRAINT PK_CategoryAttribute PRIMARY KEY CLUSTERED (attribute_id),
    CONSTRAINT FK_CategoryAttribute_Category FOREIGN KEY (category_id)
        REFERENCES Catalog.Category (category_id) ON DELETE NO ACTION ON UPDATE NO ACTION,
    CONSTRAINT CK_CategoryAttribute_DataType CHECK (data_type IN ('Text', 'Number', 'Bool', 'Enum')),
    CONSTRAINT CK_CategoryAttribute_AllowedJson CHECK (allowed_values_json IS NULL OR ISJSON(allowed_values_json) = 1)
);
GO

CREATE TABLE Catalog.Product (
    product_id        BIGINT IDENTITY(1,1) NOT NULL,
    shop_id           BIGINT               NOT NULL,
    category_id       INT                  NOT NULL,
    product_title     NVARCHAR(255)        NOT NULL,
    brand             NVARCHAR(100)        NULL,
    thumbnail_img_key VARCHAR(255)         NULL,
    min_display_price DECIMAL(18,2)        NOT NULL CONSTRAINT DF_Product_MinPrice DEFAULT (0),
    total_sold_count  INT                  NOT NULL CONSTRAINT DF_Product_TotalSold DEFAULT (0),
    status            VARCHAR(20)          NOT NULL CONSTRAINT DF_Product_Status DEFAULT ('Draft'),
    moderation_note   NVARCHAR(500)        NULL,
    created_timestamp DATETIME2(7)         NOT NULL CONSTRAINT DF_Product_Created DEFAULT (SYSDATETIME()),
    updated_timestamp DATETIME2(7)         NOT NULL CONSTRAINT DF_Product_Updated DEFAULT (SYSDATETIME()),
    CONSTRAINT PK_Product PRIMARY KEY CLUSTERED (product_id),
    CONSTRAINT FK_Product_Shop FOREIGN KEY (shop_id)
        REFERENCES Seller.Shop (shop_id) ON DELETE NO ACTION ON UPDATE NO ACTION,
    CONSTRAINT FK_Product_Category FOREIGN KEY (category_id)
        REFERENCES Catalog.Category (category_id) ON DELETE NO ACTION ON UPDATE NO ACTION,
    CONSTRAINT CK_Product_MinPrice CHECK (min_display_price >= 0),
    CONSTRAINT CK_Product_TotalSold CHECK (total_sold_count >= 0),
    CONSTRAINT CK_Product_Status CHECK (status IN ('Draft', 'Active', 'Hidden', 'Banned'))
);
GO

CREATE TABLE Catalog.ProductDetail (
    product_id             BIGINT        NOT NULL,
    rich_description_json  NVARCHAR(MAX) NULL,
    plain_description_text NVARCHAR(MAX) NULL,
    full_specs_json        NVARCHAR(MAX) NULL,
    CONSTRAINT PK_ProductDetail PRIMARY KEY CLUSTERED (product_id),
    CONSTRAINT FK_ProductDetail_Product FOREIGN KEY (product_id)
        REFERENCES Catalog.Product (product_id) ON DELETE NO ACTION ON UPDATE NO ACTION,
    CONSTRAINT CK_ProductDetail_RichJson CHECK (rich_description_json IS NULL OR ISJSON(rich_description_json) = 1),
    CONSTRAINT CK_ProductDetail_SpecsJson CHECK (full_specs_json IS NULL OR ISJSON(full_specs_json) = 1)
);
GO

-- Isolate heavy LOB JSON/text off hot 8 KB pages
EXEC sp_tableoption N'Catalog.ProductDetail', 'large value types out of row', 1;
GO

CREATE TABLE Catalog.ProductMedia (
    media_id   BIGINT IDENTITY(1,1) NOT NULL,
    product_id BIGINT               NOT NULL,
    media_key  VARCHAR(255)         NOT NULL,
    media_type VARCHAR(16)          NOT NULL,
    sort_order SMALLINT             NOT NULL CONSTRAINT DF_ProductMedia_SortOrder DEFAULT (0),
    is_primary BIT                  NOT NULL CONSTRAINT DF_ProductMedia_IsPrimary DEFAULT (0),
    CONSTRAINT PK_ProductMedia PRIMARY KEY CLUSTERED (media_id),
    CONSTRAINT FK_ProductMedia_Product FOREIGN KEY (product_id)
        REFERENCES Catalog.Product (product_id) ON DELETE NO ACTION ON UPDATE NO ACTION,
    CONSTRAINT CK_ProductMedia_Type CHECK (media_type IN ('Image', 'Video', 'SVG'))
);
GO

CREATE TABLE Catalog.ProductAttributeValue (
    product_id      BIGINT        NOT NULL,
    attribute_id    INT           NOT NULL,
    attribute_value NVARCHAR(255) NOT NULL,
    CONSTRAINT PK_ProductAttributeValue PRIMARY KEY CLUSTERED (product_id, attribute_id),
    CONSTRAINT FK_ProductAttributeValue_Product FOREIGN KEY (product_id)
        REFERENCES Catalog.Product (product_id) ON DELETE NO ACTION ON UPDATE NO ACTION,
    CONSTRAINT FK_ProductAttributeValue_Attribute FOREIGN KEY (attribute_id)
        REFERENCES Catalog.CategoryAttribute (attribute_id) ON DELETE NO ACTION ON UPDATE NO ACTION
);
GO

CREATE TABLE Catalog.ProductOptionGroup (
    option_group_id BIGINT IDENTITY(1,1) NOT NULL,
    product_id      BIGINT               NOT NULL,
    group_name      NVARCHAR(80)         NOT NULL,
    display_order   TINYINT              NOT NULL CONSTRAINT DF_ProductOptionGroup_Order DEFAULT (1),
    CONSTRAINT PK_ProductOptionGroup PRIMARY KEY CLUSTERED (option_group_id),
    CONSTRAINT FK_ProductOptionGroup_Product FOREIGN KEY (product_id)
        REFERENCES Catalog.Product (product_id) ON DELETE NO ACTION ON UPDATE NO ACTION
);
GO

CREATE TABLE Catalog.ProductOptionValue (
    option_value_id BIGINT IDENTITY(1,1) NOT NULL,
    option_group_id BIGINT               NOT NULL,
    value_label     NVARCHAR(100)        NOT NULL,
    swatch_img_key  VARCHAR(255)         NULL,
    display_order   SMALLINT             NOT NULL CONSTRAINT DF_ProductOptionValue_Order DEFAULT (1),
    CONSTRAINT PK_ProductOptionValue PRIMARY KEY CLUSTERED (option_value_id),
    CONSTRAINT FK_ProductOptionValue_Group FOREIGN KEY (option_group_id)
        REFERENCES Catalog.ProductOptionGroup (option_group_id) ON DELETE NO ACTION ON UPDATE NO ACTION
);
GO

-- Pre-create Temporal History table (no IDENTITY; ROWVERSION matches SQL Server temporal rule)
CREATE TABLE Catalog.ProductVariantHistory (
    variant_id      BIGINT        NOT NULL,
    product_id      BIGINT        NOT NULL,
    sku_code        VARCHAR(64)   NOT NULL,
    option_summary  NVARCHAR(255) NULL,
    combination_key VARCHAR(255)  NOT NULL,
    variant_img_key VARCHAR(255)  NULL,
    base_price      DECIMAL(18,2) NOT NULL,
    sale_price      DECIMAL(18,2) NOT NULL,
    stock_on_hand   INT           NOT NULL,
    stock_reserved  INT           NOT NULL,
    weight_grams    INT           NOT NULL,
    dimensions_cm   VARCHAR(50)   NULL,
    is_active       BIT           NOT NULL,
    row_version     ROWVERSION    NOT NULL,
    valid_from      DATETIME2(7)  NOT NULL,
    valid_to        DATETIME2(7)  NOT NULL
);
GO

CREATE CLUSTERED INDEX IX_ProductVariantHistory
    ON Catalog.ProductVariantHistory (valid_to, valid_from);
GO

CREATE TABLE Catalog.ProductVariant (
    variant_id      BIGINT IDENTITY(1,1) NOT NULL,
    product_id      BIGINT               NOT NULL,
    sku_code        VARCHAR(64)          NOT NULL,
    option_summary  NVARCHAR(255)        NULL,
    combination_key VARCHAR(255)         NOT NULL,
    variant_img_key VARCHAR(255)         NULL,
    base_price      DECIMAL(18,2)        NOT NULL,
    sale_price      DECIMAL(18,2)        NOT NULL,
    stock_on_hand   INT                  NOT NULL CONSTRAINT DF_ProductVariant_StockOnHand DEFAULT (0),
    stock_reserved  INT                  NOT NULL CONSTRAINT DF_ProductVariant_StockReserved DEFAULT (0),
    weight_grams    INT                  NOT NULL CONSTRAINT DF_ProductVariant_Weight DEFAULT (100),
    dimensions_cm   VARCHAR(50)          NULL,
    is_active       BIT                  NOT NULL CONSTRAINT DF_ProductVariant_IsActive DEFAULT (1),
    row_version     ROWVERSION           NOT NULL,
    valid_from      DATETIME2(7) GENERATED ALWAYS AS ROW START NOT NULL
        CONSTRAINT DF_ProductVariant_ValidFrom DEFAULT (SYSUTCDATETIME()),
    valid_to        DATETIME2(7) GENERATED ALWAYS AS ROW END NOT NULL
        CONSTRAINT DF_ProductVariant_ValidTo DEFAULT (CONVERT(DATETIME2(7), '9999-12-31 23:59:59.9999999')),
    PERIOD FOR SYSTEM_TIME (valid_from, valid_to),
    CONSTRAINT PK_ProductVariant PRIMARY KEY CLUSTERED (variant_id),
    CONSTRAINT FK_ProductVariant_Product FOREIGN KEY (product_id)
        REFERENCES Catalog.Product (product_id) ON DELETE NO ACTION ON UPDATE NO ACTION,
    CONSTRAINT CK_ProductVariant_BasePrice CHECK (base_price >= 0),
    CONSTRAINT CK_ProductVariant_SalePrice CHECK (sale_price >= 0 AND sale_price <= base_price),
    CONSTRAINT CK_ProductVariant_Stock CHECK (stock_on_hand >= stock_reserved),
    CONSTRAINT CK_ProductVariant_Reserved CHECK (stock_reserved >= 0),
    CONSTRAINT CK_ProductVariant_Weight CHECK (weight_grams > 0)
)
WITH (SYSTEM_VERSIONING = ON (HISTORY_TABLE = Catalog.ProductVariantHistory));
GO

CREATE TABLE Catalog.ProductVariantOption (
    variant_id      BIGINT NOT NULL,
    option_value_id BIGINT NOT NULL,
    CONSTRAINT PK_ProductVariantOption PRIMARY KEY CLUSTERED (variant_id, option_value_id),
    CONSTRAINT FK_ProductVariantOption_Variant FOREIGN KEY (variant_id)
        REFERENCES Catalog.ProductVariant (variant_id) ON DELETE NO ACTION ON UPDATE NO ACTION,
    CONSTRAINT FK_ProductVariantOption_Value FOREIGN KEY (option_value_id)
        REFERENCES Catalog.ProductOptionValue (option_value_id) ON DELETE NO ACTION ON UPDATE NO ACTION
);
GO

CREATE TABLE Catalog.InventoryTransaction (
    transaction_id        BIGINT IDENTITY(1,1) NOT NULL,
    created_timestamp     DATETIME2(7)         NOT NULL CONSTRAINT DF_InventoryTxn_Created DEFAULT (SYSDATETIME()),
    variant_id            BIGINT               NOT NULL,
    reference_suborder_id BIGINT               NULL, -- Intentionally no FK (avoids Catalog <-> Ordering cycle)
    quantity_delta        INT                  NOT NULL,
    transaction_type      VARCHAR(24)          NOT NULL,
    actor_type            VARCHAR(20)          NOT NULL CONSTRAINT DF_InventoryTxn_ActorType DEFAULT ('System'),
    CONSTRAINT PK_InventoryTransaction PRIMARY KEY CLUSTERED (transaction_id, created_timestamp)
        ON ps_MonthlyOrder(created_timestamp),
    CONSTRAINT FK_InventoryTransaction_Variant FOREIGN KEY (variant_id)
        REFERENCES Catalog.ProductVariant (variant_id) ON DELETE NO ACTION ON UPDATE NO ACTION,
    CONSTRAINT CK_InventoryTransaction_Type CHECK (transaction_type IN (
        'Restock', 'CheckoutReserve', 'OrderCommit', 'CancelRelease', 'ReturnRestock', 'ManualAdjust'
    )),
    CONSTRAINT CK_InventoryTransaction_Actor CHECK (actor_type IN ('System', 'Shop', 'Admin'))
);
GO

-- ============================================================================
-- DOMAIN 4: PROMOTIONS (Promotion.* - 4 Tables)
-- ============================================================================

CREATE TABLE Promotion.Voucher (
    voucher_id            BIGINT IDENTITY(1,1) NOT NULL,
    issue_shop_id         BIGINT               NULL,
    created_by_admin_id   BIGINT               NULL,
    voucher_code          VARCHAR(32)          NOT NULL,
    discount_mode         VARCHAR(20)          NOT NULL,
    discount_value        DECIMAL(18,2)        NOT NULL,
    max_discount_cap      DECIMAL(18,2)        NULL,
    min_spend             DECIMAL(18,2)        NOT NULL CONSTRAINT DF_Voucher_MinSpend DEFAULT (0),
    usage_quota           INT                  NOT NULL,
    used_count            INT                  NOT NULL CONSTRAINT DF_Voucher_UsedCount DEFAULT (0),
    limit_per_user        INT                  NOT NULL CONSTRAINT DF_Voucher_LimitPerUser DEFAULT (1),
    valid_start_timestamp DATETIME2(7)         NOT NULL,
    valid_end_timestamp   DATETIME2(7)         NOT NULL,
    is_active             BIT                  NOT NULL CONSTRAINT DF_Voucher_IsActive DEFAULT (1),
    CONSTRAINT PK_Voucher PRIMARY KEY CLUSTERED (voucher_id),
    CONSTRAINT UQ_Voucher_Code UNIQUE (voucher_code),
    CONSTRAINT FK_Voucher_Shop FOREIGN KEY (issue_shop_id)
        REFERENCES Seller.Shop (shop_id) ON DELETE NO ACTION ON UPDATE NO ACTION,
    CONSTRAINT FK_Voucher_Admin FOREIGN KEY (created_by_admin_id)
        REFERENCES [Identity].AdminAccount (admin_id) ON DELETE NO ACTION ON UPDATE NO ACTION,
    CONSTRAINT CK_Voucher_IssuerXor CHECK (
        (issue_shop_id IS NULL AND created_by_admin_id IS NOT NULL)
        OR (issue_shop_id IS NOT NULL AND created_by_admin_id IS NULL)
    ),
    CONSTRAINT CK_Voucher_DiscountMode CHECK (discount_mode IN ('FixedAmount', 'Percentage', 'FreeShipping')),
    CONSTRAINT CK_Voucher_DiscountValue CHECK (
        (discount_mode = 'FreeShipping' AND discount_value >= 0)
        OR (discount_mode <> 'FreeShipping' AND discount_value > 0)
    ),
    CONSTRAINT CK_Voucher_PercentageCap CHECK (discount_mode <> 'Percentage' OR discount_value <= 100),
    CONSTRAINT CK_Voucher_MinSpend CHECK (min_spend >= 0),
    CONSTRAINT CK_Voucher_UsageQuota CHECK (usage_quota > 0),
    CONSTRAINT CK_Voucher_UsedCount CHECK (used_count >= 0 AND used_count <= usage_quota),
    CONSTRAINT CK_Voucher_LimitPerUser CHECK (limit_per_user > 0),
    CONSTRAINT CK_Voucher_ValidWindow CHECK (valid_end_timestamp > valid_start_timestamp)
);
GO

CREATE TABLE Promotion.UserVoucher (
    user_voucher_id   BIGINT IDENTITY(1,1) NOT NULL,
    user_id           BIGINT               NOT NULL,
    voucher_id        BIGINT               NOT NULL,
    claimed_timestamp DATETIME2(7)         NOT NULL CONSTRAINT DF_UserVoucher_Claimed DEFAULT (SYSDATETIME()),
    usage_status      VARCHAR(20)          NOT NULL CONSTRAINT DF_UserVoucher_Status DEFAULT ('Available'),
    used_timestamp    DATETIME2(7)         NULL,
    CONSTRAINT PK_UserVoucher PRIMARY KEY CLUSTERED (user_voucher_id),
    CONSTRAINT FK_UserVoucher_User FOREIGN KEY (user_id)
        REFERENCES [Identity].[User] (user_id) ON DELETE NO ACTION ON UPDATE NO ACTION,
    CONSTRAINT FK_UserVoucher_Voucher FOREIGN KEY (voucher_id)
        REFERENCES Promotion.Voucher (voucher_id) ON DELETE NO ACTION ON UPDATE NO ACTION,
    CONSTRAINT CK_UserVoucher_Status CHECK (usage_status IN ('Available', 'Used', 'Expired'))
);
GO

CREATE TABLE Promotion.FlashSaleCampaign (
    campaign_id   INT IDENTITY(1,1) NOT NULL,
    campaign_name NVARCHAR(150)     NOT NULL,
    start_time    DATETIME2(7)      NOT NULL,
    end_time      DATETIME2(7)      NOT NULL,
    status        VARCHAR(20)       NOT NULL CONSTRAINT DF_FlashSaleCampaign_Status DEFAULT ('Scheduled'),
    CONSTRAINT PK_FlashSaleCampaign PRIMARY KEY CLUSTERED (campaign_id),
    CONSTRAINT CK_FlashSaleCampaign_Window CHECK (end_time > start_time),
    CONSTRAINT CK_FlashSaleCampaign_Status CHECK (status IN ('Scheduled', 'Active', 'Ended', 'Cancelled'))
);
GO

CREATE TABLE Promotion.FlashSaleItem (
    flash_item_id   BIGINT IDENTITY(1,1) NOT NULL,
    campaign_id     INT                  NOT NULL,
    variant_id      BIGINT               NOT NULL,
    flash_price     DECIMAL(18,2)        NOT NULL,
    allocated_stock INT                  NOT NULL,
    sold_count      INT                  NOT NULL CONSTRAINT DF_FlashSaleItem_SoldCount DEFAULT (0),
    limit_per_user  INT                  NOT NULL CONSTRAINT DF_FlashSaleItem_LimitPerUser DEFAULT (1),
    approval_status VARCHAR(20)          NOT NULL CONSTRAINT DF_FlashSaleItem_Approval DEFAULT ('Pending'),
    CONSTRAINT PK_FlashSaleItem PRIMARY KEY CLUSTERED (flash_item_id),
    CONSTRAINT FK_FlashSaleItem_Campaign FOREIGN KEY (campaign_id)
        REFERENCES Promotion.FlashSaleCampaign (campaign_id) ON DELETE NO ACTION ON UPDATE NO ACTION,
    CONSTRAINT FK_FlashSaleItem_Variant FOREIGN KEY (variant_id)
        REFERENCES Catalog.ProductVariant (variant_id) ON DELETE NO ACTION ON UPDATE NO ACTION,
    CONSTRAINT CK_FlashSaleItem_Price CHECK (flash_price > 0),
    CONSTRAINT CK_FlashSaleItem_Stock CHECK (allocated_stock > 0),
    CONSTRAINT CK_FlashSaleItem_SoldCount CHECK (sold_count >= 0 AND sold_count <= allocated_stock),
    CONSTRAINT CK_FlashSaleItem_LimitPerUser CHECK (limit_per_user > 0),
    CONSTRAINT CK_FlashSaleItem_Approval CHECK (approval_status IN ('Pending', 'Approved', 'Rejected'))
);
GO

-- ============================================================================
-- DOMAIN 5: CART, SPLIT-ORDER, LOGISTICS, PAYMENT & AFTER-SALES (Ordering.* - 10 Tables)
-- ============================================================================

CREATE TABLE Ordering.ShippingMethod (
    shipping_method_id INT IDENTITY(1,1) NOT NULL,
    carrier_name       NVARCHAR(80)      NOT NULL,
    service_tier       VARCHAR(30)       NOT NULL,
    base_fee           DECIMAL(18,2)     NOT NULL,
    fee_per_kg         DECIMAL(18,2)     NOT NULL,
    max_weight_grams   INT               NOT NULL,
    supports_cod       BIT               NOT NULL CONSTRAINT DF_ShippingMethod_SupportsCod DEFAULT (1),
    is_active          BIT               NOT NULL CONSTRAINT DF_ShippingMethod_IsActive DEFAULT (1),
    CONSTRAINT PK_ShippingMethod PRIMARY KEY CLUSTERED (shipping_method_id),
    CONSTRAINT CK_ShippingMethod_Tier CHECK (service_tier IN ('Instant', 'Express', 'Standard', 'Bulky')),
    CONSTRAINT CK_ShippingMethod_BaseFee CHECK (base_fee >= 0),
    CONSTRAINT CK_ShippingMethod_FeePerKg CHECK (fee_per_kg >= 0),
    CONSTRAINT CK_ShippingMethod_MaxWeight CHECK (max_weight_grams > 0)
);
GO

CREATE TABLE Ordering.CartItem (
    buyer_id          BIGINT       NOT NULL,
    variant_id        BIGINT       NOT NULL,
    quantity          INT          NOT NULL,
    is_selected       BIT          NOT NULL CONSTRAINT DF_CartItem_IsSelected DEFAULT (1),
    added_timestamp   DATETIME2(7) NOT NULL CONSTRAINT DF_CartItem_Added DEFAULT (SYSDATETIME()),
    updated_timestamp DATETIME2(7) NOT NULL CONSTRAINT DF_CartItem_Updated DEFAULT (SYSDATETIME()),
    CONSTRAINT PK_CartItem PRIMARY KEY CLUSTERED (buyer_id, variant_id),
    CONSTRAINT FK_CartItem_Buyer FOREIGN KEY (buyer_id)
        REFERENCES [Identity].[User] (user_id) ON DELETE NO ACTION ON UPDATE NO ACTION,
    CONSTRAINT FK_CartItem_Variant FOREIGN KEY (variant_id)
        REFERENCES Catalog.ProductVariant (variant_id) ON DELETE NO ACTION ON UPDATE NO ACTION,
    CONSTRAINT CK_CartItem_Quantity CHECK (quantity > 0)
);
GO

CREATE TABLE Ordering.FullOrder (
    full_order_id            BIGINT IDENTITY(1,1) NOT NULL,
    buyer_id                 BIGINT               NOT NULL,
    platform_user_voucher_id BIGINT               NULL,
    total_merchandise_amount DECIMAL(18,2)        NOT NULL,
    total_shipping_fee       DECIMAL(18,2)        NOT NULL,
    total_shop_discount      DECIMAL(18,2)        NOT NULL CONSTRAINT DF_FullOrder_ShopDisc DEFAULT (0),
    total_platform_discount  DECIMAL(18,2)        NOT NULL CONSTRAINT DF_FullOrder_PlatDisc DEFAULT (0),
    final_payable_amount     DECIMAL(18,2)        NOT NULL,
    payment_method_type      VARCHAR(24)          NOT NULL,
    payment_status           VARCHAR(24)          NOT NULL CONSTRAINT DF_FullOrder_PaymentStatus DEFAULT ('Unpaid'),
    checkout_timestamp       DATETIME2(7)         NOT NULL CONSTRAINT DF_FullOrder_Checkout DEFAULT (SYSDATETIME()),
    CONSTRAINT PK_FullOrder PRIMARY KEY CLUSTERED (full_order_id),
    CONSTRAINT FK_FullOrder_Buyer FOREIGN KEY (buyer_id)
        REFERENCES [Identity].[User] (user_id) ON DELETE NO ACTION ON UPDATE NO ACTION,
    CONSTRAINT FK_FullOrder_PlatformVoucher FOREIGN KEY (platform_user_voucher_id)
        REFERENCES Promotion.UserVoucher (user_voucher_id) ON DELETE NO ACTION ON UPDATE NO ACTION,
    CONSTRAINT CK_FullOrder_FinalPayable CHECK (final_payable_amount >= 0),
    CONSTRAINT CK_FullOrder_PaymentMethod CHECK (payment_method_type IN ('COD', 'CreditCard', 'DebitCard', 'EWallet', 'BankTransferQR')),
    CONSTRAINT CK_FullOrder_PaymentStatus CHECK (payment_status IN ('Unpaid', 'CODPending', 'Paid', 'PartiallyRefunded', 'Refunded', 'Cancelled', 'Expired'))
);
GO

CREATE TABLE Ordering.SubOrder (
    suborder_id                   BIGINT IDENTITY(1,1) NOT NULL,
    order_timestamp               DATETIME2(7)         NOT NULL CONSTRAINT DF_SubOrder_Timestamp DEFAULT (SYSDATETIME()),
    full_order_id                 BIGINT               NOT NULL,
    shop_id                       BIGINT               NOT NULL,
    shipping_method_id            INT                  NOT NULL,
    shop_user_voucher_id          BIGINT               NULL,
    merchandise_subtotal          DECIMAL(18,2)        NOT NULL,
    total_weight_grams            INT                  NOT NULL,
    shipping_fee                  DECIMAL(18,2)        NOT NULL,
    shop_discount_amount          DECIMAL(18,2)        NOT NULL CONSTRAINT DF_SubOrder_ShopDisc DEFAULT (0),
    allocated_platform_discount   DECIMAL(18,2)        NOT NULL CONSTRAINT DF_SubOrder_PlatDisc DEFAULT (0),
    buyer_paid_subtotal           DECIMAL(18,2)        NOT NULL,
    commission_rate_snapshot      DECIMAL(5,4)         NOT NULL CONSTRAINT DF_SubOrder_CommissionRate DEFAULT (0.0500),
    net_seller_payout             DECIMAL(18,2)        NOT NULL,
    settlement_status             VARCHAR(24)          NOT NULL CONSTRAINT DF_SubOrder_Settlement DEFAULT ('Pending'),
    order_status                  VARCHAR(24)          NOT NULL CONSTRAINT DF_SubOrder_Status DEFAULT ('PendingPayment'),
    tracking_number               VARCHAR(80)          NULL,
    pickup_address_snapshot_json  NVARCHAR(MAX)        NOT NULL,
    shipping_address_snapshot_json NVARCHAR(MAX)       NOT NULL,
    completed_timestamp           DATETIME2(7)         NULL,
    CONSTRAINT PK_SubOrder PRIMARY KEY CLUSTERED (suborder_id, order_timestamp)
        ON ps_MonthlyOrder(order_timestamp),
    CONSTRAINT FK_SubOrder_FullOrder FOREIGN KEY (full_order_id)
        REFERENCES Ordering.FullOrder (full_order_id) ON DELETE NO ACTION ON UPDATE NO ACTION,
    CONSTRAINT FK_SubOrder_Shop FOREIGN KEY (shop_id)
        REFERENCES Seller.Shop (shop_id) ON DELETE NO ACTION ON UPDATE NO ACTION,
    CONSTRAINT FK_SubOrder_ShippingMethod FOREIGN KEY (shipping_method_id)
        REFERENCES Ordering.ShippingMethod (shipping_method_id) ON DELETE NO ACTION ON UPDATE NO ACTION,
    CONSTRAINT FK_SubOrder_ShopVoucher FOREIGN KEY (shop_user_voucher_id)
        REFERENCES Promotion.UserVoucher (user_voucher_id) ON DELETE NO ACTION ON UPDATE NO ACTION,
    CONSTRAINT CK_SubOrder_TotalWeight CHECK (total_weight_grams > 0),
    CONSTRAINT CK_SubOrder_CommissionRate CHECK (commission_rate_snapshot BETWEEN 0 AND 1),
    CONSTRAINT CK_SubOrder_Settlement CHECK (settlement_status IN ('Pending', 'SettledToShopBalance', 'ForfeitedByRefund')),
    CONSTRAINT CK_SubOrder_Status CHECK (order_status IN (
        'PendingPayment', 'Confirmed', 'Packed', 'Shipped', 'Delivered',
        'Completed', 'Cancelled', 'ReturnInProgress', 'Refunded'
    )),
    CONSTRAINT CK_SubOrder_PickupJson CHECK (ISJSON(pickup_address_snapshot_json) = 1),
    CONSTRAINT CK_SubOrder_ShippingJson CHECK (ISJSON(shipping_address_snapshot_json) = 1)
);
GO

CREATE TABLE Ordering.OrderItem (
    order_item_id            BIGINT IDENTITY(1,1) NOT NULL,
    order_timestamp          DATETIME2(7)         NOT NULL,
    suborder_id              BIGINT               NOT NULL,
    variant_id               BIGINT               NOT NULL,
    flash_item_id            BIGINT               NULL,
    quantity                 INT                  NOT NULL,
    snapshot_product_title   NVARCHAR(255)        NOT NULL,
    snapshot_option_summary  NVARCHAR(255)        NULL,
    snapshot_sku_code        VARCHAR(64)          NOT NULL,
    snapshot_variant_img_key VARCHAR(255)         NULL,
    unit_price_at_purchase   DECIMAL(18,2)        NOT NULL,
    line_total               AS CAST(unit_price_at_purchase * quantity AS DECIMAL(18,2)) PERSISTED NOT NULL,
    CONSTRAINT PK_OrderItem PRIMARY KEY CLUSTERED (order_item_id, order_timestamp)
        ON ps_MonthlyOrder(order_timestamp),
    CONSTRAINT FK_OrderItem_SubOrder FOREIGN KEY (suborder_id, order_timestamp)
        REFERENCES Ordering.SubOrder (suborder_id, order_timestamp) ON DELETE NO ACTION ON UPDATE NO ACTION,
    CONSTRAINT FK_OrderItem_Variant FOREIGN KEY (variant_id)
        REFERENCES Catalog.ProductVariant (variant_id) ON DELETE NO ACTION ON UPDATE NO ACTION,
    CONSTRAINT FK_OrderItem_FlashItem FOREIGN KEY (flash_item_id)
        REFERENCES Promotion.FlashSaleItem (flash_item_id) ON DELETE NO ACTION ON UPDATE NO ACTION,
    CONSTRAINT CK_OrderItem_Quantity CHECK (quantity > 0)
);
GO

CREATE TABLE Ordering.OrderStatusLog (
    log_id            BIGINT IDENTITY(1,1) NOT NULL,
    suborder_id       BIGINT               NOT NULL,
    order_timestamp   DATETIME2(7)         NOT NULL,
    from_status       VARCHAR(24)          NULL,
    to_status         VARCHAR(24)          NOT NULL,
    actor_type        VARCHAR(20)          NOT NULL,
    actor_id          BIGINT               NULL, -- Intentionally polymorphic (scoped by actor_type; no FK)
    reason_note       NVARCHAR(500)        NULL,
    changed_timestamp DATETIME2(7)         NOT NULL CONSTRAINT DF_OrderStatusLog_Changed DEFAULT (SYSDATETIME()),
    CONSTRAINT PK_OrderStatusLog PRIMARY KEY CLUSTERED (log_id),
    CONSTRAINT FK_OrderStatusLog_SubOrder FOREIGN KEY (suborder_id, order_timestamp)
        REFERENCES Ordering.SubOrder (suborder_id, order_timestamp) ON DELETE NO ACTION ON UPDATE NO ACTION,
    CONSTRAINT CK_OrderStatusLog_ActorType CHECK (actor_type IN ('Buyer', 'Shop', 'Admin', 'System'))
);
GO

CREATE TABLE Ordering.Payment (
    payment_id               BIGINT IDENTITY(1,1) NOT NULL,
    full_order_id            BIGINT               NOT NULL,
    suborder_id              BIGINT               NULL,
    order_timestamp          DATETIME2(7)         NULL,
    user_payment_method_id   BIGINT               NULL,
    payment_method_type      VARCHAR(24)          NOT NULL,
    provider_name            NVARCHAR(60)         NULL,
    payment_method_snapshot  NVARCHAR(120)        NULL,
    payment_amount           DECIMAL(18,2)        NOT NULL,
    currency_code            CHAR(3)              NOT NULL CONSTRAINT DF_Payment_Currency DEFAULT ('VND'),
    external_transaction_ref VARCHAR(120)         NULL,
    payment_status           VARCHAR(20)          NOT NULL CONSTRAINT DF_Payment_Status DEFAULT ('Pending'),
    created_timestamp        DATETIME2(7)         NOT NULL CONSTRAINT DF_Payment_Created DEFAULT (SYSDATETIME()),
    processed_timestamp      DATETIME2(7)         NULL,
    CONSTRAINT PK_Payment PRIMARY KEY CLUSTERED (payment_id),
    CONSTRAINT FK_Payment_FullOrder FOREIGN KEY (full_order_id)
        REFERENCES Ordering.FullOrder (full_order_id) ON DELETE NO ACTION ON UPDATE NO ACTION,
    CONSTRAINT FK_Payment_SubOrder FOREIGN KEY (suborder_id, order_timestamp)
        REFERENCES Ordering.SubOrder (suborder_id, order_timestamp) ON DELETE NO ACTION ON UPDATE NO ACTION,
    CONSTRAINT FK_Payment_UserPaymentMethod FOREIGN KEY (user_payment_method_id)
        REFERENCES [Identity].UserPaymentMethod (user_payment_method_id) ON DELETE NO ACTION ON UPDATE NO ACTION,
    CONSTRAINT CK_Payment_MethodType CHECK (payment_method_type IN ('COD', 'CreditCard', 'DebitCard', 'EWallet', 'BankTransferQR')),
    CONSTRAINT CK_Payment_Amount CHECK (payment_amount > 0),
    CONSTRAINT CK_Payment_Status CHECK (payment_status IN ('Pending', 'Succeeded', 'Failed', 'Cancelled')),
    CONSTRAINT CK_Payment_CodScope CHECK (
        (payment_method_type = 'COD' AND suborder_id IS NOT NULL AND order_timestamp IS NOT NULL)
        OR (payment_method_type <> 'COD' AND suborder_id IS NULL AND order_timestamp IS NULL)
    )
);
GO

CREATE TABLE Ordering.ReturnRequest (
    return_request_id        BIGINT IDENTITY(1,1) NOT NULL,
    order_item_id            BIGINT               NOT NULL,
    order_timestamp          DATETIME2(7)         NOT NULL,
    return_quantity          INT                  NOT NULL,
    request_type             VARCHAR(20)          NOT NULL,
    reason_category          VARCHAR(40)          NOT NULL,
    description              NVARCHAR(1000)       NOT NULL,
    evidence_media_keys_json NVARCHAR(MAX)        NULL,
    requested_refund_amount  DECIMAL(18,2)        NOT NULL,
    approved_refund_amount   DECIMAL(18,2)        NULL,
    return_carrier           NVARCHAR(80)         NULL,
    return_tracking_number   VARCHAR(80)          NULL,
    resolution_status        VARCHAR(24)          NOT NULL CONSTRAINT DF_ReturnRequest_Status DEFAULT ('PendingShop'),
    arbitrated_by_admin_id   BIGINT               NULL,
    resolution_note          NVARCHAR(500)        NULL,
    created_timestamp        DATETIME2(7)         NOT NULL CONSTRAINT DF_ReturnRequest_Created DEFAULT (SYSDATETIME()),
    resolved_timestamp       DATETIME2(7)         NULL,
    CONSTRAINT PK_ReturnRequest PRIMARY KEY CLUSTERED (return_request_id),
    CONSTRAINT FK_ReturnRequest_OrderItem FOREIGN KEY (order_item_id, order_timestamp)
        REFERENCES Ordering.OrderItem (order_item_id, order_timestamp) ON DELETE NO ACTION ON UPDATE NO ACTION,
    CONSTRAINT FK_ReturnRequest_Admin FOREIGN KEY (arbitrated_by_admin_id)
        REFERENCES [Identity].AdminAccount (admin_id) ON DELETE NO ACTION ON UPDATE NO ACTION,
    CONSTRAINT CK_ReturnRequest_Quantity CHECK (return_quantity > 0), -- Cumulative cap enforced in usp_CreateReturnRequest
    CONSTRAINT CK_ReturnRequest_Type CHECK (request_type IN ('ReturnAndRefund', 'RefundOnly')),
    CONSTRAINT CK_ReturnRequest_EvidenceJson CHECK (evidence_media_keys_json IS NULL OR ISJSON(evidence_media_keys_json) = 1),
    CONSTRAINT CK_ReturnRequest_RequestedAmount CHECK (requested_refund_amount > 0),
    CONSTRAINT CK_ReturnRequest_ApprovedAmount CHECK (
        approved_refund_amount IS NULL
        OR (approved_refund_amount > 0 AND approved_refund_amount <= requested_refund_amount)
    ),
    CONSTRAINT CK_ReturnRequest_Status CHECK (resolution_status IN (
        'PendingShop', 'AwaitingReturnShipment', 'Inspecting', 'EscalatedToAdmin', 'Approved', 'Rejected'
    ))
);
GO

CREATE TABLE Ordering.Refund (
    refund_id               BIGINT IDENTITY(1,1) NOT NULL,
    payment_id              BIGINT               NOT NULL,
    suborder_id             BIGINT               NOT NULL,
    order_timestamp         DATETIME2(7)         NOT NULL,
    return_request_id       BIGINT               NULL,
    refund_method_type      VARCHAR(24)          NOT NULL CONSTRAINT DF_Refund_MethodType DEFAULT ('OriginalMethod'),
    refund_destination_note NVARCHAR(200)        NULL,
    trigger_type            VARCHAR(24)          NOT NULL,
    refund_amount           DECIMAL(18,2)        NOT NULL,
    external_refund_ref     VARCHAR(120)         NULL,
    refund_status           VARCHAR(20)          NOT NULL CONSTRAINT DF_Refund_Status DEFAULT ('Pending'),
    created_timestamp       DATETIME2(7)         NOT NULL CONSTRAINT DF_Refund_Created DEFAULT (SYSDATETIME()),
    processed_timestamp     DATETIME2(7)         NULL,
    CONSTRAINT PK_Refund PRIMARY KEY CLUSTERED (refund_id),
    CONSTRAINT FK_Refund_Payment FOREIGN KEY (payment_id)
        REFERENCES Ordering.Payment (payment_id) ON DELETE NO ACTION ON UPDATE NO ACTION,
    CONSTRAINT FK_Refund_SubOrder FOREIGN KEY (suborder_id, order_timestamp)
        REFERENCES Ordering.SubOrder (suborder_id, order_timestamp) ON DELETE NO ACTION ON UPDATE NO ACTION,
    CONSTRAINT FK_Refund_ReturnRequest FOREIGN KEY (return_request_id)
        REFERENCES Ordering.ReturnRequest (return_request_id) ON DELETE NO ACTION ON UPDATE NO ACTION,
    CONSTRAINT CK_Refund_MethodType CHECK (refund_method_type IN ('OriginalMethod', 'BankTransfer', 'EWallet')),
    CONSTRAINT CK_Refund_TriggerType CHECK (trigger_type IN ('PreShipCancel', 'ApprovedReturn', 'DeliveryFailed')),
    CONSTRAINT CK_Refund_Amount CHECK (refund_amount > 0),
    CONSTRAINT CK_Refund_Status CHECK (refund_status IN ('Pending', 'Processing', 'Succeeded', 'Failed'))
);
GO

CREATE TABLE Ordering.Review (
    review_id          BIGINT IDENTITY(1,1) NOT NULL,
    order_item_id      BIGINT               NOT NULL,
    order_timestamp    DATETIME2(7)         NOT NULL,
    rating             TINYINT              NOT NULL,
    comment            NVARCHAR(1000)       NULL,
    media_keys_json    NVARCHAR(MAX)        NULL,
    seller_reply       NVARCHAR(1000)       NULL,
    replied_timestamp  DATETIME2(7)         NULL,
    is_hidden_by_admin BIT                  NOT NULL CONSTRAINT DF_Review_IsHidden DEFAULT (0),
    created_timestamp  DATETIME2(7)         NOT NULL CONSTRAINT DF_Review_Created DEFAULT (SYSDATETIME()),
    CONSTRAINT PK_Review PRIMARY KEY CLUSTERED (review_id),
    CONSTRAINT FK_Review_OrderItem FOREIGN KEY (order_item_id, order_timestamp)
        REFERENCES Ordering.OrderItem (order_item_id, order_timestamp) ON DELETE NO ACTION ON UPDATE NO ACTION,
    CONSTRAINT CK_Review_Rating CHECK (rating BETWEEN 1 AND 5),
    CONSTRAINT CK_Review_MediaJson CHECK (media_keys_json IS NULL OR ISJSON(media_keys_json) = 1)
);
GO
