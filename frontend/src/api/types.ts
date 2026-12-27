/** Shapes returned by the FastAPI backend (backend/app/routers). Field names mirror SQL columns. */

export interface Trace {
  action: string
  sql: string
  durationMs: number
}

// ---- Personas -------------------------------------------------------------

export interface BuyerPersona {
  user_id: number
  user_name: string
  email_address: string
  kyc_status: string | null
}

export interface SellerPersona {
  shop_id: number
  shop_name: string
  shop_status: string
  user_id: number
  user_name: string
  staff_role: string
}

export interface AdminPersona {
  admin_id: number
  employee_code: string
  full_name: string
  admin_role: string
}

export interface Country {
  country_id: number
  country_name: string
}

export interface PersonaList {
  buyers: BuyerPersona[]
  sellers: SellerPersona[]
  admins: AdminPersona[]
  countries: Country[]
}

// ---- Catalog --------------------------------------------------------------

export interface Category {
  category_id: number
  parent_category_id: number | null
  category_name: string
  /** Depth in the HIERARCHYID tree; 1 is a top-level category. */
  level: number
}

export interface CategoryAttribute {
  attribute_id: number
  attribute_name: string
  data_type: 'Text' | 'Number' | 'Bool' | 'Enum'
  unit: string | null
  allowed_values_json: string | null
  is_required: boolean
}

export interface ProductSummary {
  product_id: number
  product_title: string
  thumbnail_img_key: string | null
  min_display_price: number
  total_sold_count: number
  ship_from_province: string | null
  review_count: number
  avg_rating: number | null
  shop_name: string | null
}

export interface FlashItem {
  flash_item_id: number
  product_id: number
  product_title: string
  thumbnail_img_key: string | null
  option_summary: string | null
  base_price: number
  flash_price: number
  allocated_stock: number
  sold_count: number
  remaining_flash_stock: number
}

export interface FlashCampaign {
  campaign_id: number
  campaign_name: string
  start_time: string
  end_time: string
  items: FlashItem[]
}

export interface ProductVariant {
  variant_id: number
  sku_code: string
  option_summary: string | null
  variant_img_key: string | null
  base_price: number
  sale_price: number
  available_stock: number
  weight_grams: number
  is_active: boolean
  flash_item_id: number | null
  flash_price: number | null
  flash_allocated_stock: number | null
  flash_sold_count: number | null
  flash_limit_per_user: number | null
  options: { group_name: string; option_value_id: number; value_label: string }[]
}

export interface ProductAxis {
  option_group_id: number
  group_name: string
  values: { option_value_id: number; value_label: string }[]
}

export interface PriceHistoryRow {
  variant_id: number
  base_price: number
  sale_price: number
  valid_from: string
  valid_to: string
}

export interface ProductReview {
  review_id: number
  rating: number
  comment: string | null
  seller_reply: string | null
  created_timestamp: string
  option_summary: string | null
  buyer_name: string
}

export interface ProductDetail {
  product: {
    product_id: number
    shop_id: number
    shop_name: string
    category_id: number
    category_name: string
    product_title: string
    brand: string | null
    thumbnail_img_key: string | null
    min_display_price: number
    total_sold_count: number
    status: string
    ship_from_province: string | null
    review_count: number
    avg_rating: number | null
    rich_description_json: string | null
    plain_description_text: string | null
  }
  media: { media_id: number; media_key: string }[]
  attributes: { attribute_id: number; attribute_name: string; attribute_value: string; unit: string | null }[]
  axes: ProductAxis[]
  variants: ProductVariant[]
  priceHistory: PriceHistoryRow[]
  reviews: ProductReview[]
}

export interface ShippingMethod {
  shipping_method_id: number
  carrier_name: string
  service_tier: string
  base_fee: number
  fee_per_kg: number
  max_weight_grams: number
  supports_cod: boolean
}

// ---- Buyer ----------------------------------------------------------------

export interface CartItem {
  variant_id: number
  quantity: number
  is_selected: boolean
  product_id: number
  product_title: string
  thumbnail_img_key: string | null
  shop_id: number
  shop_name: string
  sku_code: string
  option_summary: string | null
  base_price: number
  flash_item_id: number | null
  effective_unit_price: number
  line_subtotal: number
  available_stock: number
  weight_grams: number
}

export type DiscountMode = 'FixedAmount' | 'Percentage' | 'FreeShipping'

export interface VoucherTerms {
  voucher_id: number
  voucher_code: string
  issue_shop_id: number | null
  shop_name: string | null
  discount_mode: DiscountMode
  discount_value: number
  max_discount_cap: number | null
  min_spend: number
}

export interface AvailableVoucher extends VoucherTerms {
  usage_quota: number
  used_count: number
  limit_per_user: number
  valid_end_timestamp: string
}

export interface ClaimedVoucher extends VoucherTerms {
  user_voucher_id: number
  usage_status: string
  claimed_timestamp: string
  used_timestamp: string | null
}

export interface VoucherList {
  available: AvailableVoucher[]
  claimed: ClaimedVoucher[]
}

export interface Address {
  address_id: number
  country_id: number
  country_name: string
  recipient_full_name: string
  phone_number: string
  region_province: string
  district_ward: string
  detail_address: string
  postal_code: string | null
  label: string
  is_default: boolean
}

export type SavedMethodType = 'CreditCard' | 'DebitCard' | 'EWallet' | 'BankAccount'

export interface SavedPaymentMethod {
  user_payment_method_id: number
  method_type: SavedMethodType
  provider_name: string
  account_display: string
  expiry_month: number | null
  expiry_year: number | null
  is_default: boolean
}

export interface ProfileResponse {
  profile: {
    user_id: number
    user_name: string
    email_address: string
    phone_number: string | null
    gender: string | null
    dob: string | null
    legal_full_name: string | null
    kyc_status: string | null
  }
  shops: { shop_id: number; shop_name: string; status: string; staff_role: string }[]
}

export interface OrderItem {
  order_item_id: number
  variant_id: number
  quantity: number
  snapshot_product_title: string
  snapshot_option_summary: string | null
  snapshot_sku_code: string
  unit_price_at_purchase: number
  line_total: number
  review_id: number | null
  review_rating: number | null
}

export interface SubOrder {
  suborder_id: number
  shop_name: string
  merchandise_subtotal: number
  shipping_fee: number
  shop_discount_amount: number
  allocated_platform_discount: number
  buyer_paid_subtotal: number
  order_status: string
  tracking_number: string | null
  shipping_address_snapshot_json: string
  items: OrderItem[]
  statusLogs: {
    log_id: number
    to_status: string
    actor_type: string
    reason_note: string | null
    changed_timestamp: string
  }[]
}

export interface Payment {
  payment_id: number
  suborder_id: number | null
  payment_method_type: string
  provider_name: string | null
  payment_amount: number
  payment_status: string
}

export interface FullOrder {
  full_order_id: number
  total_merchandise_amount: number
  total_shipping_fee: number
  total_shop_discount: number
  total_platform_discount: number
  final_payable_amount: number
  payment_method_type: string
  payment_status: string
  checkout_timestamp: string
  subOrders: SubOrder[]
  payments: Payment[]
}

export interface ReturnRequest {
  return_request_id: number
  order_item_id: number
  suborder_id: number
  shop_name: string
  snapshot_product_title: string
  return_quantity: number
  request_type: string
  reason_category: string
  description: string
  requested_refund_amount: number
  approved_refund_amount: number | null
  resolution_status: string
  resolution_note: string | null
  created_timestamp: string
  refund_amount: number | null
  refund_status: string | null
}

// ---- Seller Center --------------------------------------------------------

export interface ShopWallet {
  available_balance: number
  payout_bank_name: string | null
  payout_account_masked: string | null
  payout_holder_name: string | null
  /** Hex ROWVERSION, sent back with a payout request to detect concurrent changes. */
  row_version: string
}

export interface ShopPayout {
  payout_id: number
  requested_by_user_id: number
  payout_amount: number
  external_transfer_ref: string | null
  payout_status: string
  requested_timestamp: string
  processed_timestamp: string | null
}

/** `walletVisible` is false when row-level security returns no wallet row for this staff member. */
export interface WalletResponse {
  walletVisible: boolean
  wallet: ShopWallet | null
  payouts: ShopPayout[]
}

export interface SellerDashboard {
  shop: {
    shop_id: number
    shop_name: string
    shop_slug: string
    description: string | null
    status: string
    moderation_note: string | null
    joined_date: string
  }
  productCount: number
  curatedProductCount: number
  orderStatusCounts: Record<string, number>
  walletVisible: boolean
  wallet: ShopWallet | null
}

export interface SellerProductRow {
  product_id: number
  category_name: string
  product_title: string
  thumbnail_img_key: string | null
  min_display_price: number
  total_sold_count: number
  status: string
  moderation_note: string | null
  active_sku_count: number
  available_stock: number
}

export interface SellerVariant {
  variant_id: number
  sku_code: string
  option_summary: string | null
  /** Option value IDs in ascending order joined by "-", or "DEFAULT". */
  combination_key: string
  base_price: number
  sale_price: number
  stock_on_hand: number
  stock_reserved: number
  weight_grams: number
  is_active: boolean
}

export interface SellerProductDetail {
  product: {
    product_id: number
    category_id: number
    product_title: string
    brand: string | null
    thumbnail_img_key: string | null
    status: string
    moderation_note: string | null
    rich_description_json: string | null
    plain_description_text: string | null
  }
  attributes: { attribute_id: number; attribute_value: string }[]
  axesRows: { option_group_id: number; group_name: string; option_value_id: number; value_label: string }[]
  variants: SellerVariant[]
}

export interface ShopVoucher {
  voucher_id: number
  voucher_code: string
  discount_mode: DiscountMode
  discount_value: number
  max_discount_cap: number | null
  min_spend: number
  usage_quota: number
  used_count: number
  limit_per_user: number
  valid_start_timestamp: string
  valid_end_timestamp: string
  is_active: boolean
}

export interface FlashNominations {
  campaigns: { campaign_id: number; campaign_name: string; start_time: string; end_time: string; status: string }[]
  nominations: {
    flash_item_id: number
    campaign_name: string
    product_id: number
    product_title: string
    sku_code: string
    sale_price: number
    flash_price: number
    allocated_stock: number
    sold_count: number
    limit_per_user: number
    approval_status: string
  }[]
}

export interface SellerOrder {
  suborder_id: number
  full_order_id: number
  order_timestamp: string
  shipping_method_id: number
  merchandise_subtotal: number
  shipping_fee: number
  shop_discount_amount: number
  allocated_platform_discount: number
  buyer_paid_subtotal: number
  commission_rate_snapshot: number
  net_seller_payout: number
  settlement_status: string
  order_status: string
  tracking_number: string | null
  shipping_address_snapshot_json: string
  items: Omit<OrderItem, 'review_id' | 'review_rating'>[]
  statusLogs: SubOrder['statusLogs']
}

export interface SellerReview {
  review_id: number
  suborder_id: number
  snapshot_product_title: string
  snapshot_sku_code: string
  rating: number
  comment: string | null
  seller_reply: string | null
  is_hidden_by_admin: boolean
  created_timestamp: string
}

export interface SellerReturn {
  return_request_id: number
  suborder_id: number
  snapshot_product_title: string
  snapshot_sku_code: string
  return_quantity: number
  request_type: string
  reason_category: string
  description: string
  requested_refund_amount: number
  approved_refund_amount: number | null
  resolution_status: string
  resolution_note: string | null
  created_timestamp: string
}

export interface ShopAddress {
  shop_address_id: number
  country_id: number
  contact_full_name: string
  phone_number: string
  region_province: string
  district_ward: string
  detail_address: string
  address_label: string
  is_default_pickup: boolean
  is_default_return: boolean
}

export interface ShopStaff {
  user_id: number
  user_name: string | null
  email_address: string | null
  staff_role: string
  is_active: boolean
}

// ---- Admin Console --------------------------------------------------------

export interface AdminCategory extends Category {
  /** HIERARCHYID as text, e.g. "/1/2/". */
  path: string
  is_active: boolean
}

export interface AdminAttribute extends CategoryAttribute {
  category_id: number
  attribute_code: string
  is_filterable: boolean
}

export interface AdminProduct {
  product_id: number
  shop_id: number
  category_id: number
  product_title: string
  brand: string | null
  min_display_price: number
  total_sold_count: number
  status: string
  moderation_note: string | null
}

export interface KycRecord {
  user_id: number
  nationality: string
  legal_full_name: string
  id_type: string
  national_id_number: string
  id_front_img_key: string | null
  id_back_img_key: string | null
  permanent_address: string | null
  kyc_status: string
  verified_timestamp: string | null
}

export interface AdminShop {
  shop_id: number
  shop_name: string
  shop_slug: string
  status: string
  moderation_note: string | null
  joined_date: string
}

export interface AdminCampaign {
  campaign_id: number
  campaign_name: string
  start_time: string
  end_time: string
  status: string
}

export interface AdminFlashItem {
  flash_item_id: number
  campaign_id: number
  variant_id: number
  flash_price: number
  allocated_stock: number
  sold_count: number
  limit_per_user: number
  approval_status: string
}

export interface AdminFlashSales {
  campaigns: AdminCampaign[]
  items: AdminFlashItem[]
}

export interface AdminShippingMethod extends ShippingMethod {
  is_active: boolean
}

export interface AdminVoucher extends ShopVoucher {
  /** Null for a platform voucher created by an admin. */
  issue_shop_id: number | null
}

export interface AdminPayout extends ShopPayout {
  shop_id: number
  available_balance: number
  payout_bank_name: string | null
  payout_account_masked: string | null
}

export interface AdminPayments {
  payments: (Payment & { full_order_id: number; external_transaction_ref: string | null; created_timestamp: string })[]
  refunds: {
    refund_id: number
    suborder_id: number | null
    refund_method_type: string
    refund_destination_note: string | null
    trigger_type: string
    refund_amount: number
    refund_status: string
    created_timestamp: string
  }[]
}

export interface AdminReturn extends SellerReturn {
  shop_id: number
}

export interface AdminReview extends SellerReview {
  shop_id: number
}

export interface AdminAnalytics {
  topRatedProducts: { product_id: number; product_title: string; review_count: number; avg_rating: number }[]
  shopSummary: {
    shop_id: number
    shop_name: string
    status: string
    review_count: number
    avg_rating: number | null
    available_balance: number
  }[]
  categoryRollups: { root_category: string; product_count: number; active_count: number }[]
  temporalPriceHistory: (PriceHistoryRow & { sku_code: string })[]
  partitionDistribution: { partition_number: number; suborder_count: number; min_ts: string; max_ts: string }[]
}
