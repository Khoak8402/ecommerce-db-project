import type { ReactNode } from 'react'
import type { AdminAnalytics } from '../../api/types'
import { PageTitle, SchemaBadge, StatusBadge } from '../../components/ui'
import { formatDate, formatDateTime, formatNumber, formatVnd, parseLocal, parseUtc } from '../../lib/format'
import { useApi } from '../../lib/hooks'
import { useAdmin } from './access'
import { LoadState } from './LoadState'

interface Column<T> {
  label: string
  numeric?: boolean
  cell: (row: T) => ReactNode
}

function Report<T>({ title, badge, rows, columns }: { title: string; badge: string; rows: T[]; columns: Column<T>[] }) {
  return (
    <section className="card">
      <h2 className="p-4 text-base font-semibold">
        {title}
        <SchemaBadge>{badge}</SchemaBadge>
      </h2>
      {rows.length === 0 ? (
        <p className="px-4 pb-4 text-slate-600">No data yet.</p>
      ) : (
        <div className="relative max-h-96 overflow-auto border-t border-slate-200">
          <table className="data-table">
            <thead>
              <tr>
                {columns.map((c) => (
                  <th key={c.label} className={c.numeric ? 'text-right' : ''}>
                    {c.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row, i) => (
                <tr key={i}>
                  {columns.map((c) => (
                    <td key={c.label} className={c.numeric ? 'text-right whitespace-nowrap tabular-nums' : ''}>
                      {c.cell(row)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  )
}

const rating = (value: number | null) => (value === null ? 'None' : `${value.toFixed(2)} ★`)

export function AnalyticsPage() {
  const query = useApi<AdminAnalytics>('/api/admin/analytics')
  const { allowed } = useAdmin()
  const { data } = query
  const largest = Math.max(1, ...(data?.categoryRollups.map((c) => c.product_count) ?? []))

  return (
    <>
      <PageTitle>Analytics</PageTitle>
      <LoadState query={query} />
      {data && (
        <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-2">
          <Report
            title="Products by category"
            badge="category_path.IsDescendantOf()"
            rows={data.categoryRollups}
            columns={[
              { label: 'Category', cell: (r) => r.root_category },
              {
                label: 'Share of the largest',
                cell: (r) => (
                  <div aria-hidden="true" className="h-3 w-32 sm:w-40">
                    <div className="h-full rounded-r bg-accent" style={{ width: `${(r.product_count / largest) * 100}%` }} />
                  </div>
                ),
              },
              { label: 'Products', numeric: true, cell: (r) => formatNumber(r.product_count) },
              { label: 'Active', numeric: true, cell: (r) => formatNumber(r.active_count) },
            ]}
          />
          <Report
            title="Best rated products"
            badge="Ordering.vw_ProductRatingSummary WITH (NOEXPAND)"
            rows={data.topRatedProducts}
            columns={[
              { label: 'Product', cell: (r) => r.product_title },
              { label: 'Reviews', numeric: true, cell: (r) => formatNumber(r.review_count) },
              { label: 'Rating', numeric: true, cell: (r) => rating(r.avg_rating) },
            ]}
          />
          <Report
            title="Shops"
            badge="Ordering.vw_ShopRatingSummary WITH (NOEXPAND)"
            rows={data.shopSummary}
            columns={[
              { label: 'Shop', cell: (r) => r.shop_name },
              { label: 'Status', cell: (r) => <StatusBadge status={r.status} /> },
              { label: 'Reviews', numeric: true, cell: (r) => formatNumber(r.review_count) },
              { label: 'Rating', numeric: true, cell: (r) => rating(r.avg_rating) },
              // The endpoint sends balances to every admin, but only finance roles may read Seller.ShopWallet.
              ...(allowed('FinanceAdmin')
                ? [{ label: 'Wallet', numeric: true, cell: (r: AdminAnalytics['shopSummary'][number]) => formatVnd(r.available_balance) }]
                : []),
            ]}
          />
          <Report
            title={`Price history of ${data.temporalPriceHistory[0]?.sku_code ?? 'PULSE-ANC-WHT'}`}
            badge="ProductVariant FOR SYSTEM_TIME ALL"
            rows={data.temporalPriceHistory}
            columns={[
              { label: 'From', cell: (r) => formatDateTime(parseUtc(r.valid_from)) },
              { label: 'Until', cell: (r) => (r.valid_to.startsWith('9999') ? 'Now' : formatDateTime(parseUtc(r.valid_to))) },
              { label: 'List price', numeric: true, cell: (r) => formatVnd(r.base_price) },
              { label: 'Sale price', numeric: true, cell: (r) => formatVnd(r.sale_price) },
            ]}
          />
          <Report
            title="Orders by monthly partition"
            badge="$PARTITION.pf_MonthlyOrder"
            rows={data.partitionDistribution}
            columns={[
              { label: 'Partition', cell: (r) => r.partition_number },
              { label: 'First order', cell: (r) => formatDate(parseLocal(r.min_ts)) },
              { label: 'Last order', cell: (r) => formatDate(parseLocal(r.max_ts)) },
              { label: 'Orders', numeric: true, cell: (r) => formatNumber(r.suborder_count) },
            ]}
          />
        </div>
      )}
    </>
  )
}
