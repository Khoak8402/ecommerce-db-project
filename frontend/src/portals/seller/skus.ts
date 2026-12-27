import type { SellerProductDetail, SellerVariant } from '../../api/types'

export interface Axis {
  /** Set when the axis exists in the database, where it can no longer be renamed or removed. */
  savedId: number | null
  name: string
  values: string[]
  savedValues: string[]
}

export interface SkuDraft {
  onSale: boolean
  sku: string
  basePrice: string
  salePrice: string
  weight: string
  /** Opening stock of a new SKU. Existing SKUs change stock through usp_AdjustVariantStock. */
  stock: string
}

export const MAX_AXES = 3
export const MAX_SKUS = 100
export const EMPTY_SKU: SkuDraft = { onSale: true, sku: '', basePrice: '', salePrice: '', weight: '', stock: '0' }

export const comboKey = (combo: string[]) => JSON.stringify(combo)

/** Every combination of axis values. A product without axes has one empty combination. */
export const combinations = (axes: Axis[]): string[][] =>
  axes.reduce<string[][]>((rows, axis) => rows.flatMap((row) => axis.values.map((value) => [...row, value])), [[]])

export function readAxes(detail: SellerProductDetail): Axis[] {
  const axes = new Map<number, Axis>()
  for (const row of detail.axesRows) {
    const axis = axes.get(row.option_group_id) ?? { savedId: row.option_group_id, name: row.group_name, values: [], savedValues: [] }
    axis.values.push(row.value_label)
    axis.savedValues.push(row.value_label)
    axes.set(row.option_group_id, axis)
  }
  return [...axes.values()]
}

/** Saved variants by combination, decoded from combination_key ("1-3" lists option value IDs). */
export function readVariants(detail: SellerProductDetail): Map<string, SellerVariant> {
  const axisIds = [...new Set(detail.axesRows.map((r) => r.option_group_id))]
  const variants = new Map<string, SellerVariant>()
  for (const variant of detail.variants) {
    const ids = variant.combination_key === 'DEFAULT' ? [] : variant.combination_key.split('-').map(Number)
    const rows = detail.axesRows.filter((r) => ids.includes(r.option_value_id))
    const combo = axisIds.flatMap((id) => rows.filter((r) => r.option_group_id === id).map((r) => r.value_label))
    if (combo.length === axisIds.length) variants.set(comboKey(combo), variant)
  }
  return variants
}

export const draftOf = (v: SellerVariant): SkuDraft => ({
  onSale: v.is_active,
  sku: v.sku_code,
  basePrice: String(v.base_price),
  salePrice: String(v.sale_price),
  weight: String(v.weight_grams),
  stock: String(v.stock_on_hand),
})
