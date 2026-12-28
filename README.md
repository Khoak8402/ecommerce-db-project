# Multi-Vendor E-Commerce Marketplace — SQL Server Database & 3-Portal Demo

A Shopee/Lazada-style multi-vendor marketplace designed as a **relational SQL Server database** (36 tables, 54 foreign keys, 52 indexes across 5 schemas) and demonstrated through a **FastAPI + pyodbc** backend and a **React + TypeScript + Vite** frontend with Buyer, Seller, and Admin portals.

The database enforces correctness at the schema level — foreign keys, `CHECK` constraints, filtered unique indexes, transactional stored procedures, row-level security, and role-based grants — while the app stays deliberately thin and exposes a live SQL trace for every request.

---

## Table of Contents

- [Architecture Overview](#architecture-overview)
- [Repository Layout](#repository-layout)
- [Prerequisites](#prerequisites)
- [Database Setup](#database-setup)
- [Running the Main App](#running-the-main-app)
- [Seeded Personas](#seeded-personas)
- [Legacy Demo on `:8000`](#legacy-demo-on-8000)
- [Verification & Tests](#verification--tests)
- [API Contract](#api-contract)
- [Scope & Limitations](#scope--limitations)
- [Further Reading](#further-reading)

---

## Architecture Overview

```text
                              +-------------------------------------------+
                              |   SQL Server (EcommerceMarketplace)       |
                              |   5 schemas / 36 tables / 54 FKs / 19 SPs |
                              |   Identity -> Seller -> Catalog ->        |
                              |   Promotion -> Ordering (acyclic DAG)     |
                              +---------------------+---------------------+
                                                    ^
                                                    | pyodbc (ODBC Driver 18)
                                                    |
   +--------------------+     { data, trace }      +---------------------+
   | React + TS + Vite  |  HTTP :8001              | FastAPI backend     |
   | "ShopHub"  :5173   | <----------------------> | Buyer / Seller /    |
   | Buyer/Seller/Admin |  persona headers         | Admin APIs          |
   +--------------------+                          +---------------------+

   +--------------------------------------------------------------+
   | Legacy demo (kept intact): demo/app FastAPI :8000             |
   |   /  DB Demo UI   /mock  FE-only mock   /docs  Swagger        |
   +--------------------------------------------------------------+
```

### Database design highlights

| Area | Summary |
| :--- | :--- |
| **5 schemas** | `Identity`, `Seller`, `Catalog`, `Promotion`, `Ordering` (strictly acyclic dependency DAG) |
| **36 tables** | 6 Identity + 5 Seller + 11 Catalog + 4 Promotion + 10 Ordering |
| **54 foreign keys, 52 indexes** | Including 4 high-stakes FKs to `Identity.AdminAccount` and paired `IX_*` + filtered `UX_*` indexes |
| **19 stored procedures** | 10 core (`sql/03`, errors `50001`–`50072`) + 9 app-layer (`sql/06`, errors `50080`–`50145`) |
| **Advanced SQL Server features** | Temporal table (`Catalog.ProductVariant`), monthly partitioning (`ps_MonthlyOrder`), indexed views (`vw_ProductRatingSummary`, `vw_ShopRatingSummary`), RLS (`Seller.sp_SellerCenterRLS`), filtered/unique filtered indexes, JSON payloads, `HIERARCHYID` categories, Full-Text Search when installed |
| **Checkout & payments** | Multi-shop `FullOrder` → per-shop `SubOrder`; online payment at order level, COD payment per suborder; ordered `UPDLOCK, ROWLOCK` + `XACT_ABORT` rollback; frozen address/price/commission snapshots |
| **Security** | Seller Center runs via `EXECUTE AS USER = 'seller_center_user'` with `SESSION_CONTEXT` RLS; Admin Console runs via 5 loginless role principals with object-level grants and `REVERT` in `finally` |

The schema is canonical in [`design/ecommerce_marketplace.dbml`](design/ecommerce_marketplace.dbml) and mirrored 1-for-1 by [`docs/project_specification.md`](docs/project_specification.md). A smaller 20-table buyer-journey summary ERD lives in [`design/ecommerce_user_core_summary.dbml`](design/ecommerce_user_core_summary.dbml).

---

## Repository Layout

| Path | Purpose |
| :--- | :--- |
| `sql/00_reset_database.sql` | Drop and recreate `EcommerceMarketplace` (compatibility level + RCSI) |
| `sql/01_schemas_and_tables.sql` | 5 schemas, partition function/scheme, 36 tables, PK/FK/CHECK, temporal history |
| `sql/02_indexes_views_rls.sql` | Indexes, indexed views, conditional Full-Text, roles, grants, RLS policy, `vw_MyShopSubOrders` |
| `sql/03_stored_procedures.sql` | 10 core stored procedures (checkout, payments, vouchers, payouts, returns, search) |
| `sql/04_seed_and_benchmark.sql` | Curated demo data + 50,000 synthetic product/variant rows + index benchmark |
| `sql/05_test_cases.sql` | Slide 13 proof suite (4 categories / 7 checks) + analytical reports |
| `sql/06_app_procedures.sql` | 9 additive app-layer SPs, `role_seller_app` grants, 5 admin principals, pending-queue seeds |
| `backend/` | FastAPI + pyodbc API on `:8001` (zero ORM) |
| `frontend/` | React + TypeScript + Vite "ShopHub" on `:5173` (3 portals) |
| `demo/` | Original lab demo on `:8000` and standalone FE mock — kept intact, unmodified |
| `design/` | DBML sources and dbdiagram layout files |
| `docs/` | Full specification, implementation plan, presentation handoff guide |

---

## Prerequisites

- **Microsoft SQL Server** 2019 / 2022 Developer Edition (or newer, e.g. 2025 Developer Edition) with **ODBC Driver 18 for SQL Server**
- **`sqlcmd`** CLI (ships with SQL Server tooling; on Linux install `mssql-tools18` / `sqlcmd`)
- **Python 3.10+** and `pip`
- **Node.js 20+** and `npm`
- On Linux/macOS, verify the ODBC driver with:

  ```bash
  odbcinst -q -d          # should list [ODBC Driver 18 for SQL Server]
  python -c "import pyodbc; print(pyodbc.drivers())"
  ```

> **Full-Text Search:** if the SQL Server instance does not have Full-Text Search installed (`SERVERPROPERTY('IsFullTextInstalled') = 0`), `sql/02_indexes_views_rls.sql` skips FTS catalog/index creation with a clear notice; all other features work normally.

---

## Database Setup

Run the scripts **in this order** from the repository root:

```powershell
sqlcmd -S localhost -E -C -b -I -i sql\00_reset_database.sql
sqlcmd -S localhost -E -C -b -I -i sql\01_schemas_and_tables.sql
sqlcmd -S localhost -E -C -b -I -i sql\02_indexes_views_rls.sql
sqlcmd -S localhost -E -C -b -I -i sql\03_stored_procedures.sql
sqlcmd -S localhost -E -C -b -I -i sql\04_seed_and_benchmark.sql
sqlcmd -S localhost -E -C -b -I -i sql\06_app_procedures.sql
```

Order matters:

- `06_app_procedures.sql` is additive and must run **after** `03`/`04`.
- `05_test_cases.sql` is **optional** and runs after `06` when you want proof output:

  ```powershell
  sqlcmd -S localhost -E -C -b -I -i sql\05_test_cases.sql
  ```

- `sql/05_test_cases.sql` and `backend/tests` **mutate seeded rows**. Re-run `00` → `04` → `06` afterward to return to a clean demo state.

### Linux / SQL Authentication note

Windows integrated auth (`-E` / `Trusted_Connection=yes`) is only available on Windows-domain setups. On Linux, use a SQL login and `-U`/`-P` with `-C`, for example:

```bash
# Create a dedicated login with dbcreator rights once (as sa):
#   CREATE LOGIN shophub_app WITH PASSWORD = N'<strong-password>';
#   ALTER SERVER ROLE dbcreator ADD MEMBER shophub_app;

sqlcmd -S localhost -U shophub_app -P '<password>' -C -b -I -i sql/00_reset_database.sql
# ...repeat for 01, 02, 03, 04, 06
```

Then export a matching connection string for the backend and demo:

```bash
export DB_CONN_STR="DRIVER={ODBC Driver 18 for SQL Server};SERVER=localhost;DATABASE=EcommerceMarketplace;UID=shophub_app;PWD=<password>;TrustServerCertificate=yes;"
```

If your SQL Server uses a non-default instance name or port, adjust `SERVER=` (e.g. `localhost,1433` or `localhost\SQLEXPRESS`).

### Expected state after setup

- Schema: **36** user tables, **54** foreign keys, **19** stored procedures, **2** indexed views, **1** security policy
- Seeded data: **10** users, **4** shops (3 active + 1 pending KYC), **50,008** products (8 curated + 50,000 benchmark), **2** cart items for `minh_buyer`, **2** historical orders
- Flash sale `12.12 Mega Flash Sale` is active; vouchers `SAVE50K`, `FREESHIP30K`, `TECH10PCT` are seeded, with `SAVE50K` pre-claimed by `minh_buyer`

---

## Running the Main App

### 1. Backend API (`:8001`)

```powershell
python -m pip install -r backend\requirements.txt
$env:DB_CONN_STR = "DRIVER={ODBC Driver 18 for SQL Server};SERVER=localhost;DATABASE=EcommerceMarketplace;Trusted_Connection=yes;TrustServerCertificate=yes;"
python -m uvicorn app.main:app --app-dir backend --host 127.0.0.1 --port 8001 --reload
```

On Linux, use the SQL-auth `DB_CONN_STR` shown above instead of `Trusted_Connection=yes`.

| Endpoint | URL |
| :--- | :--- |
| Swagger UI | http://127.0.0.1:8001/docs |
| Health check | http://127.0.0.1:8001/api/health (reports 36 tables / 19 SPs / 54 FKs) |
| Seeded personas | http://127.0.0.1:8001/api/personas |

Environment variables (optional):

| Variable | Default | Purpose |
| :--- | :--- | :--- |
| `DB_CONN_STR` | Local `localhost` / `EcommerceMarketplace` / ODBC Driver 18 / Windows Auth | Override server, database, or SQL-auth credentials |
| `CORS_ORIGINS` | `http://localhost:5173,http://127.0.0.1:5173,...` | Comma-separated allowed frontend origins |

### 2. Frontend — ShopHub (`:5173`)

In a second terminal, with the backend already running:

```powershell
cd frontend
npm install
npm run dev
```

Open http://localhost:5173. The frontend defaults to `VITE_API_BASE_URL=http://127.0.0.1:8001` (see `frontend/.env.example`).

Useful checks:

```powershell
npm run build     # TypeScript check + Vite production build
npm run lint      # oxlint
```

### What is in the frontend

- **Global Persona Switcher** (top bar): switch between Buyer, Seller Staff, and Admin roles without a password — designed for demos. Optional **Schema badges** and **Live SQL Trace** drawer show underlying table/procedure names, SQL summaries, and timing.
- **Buyer storefront (`/`)**: catalog search & filters, product detail with multi-axis SKUs and temporal price history, flash sales, vouchers, cart, multi-shop checkout (online + COD), orders, reviews, returns, account addresses/payment methods/seller KYC application.
- **Seller Center (`/seller`)**: RLS-scoped dashboard, orders & fulfillment, product/variant matrix editor, stock adjustment, vouchers & flash nominations, reviews/returns, shop wallet & payout requests. A non-Owner/Finance staff member (e.g. `tech_packer`) sees the wallet locked.
- **Admin Console (`/admin`)**: role-gated queues for KYC/shops, categories/attributes & product moderation, flash campaigns & platform vouchers, shipping rate cards, payout approvals, return arbitration & review moderation, and SQL analytics (`vw_*RatingSummary WITH (NOEXPAND)`, temporal history, `$PARTITION.pf_MonthlyOrder`). Cross-role calls surface SQL Server permission error `229`.

### Suggested demo flow

1. As `minh_buyer`, search for `NovaPhone`, open a product (try `SoundPulse` for temporal history), inspect the cart with 2 shops, then open Checkout and apply `SAVE50K` in the preview. (Skip submitting if you want to keep seed data intact.)
2. Switch to `/seller` as `tech_packer` → wallet locked by RLS; switch to `tech_finance` → wallet and payout controls visible.
3. Switch to `/admin` as `Catalog admin` and try Payouts → expected SQL error `229`; switch to `Finance admin` → pending payout visible; open Analytics for `NOEXPAND` views and partition info.

---

## Seeded Personas

### Buyers (`X-Persona-Type: buyer`, `X-Persona-Id: user_id`)

| `user_name` | `user_id` | Notes |
| :--- | :-: | :--- |
| `minh_buyer` | 1 | Pre-seeded cart with 2 shops (NovaPhone from TechZone + Ceramic Espresso Cup Set from HomeCraft) and claimed `SAVE50K` voucher — ready for checkout demo |
| `linh_buyer` | 2 | Historical online order (AeroBook + Kettle) with reviews |
| `hoa_buyer` | 3 | Historical COD order (Tee + Sneakers) with reviews |

### Seller Staff (`X-Persona-Type: seller`, `X-Persona-Id: user_id`, `X-Shop-Id: shop_id`)

| Shop (`shop_id`) | `user_name` | `user_id` | Role |
| :--- | :--- | :-: | :--- |
| TechZone Official (1) | `tech_owner` | 4 | Owner |
| TechZone Official (1) | `tech_packer` | 5 | Packer (wallet locked by RLS) |
| TechZone Official (1) | `tech_finance` | 6 | Finance (wallet + payouts) |
| UrbanWear Studio (2) | `urban_owner` | 7 | Owner |
| UrbanWear Studio (2) | `urban_packer` | 8 | Packer (wallet locked by RLS) |
| HomeCraft Living (3) | `home_owner` | 9 | Owner |
| GlowBeauty Mart (4, `Pending`) | `glow_owner` | 10 | Owner — pending KYC shop application |

### Admins (`X-Persona-Type: admin`, `X-Persona-Id: admin_id`)

| `admin_role` | `admin_id` | Name | SQL principal |
| :--- | :-: | :--- | :--- |
| `SuperAdmin` | 1 | Nguyen Hoang Nam | `super_admin_user` |
| `CatalogAdmin` | 2 | Tran Thu Trang | `catalog_admin_user` |
| `OperationsAdmin` | 3 | Le Minh Quan | `operations_admin_user` |
| `FinanceAdmin` | 4 | Pham Gia Huy | `finance_admin_user` |
| `SupportAdmin` | 5 | Vo Khanh Linh | `support_admin_user` |

The persona list is also served live at `GET /api/personas`.

---

## Legacy Demo on `:8000`

The original lab demo and standalone FE mock are kept intact and run on a separate port from the main app.

```powershell
python -m pip install -r demo\app\requirements.txt
$env:DB_CONN_STR = "DRIVER={ODBC Driver 18 for SQL Server};SERVER=localhost;DATABASE=EcommerceMarketplace;Trusted_Connection=yes;TrustServerCertificate=yes;"
python -m uvicorn main:app --app-dir demo\app --host 127.0.0.1 --port 8000
```

| URL | What it is |
| :--- | :--- |
| http://127.0.0.1:8000/ | DB-backed Demo UI (tabs for catalog, cart/checkout, RLS demo, Reports, Slide 13 test runner) |
| http://127.0.0.1:8000/mock/ | FE-only interactive marketplace mock (also opens standalone via `demo/mock-ui/index.html`, no server needed) |
| http://127.0.0.1:8000/docs | Swagger UI for the demo API |

On Linux, set `DB_CONN_STR` with SQL-auth credentials as shown in [Database Setup](#database-setup). The legacy demo uses the same `EcommerceMarketplace` database, so run it after the clean `00`→`04`→`06` setup.

---

## Verification & Tests

### SQL test suite

```powershell
sqlcmd -S localhost -U shophub_app -P "<password>" -C -b -I -i sql/05_test_cases.sql
```

Expected: **4 categories / 7 checks PASS** (multi-shop checkout with `SAVE50K`; duplicate email `2627`; duplicate review `2601`; three boundary `CHECK` failures `547`; failed-checkout full rollback `50006`). On a fresh DB this was verified as **7/7 PASS**.

### Backend integration tests (`pytest`)

With `DB_CONN_STR` pointing at the freshly seeded database:

```powershell
python -m pytest -v backend\tests
```

Expected: **11/11 passed**, covering catalog/PDP/temporal history, buyer address/payment soft-delete, voucher limits, cart `CHECK`, checkout rollback, full buyer order/review/return lifecycle, Seller RLS isolation (`Packer` vs `Finance`, cross-shop), Admin role principals (SQL `229`), and zero leaked `EXECUTE AS` contexts.

### Frontend build & lint

```powershell
cd frontend
npm run build
npm run lint
```

Expected: build passes with zero TypeScript errors; lint reports only non-blocking warnings (fast-refresh export warnings and one `set-state-in-effect`).

### Reset before a demo

Because the test suites mutate seed data, always reset after running them:

```powershell
sqlcmd -S localhost -E -C -b -I -i sql\00_reset_database.sql
sqlcmd -S localhost -E -C -b -I -i sql\01_schemas_and_tables.sql
sqlcmd -S localhost -E -C -b -I -i sql\02_indexes_views_rls.sql
sqlcmd -S localhost -E -C -b -I -i sql\03_stored_procedures.sql
sqlcmd -S localhost -E -C -b -I -i sql\04_seed_and_benchmark.sql
sqlcmd -S localhost -E -C -b -I -i sql\06_app_procedures.sql
```

---

## API Contract

### Persona headers

| Portal | Headers |
| :--- | :--- |
| Buyer (`/api/buyer/*`) | `X-Persona-Type: buyer`, `X-Persona-Id: <user_id>` |
| Seller (`/api/seller/*`) | `X-Persona-Type: seller`, `X-Persona-Id: <user_id>`, `X-Shop-Id: <shop_id>` |
| Admin (`/api/admin/*`) | `X-Persona-Type: admin`, `X-Persona-Id: <admin_id>` |

### Response & error envelopes

Success (`200 OK`):

```json
{
  "data": { "...": "..." },
  "trace": {
    "action": "Ordering.usp_Checkout",
    "sql": "EXEC Ordering.usp_Checkout ...",
    "durationMs": 12.4
  }
}
```

Error (`400` / `403` / `404` / `409`):

```json
{ "errorCode": 50040, "message": "Only active Owner or Finance staff may request a shop payout." }
```

Common error codes surfaced by the backend: `229` (admin role permission denied), `547` (CHECK/FK violation), `2601`/`2627` (unique/duplicate key), `50005`/`50006` (flash sale sold out / insufficient stock), `50030`/`50040` (unauthorized staff), `50050` (voucher per-user limit), `50092` (missing required attribute on publish), `50112` (duplicate review). See `backend/README.md` for full details.

---

## Scope & Limitations

- **Demo authentication:** persona switcher/headers stand in for a production login system; there is no password-based auth in the main app.
- **No live third-party integrations:** payment gateways, carriers, and CDN storage are represented by vault tokens, relative image keys, and shipping rate-card tables.
- **Search scope:** product search supports keyword/category/shop/price filters but not category-attribute facets; results paginate via "Show more" (no total count).
- **Media:** the repo ships no image files; the UI draws illustrations from `*_img_key`.
- **Admin CRUD limits:** attributes have no edit/delete API, vouchers have no edit API, product lists cap at 100, and saved product option groups/values cannot be renamed or deleted.
- **Indexed view + RLS:** `Ordering.SubOrder` is intentionally not directly under the RLS predicate (SQL Server forbids RLS on tables referenced by indexed views); Seller Center reads through `Seller.vw_MyShopSubOrders` and mutates through stored procedures.
- **Hot stock updates:** `Catalog.ProductVariant` is system-versioned; a future production split would isolate hot stock columns into a separate table.

---

## Further Reading

- [`docs/project_specification.md`](docs/project_specification.md) — full requirements, business rules, entity catalog, and schema rationale
- [`design/ecommerce_marketplace.dbml`](design/ecommerce_marketplace.dbml) — canonical 36-table schema
- [`design/ecommerce_user_core_summary.dbml`](design/ecommerce_user_core_summary.dbml) — 20-table buyer-journey summary ERD
- [`docs/implementation_plan.md`](docs/implementation_plan.md) — phase breakdown, shared contracts, and tracker
- [`docs/presentation_handoff.md`](docs/presentation_handoff.md) — 15-slide presenter guide, demo runbook, Q&A prep, and verification evidence
- [`backend/README.md`](backend/README.md) and [`frontend/README.md`](frontend/README.md) — component-specific setup notes
- [`demo/app/README.md`](demo/app/README.md) — original lab demo instructions
