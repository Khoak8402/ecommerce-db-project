import { NavLink } from 'react-router'
import { useTraces } from '../api/traceLog'
import { sellerKey, usePersona, type Portal } from '../context/PersonaContext'
import { humanize } from '../lib/format'

const PORTALS: { portal: Portal; to: string; label: string }[] = [
  { portal: 'buyer', to: '/', label: 'Buyer' },
  { portal: 'seller', to: '/seller', label: 'Seller' },
  { portal: 'admin', to: '/admin', label: 'Admin' },
]

function PersonaSelect() {
  const { list, portal, selection, select } = usePersona()
  if (!list) return null

  const staffIds = new Set(list.sellers.map((s) => s.user_id))
  const buyerOption = (b: (typeof list.buyers)[number]) => (
    <option key={b.user_id} value={b.user_id}>
      {b.user_name}
    </option>
  )

  return (
    <label className="flex items-center gap-2">
      <span className="text-slate-400">Acting as</span>
      <select
        className="max-w-60 rounded-md border border-slate-600 bg-slate-800 px-2 py-1.5 text-white"
        value={selection[portal]}
        onChange={(e) => select(portal, e.target.value)}
      >
        {portal === 'buyer' && (
          <>
            <optgroup label="Buyers">{list.buyers.filter((b) => !staffIds.has(b.user_id)).map(buyerOption)}</optgroup>
            <optgroup label="Shop staff shopping as buyers">
              {list.buyers.filter((b) => staffIds.has(b.user_id)).map(buyerOption)}
            </optgroup>
          </>
        )}
        {portal === 'seller' &&
          list.sellers.map((s) => (
            <option key={sellerKey(s)} value={sellerKey(s)}>
              {s.user_name} · {s.staff_role} · {s.shop_name}
            </option>
          ))}
        {portal === 'admin' &&
          list.admins.map((a) => (
            <option key={a.admin_id} value={a.admin_id}>
              {humanize(a.admin_role)} · {a.full_name}
            </option>
          ))}
      </select>
    </label>
  )
}

export function PortalBar({
  schemaOn,
  onSchemaChange,
  traceOpen,
  onTraceToggle,
}: {
  schemaOn: boolean
  onSchemaChange: (on: boolean) => void
  traceOpen: boolean
  onTraceToggle: () => void
}) {
  const { portal } = usePersona()
  const traces = useTraces()

  return (
    <div className="bg-slate-900 text-slate-200">
      <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-x-5 gap-y-2 px-4 py-2">
        <nav aria-label="Portals" className="flex rounded-md bg-slate-800 p-0.5">
          {PORTALS.map((p) => (
            <NavLink
              key={p.portal}
              to={p.to}
              aria-current={portal === p.portal ? 'page' : undefined}
              className={`rounded px-3 py-1 font-medium ${portal === p.portal ? 'bg-accent text-white' : 'text-slate-300 hover:text-white'}`}
            >
              {p.label}
            </NavLink>
          ))}
        </nav>
        <PersonaSelect />
        <div className="ml-auto flex items-center gap-4">
          <label className="flex items-center gap-1.5">
            <input type="checkbox" checked={schemaOn} onChange={(e) => onSchemaChange(e.target.checked)} />
            Schema badges
          </label>
          <button
            type="button"
            aria-expanded={traceOpen}
            onClick={onTraceToggle}
            className="rounded-md border border-slate-600 px-3 py-1 hover:bg-slate-800"
          >
            SQL trace <span className="text-sky-300 tabular-nums">{traces.length}</span>
          </button>
        </div>
      </div>
    </div>
  )
}
