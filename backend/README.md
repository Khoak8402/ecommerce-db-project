# Backend API (`backend/`) — Phases 2 & 3 Handoff Guide

Zero-ORM **FastAPI + pyodbc** backend over MS SQL Server (`EcommerceMarketplace`), running on **`:8001`** (leaving `demo/app` on `:8000` untouched).

---

## 1. Quickstart (Database + Backend Server)

### Step 1: Initialize MS SQL Server (`sql/00` → `04` → `06`)
```powershell
sqlcmd -S localhost -E -C -b -I -i sql\00_reset_database.sql
sqlcmd -S localhost -E -C -b -I -i sql\01_schemas_and_tables.sql
sqlcmd -S localhost -E -C -b -I -i sql\02_indexes_views_rls.sql
sqlcmd -S localhost -E -C -b -I -i sql\03_stored_procedures.sql
sqlcmd -S localhost -E -C -b -I -i sql\04_seed_and_benchmark.sql
sqlcmd -S localhost -E -C -b -I -i sql\06_app_procedures.sql
```

### Step 2: Install Dependencies & Start Server (`:8001`)
```powershell
python -m pip install -r backend\requirements.txt
python -m uvicorn app.main:app --app-dir backend --host 127.0.0.1 --port 8001 --reload
```

- **Swagger UI (Interactive API Docs):** http://127.0.0.1:8001/docs
- **Health Check (`36 tables`, `19 SPs`):** http://127.0.0.1:8001/api/health
- **CORS:** Pre-configured for `http://localhost:5173` & `http://127.0.0.1:5173` (Vite).

### Step 3: Run Integration Tests (`pytest`)
```powershell
python -m pytest -v backend\tests
```
Verified **11/11 PASS** against live MS SQL Server (Catalog, Buyer lifecycle & rollback, Seller RLS isolation, Admin loginless role principals Error `229`, and zero leaked `EXECUTE AS` contexts).

---

## 2. Phase 4 (Frontend — React + TypeScript + Vite) Handoff Contract

### Global Persona Switcher
1. On app load, call `GET /api/personas` to populate the **Global Persona Switcher** (`buyers`, `sellers`, `admins`, `countries`).
2. Attach Persona Headers to portal requests:
   - **Buyer (`/api/buyer/*`):**
     - `X-Persona-Type: buyer`
     - `X-Persona-Id: <user_id>`
   - **Seller Center (`/api/seller/*`):**
     - `X-Persona-Type: seller`
     - `X-Persona-Id: <user_id>`
     - `X-Shop-Id: <shop_id>`
   - **Admin Console (`/api/admin/*`):**
     - `X-Persona-Type: admin`
     - `X-Persona-Id: <admin_id>`

### Response & Error Envelopes
- **Success (`200 OK`):**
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
  Feed `trace` directly into the **Live SQL Trace** drawer.

- **Error (`400` / `403` / `404` / `409`):**
  ```json
  {
    "errorCode": 50040,
    "message": "Only active Owner or Finance staff may request a shop payout."
  }
  ```

### Key UX / Database Behavior Notes for Frontend
- **Seller Wallet RLS Lock:** When switched to `tech_packer` (or any non-`Owner`/`Finance` staff), `GET /api/seller/wallet` and `GET /api/seller/dashboard` return `200 OK` with `data.walletVisible = false` and `data.wallet = null` (enforced natively by `Seller.fn_rls_ShopWalletAccess`). Render a locked-wallet banner when `walletVisible === false`.
- **Optimistic Concurrency on Payout:** Pass `expected_row_version` (from `wallet.row_version`) to `POST /api/seller/payouts`; concurrent modifications return `409` with `errorCode: 50041`.
- **Admin Role Gating:** Each Admin tab runs under its mapped SQL Server loginless principal (`catalog_admin_user`, `operations_admin_user`, `finance_admin_user`, `support_admin_user`, `super_admin_user`). Cross-role calls are natively rejected by SQL Server with HTTP `403` (`errorCode: 229`).
- **Common SQL Error Codes to Surface in UI:**
  - `229` (`403`): Admin role permission denied by SQL Server
  - `547` (`400`): `CHECK` / `FOREIGN KEY` constraint violation (e.g., `quantity <= 0`)
  - `2601` / `2627` (`409`): Unique / Duplicate key violation
  - `50005` / `50006` (`409`): Flash sale sold out / Insufficient stock (atomic rollback)
  - `50030` / `50040` (`403`): Unauthorized shop staff / non-Owner-Finance wallet action
  - `50050` (`409`): Voucher `limit_per_user` reached
  - `50092` (`400`): Missing required inherited `CategoryAttribute` on Active publish (BR-04)
  - `50112` (`409`): Duplicate review on `OrderItem`

### Scope Boundary
- Implement Phase 4 strictly inside `frontend/` (`VITE_API_BASE_URL=http://127.0.0.1:8001`).
- Keep `backend/`, `demo/`, `sql/00`–`06`, `design/`, and `docs/project_specification.md` untouched.

---

## 3. Environment Variables (Optional)

| Variable | Default | Purpose |
| :--- | :--- | :--- |
| `DB_CONN_STR` | `DRIVER={ODBC Driver 18 for SQL Server};SERVER=localhost;DATABASE=EcommerceMarketplace;Trusted_Connection=yes;TrustServerCertificate=yes;` | Override SQL Server instance or SQL Auth credentials |
| `CORS_ORIGINS` | `http://localhost:5173,http://127.0.0.1:5173,...` | Comma-separated allowed frontend origins |
