import type { ShippingMethod, VoucherTerms } from '../api/types'

/**
 * Previews of the arithmetic in Ordering.usp_Checkout, shown before the order is placed.
 * The stored procedure stays authoritative; keep these in step with sql/03_stored_procedures.sql.
 */

const round2 = (n: number) => Math.round(n * 100) / 100

export const shippingFee = (method: ShippingMethod, weightGrams: number) =>
  method.base_fee + Math.ceil(weightGrams / 1000) * method.fee_per_kg

export function voucherDiscount(
  voucher: VoucherTerms,
  amounts: { merchandise: number; shipping: number; /** Upper limit for a fixed-amount voucher. */ fixedLimit: number },
): number {
  const { discount_mode: mode, discount_value: value, max_discount_cap: cap } = voucher
  if (mode === 'FixedAmount') return Math.min(value, amounts.fixedLimit)
  if (mode === 'Percentage') return Math.min(round2((amounts.merchandise * value) / 100), cap ?? Infinity)
  return Math.min(value === 0 && cap !== null ? cap : value, amounts.shipping)
}
