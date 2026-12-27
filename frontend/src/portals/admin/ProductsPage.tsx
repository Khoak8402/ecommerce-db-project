import { useState } from 'react'
import type { AdminProduct } from '../../api/types'
import { Empty, PageTitle, StatusBadge } from '../../components/ui'
import { formatNumber, formatVnd } from '../../lib/format'
import { useApi } from '../../lib/hooks'
import { useShopName } from './access'
import { DecisionDialog, type Decision } from './DecisionDialog'
import { LoadState } from './LoadState'

const LIMIT = 100
const FILTERS = ['', 'Active', 'Hidden', 'Banned', 'Draft']

const ACTIONS = {
  Active: { label: 'Make active', done: 'Product is active', effect: 'Buyers will be able to find and order it.' },
  Hidden: { label: 'Hide', done: 'Product hidden', effect: "Buyers won't see it in the store. The seller can publish it again; ban it to stop that." },
  Banned: { label: 'Ban', done: 'Product banned', effect: 'It is removed from the store for breaking the rules.' },
}
type Target = keyof typeof ACTIONS

const NEXT: Record<string, Target[]> = { Active: ['Hidden', 'Banned'], Hidden: ['Active', 'Banned'], Banned: ['Active'] }

const moderate = (p: AdminProduct, status: Target): Decision => {
  const { label, done, effect } = ACTIONS[status]
  return {
    title: `${label}: ${p.product_title}`,
    submit: label,
    success: done,
    path: `/api/admin/products/${p.product_id}/moderate`,
    method: 'PATCH',
    body: { status },
    text: { key: 'moderation_note', label: 'Reason shown to the seller', required: status !== 'Active', maxLength: 500 },
    children: <p>{effect}</p>,
  }
}

export function ProductsPage() {
  const [status, setStatus] = useState('')
  const query = useApi<AdminProduct[]>(`/api/admin/products?limit=${LIMIT}${status && `&status=${status}`}`)
  const shopName = useShopName()
  const [decision, setDecision] = useState<Decision | null>(null)
  const { data } = query

  return (
    <>
      <PageTitle badge="Catalog.Product (status, moderation_note)">Products</PageTitle>
      <div role="group" aria-label="Filter by status" className="mb-4 flex flex-wrap gap-2">
        {FILTERS.map((f) => (
          <button key={f} type="button" aria-pressed={status === f} className={`btn btn-sm ${status === f ? 'btn-soft' : 'btn-secondary'}`} onClick={() => setStatus(f)}>
            {f || 'All'}
          </button>
        ))}
      </div>
      <LoadState query={query} />
      {data?.length === 0 && <Empty title="No products with this status" />}
      {!!data?.length && (
        <div className="card relative overflow-x-auto">
          <table className="data-table">
            <thead>
              <tr>
                <th>Product</th>
                <th>Shop</th>
                <th className="text-right">From</th>
                <th className="text-right">Sold</th>
                <th>Status</th>
                <th>
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {data.map((p) => (
                <tr key={p.product_id}>
                  <td className="min-w-56">
                    <p className="font-medium">{p.product_title}</p>
                    {p.moderation_note && <p className="text-xs text-slate-500">{p.moderation_note}</p>}
                  </td>
                  <td className="whitespace-nowrap">{shopName(p.shop_id)}</td>
                  <td className="text-right whitespace-nowrap tabular-nums">{formatVnd(p.min_display_price)}</td>
                  <td className="text-right tabular-nums">{formatNumber(p.total_sold_count)}</td>
                  <td>
                    <StatusBadge status={p.status} />
                  </td>
                  <td className="space-x-2 text-right whitespace-nowrap">
                    {NEXT[p.status]?.map((target) => (
                      <button
                        key={target}
                        type="button"
                        className={`btn btn-sm ${target === 'Banned' ? 'btn-danger' : 'btn-secondary'}`}
                        onClick={() => setDecision(moderate(p, target))}
                      >
                        {ACTIONS[target].label}
                      </button>
                    ))}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {data?.length === LIMIT && <p className="mt-3 text-slate-600">Showing the newest {LIMIT} products.</p>}
      {decision && <DecisionDialog decision={decision} onClose={() => setDecision(null)} onSaved={query.reload} />}
    </>
  )
}
