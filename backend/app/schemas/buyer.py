"""Pydantic request schemas for Buyer APIs (FR-01 through FR-05)."""

from __future__ import annotations

from datetime import date
from pydantic import BaseModel, Field


class ProfileUpdateReq(BaseModel):
    phone_number: str | None = Field(default=None, max_length=20)
    gender: str | None = Field(default=None, pattern="^(Male|Female|Other)$")
    dob: date | None = None
    profile_img_key: str | None = Field(default=None, max_length=255)


class UserAddressCreateReq(BaseModel):
    country_id: int = 1
    recipient_full_name: str = Field(..., min_length=1, max_length=150)
    phone_number: str = Field(..., min_length=5, max_length=20)
    region_province: str = Field(..., min_length=1, max_length=100)
    district_ward: str = Field(..., min_length=1, max_length=150)
    detail_address: str = Field(..., min_length=1, max_length=300)
    postal_code: str | None = Field(default=None, max_length=20)
    label: str = Field(default="Home", pattern="^(Home|Office|Other)$")
    is_default: bool = False


class UserAddressUpdateReq(BaseModel):
    recipient_full_name: str | None = Field(default=None, max_length=150)
    phone_number: str | None = Field(default=None, max_length=20)
    region_province: str | None = Field(default=None, max_length=100)
    district_ward: str | None = Field(default=None, max_length=150)
    detail_address: str | None = Field(default=None, max_length=300)
    postal_code: str | None = Field(default=None, max_length=20)
    label: str | None = Field(default=None, pattern="^(Home|Office|Other)$")
    is_default: bool | None = None


class PaymentMethodCreateReq(BaseModel):
    method_type: str = Field(..., pattern="^(CreditCard|DebitCard|EWallet|BankAccount)$")
    provider_name: str = Field(..., min_length=1, max_length=60)
    gateway_token: str | None = Field(default=None, max_length=255)
    account_display: str = Field(..., min_length=2, max_length=120)
    holder_name: str | None = Field(default=None, max_length=150)
    expiry_month: int | None = Field(default=None, ge=1, le=12)
    expiry_year: int | None = Field(default=None, ge=2024, le=2099)
    is_default: bool = False


class VoucherClaimReq(BaseModel):
    voucher_code: str = Field(..., min_length=2, max_length=32)


class CartItemUpsertReq(BaseModel):
    variant_id: int
    quantity: int = 1
    is_selected: bool = True


class CartItemPatchReq(BaseModel):
    quantity: int | None = None
    is_selected: bool | None = None


class ShopCheckoutOptionReq(BaseModel):
    shop_id: int
    shipping_method_id: int
    shop_user_voucher_id: int | None = None


class CheckoutReq(BaseModel):
    shipping_address_id: int | None = None
    payment_method_type: str = Field(
        default="EWallet",
        pattern="^(COD|CreditCard|DebitCard|EWallet|BankTransferQR)$",
    )
    user_payment_method_id: int | None = None
    platform_user_voucher_id: int | None = None
    default_shipping_method_id: int | None = None
    shop_options: list[ShopCheckoutOptionReq] | None = None


class PaymentConfirmReq(BaseModel):
    external_transaction_ref: str | None = None


class OrderCancelReq(BaseModel):
    target_status: str = Field(default="Cancelled", pattern="^(Cancelled|Expired)$")
    reason_note: str | None = "Cancelled by buyer"


class ReviewSubmitReq(BaseModel):
    order_item_id: int
    rating: int = Field(..., description="1..5; out-of-range values are validated by SQL SP/CHECK.")
    comment: str | None = Field(default=None, max_length=1000)
    media_keys: list[str] | None = None


class ReturnCreateReq(BaseModel):
    order_item_id: int
    return_quantity: int = 1
    request_type: str = Field(default="ReturnAndRefund", pattern="^(ReturnAndRefund|RefundOnly)$")
    reason_category: str = Field(..., min_length=1, max_length=40)
    description: str = Field(..., min_length=1, max_length=1000)
    requested_refund_amount: float = Field(..., gt=0)
    evidence_media_keys: list[str] | None = None


class SellerKycApplyReq(BaseModel):
    nationality: str = Field(default="Vietnamese", max_length=60)
    legal_full_name: str = Field(..., min_length=2, max_length=150)
    id_type: str = Field(default="CCCD", pattern="^(CCCD|Passport|NationalID)$")
    national_id_number: str = Field(..., min_length=5, max_length=50)
    id_front_img_key: str = Field(default="kyc/front.jpg", max_length=255)
    id_back_img_key: str = Field(default="kyc/back.jpg", max_length=255)
    permanent_address: str = Field(..., min_length=3, max_length=500)
    shop_name: str = Field(..., min_length=2, max_length=150)
    shop_slug: str = Field(..., min_length=2, max_length=150)
    shop_description: str | None = Field(default=None, max_length=1000)
    country_id: int = 1
    warehouse_province: str = Field(..., min_length=1, max_length=100)
    warehouse_district: str = Field(..., min_length=1, max_length=150)
    warehouse_detail: str = Field(..., min_length=1, max_length=300)
    warehouse_phone: str = Field(..., min_length=5, max_length=20)
