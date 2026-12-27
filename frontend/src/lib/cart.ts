import type { CartItem } from '../api/types'

export function groupByShop(items: CartItem[]) {
  const shops = new Map<number, { shopId: number; shopName: string; items: CartItem[] }>()
  for (const item of items) {
    const group = shops.get(item.shop_id)
    if (group) group.items.push(item)
    else shops.set(item.shop_id, { shopId: item.shop_id, shopName: item.shop_name, items: [item] })
  }
  return [...shops.values()]
}

export const sumLines = (items: CartItem[]) => items.reduce((total, i) => total + i.line_subtotal, 0)
