"""Phase 2 Integration Tests: System Health, Personas, Catalog, and Buyer FR-01..FR-05."""

from __future__ import annotations

import uuid

from fastapi.testclient import TestClient

from conftest import buyer_headers, seller_headers


def test_health_and_cors(client: TestClient):
    resp = client.get("/api/health", headers={"Origin": "http://localhost:5173"})
    assert resp.status_code == 200
    assert resp.headers.get("access-control-allow-origin") == "http://localhost:5173"
    body = resp.json()
    assert "data" in body and "trace" in body
    assert body["data"]["table_count"] == 36
    assert body["data"]["stored_procedure_count"] == 19
    assert body["data"]["db_principal"] == "dbo"


def test_catalog_browse_pdp_and_temporal_history(client: TestClient):
    cats = client.get("/api/catalog/categories").json()["data"]
    assert len(cats) >= 9
    smartphones = next(c for c in cats if c["category_name"] == "Smartphones")

    attrs = client.get(f"/api/catalog/categories/{smartphones['category_id']}/attributes").json()["data"]
    assert any(a["attribute_code"] == "storage_gb" and a["is_required"] for a in attrs)

    provinces = client.get("/api/catalog/provinces").json()["data"]
    assert "Ho Chi Minh" in provinces

    flash = client.get("/api/catalog/flash-sales").json()["data"]
    assert len(flash["campaigns"]) >= 1
    assert len(flash["items"]) >= 1

    search = client.get("/api/catalog/products", params={"keyword": "NovaPhone", "sortBy": "PriceAsc"})
    assert search.status_code == 200
    items = search.json()["data"]
    assert len(items) >= 1
    pid = items[0]["product_id"]

    pdp = client.get(f"/api/catalog/products/{pid}")
    assert pdp.status_code == 200
    detail = pdp.json()["data"]
    assert detail["product"]["rich_description_json"] is not None
    assert len(detail["axes"]) == 2
    assert len(detail["variants"]) >= 2

    # SoundPulse earbuds has genuine temporal history from seed script
    earbuds = client.get("/api/catalog/products", params={"keyword": "SoundPulse"}).json()["data"][0]
    epdp = client.get(f"/api/catalog/products/{earbuds['product_id']}").json()["data"]
    assert len(epdp["priceHistory"]) >= 2


def test_buyer_addresses_and_payment_method_soft_delete(client: TestClient, personas: dict):
    minh = personas["buyers"]["minh_buyer"]
    hdr = buyer_headers(minh["user_id"])

    # Profile read
    prof = client.get("/api/buyer/profile", headers=hdr)
    assert prof.status_code == 200
    assert prof.json()["data"]["profile"]["user_name"] == "minh_buyer"

    # Hard-delete safe UserAddress CRUD
    created_addr = client.post(
        "/api/buyer/addresses",
        headers=hdr,
        json={
            "country_id": 1,
            "recipient_full_name": "Nguyen Minh Office",
            "phone_number": "0901999888",
            "region_province": "Ho Chi Minh",
            "district_ward": "District 3",
            "detail_address": "88 Vo Van Tan",
            "label": "Office",
            "is_default": False,
        },
    )
    assert created_addr.status_code == 200
    addr_id = created_addr.json()["data"]["address_id"]

    upd = client.patch(f"/api/buyer/addresses/{addr_id}", headers=hdr, json={"detail_address": "99 Vo Van Tan"})
    assert upd.status_code == 200
    assert upd.json()["data"]["detail_address"] == "99 Vo Van Tan"

    deleted = client.delete(f"/api/buyer/addresses/{addr_id}", headers=hdr)
    assert deleted.status_code == 200
    assert deleted.json()["data"]["deleted"] is True

    # Soft-delete UserPaymentMethod
    pm = client.post(
        "/api/buyer/payment-methods",
        headers=hdr,
        json={
            "method_type": "BankAccount",
            "provider_name": "TPBank",
            "account_display": "**** 5678",
            "holder_name": "NGUYEN MINH",
            "is_default": False,
        },
    )
    assert pm.status_code == 200
    pm_id = pm.json()["data"]["user_payment_method_id"]

    sd = client.delete(f"/api/buyer/payment-methods/{pm_id}", headers=hdr)
    assert sd.status_code == 200
    assert sd.json()["data"]["softDeleted"] is True

    pms = client.get("/api/buyer/payment-methods", headers=hdr).json()["data"]
    assert all(m["user_payment_method_id"] != pm_id for m in pms)


def test_buyer_voucher_limit_and_cart_check_constraint(client: TestClient, personas: dict):
    hoa = personas["buyers"]["hoa_buyer"]
    hdr = buyer_headers(hoa["user_id"])

    # Claim FREESHIP30K up to limit_per_user = 2, then verify 50050 on next attempt
    for _ in range(3):
        r = client.post("/api/buyer/vouchers/claim", headers=hdr, json={"voucher_code": "FREESHIP30K"})
        if r.status_code == 409:
            assert r.json()["errorCode"] == 50050
            break
    else:
        raise AssertionError("Expected 409 / 50050 when exceeding voucher limit_per_user")

    # Test CK_CartItem_Quantity (Error 547)
    cup = client.get("/api/catalog/products", params={"keyword": "Espresso Cup"}).json()["data"][0]
    vid = cup["default_variant_id"]
    add = client.post("/api/buyer/cart/items", headers=hdr, json={"variant_id": vid, "quantity": 1})
    assert add.status_code == 200

    bad = client.patch(f"/api/buyer/cart/items/{vid}", headers=hdr, json={"quantity": 0})
    assert bad.status_code == 400
    assert bad.json()["errorCode"] == 547

    client.delete(f"/api/buyer/cart/items/{vid}", headers=hdr)


def test_failed_checkout_atomic_rollback(client: TestClient, personas: dict):
    hoa = personas["buyers"]["hoa_buyer"]
    hdr = buyer_headers(hoa["user_id"])

    cup = client.get("/api/catalog/products", params={"keyword": "Espresso Cup"}).json()["data"][0]
    aero = client.get("/api/catalog/products", params={"keyword": "AeroBook"}).json()["data"][0]

    # Clear cart first
    for item in client.get("/api/buyer/cart", headers=hdr).json()["data"]:
        client.delete(f"/api/buyer/cart/items/{item['variant_id']}", headers=hdr)

    client.post("/api/buyer/cart/items", headers=hdr, json={"variant_id": cup["default_variant_id"], "quantity": 1})
    client.post("/api/buyer/cart/items", headers=hdr, json={"variant_id": aero["default_variant_id"], "quantity": 999999})

    orders_before = len(client.get("/api/buyer/orders", headers=hdr).json()["data"])
    resp = client.post("/api/buyer/checkout", headers=hdr, json={"payment_method_type": "COD"})
    assert resp.status_code == 409
    assert resp.json()["errorCode"] == 50006
    orders_after = len(client.get("/api/buyer/orders", headers=hdr).json()["data"])
    assert orders_after == orders_before

    # Clean cart
    client.delete(f"/api/buyer/cart/items/{cup['default_variant_id']}", headers=hdr)
    client.delete(f"/api/buyer/cart/items/{aero['default_variant_id']}", headers=hdr)


def test_full_buyer_order_review_return_lifecycle(client: TestClient, personas: dict):
    linh = personas["buyers"]["linh_buyer"]
    hdr_b = buyer_headers(linh["user_id"])
    tech_packer = personas["sellers"][("techzone-official", "tech_packer")]
    tech_owner = personas["sellers"][("techzone-official", "tech_owner")]
    hdr_packer = seller_headers(tech_packer["user_id"], tech_packer["shop_id"])
    hdr_owner = seller_headers(tech_owner["user_id"], tech_owner["shop_id"])

    # Clean linh's cart and add NovaPhone (TechZone)
    for item in client.get("/api/buyer/cart", headers=hdr_b).json()["data"]:
        client.delete(f"/api/buyer/cart/items/{item['variant_id']}", headers=hdr_b)

    nova = client.get("/api/catalog/products", params={"keyword": "NovaPhone"}).json()["data"][0]
    client.post("/api/buyer/cart/items", headers=hdr_b, json={"variant_id": nova["default_variant_id"], "quantity": 1})

    # 1. Test unpaid checkout + cancel rollback (SP 1 + SP 3)
    co_cancel = client.post("/api/buyer/checkout", headers=hdr_b, json={"payment_method_type": "EWallet"})
    assert co_cancel.status_code == 200
    fo_cancel = co_cancel.json()["data"]["fullOrderId"]
    can = client.post(f"/api/buyer/orders/{fo_cancel}/cancel", headers=hdr_b, json={"target_status": "Cancelled"})
    assert can.status_code == 200
    assert can.json()["data"]["fullOrder"]["payment_status"] == "Cancelled"

    # 2. Full paid lifecycle -> Pack -> Ship -> Deliver -> Complete -> Review -> Reply -> Return -> Seller Approve
    client.post("/api/buyer/cart/items", headers=hdr_b, json={"variant_id": nova["default_variant_id"], "quantity": 1})
    co = client.post("/api/buyer/checkout", headers=hdr_b, json={"payment_method_type": "EWallet"})
    assert co.status_code == 200
    co_data = co.json()["data"]
    pay_id = co_data["payments"][0]["payment_id"]
    so_id = co_data["subOrders"][0]["suborder_id"]

    conf = client.post(f"/api/buyer/payments/{pay_id}/confirm", headers=hdr_b, json={})
    assert conf.status_code == 200
    assert conf.json()["data"]["payment_status"] == "Succeeded"

    for status, trk in [("Packed", None), ("Shipped", f"SPX-{uuid.uuid4().hex[:6]}"), ("Delivered", None)]:
        adv = client.post(
            f"/api/seller/orders/{so_id}/advance",
            headers=hdr_packer,
            json={"to_status": status, "tracking_number": trk},
        )
        assert adv.status_code == 200
        assert adv.json()["data"]["order_status"] == status

    comp = client.post(f"/api/buyer/suborders/{so_id}/complete", headers=hdr_b)
    assert comp.status_code == 200
    assert comp.json()["data"]["settlement_status"] == "SettledToShopBalance"

    # Locate order_item_id
    orders = client.get("/api/buyer/orders", headers=hdr_b).json()["data"]
    so_obj = next(s for o in orders for s in o["subOrders"] if s["suborder_id"] == so_id)
    oi_id = so_obj["items"][0]["order_item_id"]

    # Verified Review (SP 15) + Duplicate check (50112)
    rev = client.post(
        "/api/buyer/reviews",
        headers=hdr_b,
        json={"order_item_id": oi_id, "rating": 5, "comment": "Excellent phone from pytest!"},
    )
    assert rev.status_code == 200
    rev_id = rev.json()["data"]["review_id"]

    dup_rev = client.post(
        "/api/buyer/reviews",
        headers=hdr_b,
        json={"order_item_id": oi_id, "rating": 5, "comment": "Duplicate"},
    )
    assert dup_rev.status_code == 409
    assert dup_rev.json()["errorCode"] == 50112

    # Seller Reply (SP 16)
    rep = client.post(
        f"/api/seller/reviews/{rev_id}/reply",
        headers=hdr_owner,
        json={"seller_reply": "Thank you for supporting TechZone Official!"},
    )
    assert rep.status_code == 200
    assert "TechZone" in rep.json()["data"]["seller_reply"]

    # Buyer ReturnRequest (SP 8) + Seller Approve Refund (SP 17)
    ret = client.post(
        "/api/buyer/returns",
        headers=hdr_b,
        json={
            "order_item_id": oi_id,
            "return_quantity": 1,
            "request_type": "RefundOnly",
            "reason_category": "MinorScratch",
            "description": "Partial courtesy refund request",
            "requested_refund_amount": 100000.0,
        },
    )
    assert ret.status_code == 200
    rr_id = ret.json()["data"]["return_request_id"]

    resp_ret = client.post(
        f"/api/seller/returns/{rr_id}/respond",
        headers=hdr_owner,
        json={"action": "Approved", "approved_refund_amount": 100000.0, "resolution_note": "Approved partial refund"},
    )
    assert resp_ret.status_code == 200
    assert resp_ret.json()["data"]["resolution_status"] == "Approved"
