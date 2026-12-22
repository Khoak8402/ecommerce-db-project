"""Runtime configuration for the EcommerceMarketplace FastAPI backend (:8001)."""

from __future__ import annotations

import os
from pathlib import Path

DB_CONN_STR: str = os.getenv(
    "DB_CONN_STR",
    "DRIVER={ODBC Driver 18 for SQL Server};"
    "SERVER=localhost;"
    "DATABASE=EcommerceMarketplace;"
    "Trusted_Connection=yes;"
    "TrustServerCertificate=yes;",
)

_DEFAULT_CORS = (
    "http://localhost:5173,"
    "http://127.0.0.1:5173,"
    "http://localhost:3000,"
    "http://127.0.0.1:3000,"
    "http://localhost:8001,"
    "http://127.0.0.1:8001"
)

CORS_ORIGINS: list[str] = [
    origin.strip()
    for origin in os.getenv("CORS_ORIGINS", _DEFAULT_CORS).split(",")
    if origin.strip()
]

BACKEND_DIR: Path = Path(__file__).resolve().parent.parent
REPO_ROOT: Path = BACKEND_DIR.parent
SQL_DIR: Path = REPO_ROOT / "sql"
