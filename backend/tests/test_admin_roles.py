"""Phase 3 Integration Tests: Admin Loginless Role Principals, Queues & SQL Analytics."""

from __future__ import annotations

import uuid
from datetime import datetime, timedelta

from fastapi.testclient import TestClient

from conftest import admin_headers


def test_admin_least_privilege_sql_server_error_229(client: TestClient, personas: dict):
    cat_hdr = admin_headers(personas["admins"]["CatalogAdmin"]["admin_id"])
    ops_hdr = admin_headers(personas["admins"]["OperationsAdmin"]["admin_id"])
    fin_hdr = admin_headers(personas["admins"]["FinanceAdmin"]["admin_id"])
    sup_hdr = admin_headers(personas["admins"]["SupportAdmin"]["admin_id"])

    # CatalogAdmin CAN read categories/products, DENIED on KYC, payouts, returns (SQL Error 229 -> 403)
    assert client.get("/api/admin/categories", headers=cat_hdr).status_code == 200
    r_kyc = client.get("/api/admin/kyc", headers=cat_hdr)
    assert r_kyc.status_code == 403 and r_kyc.json()["errorCode"] == 229
    r_pay = client.get("/api/admin/payouts", headers=cat_hdr)
    assert r_pay.status_code == 403 and r_pay.json()["errorCode"] == 229

    # OperationsAdmin CAN read KYC/shops/shipping, DENIED on payouts & categories
    assert client.get("/api/admin/kyc", headers=ops_hdr).status_code == 200
    assert client.get("/api/admin/shipping-methods", headers=ops_hdr).status_code == 200
    r_op_pay = client.get("/api/admin/payouts", headers=ops_hdr)
    assert r_op_pay.status_code == 403 and r_op_pay.json()["errorCode"] == 229
    r_op_cat = client.get("/api/admin/categories", headers=ops_hdr)
    assert r_op_cat.status_code == 403 and r_op_cat.json()["errorCode"] == 229

    # FinanceAdmin CAN read payouts/vouchers/payments, DENIED on products & returns
    assert client.get("/api/admin/payouts", headers=fin_hdr).status_code == 200
    assert client.get("/api/admin/payments", headers=fin_hdr).status_code == 200
    r_fin_ret = client.get("/api/admin/returns", headers=fin_hdr)
    assert r_fin_ret.status_code == 403 and r_fin_ret.json()["errorCode"] == 229

    # SupportAdmin CAN read returns & reviews, DENIED on vouchers & KYC
    assert client.get("/api/admin/returns", headers=sup_hdr).status_code == 200
    assert client.get("/api/admin/reviews", headers=sup_hdr).status_code == 200
    r_sup_v = client.get("/api/admin/vouchers", headers=sup_hdr)
    assert r_sup_v.status_code == 403 and r_sup_v.json()["errorCode"] == 229


def test_admin_operations_finance_support_and_analytics(client: TestClient, personas: dict):
    cat_hdr = admin_headers(personas["admins"]["CatalogAdmin"]["admin_id"])
    ops_hdr = admin_headers(personas["admins"]["OperationsAdmin"]["admin_id"])
    fin_hdr = admin_headers(personas["admins"]["FinanceAdmin"]["admin_id"])
    sup_hdr = admin_headers(personas["admins"]["SupportAdmin"]["admin_id"])
    super_hdr = admin_headers(personas["admins"]["SuperAdmin"]["admin_id"])

    tag = uuid.uuid4().hex[:6].upper()

    # 1. CatalogAdmin creates HIERARCHYID leaf category
    cats = client.get("/api/admin/categories", headers=cat_hdr).json()["data"]
    root_elec = next(c for c in cats if c["category_name"] == "Electronics")
    new_cat = client.post(
        "/api/admin/categories",
        headers=cat_hdr,
        json={"parent_category_id": root_elec["category_id"], "category_name": f"Wearables {tag}"},
    )
    assert new_cat.status_code == 200
    assert new_cat.json()["data"]["path"].startswith("/1/")

    # 2. OperationsAdmin reviews pending FlashSaleItem & pending KYC if present
    fs_queue = client.get("/api/admin/flash-sales", headers=ops_hdr).json()["data"]
    pending_fs = [i for i in fs_queue["items"] if i["approval_status"] == "Pending"]
    if pending_fs:
        app_fs = client.patch(
            f"/api/admin/flash-sales/items/{pending_fs[0]['flash_item_id']}",
            headers=ops_hdr,
            json={"approval_status": "Approved"},
        )
        assert app_fs.status_code == 200
        assert app_fs.json()["data"]["approval_status"] == "Approved"

    kyc_queue = client.get("/api/admin/kyc", headers=ops_hdr, params={"status": "Pending"}).json()["data"]
    if kyc_queue:
        rev_kyc = client.post(
            f"/api/admin/kyc/{kyc_queue[0]['user_id']}/review",
            headers=ops_hdr,
            json={"decision": "Verified", "moderation_note": "Verified by pytest"},
        )
        assert rev_kyc.status_code == 200
        assert rev_kyc.json()["data"]["kyc_status"] == "Verified"

    # 3. FinanceAdmin creates platform voucher & reviews a Requested ShopPayout
    now = datetime.now()
    pv = client.post(
        "/api/admin/vouchers",
        headers=fin_hdr,
        json={
            "voucher_code": f"PLAT{tag}",
            "discount_mode": "FixedAmount",
            "discount_value": 20000,
            "min_spend": 100000,
            "usage_quota": 100,
            "limit_per_user": 1,
            "valid_start_timestamp": (now - timedelta(days=1)).isoformat(),
            "valid_end_timestamp": (now + timedelta(days=10)).isoformat(),
        },
    )
    assert pv.status_code == 200
    assert pv.json()["data"]["issue_shop_id"] is None
    assert pv.json()["data"]["created_by_admin_id"] == personas["admins"]["FinanceAdmin"]["admin_id"]

    payouts = client.get("/api/admin/payouts", headers=fin_hdr).json()["data"]
    req_payout = next((p for p in payouts if p["payout_status"] == "Requested"), None)
    if req_payout:
        # Missing ExternalTransferRef on Transferred must fail (50142)
        bad_tr = client.post(
            f"/api/admin/payouts/{req_payout['payout_id']}/review",
            headers=fin_hdr,
            json={"decision": "Transferred"},
        )
        assert bad_tr.status_code == 400
        assert bad_tr.json()["errorCode"] == 50142

        ok_tr = client.post(
            f"/api/admin/payouts/{req_payout['payout_id']}/review",
            headers=fin_hdr,
            json={"decision": "Transferred", "external_transfer_ref": f"VCB-{tag}"},
        )
        assert ok_tr.status_code == 200
        assert ok_tr.json()["data"]["payout_status"] == "Transferred"

    # 4. SupportAdmin moderates review (hide then restore) & arbitrates escalated return if present
    revs = client.get("/api/admin/reviews", headers=sup_hdr).json()["data"]
    assert len(revs) >= 1
    rid = revs[0]["review_id"]
    assert client.patch(f"/api/admin/reviews/{rid}/moderate", headers=sup_hdr, json={"is_hidden_by_admin": True}).status_code == 200
    assert client.patch(f"/api/admin/reviews/{rid}/moderate", headers=sup_hdr, json={"is_hidden_by_admin": False}).status_code == 200

    esc = client.get("/api/admin/returns", headers=sup_hdr, params={"status": "EscalatedToAdmin"}).json()["data"]
    if esc:
        arb = client.post(
            f"/api/admin/returns/{esc[0]['return_request_id']}/arbitrate",
            headers=sup_hdr,
            json={"decision": "Rejected", "resolution_note": "Arbitrated cleanly in pytest"},
        )
        assert arb.status_code == 200
        assert arb.json()["data"]["resolution_status"] == "Rejected"

    # 5. SuperAdmin can run SQL Enterprise Analytics & access all role queues
    assert client.get("/api/admin/kyc", headers=super_hdr).status_code == 200
    assert client.get("/api/admin/payouts", headers=super_hdr).status_code == 200
    assert client.get("/api/admin/returns", headers=super_hdr).status_code == 200
    an = client.get("/api/admin/analytics", headers=super_hdr)
    assert an.status_code == 200
    an_data = an.json()["data"]
    assert len(an_data["topRatedProducts"]) >= 1
    assert len(an_data["shopSummary"]) >= 3
    assert len(an_data["categoryRollups"]) >= 3
    assert len(an_data["temporalPriceHistory"]) >= 2
    assert len(an_data["partitionDistribution"]) >= 1

    # 6. Verify zero leaked EXECUTE AS contexts
    health = client.get("/api/health").json()["data"]
    assert health["db_principal"] == "dbo"
