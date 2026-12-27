import { NavLink, Outlet } from 'react-router'
import { Empty } from '../../components/ui'
import { AREAS, useAdmin } from './access'

const PAGES = [{ to: '/admin', label: 'Overview', role: null }, ...AREAS, { to: '/admin/analytics', label: 'Analytics', role: null }]

export function AdminLayout() {
  const { admin, allowed } = useAdmin()

  return (
    <>
      <header className="bg-accent text-white">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-x-6 gap-y-2 px-4 py-3">
          <p className="text-xl font-bold">Admin Console</p>
          <nav aria-label="Admin Console" className="-mx-2 flex flex-wrap sm:gap-1">
            {PAGES.map(({ to, label, role }) => (
              <NavLink
                key={to}
                to={to}
                end={to === '/admin'}
                className={({ isActive }) => `rounded px-2 py-1.5 font-medium hover:bg-white/15 ${isActive ? 'bg-white/20' : ''}`}
              >
                {label}
                {role && !allowed(role) && (
                  <span role="img" aria-label="locked" className="ml-1 text-xs">
                    🔒
                  </span>
                )}
              </NavLink>
            ))}
          </nav>
        </div>
      </header>
      <main className="mx-auto max-w-7xl px-4 py-6">{admin ? <Outlet /> : <Empty title="No active admin accounts" />}</main>
    </>
  )
}
