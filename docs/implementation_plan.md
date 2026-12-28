# Implementation Plan — Remaining Phases (2–5)

Concise handoff plan for the full 3-portal **EcommerceMarketplace** app (**FastAPI + pyodbc** backend, **React + TypeScript + Vite** frontend, zero ORM, Persona Switcher). Each teammate owns **1–2 phases**.

---

## Preservation Rules (Do Not Break)

- **Keep untouched:** `demo/` (`demo/app/`, `demo/mock-ui/`), `sql/00`–`05`, `design/`, `docs/project_specification.md`, and `docs/design_review_suggestions.md`.
- **Reuse the database:** Build on `EcommerceMarketplace` (`sql/00`–`06`), SP 1–10 in `sql/03_stored_procedures.sql`, and SP 11–19 in `sql/06_app_procedures.sql`.
- **Ports:** Main backend runs on **`:8001`** (so `demo/app` keeps **`:8000`**), Vite frontend runs on **`:5173`**.

---

## Phase Tracker

| Phase | Owner | Status | Owned Paths | Summary |
| :--- | :--- | :--- | :--- | :--- |
| **1. Additive SQL Layer** | Khoa | **Done** | `sql/06_app_procedures.sql` | 9 additive SPs (`50080`–`50145`), `role_seller_app` grants, 5 loginless Admin principals, idempotent pending-queue seeds. Verified idempotent + 8/8 smoke tests + impersonation checks. |
| **2. Backend Core & Buyer API** | Kien | **Done** | `backend/requirements.txt`, `backend/app/{main,config,db,deps}.py`, `backend/app/schemas/`, `backend/app/routers/{personas,catalog,buyer}.py` | FastAPI + `pyodbc` setup (`:8001`), `{ data, trace }` envelope, SQL error mapper (`229`, `547`, `2601`, `2627`, `50001`–`50145`), persona list, Catalog search/PDP/facets/temporal history, Buyer FR-01–FR-05 APIs. |
| **3. Backend Seller (RLS), Admin API & Tests** | Kien | **Done** | `backend/app/routers/{seller,admin}.py`, `backend/tests/` | RLS-scoped Seller APIs (FR-06–FR-09), role-principal Admin APIs & SQL analytics (FR-10–FR-11), 11/11 `pytest` integration tests passing against live SQL Server with zero leaked `EXECUTE AS` contexts. |
| **4. React + TS Frontend (3 Portals)** | AxproThePope99 | **Done** | `frontend/` (Vite + React + TS) | Global Persona Switcher bar, optional Schema Badge & Live SQL Trace drawer, Buyer Storefront, Seller Center, and Admin Console wired to `:8001`. |
| **5. E2E Verification & Root README** | Team | **Done** | `README.md` | Fresh-DB run (`sql/00`→`04`→`06`→`05`) verified: Slide 13 `7/7 PASS`, schema 36 tables / 54 FKs / 19 SPs; `pytest` **11/11 passed**; `/api/health` reports 36 tables / 19 SPs / 54 FKs; frontend `npm run build` passed + 3-portal E2E smoke (Buyer/Seller/Admin + persona switching) passed; legacy `demo/app` `:8000` + `/mock` verified intact; root `README.md` written. |

*(Suggested split: Teammate A = Phase 2, Teammate B = Phase 3, Teammate C = Phase 4, Teammate D or A/B = Phase 5.)*

---

## Phase Scope & Done Criteria

### Phase 2 — Backend Core & Buyer API
- **Build:**
  - `config.py` (`DB_CONN_STR`, defaults to `localhost` / `EcommerceMarketplace` / ODBC Driver 18 / Windows Auth — reuse pattern from `demo/app/main.py`).
  - `db.py` (`get_conn()`, `SET ANSI_NULLS ON; SET QUOTED_IDENTIFIER ON;`, `run_trace()`, `parse_sql_err()`, reusable `as_seller_context(shop_id, user_id)` and `as_admin_role(admin_role)` helpers for Phase 3).
  - `main.py` (FastAPI app, CORS for `http://localhost:5173`, SQL error → HTTP status mapping for `50001`–`50145`, `2627`, `2601`, `547`).
  - `deps.py` (reads persona headers below; validates active user/admin).
  - `routers/personas.py` (`GET /api/personas`: seeded buyers, `ShopMember` staff, `AdminAccount` roles).
  - `routers/catalog.py` (`HIERARCHYID` categories, category attributes, `Catalog.usp_SearchProducts`, PDP with multi-axis SKUs, `FOR SYSTEM_TIME ALL` price history, active flash sales, reviews).
  - `routers/buyer.py` (FR-01–FR-05: profile, `UserAddress`, `UserPaymentMethod` soft-delete, `Promotion.usp_ClaimVoucher`, `CartItem`, `Ordering.usp_Checkout`, `usp_ConfirmPayment`, `usp_ExpireOrCancelUnpaidOrder`, orders, `usp_CompleteSubOrder`, `usp_SubmitReview`, `usp_CreateReturnRequest`).
- **Done when:** `uvicorn app.main:app --app-dir backend --port 8001` starts cleanly and `/docs` exercises Catalog + Buyer checkout/order/review/return end-to-end.

### Phase 3 — Backend Seller (RLS), Admin API & Integration Tests
- **Build:**
  - `routers/seller.py` (FR-06–FR-09): **Every DB call** runs inside `EXECUTE AS USER = 'seller_center_user'` + `sp_set_session_context(N'shop_id' / N'user_id')` + `REVERT` in `finally`. Cover KYC onboarding (`usp_SubmitSellerKycAndShop`), `ShopAddress`, `ShopWallet` bank config & `ShopMember`, `Catalog.usp_SaveProductWithVariants`, `Catalog.usp_AdjustVariantStock`, shop vouchers, flash-sale nominations, `Seller.vw_MyShopSubOrders` + `usp_AdvanceSubOrderStatus`, `usp_ReplyReview`, `usp_RespondReturnRequest`, `usp_RequestShopPayout`.
  - `routers/admin.py` (FR-10–FR-11): **Every DB call** runs under the mapped loginless principal (`catalog_admin_user`, `operations_admin_user`, `finance_admin_user`, `support_admin_user`, `super_admin_user`) + `REVERT` in `finally`. Cover `Category`/`CategoryAttribute` & product moderation, `usp_ReviewSellerKyc`, `FlashSaleCampaign`/`FlashSaleItem`, `ShippingMethod`, platform `Voucher`, `usp_ReviewShopPayout`, `usp_ArbitrateReturnRequest`, `Review` hide/restore, and SQL analytics (`vw_*RatingSummary WITH (NOEXPAND)`, temporal history, `$PARTITION.pf_MonthlyOrder`).
  - `backend/tests/`: `pytest` tests verifying happy paths, RLS isolation (`Packer` blocked from `ShopWallet` / cross-shop blocked), Admin role enforcement, and rollback-safe error codes.
- **Done when:** `pytest` passes against `EcommerceMarketplace` with zero leaked `EXECUTE AS` contexts.

### Phase 4 — React + TypeScript Frontend (3 Portals)
- **Build (`frontend/`):**
  - Vite + React + TypeScript SPA calling `http://127.0.0.1:8001` (env: `VITE_API_BASE_URL`).
  - Shared chrome: **Global Persona Switcher** (Buyer / Seller Staff / Admin Role — no password auth), **Schema Badge** toggle (shows underlying SQL table/SP names), and **Live SQL Trace** drawer showing `trace` from every API response.
  - **Buyer Storefront:** Category tree & facet/province/price filters, flash sales, PDP (multi-axis SKU picker + temporal history badge + reviews), vouchers, cart & multi-shop checkout (online + COD), orders/reviews/returns, account (addresses/payment methods/seller KYC apply).
  - **Seller Center:** RLS-scoped dashboard (visible wallet lock for `Packer`), Orders & Fulfillment, Product/Variant Matrix Editor + Stock adjust, Vouchers & Flash Nominations, Reviews & Returns, ShopWallet & Payouts.
  - **Admin Console:** Role-gated tabs for KYC/Shops, Catalog/Attributes & Product Mod, Flash Campaigns & Platform Vouchers, Shipping Rate Cards, Payout Approvals, Return Arbitration & Review Mod, and SQL Analytics.
- **Done when:** `npm run build` succeeds with zero TypeScript errors and all 3 portals work live against `:8001`.

### Phase 5 — E2E Verification & Root `README.md`
- **Verify:**
  1. Fresh DB: `sql/00_reset_database.sql` → `01` → `02` → `03` → `04` → `06` → `05_test_cases.sql` (confirm all Slide 13 tests pass).
  2. Backend: `pytest` passes.
  3. Frontend: `npm run build` passes; smoke-test all 3 portals + persona switching (Buyer → Seller → Admin).
  4. Demo intact: Confirm `demo/app` (`:8000`) and `demo/mock-ui/index.html` still work unmodified.
- **Document:** Create root `README.md` with architecture overview, DB setup sequence, how to run main app (`:8001` + `:5173`) and legacy demo (`:8000`), and seeded personas.

---

## Shared Contracts (Keep Phases Decoupled)

| Contract | Specification |
| :--- | :--- |
| **Persona Headers** | `X-Persona-Type`: `buyer` \| `seller` \| `admin`<br>`X-Persona-Id`: `user_id` (buyer/seller) or `admin_id` (admin)<br>`X-Shop-Id`: required when `X-Persona-Type: seller` |
| **Response Envelope** | `{ "data": <payload>, "trace": { "action": "<label>", "sql": "<summary>", "durationMs": <float> } }` |
| **Error Payload** | HTTP `400`/`403`/`404`/`409` with `{ "errorCode": <int\|null>, "message": "<clean SQL msg>" }` |
| **SP Error Ranges** | `sql/03_stored_procedures.sql`: `50001`–`50072` • `sql/06_app_procedures.sql`: `50080`–`50145` |
| **Admin Principals** | `catalog_admin_user`, `operations_admin_user`, `finance_admin_user`, `support_admin_user`, `super_admin_user` |
| **Seller RLS Principal** | `seller_center_user` (`role_seller_app`) + `sp_set_session_context(N'shop_id' / N'user_id')` |

### Stored Procedure Quick Reference
- **Core (`sql/03_stored_procedures.sql`):** `Ordering.usp_Checkout`, `Ordering.usp_ConfirmPayment`, `Ordering.usp_ExpireOrCancelUnpaidOrder`, `Seller.usp_AdvanceSubOrderStatus`, `Ordering.usp_CompleteSubOrder`, `Seller.usp_RequestShopPayout`, `Promotion.usp_ClaimVoucher`, `Ordering.usp_CreateReturnRequest`, `Ordering.usp_CreateRefund`, `Catalog.usp_SearchProducts`
- **App (`sql/06_app_procedures.sql`):** `[Identity].usp_SubmitSellerKycAndShop`, `[Identity].usp_ReviewSellerKyc`, `Catalog.usp_SaveProductWithVariants`, `Catalog.usp_AdjustVariantStock`, `Ordering.usp_SubmitReview`, `Seller.usp_ReplyReview`, `Seller.usp_RespondReturnRequest`, `Ordering.usp_ArbitrateReturnRequest`, `Seller.usp_ReviewShopPayout`

---

## Teammate & Agent Quickstart

1. Read `AGENTS.md` and this file (`docs/implementation_plan.md`) first.
2. Check the **Phase Tracker** above, claim your phase(s) in a feature branch, and only edit your **Owned Paths** to avoid merge conflicts.
3. Reuse the DB helpers and `{ data, trace }` / persona-header contracts above; keep `sql/00`–`05` and `demo/` untouched.
4. When done, run your phase's verification commands, update your row in the **Phase Tracker** to **Done**, and open a PR.
