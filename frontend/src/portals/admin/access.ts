import { usePersona } from '../../context/PersonaContext'

type AreaRole = 'OperationsAdmin' | 'CatalogAdmin' | 'FinanceAdmin' | 'SupportAdmin'

/**
 * Which role opens each page. This only drives the menu locks and the overview:
 * SQL Server grants decide, and a refused page shows the database's own error.
 */
export const AREAS: { to: string; label: string; role: AreaRole; about: string }[] = [
  { to: '/admin/sellers', label: 'Sellers', role: 'OperationsAdmin', about: 'Identity checks and shop status' },
  { to: '/admin/flash-sales', label: 'Flash sales', role: 'OperationsAdmin', about: 'Campaigns and shop nominations' },
  { to: '/admin/shipping', label: 'Shipping', role: 'OperationsAdmin', about: 'Carrier rate cards' },
  { to: '/admin/categories', label: 'Categories', role: 'CatalogAdmin', about: 'Category tree and product attributes' },
  { to: '/admin/products', label: 'Products', role: 'CatalogAdmin', about: 'Hide or ban listings' },
  { to: '/admin/vouchers', label: 'Vouchers', role: 'FinanceAdmin', about: 'Platform vouchers' },
  { to: '/admin/payouts', label: 'Payouts', role: 'FinanceAdmin', about: 'Shop withdrawal requests' },
  { to: '/admin/payments', label: 'Payments', role: 'FinanceAdmin', about: 'Payments and refunds ledger' },
  { to: '/admin/returns', label: 'Returns', role: 'SupportAdmin', about: 'Disputes sent by shops' },
  { to: '/admin/reviews', label: 'Reviews', role: 'SupportAdmin', about: 'Hide or restore reviews' },
]

export const DB_ROLES: Record<AreaRole, string> = {
  OperationsAdmin: 'role_operations_admin',
  CatalogAdmin: 'role_catalog_admin',
  FinanceAdmin: 'role_finance_admin',
  SupportAdmin: 'role_support_admin',
}

export function useAdmin() {
  const { list, selection } = usePersona()
  const admin = list?.admins.find((a) => String(a.admin_id) === selection.admin)
  const allowed = (role: AreaRole) => admin?.admin_role === 'SuperAdmin' || admin?.admin_role === role
  return { admin, allowed }
}

/** Names come from the public persona list: most admin roles may not read Seller.Shop. */
export function useShopName() {
  const { list } = usePersona()
  return (shopId: number) => list?.sellers.find((s) => s.shop_id === shopId)?.shop_name ?? `Shop ${shopId}`
}
