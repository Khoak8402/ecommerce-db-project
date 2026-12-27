import type { VoucherTerms } from '../api/types'
import { formatVnd } from './format'

export function describeVoucher({ discount_mode, discount_value, max_discount_cap }: Pick<VoucherTerms, 'discount_mode' | 'discount_value' | 'max_discount_cap'>): string {
  const cap = max_discount_cap !== null ? ` up to ${formatVnd(max_discount_cap)}` : ''
  if (discount_mode === 'Percentage') return `${discount_value}% off${cap}`
  if (discount_mode === 'FreeShipping') {
    return `${formatVnd(discount_value === 0 && max_discount_cap !== null ? max_discount_cap : discount_value)} off shipping`
  }
  return `${formatVnd(discount_value)} off`
}
