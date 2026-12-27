import type { ReturnRequest } from '../../api/types'
import { Empty, ErrorPanel, Loading, PageTitle, StatusBadge } from '../../components/ui'
import { formatDateTime, formatVnd, humanize, parseLocal } from '../../lib/format'
import { useApi } from '../../lib/hooks'

export function ReturnsPage() {
  const { data, error, loading, reload } = useApi<ReturnRequest[]>('/api/buyer/returns')

  if (loading) return <Loading label="Loading returns…" />
  if (!data) return error ? <ErrorPanel error={error} onRetry={reload} /> : null

  return (
    <>
      <PageTitle badge="Ordering.ReturnRequest">Returns and refunds</PageTitle>
      {data.length === 0 && <Empty title="No return requests">You can request a return from a delivered order.</Empty>}
      <ul className="space-y-4">
        {data.map((r) => (
          <li key={r.return_request_id} className="card p-4">
            <div className="flex flex-wrap items-center gap-3">
              <h2 className="font-semibold">
                {r.snapshot_product_title} × {r.return_quantity}
              </h2>
              <StatusBadge status={r.resolution_status} />
              <span className="ml-auto text-slate-500">{formatDateTime(parseLocal(r.created_timestamp))}</span>
            </div>
            <p className="mt-1 text-slate-600">
              {r.shop_name}. {humanize(r.request_type)}, {humanize(r.reason_category).toLowerCase()}.
            </p>
            <p className="mt-2">{r.description}</p>
            <p className="mt-2">
              Requested <span className="font-medium">{formatVnd(r.requested_refund_amount)}</span>
              {r.approved_refund_amount !== null && (
                <>
                  , approved <span className="font-medium">{formatVnd(r.approved_refund_amount)}</span>
                </>
              )}
              {r.refund_amount !== null && r.refund_status && (
                <>
                  , refund of {formatVnd(r.refund_amount)} <StatusBadge status={r.refund_status} />
                </>
              )}
            </p>
            {r.resolution_note && <p className="mt-2 rounded-md bg-slate-50 px-3 py-2">{r.resolution_note}</p>}
          </li>
        ))}
      </ul>
    </>
  )
}
