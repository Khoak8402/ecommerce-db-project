# Mock Demo App (`app/`)

Minimal **zero-ORM** demo wired directly to MS SQL Server (`EcommerceMarketplace`) via `FastAPI` + `pyodbc` (Windows Auth over **ODBC Driver 18 for SQL Server**). Replace or rebuild this freely when implementing the full team project.

## Run Locally

```powershell
# 1. Install dependencies (already installed on this machine)
python -m pip install -r app\requirements.txt

# 2. Start the mock demo server
python -m uvicorn main:app --app-dir app --host 127.0.0.1 --port 8000
```

- **DB Demo UI:** http://127.0.0.1:8000
- **Interactive FE-Only Marketplace Mock (Buyer / Seller / Admin):** http://127.0.0.1:8000/mock *(also opens standalone via `mock-ui/index.html` with no server needed)*
- **Interactive API Docs (Swagger):** http://127.0.0.1:8000/docs

## Connection String

Set the `DB_CONN_STR` environment variable if connecting to a different instance, Docker container, or SQL Authentication login (defaults to `localhost` / `EcommerceMarketplace` / `Trusted_Connection=yes`).
