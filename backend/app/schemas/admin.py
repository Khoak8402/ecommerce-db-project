"""Pydantic request schemas for Admin Console APIs (FR-10 and FR-11)."""

from __future__ import annotations

from datetime import datetime
from pydantic import BaseModel, Field


class CategoryCreateReq(BaseModel):
    parent_category_id: int | None = None
    category_name: str = Field(..., min_length=1, max_length=120)
    illustration_img_key: str | None = Field(default=None, max_length=255)


class CategoryUpdateReq(BaseModel):
    category_name: str | None = Field(default=None, min_length=1, max_length=120)
    illustration_img_key: str | None = Field(default=None, max_length=255)
    is_active: bool | None = None


class CategoryAttributeCreateReq(BaseModel):
    category_id: int
    attribute_code: str = Field(..., min_length=1, max_length=60)
    attribute_name: str = Field(..., min_length=1, max_length=120)
    data_type: str = Field(..., pattern="^(Text|Number|Bool|Enum)$")
    unit: str | None = Field(default=None, max_length=30)
    allowed_values: list[str] | None = None
    is_required: bool = False
    is_filterable: bool = True


class ProductModerateReq(BaseModel):
    status: str = Field(..., pattern="^(Active|Hidden|Banned)$")
    moderation_note: str | None = Field(default=None, max_length=500)


class KycReviewReq(BaseModel):
    decision: str = Field(..., pattern="^(Verified|Rejected)$")
    moderation_note: str | None = Field(default=None, max_length=500)


class ShopModerateReq(BaseModel):
    status: str = Field(..., pattern="^(Active|Vacation|Suspended)$")
    moderation_note: str | None = Field(default=None, max_length=500)


class FlashCampaignCreateReq(BaseModel):
    campaign_name: str = Field(..., min_length=1, max_length=150)
    start_time: datetime
    end_time: datetime
    status: str = Field(default="Scheduled", pattern="^(Scheduled|Active|Ended|Cancelled)$")


class FlashCampaignUpdateReq(BaseModel):
    status: str = Field(..., pattern="^(Scheduled|Active|Ended|Cancelled)$")


class FlashItemApprovalReq(BaseModel):
    approval_status: str = Field(..., pattern="^(Approved|Rejected)$")


class ShippingMethodCreateReq(BaseModel):
    carrier_name: str = Field(..., min_length=1, max_length=80)
    service_tier: str = Field(..., pattern="^(Instant|Express|Standard|Bulky)$")
    base_fee: float = Field(..., ge=0)
    fee_per_kg: float = Field(..., ge=0)
    max_weight_grams: int = Field(..., gt=0)
    supports_cod: bool = True


class ShippingMethodUpdateReq(BaseModel):
    base_fee: float | None = Field(default=None, ge=0)
    fee_per_kg: float | None = Field(default=None, ge=0)
    max_weight_grams: int | None = Field(default=None, gt=0)
    supports_cod: bool | None = None
    is_active: bool | None = None


class PlatformVoucherCreateReq(BaseModel):
    voucher_code: str = Field(..., min_length=2, max_length=32)
    discount_mode: str = Field(..., pattern="^(FixedAmount|Percentage|FreeShipping)$")
    discount_value: float = Field(..., ge=0)
    max_discount_cap: float | None = Field(default=None, ge=0)
    min_spend: float = Field(default=0, ge=0)
    usage_quota: int = Field(..., gt=0)
    limit_per_user: int = Field(default=1, gt=0)
    valid_start_timestamp: datetime
    valid_end_timestamp: datetime


class PayoutReviewReq(BaseModel):
    decision: str = Field(..., pattern="^(Approved|Transferred|Rejected)$")
    external_transfer_ref: str | None = Field(default=None, max_length=100)


class ReturnArbitrateReq(BaseModel):
    decision: str = Field(..., pattern="^(Approved|Rejected)$")
    approved_refund_amount: float | None = Field(default=None, gt=0)
    resolution_note: str | None = Field(default=None, max_length=500)
    refund_method_type: str = Field(default="OriginalMethod", pattern="^(OriginalMethod|BankTransfer|EWallet)$")
    refund_destination_note: str | None = Field(default=None, max_length=200)


class ReviewModerateReq(BaseModel):
    is_hidden_by_admin: bool
