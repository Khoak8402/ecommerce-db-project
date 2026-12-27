import { useState } from 'react'
import { Link } from 'react-router'
import type { SellerProductRow } from '../../api/types'
import { ProductArt } from '../../components/ProductArt'
import { Empty, ErrorPanel, Loading, PageTitle, StatusBadge } from '../../components/ui'
import { formatNumber, formatVnd } from '../../lib/format'
import { useApi } from '../../lib/hooks'
import { useStaff } from './staff'

const LIMIT = 200

export function ProductsPage() {
  const [benchmark, setBenchmark] = useState(false)
  const { data, error, loading, reload } = useApi<SellerProductRow[]>(`/api/seller/products?limit=${LIMIT}&includeBench=${benchmark}`)
  const { can } = useStaff()

  return (
    <>
      <div className="flex flex-wrap items-start gap-x-6 gap-y-2">
        <PageTitle badge="Catalog.Product">Products</PageTitle>
        <label className="flex items-center gap-1.5 py-1 text-slate-600">
          <input type="checkbox" checked={benchmark} onChange={(e) => setBenchmark(e.target.checked)} />
          Include benchmark items
        </label>
        {can('editProducts') && (
          <Link to="/seller/products/new" className="btn btn-primary mb-4 ml-auto">
            Add a product
          </Link>
        )}
      </div>
      {loading && <Loading label="Loading products…" />}
      {error && !data && <ErrorPanel error={error} onRetry={reload} />}
      {data?.length === 0 && <Empty title="No products yet" />}
      {!!data?.length && (
        <div className="card relative overflow-x-auto">
          <table className="data-table">
            <thead>
              <tr>
                <th>Product</th>
                <th>Status</th>
                <th className="text-right">Price from</th>
                <th className="text-right">SKUs on sale</th>
                <th className="text-right">In stock</th>
                <th className="text-right">Sold</th>
              </tr>
            </thead>
            <tbody className="tabular-nums">
              {data.map((p) => (
                <tr key={p.product_id}>
                  <td className="min-w-64">
                    <div className="flex items-center gap-3">
                      <ProductArt imgKey={p.thumbnail_img_key} title="" className="w-14 shrink-0 rounded" />
                      <div>
                        <Link to={`/seller/products/${p.product_id}`} className="font-medium hover:text-accent hover:underline">
                          {p.product_title}
                        </Link>
                        <p className="text-xs text-slate-500">{p.category_name}</p>
                      </div>
                    </div>
                  </td>
                  <td>
                    <StatusBadge status={p.status} />
                    {p.moderation_note && <p className="mt-1 text-xs text-slate-600">{p.moderation_note}</p>}
                  </td>
                  <td className="text-right whitespace-nowrap">{formatVnd(p.min_display_price)}</td>
                  <td className="text-right">{p.active_sku_count}</td>
                  <td className="text-right">{formatNumber(p.available_stock)}</td>
                  <td className="text-right">{formatNumber(p.total_sold_count)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {data?.length === LIMIT && <p className="mt-4 text-center text-slate-500">Showing the {LIMIT} newest products.</p>}
    </>
  )
}
