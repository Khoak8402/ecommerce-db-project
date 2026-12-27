import { createContext, useContext, type ReactNode } from 'react'
import type { CartItem } from '../../api/types'
import { useApi } from '../../lib/hooks'

const CartContext = createContext<ReturnType<typeof useApi<CartItem[]>> | null>(null)

export function CartProvider({ children }: { children: ReactNode }) {
  const cart = useApi<CartItem[]>('/api/buyer/cart')
  return <CartContext value={cart}>{children}</CartContext>
}

export function useCart() {
  const cart = useContext(CartContext)
  if (!cart) throw new Error('useCart must be used inside CartProvider')
  return cart
}
