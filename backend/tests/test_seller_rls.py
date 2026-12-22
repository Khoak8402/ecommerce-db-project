"""Phase 3 Integration Tests: Seller Center RLS, RBAC, Products/Variants & Payouts."""

from __future__ import annotations

import uuid
from datetime import datetime, timedelta

from fastapi.testclient import TestClient

from conftest import seller_headers


def test_rls_wallet_isolation_packer_vs_finance(client: TestClient, personas: dict):
    packer = personas["sellers"][("techzone-official", "tech_packer")]
    finance = personas["sellers"][("techzone-official", "tech_finance")]
    hdr_p = seller_headers(packer["user_id"], packer["shop_id"])
    hdr_f = seller_headers(finance["user_id"], finance["shop_id"])

    # Packer cannot see ShopWallet under RLS
    wp = client.get("/api/seller/wallet", headers=hdr_p)
    assert wp.status_code == 200
    assert wp.json()["data"]["walletVisible"] is False
    assert wp.json()["data"]["wallet"] is None

    # Packer cannot update bank config or request payout
    up = client.patch(
        "/api/seller/wallet",
        headers=hdr_p,
        json={
            "payout_bank_name": "HackBank",
            "payout_account_masked": "****9999",
            "payout_holder_name": "HACKER",
        },
    )
    assert up.status_code == 403
    assert up.json()["errorCode"] == 50040

    pp = client.post("/api/seller/payouts", headers=hdr_p, json={"payout_amount": 50000})
    assert pp.status_code == 403
    assert pp.json()["errorCode"] == 50040

    # Finance sees ShopWallet & can request payout (and stale ROWVERSION fails 409/50043)
    wf = client.get("/api/seller/wallet", headers=hdr_f)
    assert wf.status_code == 200
    assert wf.json()["data"]["walletVisible"] is True
    wallet = wf.json()["data"]["wallet"]
    assert wallet["shop_id"] == finance["shop_id"]

    stale = client.post(
        "/api/seller/payouts",
        headers=hdr_f,
        json={"payout_amount": 10000, "expected_row_version": "0x0000000000000001"},
    )
    assert stale.status_code == 409
    assert stale.json()["errorCode"] == 50041

    ok_payout = client.post(
        "/api/seller/payouts",
        headers=hdr_f,
        json={"payout_amount": 10000, "expected_row_version": wallet["row_version"]},
    )
    assert ok_payout.status_code == 200
    assert ok_payout.json()["data"]["payout_status"] == "Requested"


def test_rls_cross_shop_product_and_order_isolation(client: TestClient, personas: dict):
    tech_owner = personas["sellers"][("techzone-official", "tech_owner")]
    urban_owner = personas["sellers"][("urbanwear-studio", "urban_owner")]
    hdr_tech = seller_headers(tech_owner["user_id"], tech_owner["shop_id"])
    hdr_urban = seller_headers(urban_owner["user_id"], urban_owner["shop_id"])

    tech_prods = client.get("/api/seller/products", headers=hdr_tech).json()["data"]
    assert len(tech_prods) >= 1
    assert all(p["shop_id"] == tech_owner["shop_id"] for p in tech_prods)
    tech_pid = tech_prods[0]["product_id"]

    # UrbanWear cannot view TechZone product via RLS
    r_cross_prod = client.get(f"/api/seller/products/{tech_pid}", headers=hdr_urban)
    assert r_cross_prod.status_code == 404

    # UrbanWear cannot adjust TechZone variant stock (SP 14 -> 50101)
    tech_detail = client.get(f"/api/seller/products/{tech_pid}", headers=hdr_tech).json()["data"]
    tech_vid = tech_detail["variants"][0]["variant_id"]
    r_cross_stock = client.post(
        f"/api/seller/variants/{tech_vid}/stock",
        headers=hdr_urban,
        json={"quantity_delta": 5, "transaction_type": "Restock"},
    )
    assert r_cross_stock.status_code == 404
    assert r_cross_stock.json()["errorCode"] == 50101

    # UrbanWear cannot advance TechZone suborder (vw_MyShopSubOrders RLS -> 403 / 50030)
    tech_orders = client.get("/api/seller/orders", headers=hdr_tech).json()["data"]
    assert len(tech_orders) >= 1
    assert all(o["shop_id"] == tech_owner["shop_id"] for o in tech_orders)
    r_cross_ord = client.post(
        f"/api/seller/orders/{tech_orders[0]['suborder_id']}/advance",
        headers=hdr_urban,
        json={"to_status": "Packed"},
    )
    assert r_cross_ord.status_code == 403
    assert r_cross_ord.json()["errorCode"] == 50030


def test_seller_product_save_br04_and_stock_adjust(client: TestClient, personas: dict):
    tech_owner = personas["sellers"][("techzone-official", "tech_owner")]
    tech_packer = personas["sellers"][("techzone-official", "tech_packer")]
    hdr_owner = seller_headers(tech_owner["user_id"], tech_owner["shop_id"])
    hdr_packer = seller_headers(tech_packer["user_id"], tech_packer["shop_id"])

    cats = client.get("/api/catalog/categories").json()["data"]
    smartphones = next(c for c in cats if c["category_name"] == "Smartphones")
    attrs = client.get(f"/api/catalog/categories/{smartphones['category_id']}/attributes").json()["data"]
    req_attr = next(a for a in attrs if a["is_required"])

    tag = uuid.uuid4().hex[:6].upper()
    payload = {
        "category_id": smartphones["category_id"],
        "product_title": f"PyTest Phone {tag}",
        "brand": "Nova",
        "thumbnail_img_key": "prod/test_phone.jpg",
        "target_status": "Active",
        "plain_description_text": "Integration test smartphone",
        "attributes": [],  # Intentionally missing required storage_gb!
        "axes": [{"group_name": "Color", "display_order": 1, "values": ["Black", "Blue"]}],
        "variants": [
            {
                "sku_code": f"PT-{tag}-BLK",
                "base_price": 12000000,
                "sale_price": 10990000,
                "stock_on_hand": 10,
                "weight_grams": 400,
                "options": [{"group_name": "Color", "value_label": "Black"}],
            },
            {
                "sku_code": f"PT-{tag}-BLU",
                "base_price": 12000000,
                "sale_price": 11490000,
                "stock_on_hand": 8,
                "weight_grams": 400,
                "options": [{"group_name": "Color", "value_label": "Blue"}],
            },
        ],
    }

    # Packer forbidden (50090)
    r_pack = client.post("/api/seller/products", headers=hdr_packer, json=payload)
    assert r_pack.status_code == 403
    assert r_pack.json()["errorCode"] == 50090

    # Missing required inherited attribute fails BR-04 (50092)
    r_br04 = client.post("/api/seller/products", headers=hdr_owner, json=payload)
    assert r_br04.status_code == 400
    assert r_br04.json()["errorCode"] == 50092

    # Supply required attribute -> succeeds & caches min_display_price
    payload["attributes"] = [{"attribute_id": req_attr["attribute_id"], "attribute_value": "256"}]
    r_ok = client.post("/api/seller/products", headers=hdr_owner, json=payload)
    assert r_ok.status_code == 200
    saved = r_ok.json()["data"]
    assert saved["product"]["min_display_price"] == 10990000.0
    assert len(saved["variants"]) == 2

    # Adjust stock +5 via SP 14
    vid = saved["variants"][0]["variant_id"]
    adj = client.post(
        f"/api/seller/variants/{vid}/stock",
        headers=hdr_owner,
        json={"quantity_delta": 5, "transaction_type": "Restock"},
    )
    assert adj.status_code == 200
    assert adj.json()["data"]["stock_on_hand"] == 15

    # Create a shop voucher under RLS
    now = datetime.now()
    vc = client.post(
        "/api/seller/vouchers",
        headers=hdr_owner,
        json={
            "voucher_code": f"SHOP{tag}",
            "discount_mode": "FixedAmount",
            "discount_value": 25000,
            "min_spend": 100000,
            "usage_quota": 50,
            "limit_per_user": 1,
            "valid_start_timestamp": (now - timedelta(days=1)).isoformat(),
            "valid_end_timestamp": (now + timedelta(days=7)).isoformat(),
        },
    )
    assert vc.status_code == 200
    assert vc.json()["data"]["issue_shop_id"] == tech_owner["shop_id"]
