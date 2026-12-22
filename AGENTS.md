# AGENTS.md — Multi-Vendor E-Commerce Marketplace Database

Guidance for AI agents working in this repository. Read this before modifying any schema, documentation, or SQL scripts.

## 1. Project Overview

- **Domain:** Shopee/Lazada-inspired multi-vendor e-commerce marketplace (Buyers, Independent Shops + staff, Separated Platform Admins).
- **Target DBMS:** Microsoft SQL Server 2019 / 2022 Developer Edition (T-SQL).
- **Canonical Scale:** **36 tables, 54 FKs, 52 indexes** across **5 schemas** (`Identity`, `Seller`, `Catalog`, `Promotion`, `Ordering`).
- **Schema Dependency DAG:** `Identity ← Seller ← Catalog ← Promotion ← Ordering` (strictly acyclic — `Catalog.InventoryTransaction.reference_suborder_id` intentionally has **no FK** to avoid a `Catalog ↔ Ordering` cycle).

## 2. Repository Layout & Source of Truth

| Path | Role | Agent Rule |
| :--- | :--- | :--- |
| `design/ecommerce_marketplace.dbml` | **Canonical physical schema** (36 tables, 54 FKs, 52 indexes) | Primary source of truth. All schema changes start here. |
| `docs/project_specification.md` | Full specification (FR, NFR, BR, §5.2 entity catalog, §6 patterns) | **Must stay 1-for-1 in sync** with `design/ecommerce_marketplace.dbml` (table counts, FR/BR rules, column names/order). |
| `design/ecommerce_user_core_summary.dbml` | Buyer-journey summary ERD (20 tables, 28 FKs, 4 schemas) | Keep shared column names & data types synced with the main DBML. Keep out `Seller.*`, `Identity.AdminAccount`, `Identity.UserPersonalInfo`, and Shop/Admin FK columns unless the user asks to expand the summary scope. |
| `design/*.dbdiagram` | `dbdiagram.io` visual layout JSON files | **Do not hand-edit.** Regenerate/re-arrange inside `dbdiagram.io`. |
| `design/Ecom Database ERD draft.png` | Original conceptual ERD reference | Read-only historical reference. |
| `docs/implementation_plan.md` | **Active app implementation roadmap (Phases 1–5)** | Read before implementing Phases 2–5. Track owner/status and follow shared contracts there. |
| `sql/00_reset_database.sql` – `05_test_cases.sql` | Baseline DDL, indexes/views/RLS, SP 1–10, 50k seed, Slide 13 tests | **Keep untouched.** Reuse as-is. |
| `sql/06_app_procedures.sql` | Additive Phase 1 SPs (SP 11–19), grants, Admin principals, queue seed | Done. Extends `EcommerceMarketplace` without modifying `sql/00`–`05`. |
| `demo/` (`demo/app/`, `demo/mock-ui/`) | Existing FastAPI lab (`:8000`) & standalone FE mock | **Keep intact.** Do not modify or break; main backend runs on `:8001`. |

## 3. Current Design Decisions (Baseline — Open to Suggestions)

These decisions represent the current agreed baseline. **Do not silently undo them**, but **feel free to challenge them and propose architectural or detailed schema improvements** (with clear trade-offs, T-SQL implications, and migration impact) for the user to review and approve before changing:

1. **Minimal Disjoint Admin Boundary:** Single `Identity.AdminAccount` table referenced by exactly **4 high-stakes FKs** (`UserPersonalInfo.verified_by_admin_id`, `ShopPayout.reviewed_by_admin_id`, `Voucher.created_by_admin_id`, `ReturnRequest.arbitrated_by_admin_id`). Admin-only config tables (`Catalog.Category`, `Catalog.CategoryAttribute`, `Promotion.FlashSaleCampaign`, `Ordering.ShippingMethod`) are protected by **object-level SQL Database Role grants**.
2. **Three 1:1 Vertical Splits:**
   - `Identity.User` / `Identity.UserPersonalInfo` — optional (0..1) seller KYC data.
   - `Catalog.Product` / `Catalog.ProductDetail` — keeps heavy out-of-row LOB JSON off hot 8 KB Buffer Pool pages.
   - `Seller.Shop` / `Seller.ShopWallet` — isolates `available_balance`, payout bank fields, and `row_version` locking/RLS (`Owner`/`Finance`) from public storefront reads.
3. **Separated Addresses & Selective Soft Delete:**
   - `Identity.UserAddress` (buyer delivery) and `Seller.ShopAddress` (shop pickup/return warehouses) are separate tables for clean RLS ownership.
   - Because `Ordering.SubOrder` freezes address snapshots (`*_address_snapshot_json`), **neither address table has `is_deleted`** — both are safe to hard `DELETE`.
   - **Only `Identity.UserPaymentMethod` keeps `is_deleted`** (because `Ordering.Payment.user_payment_method_id` references it).
4. **Flexible Payments & COD Lifecycle:**
   - `Identity.UserPaymentMethod` stores **saved accounts only** (`CreditCard | DebitCard | EWallet | BankAccount`); `provider_name` and `account_display` are `NOT NULL`; card-only fields (`holder_name`, `expiry_month`, `expiry_year`) and `gateway_token` are nullable.
   - **`COD` and `BankTransferQR` are checkout choices**, NOT `UserPaymentMethod` rows — they live on `Ordering.FullOrder.payment_method_type` and `Ordering.Payment.payment_method_type` with `Payment.user_payment_method_id = NULL`.
   - **Per-`SubOrder` COD payments:** Online checkouts create one `FullOrder`-level `Payment` (`suborder_id IS NULL`); `COD` checkouts create one `Payment` per `SubOrder` (`suborder_id` and `order_timestamp` `NOT NULL`, validated via `CHECK` and `SubOrder.full_order_id = Payment.full_order_id` in `usp_Checkout`). `Ordering.SubOrder.order_status` uses **`Confirmed`** (not `Paid`) so COD orders (`FullOrder.payment_status = 'CODPending'` until all non-cancelled COD suborders succeed) can pack and ship before courier cash collection.
   - Post-delivery COD refunds record `Refund.refund_method_type` (`OriginalMethod | BankTransfer | EWallet`) and `refund_destination_note`.
5. **Simplified Filtering & Commission:**
   - `Catalog.ProductAttributeValue` uses a **single `attribute_value nvarchar(255) [not null]`** column (no sparse `value_text`/`value_number`/`value_bool` triad).
   - **Flat platform commission:** no `Category.commission_rate`; `Ordering.SubOrder.commission_rate_snapshot` freezes the rate (default `0.0500`) at checkout.
   - Listing sort/filter performance uses cached **`Product.min_display_price`**, **`Product.thumbnail_img_key`**, **`Product.total_sold_count`** (`CHECK >= 0`, `IX_Product_TopSales`), and **`UX_ShopAddress_DefaultPickup INCLUDE (region_province)`**.
6. **Domain Placement:** `Ordering.ShippingMethod` lives in **Domain 5 (`Ordering.*`)**, not `Promotion.*` (which has 4 tables).
7. **Paired Indexes (`IX_*` + `UX_*`):** Keep both on `UserAddress`, `UserPaymentMethod`, `ShopAddress`, `ProductMedia`, and `Payment` (`IX_Payment_FullOrder` + split `UX_Payment_FullOrder_Succeeded` and `UX_Payment_SubOrder_Succeeded`). Each `UX_*` filtered unique index enforces conditional uniqueness (e.g., max 1 default per user/shop, max 1 primary cover, max 1 succeeded payment per online `FullOrder` or COD `SubOrder`); each `IX_*` unfiltered index serves general lookups.
8. **3NF/BCNF & Intentional Exceptions:**
   - `Ordering.Review` and `Ordering.ReturnRequest` link only via `OrderItem` (no redundant `product_id`/`shop_id`/`buyer_id` FKs).
   - `Ordering.OrderStatusLog.actor_id` is **intentionally polymorphic** (no FK, scoped by `actor_type`).
   - `Promotion.UserVoucher` is **non-unique on `(user_id, voucher_id)`** to allow `Voucher.limit_per_user > 1`; the cap is enforced in `usp_ClaimVoucher`. `Ordering.FullOrder.platform_user_voucher_id` and `Ordering.SubOrder.shop_user_voucher_id` link directly to `Promotion.UserVoucher(user_voucher_id)` for deterministic rollback on cancellation.
   - `Promotion.Voucher` uses a strict **XOR check**: `(issue_shop_id IS NULL AND created_by_admin_id IS NOT NULL) OR (issue_shop_id IS NOT NULL AND created_by_admin_id IS NULL)`.
9. **JSON Usage Rule:** Use `nvarchar(max)` + `CHECK (ISJSON(...) = 1)` only for payloads read/written as one atomic unit (rich descriptions, frozen snapshots, enum option lists, small media key arrays). Anything needing FKs, filtering, sorting, or uniqueness stays relational.

## 4. MS SQL Server (T-SQL) Implementation Rules & Gotchas

When authoring DDL, views, stored procedures, or seed scripts:

- **Bracket reserved keywords:** Always write `[Identity]` and `[Identity].[User]`.
- **Partition-aligned composite keys:** `Ordering.SubOrder`, `Ordering.OrderItem`, and `Catalog.InventoryTransaction` are monthly range-partitioned and include their timestamp column in the PK. All FKs into `SubOrder` or `OrderItem` must carry `order_timestamp`. Pass the parent's `order_timestamp` explicitly when inserting child rows.
- **Explicit `CAST` on computed column:** `Ordering.OrderItem.line_total` must be `AS CAST(unit_price_at_purchase * quantity AS DECIMAL(18,2)) PERSISTED` (otherwise `DECIMAL(18,2) * INT` widens to `DECIMAL(29,2)`).
- **SQL Server Edition & `WITH (NOEXPAND)`:** Target **MS SQL Server 2019 / 2022 Developer Edition** (basic Express lacks Full-Text Search, and Standard/Express ignore indexed views without hints). Query `vw_ProductRatingSummary` and `vw_ShopRatingSummary` with `WITH (NOEXPAND)` for deterministic execution plans across editions.
- **Temporal table + `ROWVERSION`:** `Catalog.ProductVariant` uses `SYSTEM_VERSIONING = ON` alongside `row_version ROWVERSION`. On SQL Server 2025, if pre-creating `Catalog.ProductVariantHistory` manually, type `variant_id` as `BIGINT NOT NULL` (no `IDENTITY`) and `row_version` as `ROWVERSION NOT NULL` (`BINARY(8)` fails with Msg 13525). Note that `SCHEMABINDING` on `vw_ProductRatingSummary` blocks `SYSTEM_VERSIONING = OFF` until the indexed view is dropped first (and hot stock columns on `ProductVariant` create history write amplification — candidate future split: `ProductVariantStock`).
- **Indexed Views (`WITH SCHEMABINDING`):** `vw_ProductRatingSummary` and `vw_ShopRatingSummary` must use `COUNT_BIG(*)` and `SUM(CAST(rating AS BIGINT))` `WHERE is_hidden_by_admin = 0` (no `AVG()`, no `OUTER JOIN`). Compute averages at read time. Confirmed on SQL Server 2025: `vw_ProductRatingSummary` compiles cleanly over system-versioned `Catalog.ProductVariant`. However, SQL Server forbids RLS predicates on any table referenced by an indexed view (**Msg 33265**), so `Ordering.SubOrder` is excluded from `Seller.sp_SellerCenterRLS` and scoped for `role_seller_app` via `Seller.vw_MyShopSubOrders` + stored procedures (with direct `Ordering.SubOrder` table access withheld).
- **Cross-table `CHECK` & refund ceiling:** SQL Server forbids cross-table `CHECK` constraints — keep `CHECK (return_quantity > 0)` on `Ordering.ReturnRequest` and enforce cumulative `SUM(return_quantity) <= OrderItem.quantity` (`resolution_status <> 'Rejected'`) in `usp_CreateReturnRequest` with `UPDLOCK, ROWLOCK` on `OrderItem`. Enforce `Ordering.Refund` cross-FK alignment and cumulative `SUM(refund_amount) <= SubOrder.buyer_paid_subtotal` over `refund_status <> 'Failed'` in `usp_CreateRefund` with `UPDLOCK, ROWLOCK` on `SubOrder`.
- **No cascading deletes on diamond paths:** Keep FKs `NO ACTION` to avoid SQL Server Error 1785 (`multiple cascade paths`).
- **Concurrency & Security:**
  - Checkout, expiry (`usp_ExpireOrCancelUnpaidOrder`), & payout SPs use `SET XACT_ABORT ON`, acquire `UPDLOCK, ROWLOCK` in **ascending ID order** (deadlock prevention), and validate `ROWVERSION` where applicable.
  - Multi-staff Seller Center isolation uses **Row-Level Security (RLS)** checking `SESSION_CONTEXT(N'shop_id')` and `SESSION_CONTEXT(N'user_id')` against `Seller.ShopMember` (with stricter `Owner`/`Finance` scope on `Seller.ShopWallet`).
  - **PCI-DSS & media hygiene:** Never store raw card PAN/CVV or raw `VARBINARY` media blobs — only vault tokens, masked strings, and relative CDN keys (`*_img_key`).
- **Partition `SWITCH` & index alignment note:** All non-clustered indexes on `Ordering.SubOrder` and `Ordering.OrderItem` must be created `ON ps_MonthlyOrder(order_timestamp)`. `Catalog.InventoryTransaction` can `SWITCH PARTITION` directly; `Ordering.SubOrder` and `Ordering.OrderItem` require disabling incoming FKs, `SCHEMABINDING` indexed views, and any `SCHEMABINDING` RLS security policy first.

## 5. Editing & Validation Checklist

After modifying any `.dbml` file or `docs/project_specification.md`:

1. Keep DBML syntax `dbdiagram.io`-safe: **no spaces inside `decimal(p,s)`**, backticked SQL expression defaults (`` `SYSDATETIME()` ``), and exact data-type match on every `Ref:` pair.
2. Verify table counts, FK counts, index column names, and 100% `TableGroup` coverage (every table appears in exactly one `TableGroup`).
3. Verify `docs/project_specification.md` §5.2 matches `design/ecommerce_marketplace.dbml` **column-for-column, in order**.
4. Verify `design/ecommerce_user_core_summary.dbml` has **zero column/type drift** vs. the main DBML and contains **no `Seller.*` or `Admin` tables/columns**.
5. Run a quick Python regex check over the files (or parse in `dbdiagram.io`) before finishing — expected current baselines:
   - Main DBML: **36 tables, 54 refs, 52 indexes, 36 unique TableGroup entries, 0 errors**
   - Summary DBML: **20 tables, 28 refs, 28 indexes, 20 unique TableGroup entries, 0 errors**
   - Spec §5.2 parity: **36 tables checked, 0 mismatches**

## 6. Implementation Handoff for Teammate Agents

To continue building the full 3-portal application (**FastAPI + pyodbc** backend on `:8001`, **React + TypeScript + Vite** frontend on `:5173`):

1. **Read [`docs/implementation_plan.md`](docs/implementation_plan.md) first** — it lists which phases are **Done** (Phase 1), what remains (**Phases 2–5**), file **Owned Paths** per phase, and exact **Done criteria**.
2. **Respect boundaries:** Only edit files inside your assigned phase's **Owned Paths**. Leave `demo/`, `sql/00`–`05`, `design/`, and `docs/project_specification.md` untouched.
3. **Follow the shared contracts** in `docs/implementation_plan.md`:
   - Persona headers: `X-Persona-Type` (`buyer` | `seller` | `admin`), `X-Persona-Id`, and `X-Shop-Id` (for `seller`).
   - API envelope: `{ "data": ..., "trace": { "action", "sql", "durationMs" } }`.
   - Security: Wrap Seller queries in `EXECUTE AS USER = 'seller_center_user'` + `sp_set_session_context` and Admin queries in the loginless role principals from `sql/06_app_procedures.sql`, always calling `REVERT` in `finally`.
4. **Update status:** After verifying your phase, mark your row **Done** in `docs/implementation_plan.md`.
