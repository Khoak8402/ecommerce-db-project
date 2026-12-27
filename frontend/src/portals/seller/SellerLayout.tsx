import { NavLink, Outlet } from 'react-router'
import { Empty } from '../../components/ui'
import { useStaff } from './staff'

const PAGES = [
  { to: '/seller', label: 'Overview', end: true },
  { to: '/seller/orders', label: 'Orders' },
  { to: '/seller/products', label: 'Products' },
  { to: '/seller/promotions', label: 'Promotions' },
  { to: '/seller/returns', label: 'Returns' },
  { to: '/seller/reviews', label: 'Reviews' },
  { to: '/seller/wallet', label: 'Wallet' },
  { to: '/seller/shop', label: 'Shop' },
]

export function SellerLayout() {
  const { staff } = useStaff()

  return (
    <>
      <header className="bg-accent text-white">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-x-6 gap-y-3 px-4 py-3">
          <p className="text-xl font-bold">{staff?.shop_name ?? 'Seller Center'}</p>
          <nav aria-label="Seller Center" className="-mx-2 flex flex-wrap sm:mx-0 sm:gap-1">
            {PAGES.map(({ to, label, end }) => (
              <NavLink
                key={to}
                to={to}
                end={end}
                className={({ isActive }) => `rounded px-2 py-1.5 font-medium sm:px-2.5 hover:bg-white/15 ${isActive ? 'bg-white/20' : ''}`}
              >
                {label}
              </NavLink>
            ))}
          </nav>
        </div>
      </header>
      <main className="mx-auto max-w-7xl px-4 py-6">
        {staff ? <Outlet /> : <Empty title="No shop staff yet">Apply to open a shop from a buyer's account page.</Empty>}
      </main>
    </>
  )
}
