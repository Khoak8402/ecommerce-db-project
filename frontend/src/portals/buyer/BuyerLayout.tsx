import { useState } from 'react'
import { Link, NavLink, Outlet, useNavigate, useSearchParams } from 'react-router'
import { CartProvider, useCart } from './CartContext'

function SearchBox() {
  const [params] = useSearchParams()
  const navigate = useNavigate()
  const [text, setText] = useState(params.get('q') ?? '')

  return (
    <form
      role="search"
      className="flex min-w-60 flex-1 overflow-hidden rounded-md bg-white"
      onSubmit={(e) => {
        e.preventDefault()
        const q = text.trim()
        navigate(q ? `/?q=${encodeURIComponent(q)}` : '/')
      }}
    >
      <input
        type="search"
        aria-label="Search products"
        placeholder="Search phones, hoodies, kettles…"
        className="min-w-0 flex-1 px-3 py-2 text-slate-800 outline-none placeholder:text-slate-500"
        value={text}
        onChange={(e) => setText(e.target.value)}
      />
      <button type="submit" className="px-4 font-medium text-accent hover:bg-accent-soft">
        Search
      </button>
    </form>
  )
}

function Header() {
  const { data: cart } = useCart()
  const [params] = useSearchParams()
  const count = cart?.length ?? 0
  const link = ({ isActive }: { isActive: boolean }) =>
    `rounded px-2 py-1.5 font-medium sm:px-2.5 hover:bg-white/15 ${isActive ? 'bg-white/20' : ''}`

  return (
    <header className="bg-accent text-white">
      <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-x-6 gap-y-3 px-4 py-3">
        <Link to="/" className="flex items-center gap-2 text-xl font-bold">
          <svg width="28" height="28" viewBox="0 0 28 28" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden="true">
            <path d="M9 10.5V9a5 5 0 0 1 10 0v1.5" strokeLinecap="round" />
            <rect x="6" y="10.5" width="16" height="12" rx="2.5" />
          </svg>
          ShopHub
        </Link>
        <SearchBox key={params.get('q') ?? ''} />
        <nav aria-label="Buyer" className="-mx-2 flex flex-wrap sm:mx-0 sm:gap-1">
          <NavLink to="/vouchers" className={link}>
            Vouchers
          </NavLink>
          <NavLink to="/orders" className={link}>
            Orders
          </NavLink>
          <NavLink to="/returns" className={link}>
            Returns
          </NavLink>
          <NavLink to="/account" className={link}>
            Account
          </NavLink>
          <NavLink to="/cart" className={link}>
            Cart
            <span className="ml-1.5 rounded-full bg-white px-1.5 text-xs font-semibold text-accent tabular-nums">{count}</span>
          </NavLink>
        </nav>
      </div>
    </header>
  )
}

export function BuyerLayout() {
  return (
    <CartProvider>
      <Header />
      <main className="mx-auto max-w-7xl px-4 py-6">
        <Outlet />
      </main>
    </CartProvider>
  )
}
