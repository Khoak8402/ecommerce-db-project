# Database Course Project Specification: Multi-Vendor E-Commerce Marketplace

**Target DBMS:** Microsoft SQL Server (2019 / 2022)  
**Domain Model:** Shopee / Lazada–Inspired Multi-Vendor Marketplace (Streamlined **36-Table** Physical Scope)  
**Actors Covered:** Buyers (`User`), Sellers (`Shop` & `ShopMember`), and Separated Platform Admins (`AdminAccount`)

---

## 1. Problem Statement & Motivation

### 1.1 Problem Statement
Multi-vendor e-commerce marketplaces coordinate **Buyers**, **Independent Shops**, and **Platform Admins** on one transactional database. Unlike a single-store retail database, a marketplace schema must solve six core relational data-management challenges:
1. **Separated Public vs. Internal Admin Boundary (Without Governance Bloat):** Public customers (`User`) self-register freely, whereas internal back-office employees (`AdminAccount`) verify KYC, moderate listings, run campaigns, approve seller payouts, and arbitrate disputes. Merging them weakens privilege isolation and lets compliance Foreign Keys accept ordinary buyer IDs.
2. **Heterogeneous Product Specializations & Rich Media Descriptions:** Categories require distinct filterable specs (e.g., laptop RAM/SSD vs. apparel fabric/fit) alongside long rich-media descriptions (blocks of text, images, SVGs) that bloat 8 KB OLTP data pages if stored inline on hot catalog rows.
3. **Multi-Axis Combinatorial Variations:** Sellers define custom variation axes per product (e.g., `Color: Black` + `Size: 20` + `Package: Extra Box`), resolving every valid combination to an exact purchasable SKU (`ProductVariant`) with dedicated price, weight, and stock.
4. **3-Tier Multi-Shop Checkout, Logistics & Seller Settlement:** One buyer checkout (`FullOrder`) combines items from multiple shops under one payment and platform voucher, splitting into per-shop `SubOrder`s with weight-based `ShippingMethod` fees, commission snapshots, and `ShopPayout` balance settlements.
5. **High-Concurrency Contention on Stock & Promotions:** Flash sales and limited-quota vouchers focus heavy concurrent writes on identical SKU and voucher rows, risking overselling, negative balances, or deadlocks.
6. **Mutable Master Data vs. Immutable Order History:** Sellers edit prices, titles, and variation labels, and buyers update addresses or payment cards—yet historical `SubOrder`s, `OrderItem`s, `Payment`s, and `Refund`s must remain permanently accurate to the exact moment of purchase.

### 1.2 Motivation
Implementing this streamlined **36-table** marketplace on **MS SQL Server** showcases production-grade relational database engineering without distributed sharding:
- **Declarative Integrity & Normalization:** Uses a single separated `AdminAccount` table for FK-safe governance, a BCNF multi-axis variation matrix for SKUs, selective facet tables + JSON for category specializations, and **1:1 Vertical Partitioning** (`Product` vs. `ProductDetail` for LOB isolation; `Shop` vs. `ShopWallet` for financial security and lock isolation).
- **Production Media & PCI-DSS Hygiene:** Stores relative **CDN Object Storage keys** (`*_img_key`, never raw `VARBINARY` blobs) and **gateway-tokenized payment instruments** (`UserPaymentMethod`, never raw card PANs/CVVs).
- **Enterprise MS SQL Server Features:** Applies `HIERARCHYID`, System-Versioned Temporal Tables, Monthly Range Partitioning, Indexed Views (`WITH SCHEMABINDING`), Unique Filtered Indexes, Ordered Pessimistic Locking (`UPDLOCK, ROWLOCK`) + `ROWVERSION`, Full-Text Search, and Database Roles + Row-Level Security (RLS).

---

## 2. Functional Requirements (FR)

| Portal / Actor | ID | Functional Requirement |
| :--- | :--- | :--- |
| **Buyer (`User`)** | **FR-01** | Register a `User` account, manage saved delivery `UserAddress`es (by `Country`), and store flexible `UserPaymentMethod`s (cards, e-wallets, and bank accounts for COD refunds). |
| | **FR-02** | Browse hierarchical `Category` subtrees, run ranked full-text keyword searches, and filter and sort active products by `CategoryAttribute`s, price, best-selling `total_sold_count`, rating, ship-from province (`ShopAddress`), and in-stock `ProductOptionValue`s. |
| | **FR-03** | Claim Platform and Shop `Voucher`s (`UserVoucher`) and maintain a persistent `CartItem` basket that evaluates live SKU stock and active regular/flash-sale pricing at checkout. |
| | **FR-04** | Checkout a multi-shop cart into one parent `FullOrder` (unified `Payment` via saved `UserPaymentMethod`, one-time QR/card, or `COD` validated against `ShippingMethod.supports_cod`, plus platform voucher) split into per-shop `SubOrder`s (with weight-based `ShippingMethod` fees and frozen `OrderItem` snapshots). |
| | **FR-05** | Submit verified `Review`s (1–5 stars + media) once per completed `OrderItem`, and file post-delivery `ReturnRequest` claims (`ReturnAndRefund` or `RefundOnly`). |
| **Seller (`Shop` & `ShopMember`)** | **FR-06** | Submit legal KYC (`UserPersonalInfo`) to open a `Shop`, configure shop-owned pickup/return `ShopAddress`es and `ShopWallet` payout bank details, and assign `ShopMember` staff roles (`Owner`, `Manager`, `Packer`, `Finance`, `Support`). |
| | **FR-07** | Manage `Product`s, rich `ProductDetail`s, `ProductMedia` galleries, specialization `ProductAttributeValue`s, 1..N variation axes (`ProductOptionGroup` → `ProductOptionValue` → `ProductVariant`), and `InventoryTransaction` restocks/adjustments. |
| | **FR-08** | Issue shop-funded `Voucher`s and nominate `ProductVariant` SKUs (`FlashSaleItem`) into scheduled platform `FlashSaleCampaign`s. |
| | **FR-09** | Pack and ship `SubOrder`s (`OrderStatusLog`), reply to `Review`s, respond to `ReturnRequest`s, accrue settled `net_seller_payout` into `ShopWallet.available_balance`, and request `ShopPayout` bank withdrawals. |
| **Minimal Admin (`AdminAccount`)** | **FR-10** | Operate via a single separated `AdminAccount` entity (`admin_role`: `SuperAdmin`, `CatalogAdmin`, `OperationsAdmin`, `FinanceAdmin`, `SupportAdmin`) to manage `Category`/`CategoryAttribute` trees and `ShippingMethod` rate cards. |
| | **FR-11** | Verify `UserPersonalInfo` KYC, approve/suspend `Shop`s, moderate/ban policy-violating `Product`s, launch Platform `Voucher`s & `FlashSaleCampaign`s, approve `FlashSaleItem` nominations, arbitrate escalated `ReturnRequest`s (`Refund`), and approve `ShopPayout` transfers. |

---

## 3. Non-Functional Requirements (NFR)

1. **Zero Overselling & Balance Integrity (ACID):** Available SKU stock (`stock_on_hand - stock_reserved`), flash-sale allocations, voucher quotas, and `ShopWallet.available_balance` must never become negative under concurrent transactions.
2. **Minimal, Strict Actor Isolation:** Internal `AdminAccount` rows are physically separated from public `User` rows; multi-staff `ShopMember` access is isolated at the SQL engine via **Row-Level Security (RLS)**.
3. **Point-in-Time Historical Immutability:** Subsequent edits to products, variation labels, prices, commission rates, shipping rates, addresses, or payment cards must never alter historical orders, payments, or payouts.
4. **PCI-DSS & Media Storage Hygiene:** Zero raw card numbers/CVVs and zero raw media `VARBINARY` blobs in OLTP tables—only vault tokens, masked account strings, and relative CDN object keys.
5. **8 KB Page Density & Search Performance:** Vertical LOB separation (`ProductDetail`) and filtered/covering indexes keep catalog search and facet filtering under `< 150 ms` P95 across 1,000,000+ SKUs.
6. **Auditability & Partition Manageability:** SKU price history is tracked via System-Versioned Temporal Tables, while high-growth logs (`SubOrder`, `OrderItem`, `InventoryTransaction`) use monthly range partitioning for fast partition elimination and `SWITCH` archival.

---

## 4. Business Rules (BR) & Database Logic Analysis

| ID | Scope | Business Rule | MS SQL Server Enforcement & Logic Analysis |
| :--- | :--- | :--- | :--- |
| **BR-01** | **Admin & KYC** | **FK-Safe Admin Governance & KYC Gate:** Only active `AdminAccount`s (with matching `admin_role`) can verify `UserPersonalInfo`, approve `ShopPayout`s, issue platform `Voucher`s, or arbitrate escalated `ReturnRequest`s; Admin-only configuration tables (`Category`, `CategoryAttribute`, `ShippingMethod`, `FlashSaleCampaign`) are protected by object-level SQL Database Role grants. Opening a `Shop` requires `kyc_status = 'Verified'`. | Declarative **`FOREIGN KEY (..._admin_id) REFERENCES Identity.AdminAccount(admin_id)`** on the 4 high-stakes approval/decision tables structurally prevents any customer `user_id` from appearing as an approver, keeping Admin FK lines minimal and audit-grade. |
| **BR-02** | **Shop Staff** | **Scoped Seller Center Access:** A `User` may read/mutate a `Shop`'s catalog or orders only if an active `ShopMember` row exists; reading/editing `ShopWallet` or requesting a `ShopPayout` requires `staff_role IN ('Owner', 'Finance')`. | Enforced by **SQL Server Row-Level Security (`CREATE SECURITY POLICY`)** validating `(SESSION_CONTEXT(N'shop_id'), SESSION_CONTEXT(N'user_id'))` against `Seller.ShopMember`, plus role checks in `usp_RequestShopPayout`. |
| **BR-03** | **Domain 3 (SKUs)** | **Valid Multi-Axis SKU Combination & Default SKU:** Each `ProductVariant` picks **exactly one** `ProductOptionValue` per `ProductOptionGroup` of its `Product`, cannot mix axes, and cannot duplicate another SKU's combination (`UNIQUE(product_id, combination_key)`). Simple products still generate 1 default `ProductVariant`. | Validated in `usp_SaveProductVariants` (`HAVING COUNT(*) <> 1` per axis = 0 rows) + unique index on sorted `combination_key` (e.g., `'101-201-301'`). All downstream tables reference `variant_id NOT NULL`. |
| **BR-04** | **Domain 3 (Specs & LOB)** | **Inherited Category Attributes & Vertical LOB Split:** Publishing a `Product` requires all `is_required = 1` `CategoryAttribute`s along its `HIERARCHYID` ancestor path. Heavy rich descriptions (text + CDN image/SVG blocks) live off the hot `Product` row. | Checked via `@CatPath.IsDescendantOf(c.category_path) = 1`. Rich content isolated in 1:1 `ProductDetail` (`large value types out of row = 1`); `ProductMedia` uses a Unique Filtered Index `WHERE is_primary = 1`. |
| **BR-05** | **Checkout & Flash Sale** | **Deadlock-Safe Two-Phase Stock Reservation, COD Gate & Approved Flash Cap:** `CartItem` holds no stock lock. Checkout locks target `ProductVariant`, `FlashSaleItem`, and `Voucher` rows in ascending ID order (`UPDLOCK, ROWLOCK`), increments `stock_reserved`, checks `FlashSaleItem.approval_status = 'Approved'` + `limit_per_user`, computes weight-based `ShippingMethod` fees, and logs `InventoryTransaction`. `COD` checkouts require `ShippingMethod.supports_cod = 1`, set `FullOrder.payment_status = 'CODPending'`, and move child `SubOrder`s directly into `'Confirmed'` for fulfillment prior to courier cash collection. | `SET XACT_ABORT ON`; ascending lock acquisition prevents cyclic deadlocks; `CHECK (stock_on_hand >= stock_reserved AND stock_reserved >= 0)` and `CHECK (used_count <= usage_quota)` prevent overselling at the engine level. |
| **BR-06** | **Split Order** | **Prorated Platform Discount & Immutable Snapshots:** Platform voucher discounts on `FullOrder` are prorated across child `SubOrder`s by merchandise subtotal weight. `OrderItem` freezes title, variation text, SKU, image key, and purchase price; `SubOrder` freezes delivery/pickup address JSON and `commission_rate_snapshot`. | Window function `SUM() OVER ()` computes exact proration + rounding remainder; **System-Versioned Temporal Table** on `ProductVariant` audits historical prices (`FOR SYSTEM_TIME AS OF`). |
| **BR-07** | **Settlement & Refunds** | **Seller Escrow Settlement, Payout Lock & Refund Ceiling:** `SubOrder.net_seller_payout` credits `ShopWallet.available_balance` **only** upon `SubOrder` completion. `ShopPayout` requests deduct `ShopWallet.available_balance` (`CHECK >= 0`). Cumulative succeeded `Refund`s (from pre-ship cancel or approved `ReturnRequest`) cannot exceed `SubOrder.buyer_paid_subtotal`. COD `Payment` transitions to `'Succeeded'` upon delivery cash collection (or `'Cancelled'` without a `Refund` if cancelled/refused before collection). | Atomic balance updates inside `usp_CompleteSubOrder` and `usp_RequestShopPayout` (`UPDLOCK` + `ROWVERSION`). Post-delivery COD refunds disburse via `BankTransfer`/`EWallet` using `Refund.refund_method_type` and `Refund.refund_destination_note`. |
| **BR-08** | **Constraints** | **Self-Buy Ban, Single Defaults & Verified Reviews:** Users cannot buy from a `Shop` where they are an active `ShopMember`. Users have at most one default active `UserAddress` and `UserPaymentMethod`; Shops have at most one default active pickup and return `ShopAddress`. `Review` is 1:0..1 with a `Completed` `OrderItem`. | Self-buy blocked in checkout SP; single defaults enforced by **Unique Filtered Indexes** (`WHERE is_default = 1` on `UserAddress`, `WHERE is_default = 1 AND is_deleted = 0` on `UserPaymentMethod`, `WHERE is_default_pickup = 1` and `WHERE is_default_return = 1` on `ShopAddress`); `Review` enforces `UNIQUE (order_item_id, order_timestamp)`. |

---

## 5. Plan for ERD & Streamlined 36-Entity Catalog

### 5.1 Conceptual Draft → Main Crow's Foot Mapping (30 Conceptual Boxes → 36 Physical Tables)
On your **Conceptual Draft ERD**, 6 pure M:N junctions collapse into relationship diamonds (leaving only **30 boxes**), then expand into associative tables in your **Main Crow's Foot ERD**:
1. `User` `< Manage >` `Shop` → **`ShopMember`**
2. `CategoryAttribute` `< Specify >` `Product` → **`ProductAttributeValue`**
3. `ProductOptionValue` `< Specify >` `ProductVariant` → **`ProductVariantOption`** *(with `ProductOption` normalized into `ProductOptionGroup` → `ProductOptionValue`)*
4. `User` `< Collect/Use >` `Voucher` → **`UserVoucher`**
5. `FlashSaleCampaign` `< Provide discount for >` `ProductVariant` → **`FlashSaleItem`**
6. `User` `< Buy/Add to cart >` `ProductVariant` → **`CartItem`**

---

### 5.2 Complete 5-Domain Entity & Candidate Properties Plan (36 Tables Total)

> **Scope Note (43 → 36 Tables):** Consolidated Admin governance into **1 minimal `AdminAccount` table** (dropping `AdminRole`, `AdminRoleAssignment`, `ViolationReport`, `ModerationAction`), isolated shop balance and payout bank details in 1:1 `ShopWallet` (dropping `ShopBankAccount`), retained dedicated `ShopAddress` for clean Shop RLS warehouse ownership, and dropped peripheral `ShopCategory`, `ShopCategoryProduct`, and `ShopShippingConfig`.

#### Domain 1: User Identity & Minimal Separated Admin (`Identity.*` — 6 Tables)
1. **`Country`**: `country_id`, `iso_code`, `country_name`, `phone_code`, `currency_code`
2. **`User`**: `user_id`, `user_name`, `email_address`, `phone_number`, `password_hash`, `gender`, `dob`, `profile_img_key`, `account_status` *(`Active`/`Locked`/`Banned`)*, `created_timestamp`, `updated_timestamp`
3. **`UserPersonalInfo`** *(1:0..1 Seller KYC)*: `user_id` *(PK, FK)*, `nationality`, `legal_full_name`, `national_id_number`, `id_type`, `id_front_img_key`, `id_back_img_key`, `permanent_address`, `kyc_status` *(`Pending`/`Verified`/`Rejected`)*, `verified_by_admin_id` *(nullable FK to `AdminAccount`)*, `verified_timestamp` *(with `UNIQUE (nationality, id_type, national_id_number)`)*
4. **`UserAddress`** *(Buyer delivery addresses)*: `address_id`, `user_id` *(FK)*, `country_id` *(FK)*, `recipient_full_name`, `phone_number`, `region_province`, `district_ward`, `detail_address`, `postal_code`, `label` *(`Home`/`Office`/`Other`)*, `map_location` *(`GEOGRAPHY`)*, `is_default`
5. **`UserPaymentMethod`** *(Flexible & PCI-DSS Tokenized)*: `user_payment_method_id`, `user_id` *(FK)*, `method_type` *(`CreditCard`/`DebitCard`/`EWallet`/`BankAccount`)*, `provider_name`, `gateway_token`, `account_display`, `holder_name`, `expiry_month`, `expiry_year`, `is_default`, `is_deleted`, `created_timestamp`
6. **`AdminAccount`** *(Single Minimal Back-Office Admin Entity — Separated from `User`)*: `admin_id`, `employee_code` *(`UNIQUE`)*, `corporate_email` *(`UNIQUE`)*, `password_hash`, `full_name`, `admin_role` *(`SuperAdmin`/`CatalogAdmin`/`OperationsAdmin`/`FinanceAdmin`/`SupportAdmin`)*, `account_status` *(`Active`/`Suspended`)*, `created_timestamp`

#### Domain 2: Shop Operations & Seller Payouts (`Seller.*` — 5 Tables)
7. **`Shop`**: `shop_id`, `shop_name` *(`UNIQUE`)*, `shop_slug` *(`UNIQUE`)*, `description`, `logo_img_key`, `banner_img_key`, `status` *(`Pending`/`Active`/`Vacation`/`Suspended`)*, `moderation_note`, `joined_date` *(owner enforced via `ShopMember`)*
8. **`ShopWallet`** *(1:1 vertical split — financial balance & payout bank, `Owner`/`Finance` RLS)*: `shop_id` *(PK, FK)*, `available_balance`, `payout_bank_name`, `payout_account_masked`, `payout_holder_name`, `row_version` *(`ROWVERSION`)*, `updated_timestamp`
9. **`ShopAddress`** *(Shop-owned pickup & return warehouses — RLS-scoped)*: `shop_address_id`, `shop_id` *(FK)*, `country_id` *(FK)*, `contact_full_name`, `phone_number`, `region_province`, `district_ward`, `detail_address`, `postal_code`, `address_label`, `map_location` *(`GEOGRAPHY`)*, `is_default_pickup`, `is_default_return` *(Unique Filtered Indexes `UX_ShopAddress_DefaultPickup` and `UX_ShopAddress_DefaultReturn`)*
10. **`ShopMember`** *(Multi-staff Seller Center access)*: `shop_id` *(PK, FK)*, `user_id` *(PK, FK)*, `staff_role` *(`Owner`/`Manager`/`Packer`/`Finance`/`Support`)*, `is_active`, `joined_timestamp` *(Unique Filtered Index `UX_ShopMember_Owner` where `staff_role = 'Owner' AND is_active = 1`)*
11. **`ShopPayout`** *(Seller balance withdrawal requests)*: `payout_id`, `shop_id` *(FK to `ShopWallet`)*, `reviewed_by_admin_id` *(nullable FK to `AdminAccount`)*, `payout_amount`, `bank_snapshot`, `external_transfer_ref`, `payout_status` *(`Requested`/`Approved`/`Transferred`/`Rejected`)*, `requested_timestamp`, `processed_timestamp`

#### Domain 3: Product Catalog, Specialization, Variations & Inventory (`Catalog.*` — 11 Tables)
12. **`Category`**: `category_id`, `parent_category_id` *(nullable self-FK)*, `category_path` *(`HIERARCHYID`)*, `category_name`, `illustration_img_key`, `is_active`
13. **`CategoryAttribute`**: `attribute_id`, `category_id` *(FK)*, `attribute_code`, `attribute_name`, `data_type` *(`Text`/`Number`/`Bool`/`Enum`)*, `unit`, `allowed_values_json`, `is_required`, `is_filterable`
14. **`Product`** *(Narrow hot SPU header)*: `product_id`, `shop_id` *(FK)*, `category_id` *(FK)*, `product_title`, `brand`, `thumbnail_img_key`, `min_display_price` *(cached `MIN(sale_price)` of active SKUs)*, `total_sold_count` *(cached completed units sold)*, `status` *(`Draft`/`Active`/`Hidden`/`Banned`)*, `moderation_note`, `created_timestamp`, `updated_timestamp`
15. **`ProductDetail`** *(1:1 vertical LOB split)*: `product_id` *(PK, FK)*, `rich_description_json` *(`CHECK (ISJSON = 1)`, out-of-row LOB)*, `plain_description_text`, `full_specs_json` *(`CHECK (ISJSON = 1)`)*
16. **`ProductMedia`**: `media_id`, `product_id` *(FK)*, `media_key`, `media_type` *(`Image`/`Video`/`SVG`)*, `sort_order`, `is_primary`
17. **`ProductAttributeValue`**: `product_id` *(PK, FK)*, `attribute_id` *(PK, FK)*, `attribute_value`
18. **`ProductOptionGroup`** *(Variation axis: `Color`, `Size`, `Package`)*: `option_group_id`, `product_id` *(FK)*, `group_name`, `display_order`
19. **`ProductOptionValue`** *(Axis choice: `Black`, `Size 20`, `Extra Box`)*: `option_value_id`, `option_group_id` *(FK)*, `value_label`, `swatch_img_key`, `display_order`
20. **`ProductVariant`** *(Purchasable SKU — System-Versioned Temporal Table)*: `variant_id`, `product_id` *(FK)*, `sku_code` *(`UNIQUE` per product)*, `option_summary`, `combination_key` *(`UNIQUE` per product)*, `variant_img_key`, `base_price`, `sale_price`, `stock_on_hand`, `stock_reserved`, `weight_grams`, `dimensions_cm`, `is_active`, `row_version` *(`ROWVERSION`)*, `valid_from`, `valid_to`
21. **`ProductVariantOption`** *(Pure 2-column BCNF bridge)*: `variant_id` *(PK, FK)*, `option_value_id` *(PK, FK)*
22. **`InventoryTransaction`** *(Monthly Partitioned — no FK to `Ordering.SubOrder` to avoid cyclic schema dependency)*: `transaction_id`, `created_timestamp` *(partition key)*, `variant_id` *(FK)*, `reference_suborder_id` *(nullable audit ref)*, `quantity_delta`, `transaction_type` *(`Restock`/`CheckoutReserve`/`OrderCommit`/`CancelRelease`/`ReturnRestock`/`ManualAdjust`)*, `actor_type` *(`System`/`Shop`/`Admin`)*

#### Domain 4: Promotions (`Promotion.*` — 4 Tables)
23. **`Voucher`**: `voucher_id`, `issue_shop_id` *(nullable FK to `Shop`; `NULL` = Platform Voucher)*, `created_by_admin_id` *(nullable FK to `AdminAccount`)*, `voucher_code`, `discount_mode` *(`FixedAmount`/`Percentage`/`FreeShipping`)*, `discount_value`, `max_discount_cap`, `min_spend`, `usage_quota`, `used_count`, `limit_per_user`, `valid_start_timestamp`, `valid_end_timestamp` *(`CHECK > valid_start_timestamp`)*, `is_active`
24. **`UserVoucher`**: `user_voucher_id`, `user_id` *(FK)*, `voucher_id` *(FK)*, `claimed_timestamp`, `usage_status` *(`Available`/`Used`/`Expired`)*, `used_timestamp`
25. **`FlashSaleCampaign`**: `campaign_id`, `campaign_name`, `start_time`, `end_time` *(`CHECK > start_time`)*, `status`
26. **`FlashSaleItem`** *(Shop nominates SKU → Admin approves)*: `flash_item_id`, `campaign_id` *(FK)*, `variant_id` *(FK)*, `flash_price`, `allocated_stock`, `sold_count`, `limit_per_user`, `approval_status` *(`Pending`/`Approved`/`Rejected`)*

#### Domain 5: Cart, Split-Order, Logistics, Payment & After-Sales (`Ordering.*` — 10 Tables)
27. **`ShippingMethod`** *(Platform carrier tiers & weight fee rules)*: `shipping_method_id`, `carrier_name` *(`SPX`/`GHN`/`GHTK`)*, `service_tier` *(`Instant`/`Express`/`Standard`/`Bulky`)*, `base_fee`, `fee_per_kg`, `max_weight_grams`, `supports_cod`, `is_active`
28. **`CartItem`**: `buyer_id` *(PK, FK)*, `variant_id` *(PK, FK)*, `quantity`, `is_selected`, `added_timestamp`, `updated_timestamp`
29. **`FullOrder`**: `full_order_id`, `buyer_id` *(FK)*, `platform_voucher_id` *(nullable FK)*, `total_merchandise_amount`, `total_shipping_fee`, `total_shop_discount`, `total_platform_discount`, `final_payable_amount`, `payment_method_type` *(`COD`/`CreditCard`/`DebitCard`/`EWallet`/`BankTransferQR`)*, `payment_status` *(`Unpaid`/`CODPending`/`Paid`/`PartiallyRefunded`/`Refunded`/`Cancelled`/`Expired`)*, `checkout_timestamp`
30. **`SubOrder`** *(Monthly Partitioned)*: `suborder_id`, `order_timestamp` *(partition key)*, `full_order_id` *(FK)*, `shop_id` *(FK)*, `shipping_method_id` *(FK to `ShippingMethod`)*, `shop_voucher_id` *(nullable FK)*, `merchandise_subtotal`, `total_weight_grams`, `shipping_fee`, `shop_discount_amount`, `allocated_platform_discount`, `buyer_paid_subtotal`, `commission_rate_snapshot`, `net_seller_payout`, `settlement_status` *(`Pending`/`SettledToShopBalance`/`ForfeitedByRefund`)*, `order_status` *(`PendingPayment`/`Confirmed`/`Packed`/`Shipped`/`Delivered`/`Completed`/`Cancelled`/`ReturnInProgress`/`Refunded`)*, `tracking_number`, `pickup_address_snapshot_json`, `shipping_address_snapshot_json`, `completed_timestamp`
31. **`OrderItem`** *(Monthly Partitioned)*: `order_item_id`, `order_timestamp` *(partition key)*, `suborder_id` *(FK)*, `variant_id` *(FK)*, `flash_item_id` *(nullable FK)*, `quantity`, `snapshot_product_title`, `snapshot_option_summary`, `snapshot_sku_code`, `snapshot_variant_img_key`, `unit_price_at_purchase`, `line_total` *(computed `PERSISTED`: `CAST(unit_price_at_purchase * quantity AS decimal(18,2))`)*
32. **`OrderStatusLog`**: `log_id`, `suborder_id` *(FK)*, `order_timestamp`, `from_status`, `to_status`, `actor_type` *(`Buyer`/`Shop`/`Admin`/`System`)*, `actor_id` *(nullable)*, `reason_note`, `changed_timestamp`
33. **`Payment`**: `payment_id`, `full_order_id` *(FK)*, `user_payment_method_id` *(nullable FK)*, `payment_method_type` *(`COD`/`CreditCard`/`DebitCard`/`EWallet`/`BankTransferQR`)*, `provider_name`, `payment_method_snapshot`, `payment_amount`, `currency_code`, `external_transaction_ref`, `payment_status` *(`Pending`/`Succeeded`/`Failed`/`Cancelled`)*, `created_timestamp`, `processed_timestamp` *(Unique Filtered Index `UX_Payment_OneSucceeded` where `payment_status = 'Succeeded'`)*
34. **`Refund`**: `refund_id`, `payment_id` *(FK)*, `suborder_id` *(FK)*, `order_timestamp`, `return_request_id` *(nullable FK)*, `refund_method_type` *(`OriginalMethod`/`BankTransfer`/`EWallet`)*, `refund_destination_note` *(gateway ref or COD bank/e-wallet details)*, `trigger_type` *(`PreShipCancel`/`ApprovedReturn`/`DeliveryFailed`)*, `refund_amount`, `external_refund_ref`, `refund_status` *(`Pending`/`Processing`/`Succeeded`/`Failed`)*, `created_timestamp`, `processed_timestamp`
35. **`Review`** *(3NF/BCNF — product, variant, shop & buyer derive transitively via `OrderItem`)*: `review_id`, `order_item_id` *(UNIQUE FK)*, `order_timestamp`, `rating` *(`1..5`)*, `comment`, `media_keys_json`, `seller_reply`, `replied_timestamp`, `is_hidden_by_admin`, `created_timestamp`
36. **`ReturnRequest`** *(3NF/BCNF — `SubOrder` and `buyer_id` derive transitively via `OrderItem`)*: `return_request_id`, `order_item_id` *(FK)*, `order_timestamp`, `return_quantity` *(`CHECK > 0 AND <= OrderItem.quantity`)*, `request_type` *(`ReturnAndRefund`/`RefundOnly`)*, `reason_category`, `description`, `evidence_media_keys_json`, `requested_refund_amount`, `approved_refund_amount`, `return_carrier`, `return_tracking_number`, `resolution_status` *(`PendingShop`/`AwaitingReturnShipment`/`Inspecting`/`EscalatedToAdmin`/`Approved`/`Rejected`)*, `arbitrated_by_admin_id` *(nullable FK to `AdminAccount`)*, `resolution_note`, `created_timestamp`, `resolved_timestamp`

---

## 6. Relational Schema Architecture & Advanced MS SQL Server Patterns

### 6.1 SQL Server Domain Schemas & Security Model
- **5 SQL Namespaces:** `Identity.*` (includes separated `AdminAccount`), `Seller.*`, `Catalog.*`, `Promotion.*`, `Ordering.*`.
- **Database Roles + RLS:** `AdminAccount.admin_role` maps directly to SQL Server Database Roles (`role_catalog_admin`, `role_operations_admin`, `role_finance_admin`, `role_support_admin`), while Seller Center queries are isolated by a **Row-Level Security Policy** checking `(SESSION_CONTEXT(N'shop_id'), SESSION_CONTEXT(N'user_id'))` against `Seller.ShopMember`.

### 6.2 Summary of 9 Non-Sharding Advanced MS SQL Server Techniques

| # | MS SQL Server Feature / Pattern | Target Objects | Architectural Benefit |
| :- | :--- | :--- | :--- |
| **1** | **Minimal Disjoint Admin FK Boundary (4 High-Stakes FKs)** | `AdminAccount` referenced by `UserPersonalInfo`, `ShopPayout`, `Voucher`, `ReturnRequest` | **1 single Admin table** guarantees at the Foreign Key level that no public `user_id` can ever appear as a KYC, payout, platform-voucher, or dispute approver without audit-FK bloat. |
| **2** | **BCNF Multi-Axis SKU Matrix + Canonical Key** | `ProductOptionGroup`, `ProductOptionValue`, `ProductVariant`, `ProductVariantOption` | Supports arbitrary N-axis variations (`Black + Size 20 + Extra`) with zero update anomalies and O(1) duplicate-combination prevention. |
| **3** | **1:1 Vertical Partitioning + Out-of-Row LOB** | `Product` vs. `ProductDetail`; `Shop` vs. `ShopWallet` | Keeps hot `Product` 8 KB pages compact in Buffer Pool RAM while isolating multi-KB rich JSON/SVG descriptions to PK-seek LOB pages, and isolates sensitive financial fields and `UPDLOCK`/`ROWVERSION` contention from public `Shop` storefront reads. |
| **4** | **`HIERARCHYID` + Breadth-First Index** | `Category`, `CategoryAttribute` | Single index-seek category subtree filtering and ancestor specialization attribute inheritance. |
| **5** | **System-Versioned Temporal Table** | `ProductVariant` | Automatic engine-managed history table (`FOR SYSTEM_TIME AS OF`) auditing historical SKU price and stock timelines. |
| **6** | **Monthly Range Table Partitioning** | `SubOrder`, `OrderItem`, `InventoryTransaction` | Date-range partition elimination and zero-downtime `SWITCH PARTITION` archival. |
| **7** | **Indexed Views (`WITH SCHEMABINDING`)** | `vw_ProductRatingSummary`, `vw_ShopRatingSummary` | Materializes `COUNT_BIG(*)` and `SUM(CAST(rating AS bigint))` `WHERE is_hidden_by_admin = 0` across normalized `Review → OrderItem → ProductVariant` (product ratings) and `Review → OrderItem → SubOrder` (shop ratings), avoiding 3NF-breaking `product_id`/`shop_id` FKs on `Review`. |
| **8** | **Unique Filtered Indexes** | `UserAddress`, `UserPaymentMethod`, `ShopAddress`, `ShopMember`, `ProductMedia`, `Payment`, `Refund` | Declaratively enforces conditional uniqueness (`WHERE is_default = 1`, `WHERE is_default_pickup = 1`, `WHERE is_default_return = 1`, `WHERE staff_role = 'Owner'`, `WHERE is_primary = 1`, `WHERE payment_status = 'Succeeded'`, `WHERE return_request_id IS NOT NULL`). |
| **9** | **Ordered Pessimistic Locking + `ROWVERSION` + Full-Text + RLS** | Checkout & Payout SPs (`UPDLOCK, ROWLOCK`), `ProductDetail`, `ShopMember` | Prevents flash-sale overselling, double shop payouts, and lost UI edits while providing ranked search and multi-staff tenant isolation. |
