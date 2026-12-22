"""Pydantic request schemas for Seller Center APIs (FR-06 through FR-09)."""

from __future__ import annotations

from datetime import datetime
from pydantic import BaseModel, Field


class ShopAddressCreateReq(BaseModel):
    country_id: int = 1
    contact_full_name: str = Field(..., min_length=1, max_length=150)
    phone_number: str = Field(..., min_length=5, max_length=20)
    region_province: str = Field(..., min_length=1, max_length=100)
    district_ward: str = Field(..., min_length=1, max_length=150)
    detail_address: str = Field(..., min_length=1, max_length=300)
    postal_code: str | None = Field(default=None, max_length=20)
    address_label: str = Field(default="Warehouse", max_length=60)
    is_default_pickup: bool = False
    is_default_return: bool = False


class ShopWalletBankUpdateReq(BaseModel):
    payout_bank_name: str = Field(..., min_length=2, max_length=100)
    payout_account_masked: str = Field(..., min_length=4, max_length=32)
    payout_holder_name: str = Field(..., min_length=2, max_length=150)


class ShopStaffAddReq(BaseModel):
    user_id: int
    staff_role: str = Field(..., pattern="^(Owner|Manager|Packer|Finance|Support)$")


class ShopStaffUpdateReq(BaseModel):
    staff_role: str | None = Field(default=None, pattern="^(Owner|Manager|Packer|Finance|Support)$")
    is_active: bool | None = None


class ProductAttributeIn(BaseModel):
    attribute_id: int
    attribute_value: str


class ProductAxisIn(BaseModel):
    group_name: str
    display_order: int | None = None
    values: list[str]


class VariantOptionIn(BaseModel):
    group_name: str
    value_label: str


class ProductVariantIn(BaseModel):
    sku_code: str
    base_price: float
    sale_price: float
    stock_on_hand: int = 0
    weight_grams: int = 100
    dimensions_cm: str | None = None
    variant_img_key: str | None = None
    is_active: bool = True
    options: list[VariantOptionIn] | None = None


class ProductSaveReq(BaseModel):
    category_id: int
    product_title: str = Field(..., min_length=1, max_length=255)
    brand: str | None = Field(default=None, max_length=100)
    thumbnail_img_key: str | None = Field(default=None, max_length=255)
    target_status: str = Field(default="Active", pattern="^(Draft|Active|Hidden)$")
    plain_description_text: str | None = None
    rich_description_json: str | None = None
    full_specs_json: str | None = None
    attributes: list[ProductAttributeIn] | None = None
    axes: list[ProductAxisIn] | None = None
    variants: list[ProductVariantIn]


class StockAdjustReq(BaseModel):
    quantity_delta: int
    transaction_type: str = Field(default="Restock", pattern="^(Restock|ManualAdjust)$")


class ShopVoucherCreateReq(BaseModel):
    voucher_code: str = Field(..., min_length=2, max_length=32)
    discount_mode: str = Field(..., pattern="^(FixedAmount|Percentage|FreeShipping)$")
    discount_value: float = Field(..., ge=0)
    max_discount_cap: float | None = Field(default=None, ge=0)
    min_spend: float = Field(default=0, ge=0)
    usage_quota: int = Field(..., gt=0)
    limit_per_user: int = Field(default=1, gt=0)
    valid_start_timestamp: datetime
    valid_end_timestamp: datetime


class ShopVoucherUpdateReq(BaseModel):
    is_active: bool | None = None
    usage_quota: int | None = Field(default=None, gt=0)


class FlashSaleNominateReq(BaseModel):
    campaign_id: int
    variant_id: int
    flash_price: float = Field(..., gt=0)
    allocated_stock: int = Field(..., gt=0)
    limit_per_user: int = Field(default=1, gt=0)


class SubOrderAdvanceReq(BaseModel):
    to_status: str = Field(..., pattern="^(Packed|Shipped|Delivered)$")
    tracking_number: str | None = Field(default=None, max_length=80)


class ReviewReplyReq(BaseModel):
    seller_reply: str = Field(..., min_length=1, max_length=1000)


class SellerReturnRespondReq(BaseModel):
    action: str = Field(..., pattern="^(AwaitingReturnShipment|Approved|EscalatedToAdmin)$")
    approved_refund_amount: float | None = Field(default=None, gt=0)
    resolution_note: str | None = Field(default=None, max_length=500)
    refund_method_type: str = Field(default="OriginalMethod", pattern="^(OriginalMethod|BankTransfer|EWallet)$")
    refund_destination_note: str | None = Field(default=None, max_length=200)


class PayoutRequestReq(BaseModel):
    payout_amount: float = Field(..., gt=0)
    expected_row_version: str | None = Field(
        default=None,
        description="Optional hex ROWVERSION (e.g. '0x00000000000007D1') for optimistic concurrency check.",
    )
