# Architecture, Schema & T-SQL Review Suggestions

> **Review Scope:** `AGENTS.md`, `docs/project_specification.md`, `design/ecommerce_marketplace.dbml`, and `design/ecommerce_user_core_summary.dbml` (baseline commit `bbbd228`).
> **Status:** **Approved changes applied** — Items #1 (Option A), #2, #3, #4 (refined: `refund_status <> 'Failed'`), #5 (Option B — trade-off documented, 36 tables retained), #6 (2 `OrderItem` indexes), #7, #8, #9, #10 (refined: `FreeShipping` `discount_value >= 0`), plus `IX_Product_ActiveBrowse` cleanup and RLS/partition notes have been applied across `design/ecommerce_marketplace.dbml`, `design/ecommerce_user_core_summary.dbml`, `docs/project_specification.md`, and `AGENTS.md`. Deferred for post-course iteration: #5 Option A (`Catalog.ProductVariantStock` split) and optional `Catalog.InventoryTransaction.reference_order_timestamp`.

---

## Executive Summary

The baseline 36-table design is unusually thorough and well-structured for a database course project:

- **Strengths:** Clean acyclic schema DAG (`Identity ← Seller ← Catalog ← Promotion ← Ordering`), disciplined 1:1 vertical splits (`Product`/`ProductDetail`, `Shop`/`ShopWallet`), separated `AdminAccount` boundary, BCNF multi-axis SKU variation matrix, PCI-DSS/CDN hygiene, and zero column/type drift between the main DBML, summary DBML, and spec §5.2.
- **Key Risks Found:**
  1. **4 P0 logic / T-SQL blockers** (multi-shop COD breaking `Ordering.Payment` + `UX_Payment_OneSucceeded`, non-compilable cross-table `CHECK` on `ReturnRequest.return_quantity`, `UserVoucher` not linked to orders for `limit_per_user > 1`, and cross-order `Refund` mismatch risk).
  2. **4 P1 MS SQL Server performance & behavior gotchas** (Temporal Table write amplification on hot `ProductVariant` stock columns, missing `OrderItem` indexes for flash-sale caps & product ratings, `NOEXPAND`/edition caveats on indexed views & Full-Text Search, and unpaid flash-sale/voucher expiry rollback symmetry).
  3. **2 P2 auditability & declarative constraint gaps** (`ShopPayout.requested_by_user_id` and missing `CHECK`/`UNIQUE`/`ISJSON` rules).
  4. **P3 Delivery Risk (Dec 29 deadline):** Zero SQL DDL, stored procedures, seed/benchmark scripts, test cases, or demo app exist in the repo yet — an explicit **Demo Vertical Slice** is recommended below so the team finishes comfortably on time.

---

## P0 — Critical Logic Bugs & T-SQL Blockers

### 1. Multi-Shop COD Breaks `Ordering.Payment` & `UX_Payment_OneSucceeded`

- **Location:** `Ordering.Payment` (`ecommerce_marketplace.dbml` L533–551), `docs/project_specification.md` BR-05 & BR-07.
- **Problem:** A single `FullOrder` with `payment_method_type = 'COD'` splits into multiple per-shop `SubOrder`s delivered by different couriers (e.g., Shop A via GHN, Shop B via SPX). However, `Ordering.Payment` only references `full_order_id` and enforces `UX_Payment_OneSucceeded` (at most one `Succeeded` payment per `full_order_id`).
- **Failure Scenario:** Shop A's COD parcel is delivered and cash is collected by GHN, while Shop B's COD parcel is refused/cancelled before collection:
  - A single `FullOrder`-level `Payment` row cannot store two separate courier `provider_name` / `external_transaction_ref` values.
  - `Payment.payment_status` cannot be simultaneously `'Succeeded'` (Shop A) and `'Cancelled'` (Shop B), and `payment_amount` no longer matches collected cash.
  - If the buyer later requests a post-delivery `Refund` on Shop A, `Refund.payment_id` must reference a `Succeeded` payment even though the `FullOrder` was never fully collected.
- **Proposed Options:**
  - **Option A (Recommended — Full Multi-Shop COD Support):** Add nullable `(suborder_id, order_timestamp)` composite FK to `Ordering.Payment` (`NULL` for unified online checkout on `FullOrder`; `NOT NULL` for per-`SubOrder` COD collection) and replace `UX_Payment_OneSucceeded` with two filtered unique indexes:
    ```sql
    CREATE UNIQUE NONCLUSTERED INDEX UX_Payment_FullOrder_Succeeded
      ON Ordering.Payment (full_order_id)
      WHERE payment_status = 'Succeeded' AND suborder_id IS NULL;

    CREATE UNIQUE NONCLUSTERED INDEX UX_Payment_SubOrder_Succeeded
      ON Ordering.Payment (suborder_id, order_timestamp)
      WHERE payment_status = 'Succeeded' AND suborder_id IS NOT NULL;
    ```
    Add a table `CHECK` constraint:
    ```sql
    CHECK (
      (payment_method_type = 'COD' AND suborder_id IS NOT NULL AND order_timestamp IS NOT NULL)
      OR (payment_method_type <> 'COD' AND suborder_id IS NULL AND order_timestamp IS NULL)
    )
    ```
  - **Option B (Simpler for Course Scope):** Keep `Ordering.Payment` unchanged, but add an explicit business rule in BR-05 stating that COD checkout creates one `FullOrder` per `Shop` (1:1 `FullOrder`–`SubOrder` for COD).
- **Trade-off & Migration Impact:** Option A adds 2 nullable columns + 1 composite FK + 1 filtered index to `Ordering.Payment` (and summary DBML), keeping multi-shop COD 100% accurate. Option B requires zero schema changes, only a spec update and checkout SP guard.

---

### 2. Cross-Table `CHECK` Constraint on `Ordering.ReturnRequest.return_quantity` Will Not Compile

- **Location:** `Ordering.ReturnRequest.return_quantity` (`ecommerce_marketplace.dbml` L557, `project_specification.md` §5.2 #36):
  > `CHECK (return_quantity > 0 and <= OrderItem.quantity)`
- **Problem (T-SQL Limitation + Partial-Return Loophole):**
  1. MS SQL Server `CHECK` constraints **cannot reference columns in another table** (`OrderItem.quantity`). Wrapping a lookup inside a scalar UDF is a well-known SQL Server anti-pattern (forces serial execution plans, does not re-check on parent updates, and complicates partitioned joins).
  2. Even with a single-row check, `IX_ReturnRequest_OrderItem` is non-unique, so a buyer who bought `quantity = 3` could file two separate return requests of `return_quantity = 2` each (`SUM = 4 > 3`).
- **Proposed Fix:**
  - Keep declarative `CHECK (return_quantity > 0)` on `Ordering.ReturnRequest`.
  - Add declarative `CHECK (requested_refund_amount > 0 AND (approved_refund_amount IS NULL OR (approved_refund_amount > 0 AND approved_refund_amount <= requested_refund_amount)))`.
  - Enforce cumulative return quantity in `usp_CreateReturnRequest` by locking the target `OrderItem` row (`UPDLOCK, ROWLOCK`) and verifying:
    ```sql
    SELECT @AlreadyRequested = ISNULL(SUM(return_quantity), 0)
    FROM Ordering.ReturnRequest
    WHERE order_item_id = @OrderItemId
      AND order_timestamp = @OrderTimestamp
      AND resolution_status <> 'Rejected';
    -- Reject if @AlreadyRequested + @ReturnQty > @OrderItemQty
    ```
- **Trade-off & Migration Impact:** Documentation + DBML note correction only (prevents DDL compile failure when writing `01_ddl.sql`).

---

### 3. `Promotion.UserVoucher` Is Not Linked to `FullOrder` / `SubOrder` (`limit_per_user > 1` Gap)

- **Location:** `Promotion.UserVoucher` (L379–392), `Ordering.FullOrder.platform_voucher_id` (L451), `Ordering.SubOrder.shop_voucher_id` (L472).
- **Problem:** `AGENTS.md` §3 #8 explicitly keeps `UserVoucher` non-unique on `(user_id, voucher_id)` to support `Voucher.limit_per_user > 1`. However, `FullOrder` and `SubOrder` reference `Promotion.Voucher(voucher_id)` rather than `Promotion.UserVoucher(user_voucher_id)`.
- **Failure Scenario:** When a user claims the same voucher twice (`user_voucher_id = 101, 102`), applies them to two orders, and cancels one unpaid/pre-ship order:
  - There is no deterministic link identifying which `UserVoucher` row was consumed by which order to restore `usage_status = 'Available'`.
  - Nothing at the FK level prevents an order from referencing a `voucher_id` the user never claimed.
- **Proposed Fix:**
  - Replace (or pair) `FullOrder.platform_voucher_id` → `platform_user_voucher_id` (`FK -> Promotion.UserVoucher.user_voucher_id`) and `SubOrder.shop_voucher_id` → `shop_user_voucher_id` (`FK -> Promotion.UserVoucher.user_voucher_id`).
  - This preserves the acyclic DAG (`Promotion ← Ordering`) cleanly and allows a unique filtered index on active usage if desired, while still joining to `Promotion.Voucher` in one PK seek.
- **Trade-off & Migration Impact:** 2 FK column renames on `FullOrder` and `SubOrder` (plus matching update in `ecommerce_user_core_summary.dbml` and spec §5.2). If instant non-claimed promo codes are needed later, `usp_Checkout` can auto-insert a claimed+used `UserVoucher` row atomically.

---

### 4. Cross-Order Mismatch Risk in `Ordering.Refund`

- **Location:** `Ordering.Refund` (`ecommerce_marketplace.dbml` L579–599).
- **Problem:** `Refund` carries three independent FKs: `payment_id -> Payment`, `(suborder_id, order_timestamp) -> SubOrder`, and `return_request_id -> ReturnRequest`. Nothing structurally prevents a `Refund` row from pairing a `Payment` from `FullOrder #1` with a `SubOrder` from `FullOrder #2`, or a `ReturnRequest` from a different `SubOrder`.
- **Proposed Fix:** Document and enforce cross-FK consistency inside `usp_CreateRefund`:
  1. `Payment.full_order_id = SubOrder.full_order_id` (and if Option A from #1 is adopted for COD, `Payment.suborder_id = SubOrder.suborder_id`).
  2. If `return_request_id IS NOT NULL`, `ReturnRequest -> OrderItem.(suborder_id, order_timestamp) = Refund.(suborder_id, order_timestamp)`.
  3. Lock `SubOrder` (`UPDLOCK, ROWLOCK`) when validating cumulative `SUM(refund_amount) <= SubOrder.buyer_paid_subtotal`.
- **Trade-off & Migration Impact:** Zero table changes; closes a subtle financial integrity loophole in BR-07.

---

## P1 — MS SQL Server Architecture & Performance Suggestions

### 5. Temporal Table Write Amplification on `Catalog.ProductVariant` (`SYSTEM_VERSIONING = ON`)

- **Location:** `Catalog.ProductVariant` (L302–327), `project_specification.md` §6.2 #5 & #7.
- **Problem:** `ProductVariant` is a System-Versioned Temporal Table **and** holds hot inventory columns (`stock_on_hand`, `stock_reserved`).
  1. **History bloat & lock contention:** Every flash-sale reservation (`stock_reserved += 1`) forces SQL Server to insert a full-width historical row into `ProductVariantHistory` — duplicating `Catalog.InventoryTransaction` and doubling write I/O on the hottest contention path (BR-05).
  2. **Noisy price history:** Auditing historical SKU prices (`FOR SYSTEM_TIME ALL`) must filter out thousands of rows where `base_price` / `sale_price` never changed.
  3. **Operational lock-in with Indexed View:** Because `vw_ProductRatingSummary` (`WITH SCHEMABINDING`) references `Catalog.ProductVariant`, SQL Server **blocks** `ALTER TABLE Catalog.ProductVariant SET (SYSTEM_VERSIONING = OFF)` for maintenance until the indexed view is dropped first.
- **Proposed Options:**
  - **Option A (Production-Optimal — 37 Tables):** Vertically split `Catalog.ProductVariantStock(variant_id PK/FK, stock_on_hand, stock_reserved, row_version)` out of temporal `Catalog.ProductVariant`. Price/SKU metadata stays temporal; hot stock updates stay lightweight and contention-free.
  - **Option B (Keep 36 Tables for Course Scope):** Retain `ProductVariant` as-is, but explicitly note this write-amplification trade-off and the `SCHEMABINDING` drop-before-`SYSTEM_VERSIONING = OFF` requirement in `docs/project_specification.md` §6.2 (and mention Option A in Slide 15 *Limitations & Next Steps*).

---

### 6. Missing Indexes on `Ordering.OrderItem` for Flash-Sale Limits & Product Analytics

- **Location:** `Ordering.OrderItem` (`ecommerce_marketplace.dbml` L497–515).
- **Problem:** `OrderItem` currently only indexes `(order_item_id, order_timestamp)` and `(suborder_id, order_timestamp)`:
  1. **Flash-sale per-user cap (`BR-05`):** Checking how many units of `flash_item_id` a buyer already purchased requires scanning `OrderItem` without an index on `flash_item_id`.
  2. **Product/SKU sales & rating lookups:** Querying order lines by `variant_id` (or maintaining `vw_ProductRatingSummary` joins `Review → OrderItem → ProductVariant`) lacks an index on `variant_id`.
  3. **Partition alignment for `SWITCH PARTITION`:** All non-clustered indexes on partitioned tables (`SubOrder`, `OrderItem`, `InventoryTransaction`) must be created on the **same monthly partition scheme** (including `order_timestamp` / `created_timestamp`), otherwise `ALTER TABLE ... SWITCH PARTITION` fails with SQL Server Error 4947.
- **Proposed Fix:** Add two partition-aligned non-clustered indexes to `Ordering.OrderItem`:
  ```sql
  -- 1. Fast flash-sale per-user cap check (sparse, tiny filtered index)
  CREATE NONCLUSTERED INDEX IX_OrderItem_FlashItem
    ON Ordering.OrderItem (flash_item_id, order_timestamp)
    INCLUDE (suborder_id, quantity)
    WHERE flash_item_id IS NOT NULL
    ON ps_MonthlyOrder(order_timestamp);

  -- 2. SKU sales analytics & FK / view maintenance
  CREATE NONCLUSTERED INDEX IX_OrderItem_Variant
    ON Ordering.OrderItem (variant_id, order_timestamp)
    INCLUDE (quantity, line_total)
    ON ps_MonthlyOrder(order_timestamp);
  ```
  *(Note: On `Catalog.InventoryTransaction`, if you ever join `reference_suborder_id` back to partitioned `Ordering.SubOrder`, consider also storing nullable `reference_order_timestamp datetime2` so queries get partition elimination on `SubOrder`.)*

---

### 7. Indexed View `WITH (NOEXPAND)` & SQL Server Edition Caveat

- **Location:** `docs/project_specification.md` §6.2 #7, `AGENTS.md` §4.
- **T-SQL Gotcha:**
  1. Automatic indexed view matching only occurs on **Enterprise** and **Developer** editions. On **Standard / Express**, queries against `vw_ProductRatingSummary` and `vw_ShopRatingSummary` expand the underlying 3-table join unless the query explicitly uses `WITH (NOEXPAND)`.
  2. **Full-Text Search** (`Catalog.ProductDetail.plain_description_text`) is **not** installed in basic SQL Server Express (requires *Express with Advanced Services* or **SQL Server Developer Edition**).
- **Proposed Fix:** Explicitly specify **MS SQL Server 2019 / 2022 Developer Edition** (free for development/academic use) in `docs/project_specification.md` and use `WITH (NOEXPAND)` in reporting queries so execution plans are deterministic on every teammate's laptop.

---

### 8. Explicit Rollback / Expiry Symmetry for Unpaid Online Orders (`BR-05`)

- **Location:** `docs/project_specification.md` BR-05, `Promotion.FlashSaleItem` (L402–416).
- **Problem:** `ProductVariant` cleanly tracks `stock_reserved` separately from `stock_on_hand`, whereas `FlashSaleItem` only tracks `sold_count` and `Voucher` tracks `used_count`. When an online `Unpaid` `FullOrder` expires or fails payment, BR-05 should explicitly specify releasing all three reservations atomically.
- **Proposed Fix:** Document `usp_ExpireOrCancelUnpaidOrder` in BR-05 to atomically:
  1. Decrement `ProductVariant.stock_reserved` and log `InventoryTransaction` (`transaction_type = 'CancelRelease'`).
  2. Decrement `FlashSaleItem.sold_count` for any `OrderItem.flash_item_id IS NOT NULL`.
  3. Decrement `Voucher.used_count` and restore `UserVoucher.usage_status = 'Available'`, `used_timestamp = NULL`.
  4. Transition `FullOrder.payment_status = 'Expired' | 'Cancelled'` and child `SubOrder.order_status = 'Cancelled'`.

---

## P2 — Missing Audit Fields & Declarative Constraints

### 9. Add `requested_by_user_id` to `Seller.ShopPayout`

- **Location:** `Seller.ShopPayout` (`ecommerce_marketplace.dbml` L175–189).
- **Problem:** Under BR-02, both `Owner` and `Finance` members in `ShopMember` can request payouts, yet `ShopPayout` only records `reviewed_by_admin_id` — there is no audit trail of which shop staff member requested the withdrawal.
- **Proposed Fix:** Add `requested_by_user_id bigint [not null]` with composite FK:
  ```sql
  FOREIGN KEY (shop_id, requested_by_user_id)
    REFERENCES Seller.ShopMember (shop_id, user_id)
  ```
  This both creates a full financial audit trail and **declaratively proves** the requester is a member of that exact `Shop`.

---

### 10. Additional Declarative `CHECK` & `UNIQUE` Constraints to Include in DDL

The following guardrails are worth noting in DBML and implementing in `01_ddl.sql` (several also provide great boundary-value test cases for Slide 13):

| Table | Recommended Constraint | Why It Matters |
| :--- | :--- | :--- |
| `Ordering.ShippingMethod` | `UNIQUE (carrier_name, service_tier)` + `CHECK (base_fee >= 0 AND fee_per_kg >= 0 AND max_weight_grams > 0)` | Prevents duplicate carrier/tier rate cards and negative fees. |
| `Ordering.SubOrder` | `UNIQUE (full_order_id, shop_id, order_timestamp)` + `CHECK (commission_rate_snapshot BETWEEN 0 AND 1 AND total_weight_grams > 0)` + `CHECK (ISJSON(pickup_address_snapshot_json) = 1 AND ISJSON(shipping_address_snapshot_json) = 1)` | Guarantees 1 `SubOrder` per shop per checkout (partition-aligned), valid commission rates, and valid JSON snapshots. |
| `Catalog.ProductVariant` | `CHECK (base_price >= 0 AND sale_price >= 0 AND sale_price <= base_price AND weight_grams > 0)` | Prevents negative prices, sale price exceeding base price, and zero-weight shipping bugs. |
| `Promotion.Voucher` | `CHECK (usage_quota > 0 AND used_count >= 0 AND limit_per_user > 0 AND min_spend >= 0 AND discount_value > 0)` + `CHECK (discount_mode <> 'Percentage' OR discount_value <= 100)` | Prevents `> 100%` discounts or zero/negative quotas. *(Note: confirm whether `voucher_code` should remain globally unique or unique per shop.)* |
| `Promotion.FlashSaleItem` | `CHECK (flash_price > 0 AND allocated_stock > 0 AND sold_count >= 0 AND limit_per_user > 0)` | Prevents free/negative flash prices or negative counters. |
| `Ordering.Payment` / `Refund` / `ShopPayout` | `CHECK (payment_amount > 0)` / `CHECK (refund_amount > 0)` / `CHECK (payout_amount > 0)` | Blocks zero or negative financial movements. |
| `Ordering.Review` / `ReturnRequest` | `CHECK (media_keys_json IS NULL OR ISJSON(media_keys_json) = 1)` / `CHECK (evidence_media_keys_json IS NULL OR ISJSON(evidence_media_keys_json) = 1)` | Enforces `AGENTS.md` §3 #9 JSON validation rule consistently on every `*_json` column. |
| `Identity.UserPersonalInfo` | `CHECK ((kyc_status = 'Pending' AND verified_by_admin_id IS NULL AND verified_timestamp IS NULL) OR (kyc_status IN ('Verified', 'Rejected') AND verified_by_admin_id IS NOT NULL AND verified_timestamp IS NOT NULL))` | Prevents verified KYC rows without an admin reviewer or timestamp. |
| `Identity.UserPaymentMethod` | `CHECK (expiry_month IS NULL OR expiry_month BETWEEN 1 AND 12)` | Prevents invalid card expiry months. |

---

## P3 — Course Presentation & 8-Day Delivery Plan (Dec 21 → Dec 29, 2026)

With **8 days remaining** before the **December 29 (7:00 AM)** 15-minute presentation + live demo, the repo currently contains only design docs and DBML files. Trying to build UI screens for all 36 tables is high-risk.

### Recommended Strategy: Full DDL + Focused Demo Vertical Slice

1. **Deploy the Full Schema in SQL Server** (shows full architectural rigor), **but scope the Stored Procedures, UI, and Live Demo** tightly to the **Buyer Checkout & Catalog Golden Path**:
   - **Flow 1 (Catalog Browse & Filter — Slide 10 Index Benchmark + Slide 11 SQL Report):** Browse by `Category` (`HIERARCHYID`), sort by `min_display_price` / `total_sold_count` (`IX_Product_ActiveBrowse`, `IX_Product_TopSales`), show ratings from `vw_ProductRatingSummary`.
   - **Flow 2 (Multi-Shop Checkout — Slide 10 ACID Transaction + Slide 12/14 Live Demo):** Add items from 2 shops to `CartItem` → run `usp_Checkout` (`SET XACT_ABORT ON`, ordered `UPDLOCK, ROWLOCK`) → splits into 1 `FullOrder` + 2 `SubOrder`s + `OrderItem`s + `Payment` + `InventoryTransaction` + stock reservation.
   - **Flow 3 (Seller Fulfillment / Admin Query Verification):** View `SubOrder` status & `OrderStatusLog`, verify directly in SSMS during live demo.

2. **Map Directly to the 15-Slide Presentation Template:**
   - **Slides 8–9 (ERD & Schema):** Show the readable **20-table `ecommerce_user_core_summary` ERD** on the slide (36 tables are unreadable on a projector) and call out the full 36-table physical schema (`Seller.*` & `AdminAccount`) as the full system architecture.
   - **Slide 10 (4 Course Concepts):**
     - *Normalization:* 3NF/BCNF SKU matrix + transitive FK removal on `Review`/`ReturnRequest` + 1:1 vertical splits.
     - *Integrity Constraints:* `CHECK (stock_on_hand >= stock_reserved)`, `UX_Payment_OneSucceeded`, `Voucher` XOR check, `UNIQUE(product_id, combination_key)`.
     - *Transactions:* `usp_Checkout` (multi-table atomic split + rollback when item #2 fails stock check).
     - *Indexing (Measured):* Seed **50,000+ `Product` / `ProductVariant` rows** and capture `SET STATISTICS TIME, IO ON` before vs. after `IX_Product_ActiveBrowse` / `IX_Product_TopSales` so the *"by how much?"* column has real numbers.
   - **Slide 13 (4 Mandatory Test Cases):**
     1. *Valid request:* Multi-shop `usp_Checkout` succeeds and returns `full_order_id` + 2 `suborder_id`s.
     2. *Duplicate key:* Insert duplicate `User.email_address` or second `Review` on the same `OrderItem` → rejected (`Error 2627/2601`).
     3. *Boundary value:* Insert `CartItem.quantity = 0` or `Review.rating = 6` → rejected by `CHECK` (`Error 547`).
     4. *Failed transaction:* Checkout 2 items where item #1 is in stock and item #2 exceeds `stock_on_hand` → `CHECK` fails → full `ROLLBACK`, proving item #1's `stock_reserved` and `FullOrder` remain unchanged.

3. **Suggested Repository Folder Structure for Implementation:**
   ```text
   sql/
     01_schemas_and_tables.sql     -- 5 schemas, 36 tables, PK/FK/CHECK, partition scheme, temporal table
     02_indexes_views_rls.sql      -- 47+ indexes, vw_ProductRatingSummary, vw_ShopRatingSummary, RLS policy
     03_stored_procedures.sql      -- usp_Checkout, usp_CompleteSubOrder, usp_ClaimVoucher, usp_CreateReturnRequest
     04_seed_and_benchmark.sql     -- Demo seed data + 50k-row generator + index before/after benchmark
     05_test_cases.sql             -- Reproducible scripts for all 4 Slide 13 test cases + reset script
   app/                            -- Minimal web/desktop UI wired to SQL Server for Slides 12 & 14
   ```
