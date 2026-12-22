"""
Main FastAPI application for the 3-Portal EcommerceMarketplace (:8001).

- Zero-ORM over MS SQL Server (`EcommerceMarketplace`) via pyodbc
- Global Persona Switcher headers (`X-Persona-Type`, `X-Persona-Id`, `X-Shop-Id`)
- Uniform `{ data, trace }` success envelope
- Uniform `{ errorCode, message, detail }` error payload for SQL codes
  `229`, `547`, `2601`, `2627`, `1205`, `50001`-`50145`
- Preserves `demo/app` on `:8000` completely untouched.
"""

from __future__ import annotations

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from .config import CORS_ORIGINS
from .db import APIError, fetch_one_dict, get_conn, run_trace
from .routers import admin, buyer, catalog, personas, seller

app = FastAPI(
    title="EcommerceMarketplace 3-Portal API",
    version="2.0.0",
    description=(
        "Zero-ORM FastAPI backend over MS SQL Server (`EcommerceMarketplace`: "
        "36 tables, 54 FKs, 52 indexes, 19 stored procedures, 2 indexed views, "
        "monthly partitioning, temporal table, Row-Level Security, and 5 loginless Admin principals)."
    ),
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=CORS_ORIGINS,
    allow_origin_regex=r"^https?://(localhost|127\.0\.0\.1)(:\d+)?$",
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.exception_handler(APIError)
async def handle_api_error(_request: Request, exc: APIError) -> JSONResponse:
    payload = {
        "errorCode": exc.error_code,
        "message": exc.message,
        "detail": {
            "errorCode": exc.error_code,
            "message": exc.message,
        },
    }
    return JSONResponse(status_code=exc.status_code, content=payload)


@app.get("/api/health", tags=["System"])
def health_check():
    """Verify SQL Server connectivity, schema object counts, and database readiness."""
    sql = "SELECT @@SERVERNAME, DB_NAME(), COUNT(sys.tables), COUNT(sys.procedures)"

    def _work():
        with get_conn() as conn:
            cur = conn.cursor()
            cur.execute("""
                SELECT
                    @@SERVERNAME AS server_name,
                    DB_NAME() AS database_name,
                    CAST(SERVERPROPERTY('ProductVersion') AS NVARCHAR(64)) AS sql_version,
                    (SELECT COUNT(*) FROM sys.tables WHERE is_ms_shipped = 0 AND temporal_type <> 1) AS table_count,
                    (SELECT COUNT(*) FROM sys.procedures WHERE is_ms_shipped = 0) AS stored_procedure_count,
                    (SELECT COUNT(*) FROM sys.foreign_keys) AS foreign_key_count,
                    CURRENT_USER AS db_principal
            """)
            info = fetch_one_dict(cur)
            info["status"] = "ok"
            return info

    return run_trace("Backend Health Check", sql, _work)


app.include_router(personas.router)
app.include_router(catalog.router)
app.include_router(buyer.router)
app.include_router(seller.router)
app.include_router(admin.router)
