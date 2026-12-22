"""Pytest fixtures and persona header helpers for live SQL Server integration tests."""

from __future__ import annotations

import sys
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

BACKEND_DIR = Path(__file__).resolve().parent.parent
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from app.main import app  # noqa: E402


@pytest.fixture(scope="session")
def client() -> TestClient:
    return TestClient(app)


@pytest.fixture(scope="session")
def personas(client: TestClient) -> dict:
    resp = client.get("/api/personas")
    assert resp.status_code == 200, resp.text
    data = resp.json()["data"]

    buyers = {b["user_name"]: b for b in data["buyers"]}
    sellers = {(s["shop_slug"], s["user_name"]): s for s in data["sellers"]}
    admins = {a["admin_role"]: a for a in data["admins"]}
    return {
        "buyers": buyers,
        "sellers": sellers,
        "admins": admins,
        "countries": data["countries"],
    }


def buyer_headers(user_id: int) -> dict[str, str]:
    return {
        "X-Persona-Type": "buyer",
        "X-Persona-Id": str(user_id),
    }


def seller_headers(user_id: int, shop_id: int) -> dict[str, str]:
    return {
        "X-Persona-Type": "seller",
        "X-Persona-Id": str(user_id),
        "X-Shop-Id": str(shop_id),
    }


def admin_headers(admin_id: int) -> dict[str, str]:
    return {
        "X-Persona-Type": "admin",
        "X-Persona-Id": str(admin_id),
    }
