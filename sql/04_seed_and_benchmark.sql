/*
 * 04_seed_and_benchmark.sql
 * Section A: Curated demo dataset (countries, admins, buyers, 3 active shops,
 *            staff, KYC, HIERARCHYID categories, 8 flagship products with
 *            rich details/facets/multi-axis SKUs, temporal price change,
 *            shipping methods, vouchers, flash sale, 2 completed orders with
 *            verified reviews, and a pre-loaded 2-shop cart for minh_buyer).
 * Section B: 50,000-row synthetic Product + ProductVariant generator and
 *            Slide 10 BEFORE vs. AFTER covering filtered index benchmark.
 *
 * Usage:
 *   sqlcmd -S localhost -E -C -b -I -i sql\04_seed_and_benchmark.sql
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
SET NOCOUNT ON;
GO

-- ============================================================================
-- SECTION A: CURATED DEMO DATASET
-- ============================================================================

DECLARE @Now DATETIME2(7) = SYSDATETIME();

-- 1. Countries
INSERT INTO [Identity].Country (iso_code, country_name, phone_code, currency_code)
VALUES ('VN', N'Vietnam', '+84', 'VND'),
       ('SG', N'Singapore', '+65', 'SGD');

DECLARE @VN INT = (SELECT country_id FROM [Identity].Country WHERE iso_code = 'VN');

-- 2. Separated Admin Accounts (5 roles)
INSERT INTO [Identity].AdminAccount (employee_code, corporate_email, password_hash, full_name, admin_role)
VALUES ('ADM-001', 'superadmin@marketplace.local',   'pbkdf2$demo$super',   N'Nguyen Hoang Nam',  'SuperAdmin'),
       ('ADM-002', 'catalogadmin@marketplace.local', 'pbkdf2$demo$catalog', N'Tran Thu Trang',    'CatalogAdmin'),
       ('ADM-003', 'opsadmin@marketplace.local',     'pbkdf2$demo$ops',     N'Le Minh Quan',      'OperationsAdmin'),
       ('ADM-004', 'financeadmin@marketplace.local', 'pbkdf2$demo$finance', N'Pham Gia Huy',      'FinanceAdmin'),
       ('ADM-005', 'supportadmin@marketplace.local', 'pbkdf2$demo$support', N'Vo Khanh Linh',     'SupportAdmin');

DECLARE @OpsAdmin BIGINT = (SELECT admin_id FROM [Identity].AdminAccount WHERE admin_role = 'OperationsAdmin');
DECLARE @FinAdmin BIGINT = (SELECT admin_id FROM [Identity].AdminAccount WHERE admin_role = 'FinanceAdmin');

-- 3. Public Users (3 Buyers + 6 Shop Staff)
INSERT INTO [Identity].[User] (user_name, email_address, phone_number, password_hash, gender)
VALUES ('minh_buyer',   'minh.buyer@example.com',   '0901000001', 'pbkdf2$demo$u1', 'Male'),
       ('linh_buyer',   'linh.buyer@example.com',   '0901000002', 'pbkdf2$demo$u2', 'Female'),
       ('hoa_buyer',    'hoa.buyer@example.com',    '0901000003', 'pbkdf2$demo$u3', 'Female'),
       ('tech_owner',   'tech.owner@example.com',   '0902000001', 'pbkdf2$demo$u4', 'Male'),
       ('tech_packer',  'tech.packer@example.com',  '0902000002', 'pbkdf2$demo$u5', 'Male'),
       ('tech_finance', 'tech.finance@example.com', '0902000003', 'pbkdf2$demo$u6', 'Female'),
       ('urban_owner',  'urban.owner@example.com',  '0902000004', 'pbkdf2$demo$u7', 'Female'),
       ('urban_packer', 'urban.packer@example.com', '0902000005', 'pbkdf2$demo$u8', 'Male'),
       ('home_owner',   'home.owner@example.com',   '0902000006', 'pbkdf2$demo$u9', 'Male');

DECLARE @MinhBuyer   BIGINT = (SELECT user_id FROM [Identity].[User] WHERE user_name = 'minh_buyer');
DECLARE @LinhBuyer   BIGINT = (SELECT user_id FROM [Identity].[User] WHERE user_name = 'linh_buyer');
DECLARE @HoaBuyer    BIGINT = (SELECT user_id FROM [Identity].[User] WHERE user_name = 'hoa_buyer');
DECLARE @TechOwner   BIGINT = (SELECT user_id FROM [Identity].[User] WHERE user_name = 'tech_owner');
DECLARE @TechPacker  BIGINT = (SELECT user_id FROM [Identity].[User] WHERE user_name = 'tech_packer');
DECLARE @TechFinance BIGINT = (SELECT user_id FROM [Identity].[User] WHERE user_name = 'tech_finance');
DECLARE @UrbanOwner  BIGINT = (SELECT user_id FROM [Identity].[User] WHERE user_name = 'urban_owner');
DECLARE @UrbanPacker BIGINT = (SELECT user_id FROM [Identity].[User] WHERE user_name = 'urban_packer');
DECLARE @HomeOwner   BIGINT = (SELECT user_id FROM [Identity].[User] WHERE user_name = 'home_owner');

-- Buyer KYC for 3 Shop Owners (verified by OperationsAdmin)
INSERT INTO [Identity].UserPersonalInfo (
    user_id, nationality, legal_full_name, national_id_number, id_type,
    id_front_img_key, id_back_img_key, permanent_address, kyc_status,
    verified_by_admin_id, verified_timestamp
)
VALUES (@TechOwner,  N'Vietnamese', N'Doan Quoc Bao',   '079091001122', 'CCCD', 'kyc/tech_f.jpg',  'kyc/tech_b.jpg',  N'12 Nguyen Hue, Ho Chi Minh',  'Verified', @OpsAdmin, DATEADD(DAY, -30, @Now)),
       (@UrbanOwner, N'Vietnamese', N'Nguyen Thuy An',  '001192003344', 'CCCD', 'kyc/urban_f.jpg', 'kyc/urban_b.jpg', N'45 Cau Giay, Ha Noi',          'Verified', @OpsAdmin, DATEADD(DAY, -25, @Now)),
       (@HomeOwner,  N'Vietnamese', N'Tran Duc Thinh',  '048093005566', 'CCCD', 'kyc/home_f.jpg',  'kyc/home_b.jpg',  N'88 Bach Dang, Da Nang',        'Verified', @OpsAdmin, DATEADD(DAY, -20, @Now));

-- Buyer Delivery Addresses
INSERT INTO [Identity].UserAddress (user_id, country_id, recipient_full_name, phone_number, region_province, district_ward, detail_address, postal_code, label, is_default)
VALUES (@MinhBuyer, @VN, N'Nguyen Minh', '0901000001', N'Ho Chi Minh', N'District 1',  N'101 Le Loi Street',    '700000', 'Home',   1),
       (@LinhBuyer, @VN, N'Pham Linh',   '0901000002', N'Ha Noi',      N'Ba Dinh',     N'22 Kim Ma Street',     '100000', 'Office', 1),
       (@HoaBuyer,  @VN, N'Le Hoa',      '0901000003', N'Da Nang',     N'Hai Chau',    N'15 Tran Phu Street',   '550000', 'Home',   1);

DECLARE @MinhAddr BIGINT = (SELECT address_id FROM [Identity].UserAddress WHERE user_id = @MinhBuyer AND is_default = 1);
DECLARE @LinhAddr BIGINT = (SELECT address_id FROM [Identity].UserAddress WHERE user_id = @LinhBuyer AND is_default = 1);
DECLARE @HoaAddr  BIGINT = (SELECT address_id FROM [Identity].UserAddress WHERE user_id = @HoaBuyer  AND is_default = 1);

-- Buyer Saved Payment Methods (PCI-DSS tokenized, masked display)
INSERT INTO [Identity].UserPaymentMethod (user_id, method_type, provider_name, gateway_token, account_display, holder_name, expiry_month, expiry_year, is_default)
VALUES (@MinhBuyer, 'EWallet',    N'MoMo',        'tok_momo_minh_01', '090***01',       N'NGUYEN MINH', NULL, NULL, 1),
       (@MinhBuyer, 'CreditCard', N'Visa',        'tok_visa_minh_42', '**** **** 4242', N'NGUYEN MINH', 12,   2029, 0),
       (@LinhBuyer, 'EWallet',    N'ZaloPay',     'tok_zalo_linh_02', '090***02',       N'PHAM LINH',   NULL, NULL, 1),
       (@HoaBuyer,  'BankAccount',N'Vietcombank', NULL,               '**** 8899',      N'LE HOA',      NULL, NULL, 1);

DECLARE @MinhMomo BIGINT = (SELECT user_payment_method_id FROM [Identity].UserPaymentMethod WHERE user_id = @MinhBuyer AND method_type = 'EWallet');
DECLARE @LinhZalo BIGINT = (SELECT user_payment_method_id FROM [Identity].UserPaymentMethod WHERE user_id = @LinhBuyer AND method_type = 'EWallet');

-- 4. Shops, Wallets, Warehouses & Staff
INSERT INTO Seller.Shop (shop_name, shop_slug, description, status)
VALUES (N'TechZone Official', 'techzone-official', N'Authorized smartphones, laptops, and audio gear.', 'Active'),
       (N'UrbanWear Studio',  'urbanwear-studio',  N'Minimalist streetwear and everyday sneakers.',     'Active'),
       (N'HomeCraft Living',  'homecraft-living',  N'Modern kitchenware and specialty coffee tools.',   'Active');

DECLARE @ShopTech  BIGINT = (SELECT shop_id FROM Seller.Shop WHERE shop_slug = 'techzone-official');
DECLARE @ShopUrban BIGINT = (SELECT shop_id FROM Seller.Shop WHERE shop_slug = 'urbanwear-studio');
DECLARE @ShopHome  BIGINT = (SELECT shop_id FROM Seller.Shop WHERE shop_slug = 'homecraft-living');

INSERT INTO Seller.ShopWallet (shop_id, available_balance, payout_bank_name, payout_account_masked, payout_holder_name)
VALUES (@ShopTech,  500000.00, N'Vietcombank', '****1024', N'CONG TY TECHZONE'),
       (@ShopUrban, 250000.00, N'Techcombank', '****2048', N'URBANWEAR STUDIO'),
       (@ShopHome,  150000.00, N'ACB',         '****3072', N'HOMECRAFT LIVING');

INSERT INTO Seller.ShopAddress (shop_id, country_id, contact_full_name, phone_number, region_province, district_ward, detail_address, postal_code, address_label, is_default_pickup, is_default_return)
VALUES (@ShopTech,  @VN, N'TechZone WH HCM',  '0902000001', N'Ho Chi Minh', N'Thu Duc',   N'10 Vo Van Ngan',    '700000', N'Main Warehouse', 1, 1),
       (@ShopUrban, @VN, N'UrbanWear WH HN',  '0902000004', N'Ha Noi',      N'Cau Giay',  N'20 Xuan Thuy',      '100000', N'Main Warehouse', 1, 1),
       (@ShopHome,  @VN, N'HomeCraft WH DN',  '0902000006', N'Da Nang',     N'Son Tra',   N'30 Ngo Quyen',      '550000', N'Main Warehouse', 1, 1);

INSERT INTO Seller.ShopMember (shop_id, user_id, staff_role, is_active)
VALUES (@ShopTech,  @TechOwner,   'Owner',   1),
       (@ShopTech,  @TechPacker,  'Packer',  1),
       (@ShopTech,  @TechFinance, 'Finance', 1),
       (@ShopUrban, @UrbanOwner,  'Owner',   1),
       (@ShopUrban, @UrbanPacker, 'Packer',  1),
       (@ShopHome,  @HomeOwner,   'Owner',   1);

-- 5. Hierarchical Categories (HIERARCHYID - 3 root domains, 6 leaf categories)
INSERT INTO Catalog.Category (parent_category_id, category_path, category_name)
VALUES (NULL, hierarchyid::Parse('/1/'), N'Electronics'),
       (NULL, hierarchyid::Parse('/2/'), N'Fashion'),
       (NULL, hierarchyid::Parse('/3/'), N'Home & Living');

DECLARE @CatElec    INT = (SELECT category_id FROM Catalog.Category WHERE category_path = hierarchyid::Parse('/1/'));
DECLARE @CatFashion INT = (SELECT category_id FROM Catalog.Category WHERE category_path = hierarchyid::Parse('/2/'));
DECLARE @CatHome    INT = (SELECT category_id FROM Catalog.Category WHERE category_path = hierarchyid::Parse('/3/'));

INSERT INTO Catalog.Category (parent_category_id, category_path, category_name)
VALUES (@CatElec,    hierarchyid::Parse('/1/1/'), N'Smartphones'),
       (@CatElec,    hierarchyid::Parse('/1/2/'), N'Laptops'),
       (@CatElec,    hierarchyid::Parse('/1/3/'), N'Audio & Accessories'),
       (@CatFashion, hierarchyid::Parse('/2/1/'), N'Mens Apparel'),
       (@CatFashion, hierarchyid::Parse('/2/2/'), N'Sneakers'),
       (@CatHome,    hierarchyid::Parse('/3/1/'), N'Kitchen & Coffee');

DECLARE @CatPhones   INT = (SELECT category_id FROM Catalog.Category WHERE category_path = hierarchyid::Parse('/1/1/'));
DECLARE @CatLaptops  INT = (SELECT category_id FROM Catalog.Category WHERE category_path = hierarchyid::Parse('/1/2/'));
DECLARE @CatAudio    INT = (SELECT category_id FROM Catalog.Category WHERE category_path = hierarchyid::Parse('/1/3/'));
DECLARE @CatApparel  INT = (SELECT category_id FROM Catalog.Category WHERE category_path = hierarchyid::Parse('/2/1/'));
DECLARE @CatSneakers INT = (SELECT category_id FROM Catalog.Category WHERE category_path = hierarchyid::Parse('/2/2/'));
DECLARE @CatKitchen  INT = (SELECT category_id FROM Catalog.Category WHERE category_path = hierarchyid::Parse('/3/1/'));

-- Category Attributes (specialized filtering)
INSERT INTO Catalog.CategoryAttribute (category_id, attribute_code, attribute_name, data_type, unit, allowed_values_json, is_required, is_filterable)
VALUES (@CatPhones,  'storage_gb',    N'Storage Capacity', 'Enum',   'GB',  N'["128","256","512","1024"]', 1, 1),
       (@CatPhones,  'screen_hz',     N'Refresh Rate',     'Number', 'Hz',  NULL,                           0, 1),
       (@CatLaptops, 'ram_gb',        N'RAM',              'Enum',   'GB',  N'["8","16","32"]',             1, 1),
       (@CatAudio,   'wireless',      N'Wireless',         'Bool',   NULL,  NULL,                           1, 1),
       (@CatApparel, 'fabric',        N'Fabric',           'Text',   NULL,  NULL,                           1, 1),
       (@CatKitchen, 'capacity_ml',   N'Capacity',         'Number', 'ml',  NULL,                           0, 1);

DECLARE @AttrStorage  INT = (SELECT attribute_id FROM Catalog.CategoryAttribute WHERE attribute_code = 'storage_gb');
DECLARE @AttrHz       INT = (SELECT attribute_id FROM Catalog.CategoryAttribute WHERE attribute_code = 'screen_hz');
DECLARE @AttrRam      INT = (SELECT attribute_id FROM Catalog.CategoryAttribute WHERE attribute_code = 'ram_gb');
DECLARE @AttrWireless INT = (SELECT attribute_id FROM Catalog.CategoryAttribute WHERE attribute_code = 'wireless');
DECLARE @AttrFabric   INT = (SELECT attribute_id FROM Catalog.CategoryAttribute WHERE attribute_code = 'fabric');
DECLARE @AttrCapMl    INT = (SELECT attribute_id FROM Catalog.CategoryAttribute WHERE attribute_code = 'capacity_ml');

-- 6. 8 Flagship Products + Details + Media + Facets + Multi-Axis SKUs
INSERT INTO Catalog.Product (shop_id, category_id, product_title, brand, thumbnail_img_key, min_display_price, status)
VALUES (@ShopTech,  @CatPhones,   N'NovaPhone X15 Pro 5G Smartphone',     N'Nova',      'prod/novax15_1.jpg',   18990000, 'Active'),
       (@ShopTech,  @CatLaptops,  N'AeroBook 14 Ultralight Laptop',       N'AeroTech',  'prod/aerobook_1.jpg',  22500000, 'Active'),
       (@ShopTech,  @CatAudio,    N'SoundPulse ANC Wireless Earbuds',     N'SoundPulse','prod/earbuds_1.jpg',    1290000, 'Active'),
       (@ShopUrban, @CatApparel,  N'Urban Essential Heavyweight Hoodie',  N'UrbanWear', 'prod/hoodie_1.jpg',      490000, 'Active'),
       (@ShopUrban, @CatApparel,  N'Classic Cotton Crewneck Tee',         N'UrbanWear', 'prod/tee_1.jpg',         220000, 'Active'),
       (@ShopUrban, @CatSneakers, N'MetroRunner Low-Top Sneakers',        N'UrbanWear', 'prod/sneaker_1.jpg',    1150000, 'Active'),
       (@ShopHome,  @CatKitchen,  N'Artisan Gooseneck Pour-Over Kettle',  N'HomeCraft', 'prod/kettle_1.jpg',      890000, 'Active'),
       (@ShopHome,  @CatKitchen,  N'Ceramic Espresso Cup Set (4 pcs)',    N'HomeCraft', 'prod/cups_1.jpg',        350000, 'Active');

DECLARE @P1 BIGINT = (SELECT product_id FROM Catalog.Product WHERE product_title = N'NovaPhone X15 Pro 5G Smartphone');
DECLARE @P2 BIGINT = (SELECT product_id FROM Catalog.Product WHERE product_title = N'AeroBook 14 Ultralight Laptop');
DECLARE @P3 BIGINT = (SELECT product_id FROM Catalog.Product WHERE product_title = N'SoundPulse ANC Wireless Earbuds');
DECLARE @P4 BIGINT = (SELECT product_id FROM Catalog.Product WHERE product_title = N'Urban Essential Heavyweight Hoodie');
DECLARE @P5 BIGINT = (SELECT product_id FROM Catalog.Product WHERE product_title = N'Classic Cotton Crewneck Tee');
DECLARE @P6 BIGINT = (SELECT product_id FROM Catalog.Product WHERE product_title = N'MetroRunner Low-Top Sneakers');
DECLARE @P7 BIGINT = (SELECT product_id FROM Catalog.Product WHERE product_title = N'Artisan Gooseneck Pour-Over Kettle');
DECLARE @P8 BIGINT = (SELECT product_id FROM Catalog.Product WHERE product_title = N'Ceramic Espresso Cup Set (4 pcs)');

INSERT INTO Catalog.ProductDetail (product_id, rich_description_json, plain_description_text, full_specs_json)
VALUES (@P1, N'[{"type":"text","body":"Flagship 5G OLED smartphone with titanium frame."}]', N'NovaPhone X15 Pro 5G Smartphone OLED 120Hz titanium camera battery', N'{"storage_gb":"256","screen_hz":120}'),
       (@P2, N'[{"type":"text","body":"Thin 1.2kg aluminum ultrabook for developers."}]',     N'AeroBook 14 Ultralight Laptop 16GB RAM NVMe SSD',                    N'{"ram_gb":"16"}'),
       (@P3, N'[{"type":"text","body":"Active noise cancellation wireless earbuds."}]',       N'SoundPulse ANC Wireless Earbuds Bluetooth 5.4 30h battery',           N'{"wireless":true}'),
       (@P4, N'[{"type":"text","body":"420gsm brushed fleece heavyweight hoodie."}]',         N'Urban Essential Heavyweight Hoodie cotton fleece streetwear',       N'{"fabric":"100% Cotton Fleece"}'),
       (@P5, N'[{"type":"text","body":"Combed cotton everyday crewneck t-shirt."}]',          N'Classic Cotton Crewneck Tee breathable fit',                        N'{"fabric":"Combed Cotton"}'),
       (@P6, N'[{"type":"text","body":"Lightweight cushioned city runner sneakers."}]',       N'MetroRunner Low-Top Sneakers everyday comfort',                     N'{"upper":"Mesh"}'),
       (@P7, N'[{"type":"text","body":"Precision temperature control pour-over kettle."}]',   N'Artisan Gooseneck Pour-Over Kettle stainless steel 900ml coffee',   N'{"capacity_ml":900}'),
       (@P8, N'[{"type":"text","body":"Hand-glazed stoneware espresso cup set."}]',           N'Ceramic Espresso Cup Set 4 pcs specialty coffee',                   N'{"capacity_ml":90}');

INSERT INTO Catalog.ProductMedia (product_id, media_key, media_type, sort_order, is_primary)
VALUES (@P1, 'prod/novax15_1.jpg',  'Image', 0, 1),
       (@P1, 'prod/novax15_2.jpg',  'Image', 1, 0),
       (@P2, 'prod/aerobook_1.jpg', 'Image', 0, 1),
       (@P3, 'prod/earbuds_1.jpg',  'Image', 0, 1),
       (@P4, 'prod/hoodie_1.jpg',   'Image', 0, 1),
       (@P5, 'prod/tee_1.jpg',      'Image', 0, 1),
       (@P6, 'prod/sneaker_1.jpg',  'Image', 0, 1),
       (@P7, 'prod/kettle_1.jpg',   'Image', 0, 1),
       (@P8, 'prod/cups_1.jpg',     'Image', 0, 1);

INSERT INTO Catalog.ProductAttributeValue (product_id, attribute_id, attribute_value)
VALUES (@P1, @AttrStorage,  N'256'),
       (@P1, @AttrHz,       N'120'),
       (@P2, @AttrRam,      N'16'),
       (@P3, @AttrWireless, N'true'),
       (@P4, @AttrFabric,   N'Cotton Fleece'),
       (@P5, @AttrFabric,   N'Combed Cotton'),
       (@P7, @AttrCapMl,    N'900');

-- Multi-axis variation example on NovaPhone X15 Pro (Color x Storage)
INSERT INTO Catalog.ProductOptionGroup (product_id, group_name, display_order)
VALUES (@P1, N'Color', 1),
       (@P1, N'Storage', 2);

DECLARE @OgColor   BIGINT = (SELECT option_group_id FROM Catalog.ProductOptionGroup WHERE product_id = @P1 AND group_name = N'Color');
DECLARE @OgStorage BIGINT = (SELECT option_group_id FROM Catalog.ProductOptionGroup WHERE product_id = @P1 AND group_name = N'Storage');

INSERT INTO Catalog.ProductOptionValue (option_group_id, value_label, display_order)
VALUES (@OgColor,   N'Titanium Black', 1),
       (@OgColor,   N'Natural Silver', 2),
       (@OgStorage, N'256GB',          1),
       (@OgStorage, N'512GB',          2);

DECLARE @OvBlk BIGINT = (SELECT option_value_id FROM Catalog.ProductOptionValue WHERE option_group_id = @OgColor AND value_label = N'Titanium Black');
DECLARE @OvSil BIGINT = (SELECT option_value_id FROM Catalog.ProductOptionValue WHERE option_group_id = @OgColor AND value_label = N'Natural Silver');
DECLARE @Ov256 BIGINT = (SELECT option_value_id FROM Catalog.ProductOptionValue WHERE option_group_id = @OgStorage AND value_label = N'256GB');
DECLARE @Ov512 BIGINT = (SELECT option_value_id FROM Catalog.ProductOptionValue WHERE option_group_id = @OgStorage AND value_label = N'512GB');

-- Variants (SKUs) for all 8 flagship products
INSERT INTO Catalog.ProductVariant (product_id, sku_code, option_summary, combination_key, base_price, sale_price, stock_on_hand, stock_reserved, weight_grams)
VALUES (@P1, 'NOVA-BLK-256', N'Titanium Black - 256GB', CONCAT(@OvBlk, '-', @Ov256), 20990000, 18990000, 40, 0, 450),
       (@P1, 'NOVA-SIL-512', N'Natural Silver - 512GB', CONCAT(@OvSil, '-', @Ov512), 23990000, 21990000, 25, 0, 450),
       (@P2, 'AERO14-16-512',N'Space Gray - 16GB/512GB','DEFAULT',                   24900000, 22500000, 20, 0, 1800),
       (@P3, 'PULSE-ANC-WHT',N'Pearl White',            'DEFAULT',                    1690000,  1290000, 50, 0, 220),
       (@P4, 'HOOD-BLK-L',   N'Black - Size L',         'DEFAULT',                     590000,   490000, 60, 0, 650),
       (@P5, 'TEE-WHT-M',    N'White - Size M',         'DEFAULT',                     260000,   220000, 80, 0, 250),
       (@P6, 'SNK-GRY-42',   N'Cloud Gray - EU 42',     'DEFAULT',                    1350000,  1150000, 35, 0, 900),
       (@P7, 'KTL-BLK-900',  N'Matte Black - 900ml',    'DEFAULT',                    1050000,   890000, 40, 0, 850),
       (@P8, 'CUP-SET-4',    N'Cream Glaze - 4 pcs',    'DEFAULT',                     420000,   350000, 50, 0, 700);

DECLARE @V_Nova256 BIGINT = (SELECT variant_id FROM Catalog.ProductVariant WHERE sku_code = 'NOVA-BLK-256');
DECLARE @V_Nova512 BIGINT = (SELECT variant_id FROM Catalog.ProductVariant WHERE sku_code = 'NOVA-SIL-512');
DECLARE @V_Aero    BIGINT = (SELECT variant_id FROM Catalog.ProductVariant WHERE sku_code = 'AERO14-16-512');
DECLARE @V_Earbuds BIGINT = (SELECT variant_id FROM Catalog.ProductVariant WHERE sku_code = 'PULSE-ANC-WHT');
DECLARE @V_Hoodie  BIGINT = (SELECT variant_id FROM Catalog.ProductVariant WHERE sku_code = 'HOOD-BLK-L');
DECLARE @V_Tee     BIGINT = (SELECT variant_id FROM Catalog.ProductVariant WHERE sku_code = 'TEE-WHT-M');
DECLARE @V_Sneaker BIGINT = (SELECT variant_id FROM Catalog.ProductVariant WHERE sku_code = 'SNK-GRY-42');
DECLARE @V_Kettle  BIGINT = (SELECT variant_id FROM Catalog.ProductVariant WHERE sku_code = 'KTL-BLK-900');
DECLARE @V_Cups    BIGINT = (SELECT variant_id FROM Catalog.ProductVariant WHERE sku_code = 'CUP-SET-4');

INSERT INTO Catalog.ProductVariantOption (variant_id, option_value_id)
VALUES (@V_Nova256, @OvBlk), (@V_Nova256, @Ov256),
       (@V_Nova512, @OvSil), (@V_Nova512, @Ov512);

-- Initial Restock ledger
INSERT INTO Catalog.InventoryTransaction (variant_id, quantity_delta, transaction_type, actor_type)
SELECT variant_id, stock_on_hand, 'Restock', 'Shop'
FROM Catalog.ProductVariant;

-- Trigger 1 genuine temporal price history entry on SoundPulse Earbuds
WAITFOR DELAY '00:00:00.050';
UPDATE Catalog.ProductVariant SET sale_price = 1290000 WHERE variant_id = @V_Earbuds; -- ensure baseline
WAITFOR DELAY '00:00:00.050';
UPDATE Catalog.ProductVariant SET sale_price = 1190000 WHERE variant_id = @V_Earbuds;
UPDATE Catalog.Product SET min_display_price = 1190000 WHERE product_id = @P3;

-- 7. Shipping Methods (4)
INSERT INTO Ordering.ShippingMethod (carrier_name, service_tier, base_fee, fee_per_kg, max_weight_grams, supports_cod)
VALUES (N'SPX',  'Standard', 15000,  5000, 15000, 1),
       (N'GHN',  'Express',  25000,  8000, 15000, 1),
       (N'GHTK', 'Bulky',    35000,  6000, 50000, 1),
       (N'SPX',  'Instant',  40000, 12000,  8000, 0);

DECLARE @SmStd INT = (SELECT shipping_method_id FROM Ordering.ShippingMethod WHERE carrier_name = N'SPX' AND service_tier = 'Standard');
DECLARE @SmExp INT = (SELECT shipping_method_id FROM Ordering.ShippingMethod WHERE carrier_name = N'GHN' AND service_tier = 'Express');

-- 8. Vouchers & Active Flash Sale Campaign
INSERT INTO Promotion.Voucher (issue_shop_id, created_by_admin_id, voucher_code, discount_mode, discount_value, max_discount_cap, min_spend, usage_quota, limit_per_user, valid_start_timestamp, valid_end_timestamp)
VALUES (NULL,      @FinAdmin, 'SAVE50K',      'FixedAmount',  50000, NULL,   200000, 500, 2, DATEADD(DAY, -7, @Now), DATEADD(DAY, 30, @Now)),
       (NULL,      @FinAdmin, 'FREESHIP30K',  'FreeShipping', 30000, 30000,  150000, 500, 2, DATEADD(DAY, -7, @Now), DATEADD(DAY, 30, @Now)),
       (@ShopTech, NULL,      'TECH10PCT',    'Percentage',      10, 150000, 500000, 200, 2, DATEADD(DAY, -7, @Now), DATEADD(DAY, 30, @Now));

DECLARE @UvMinhSave BIGINT;
EXEC Promotion.usp_ClaimVoucher @UserId = @MinhBuyer, @VoucherCode = 'SAVE50K', @UserVoucherId = @UvMinhSave OUTPUT;

INSERT INTO Promotion.FlashSaleCampaign (campaign_name, start_time, end_time, status)
VALUES (N'12.12 Mega Flash Sale', DATEADD(HOUR, -2, @Now), DATEADD(HOUR, 12, @Now), 'Active');

DECLARE @CampId INT = SCOPE_IDENTITY();

-- Flash Item #1 has allocated_stock = 5 & limit_per_user = 1 (for live rush demo)
INSERT INTO Promotion.FlashSaleItem (campaign_id, variant_id, flash_price, allocated_stock, limit_per_user, approval_status)
VALUES (@CampId, @V_Earbuds, 790000,  5, 1, 'Approved'),
       (@CampId, @V_Hoodie,  349000, 20, 2, 'Approved');

-- 9. Two Historical Completed Orders + Verified Reviews (populate indexed views)
DECLARE @Opts Ordering.ShopCheckoutOptionType;
INSERT INTO @Opts (shop_id, shipping_method_id) VALUES (@ShopTech, @SmStd), (@ShopUrban, @SmStd), (@ShopHome, @SmStd);

-- Order 1: linh_buyer online (TechZone + HomeCraft)
INSERT INTO Ordering.CartItem (buyer_id, variant_id, quantity) VALUES (@LinhBuyer, @V_Aero, 1), (@LinhBuyer, @V_Kettle, 1);
DECLARE @FoLinh BIGINT;
EXEC Ordering.usp_Checkout
    @BuyerId = @LinhBuyer,
    @ShippingAddressId = @LinhAddr,
    @PaymentMethodType = 'EWallet',
    @UserPaymentMethodId = @LinhZalo,
    @ShopOptions = @Opts,
    @FullOrderId = @FoLinh OUTPUT;

DECLARE @PayLinh BIGINT = (SELECT payment_id FROM Ordering.Payment WHERE full_order_id = @FoLinh AND suborder_id IS NULL);
EXEC Ordering.usp_ConfirmPayment @PaymentId = @PayLinh, @ExternalTransactionRef = 'ZALO_DEMO_001';

DECLARE @SoL1 BIGINT, @TsL1 DATETIME2(7), @SoL2 BIGINT, @TsL2 DATETIME2(7);
SELECT @SoL1 = suborder_id, @TsL1 = order_timestamp FROM Ordering.SubOrder WHERE full_order_id = @FoLinh AND shop_id = @ShopTech;
SELECT @SoL2 = suborder_id, @TsL2 = order_timestamp FROM Ordering.SubOrder WHERE full_order_id = @FoLinh AND shop_id = @ShopHome;

EXEC Seller.usp_AdvanceSubOrderStatus @SoL1, @TsL1, @ShopTech, @TechPacker, 'Packed';
EXEC Seller.usp_AdvanceSubOrderStatus @SoL1, @TsL1, @ShopTech, @TechPacker, 'Shipped', 'SPX-DEMO-001';
EXEC Seller.usp_AdvanceSubOrderStatus @SoL1, @TsL1, @ShopTech, @TechPacker, 'Delivered';
EXEC Ordering.usp_CompleteSubOrder @SoL1, @TsL1, 'Buyer', @LinhBuyer;

EXEC Seller.usp_AdvanceSubOrderStatus @SoL2, @TsL2, @ShopHome, @HomeOwner, 'Packed';
EXEC Seller.usp_AdvanceSubOrderStatus @SoL2, @TsL2, @ShopHome, @HomeOwner, 'Shipped', 'SPX-DEMO-002';
EXEC Seller.usp_AdvanceSubOrderStatus @SoL2, @TsL2, @ShopHome, @HomeOwner, 'Delivered';
EXEC Ordering.usp_CompleteSubOrder @SoL2, @TsL2, 'Buyer', @LinhBuyer;

-- Order 2: hoa_buyer COD (UrbanWear)
INSERT INTO Ordering.CartItem (buyer_id, variant_id, quantity) VALUES (@HoaBuyer, @V_Tee, 2), (@HoaBuyer, @V_Sneaker, 1);
DECLARE @FoHoa BIGINT;
EXEC Ordering.usp_Checkout
    @BuyerId = @HoaBuyer,
    @ShippingAddressId = @HoaAddr,
    @PaymentMethodType = 'COD',
    @ShopOptions = @Opts,
    @FullOrderId = @FoHoa OUTPUT;

DECLARE @SoH1 BIGINT, @TsH1 DATETIME2(7), @PayHoa BIGINT;
SELECT @SoH1 = suborder_id, @TsH1 = order_timestamp FROM Ordering.SubOrder WHERE full_order_id = @FoHoa;
SELECT @PayHoa = payment_id FROM Ordering.Payment WHERE suborder_id = @SoH1 AND order_timestamp = @TsH1;

EXEC Seller.usp_AdvanceSubOrderStatus @SoH1, @TsH1, @ShopUrban, @UrbanPacker, 'Packed';
EXEC Seller.usp_AdvanceSubOrderStatus @SoH1, @TsH1, @ShopUrban, @UrbanPacker, 'Shipped', 'SPX-DEMO-003';
EXEC Seller.usp_AdvanceSubOrderStatus @SoH1, @TsH1, @ShopUrban, @UrbanPacker, 'Delivered';
EXEC Ordering.usp_ConfirmPayment @PaymentId = @PayHoa, @ExternalTransactionRef = 'SPX_COD_DEMO_003';
EXEC Ordering.usp_CompleteSubOrder @SoH1, @TsH1, 'Buyer', @HoaBuyer;

-- Insert verified reviews (materialized automatically into both Indexed Views)
DECLARE @OiAero   BIGINT = (SELECT order_item_id FROM Ordering.OrderItem WHERE suborder_id = @SoL1 AND order_timestamp = @TsL1 AND variant_id = @V_Aero);
DECLARE @OiKettle BIGINT = (SELECT order_item_id FROM Ordering.OrderItem WHERE suborder_id = @SoL2 AND order_timestamp = @TsL2 AND variant_id = @V_Kettle);
DECLARE @OiTee    BIGINT = (SELECT order_item_id FROM Ordering.OrderItem WHERE suborder_id = @SoH1 AND order_timestamp = @TsH1 AND variant_id = @V_Tee);
DECLARE @OiSnk    BIGINT = (SELECT order_item_id FROM Ordering.OrderItem WHERE suborder_id = @SoH1 AND order_timestamp = @TsH1 AND variant_id = @V_Sneaker);

INSERT INTO Ordering.Review (order_item_id, order_timestamp, rating, comment)
VALUES (@OiAero,   @TsL1, 5, N'Super fast laptop, clean build quality.'),
       (@OiKettle, @TsL2, 5, N'Holds pour-over temperature accurately.'),
       (@OiTee,    @TsH1, 4, N'Soft fabric, true to size.'),
       (@OiSnk,    @TsH1, 5, N'Very comfortable for daily walks.');

-- 10. Pre-load minh_buyer cart (2 shops ready for live checkout demo)
INSERT INTO Ordering.CartItem (buyer_id, variant_id, quantity)
VALUES (@MinhBuyer, @V_Nova256, 1),
       (@MinhBuyer, @V_Cups,    2);

PRINT N'Section A complete: curated demo data seeded.';
GO

-- ============================================================================
-- SECTION B: 50,000-ROW SYNTHETIC SCALE GENERATOR & SLIDE 10 INDEX BENCHMARK
-- ============================================================================

DECLARE @ShopTech  BIGINT = (SELECT shop_id FROM Seller.Shop WHERE shop_slug = 'techzone-official');
DECLARE @ShopUrban BIGINT = (SELECT shop_id FROM Seller.Shop WHERE shop_slug = 'urbanwear-studio');
DECLARE @ShopHome  BIGINT = (SELECT shop_id FROM Seller.Shop WHERE shop_slug = 'homecraft-living');

DECLARE @CatPhones   INT = (SELECT category_id FROM Catalog.Category WHERE category_path = hierarchyid::Parse('/1/1/'));
DECLARE @CatLaptops  INT = (SELECT category_id FROM Catalog.Category WHERE category_path = hierarchyid::Parse('/1/2/'));
DECLARE @CatAudio    INT = (SELECT category_id FROM Catalog.Category WHERE category_path = hierarchyid::Parse('/1/3/'));
DECLARE @CatApparel  INT = (SELECT category_id FROM Catalog.Category WHERE category_path = hierarchyid::Parse('/2/1/'));
DECLARE @CatSneakers INT = (SELECT category_id FROM Catalog.Category WHERE category_path = hierarchyid::Parse('/2/2/'));
DECLARE @CatKitchen  INT = (SELECT category_id FROM Catalog.Category WHERE category_path = hierarchyid::Parse('/3/1/'));

DECLARE @InsertedProds TABLE (product_id BIGINT NOT NULL, price DECIMAL(18,2) NOT NULL);

;WITH Tally AS (
    SELECT TOP (50000) ROW_NUMBER() OVER (ORDER BY (SELECT NULL)) AS n
    FROM sys.all_columns AS a
    CROSS JOIN sys.all_columns AS b
)
INSERT INTO Catalog.Product (
    shop_id, category_id, product_title, brand, thumbnail_img_key,
    min_display_price, total_sold_count, status
)
OUTPUT inserted.product_id, inserted.min_display_price
    INTO @InsertedProds (product_id, price)
SELECT
    CASE n % 3 WHEN 0 THEN @ShopTech WHEN 1 THEN @ShopUrban ELSE @ShopHome END,
    CASE n % 6
        WHEN 0 THEN @CatPhones
        WHEN 1 THEN @CatLaptops
        WHEN 2 THEN @CatAudio
        WHEN 3 THEN @CatApparel
        WHEN 4 THEN @CatSneakers
        ELSE @CatKitchen
    END,
    CONCAT(N'Catalog Benchmark Item #', n),
    CASE n % 5 WHEN 0 THEN N'Nova' WHEN 1 THEN N'AeroTech' WHEN 2 THEN N'SoundPulse' WHEN 3 THEN N'UrbanWear' ELSE N'HomeCraft' END,
    CONCAT('bench/item_', n % 50, '.jpg'),
    CAST(100000 + ((n * 7919) % 25000000) AS DECIMAL(18,2)),
    (n * 31) % 5000,
    CASE WHEN n % 20 = 0 THEN 'Hidden' WHEN n % 10 = 0 THEN 'Draft' ELSE 'Active' END
FROM Tally;

INSERT INTO Catalog.ProductVariant (
    product_id, sku_code, option_summary, combination_key,
    base_price, sale_price, stock_on_hand, stock_reserved, weight_grams
)
SELECT
    product_id,
    CONCAT('BENCH-', product_id),
    N'Standard',
    'DEFAULT',
    price + 50000,
    price,
    100,
    0,
    500
FROM @InsertedProds;

UPDATE STATISTICS Catalog.Product WITH FULLSCAN;
PRINT N'Section B complete: 50,000 synthetic products & variants inserted.';
GO

-- Reproducible Slide 10 BEFORE vs. AFTER Covering Filtered Index Benchmark
DECLARE @CatPhones INT = (SELECT category_id FROM Catalog.Category WHERE category_path = hierarchyid::Parse('/1/1/'));

PRINT N'====================================================================';
PRINT N'SLIDE 10 BENCHMARK - BEFORE (dropping IX_Product_ActiveBrowse / TopSales)';
PRINT N'====================================================================';
DROP INDEX IX_Product_ActiveBrowse ON Catalog.Product;
DROP INDEX IX_Product_TopSales ON Catalog.Product;

SET STATISTICS IO ON;
SET STATISTICS TIME ON;

PRINT N'--- Q1 BEFORE: Active Smartphones sorted by min_display_price ASC ---';
SELECT TOP (20) product_id, product_title, thumbnail_img_key, min_display_price, total_sold_count, shop_id
FROM Catalog.Product
WHERE category_id = @CatPhones AND status = 'Active'
ORDER BY min_display_price ASC;

PRINT N'--- Q2 BEFORE: Active Smartphones sorted by total_sold_count DESC ---';
SELECT TOP (20) product_id, product_title, thumbnail_img_key, min_display_price, total_sold_count, shop_id
FROM Catalog.Product
WHERE category_id = @CatPhones AND status = 'Active'
ORDER BY total_sold_count DESC;

SET STATISTICS IO OFF;
SET STATISTICS TIME OFF;

PRINT N'====================================================================';
PRINT N'SLIDE 10 BENCHMARK - AFTER (recreating covering filtered indexes)';
PRINT N'====================================================================';
CREATE NONCLUSTERED INDEX IX_Product_ActiveBrowse
    ON Catalog.Product (category_id, min_display_price)
    INCLUDE (product_title, thumbnail_img_key, total_sold_count, shop_id)
    WHERE status = 'Active';

CREATE NONCLUSTERED INDEX IX_Product_TopSales
    ON Catalog.Product (category_id, total_sold_count DESC)
    INCLUDE (product_title, thumbnail_img_key, min_display_price, shop_id)
    WHERE status = 'Active';

SET STATISTICS IO ON;
SET STATISTICS TIME ON;

PRINT N'--- Q1 AFTER: Active Smartphones sorted by min_display_price ASC ---';
SELECT TOP (20) product_id, product_title, thumbnail_img_key, min_display_price, total_sold_count, shop_id
FROM Catalog.Product
WHERE category_id = @CatPhones AND status = 'Active'
ORDER BY min_display_price ASC;

PRINT N'--- Q2 AFTER: Active Smartphones sorted by total_sold_count DESC ---';
SELECT TOP (20) product_id, product_title, thumbnail_img_key, min_display_price, total_sold_count, shop_id
FROM Catalog.Product
WHERE category_id = @CatPhones AND status = 'Active'
ORDER BY total_sold_count DESC;

SET STATISTICS IO OFF;
SET STATISTICS TIME OFF;
GO

-- Final row count summary
SELECT 'Catalog.Product' AS TableName, COUNT(*) AS TotalRows FROM Catalog.Product
UNION ALL SELECT 'Catalog.ProductVariant', COUNT(*) FROM Catalog.ProductVariant
UNION ALL SELECT 'Catalog.ProductVariantHistory', COUNT(*) FROM Catalog.ProductVariantHistory
UNION ALL SELECT 'Ordering.FullOrder', COUNT(*) FROM Ordering.FullOrder
UNION ALL SELECT 'Ordering.SubOrder', COUNT(*) FROM Ordering.SubOrder
UNION ALL SELECT 'Ordering.Review', COUNT(*) FROM Ordering.Review
UNION ALL SELECT 'Ordering.CartItem', COUNT(*) FROM Ordering.CartItem;
GO
