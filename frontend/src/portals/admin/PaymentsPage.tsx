import type { AdminPayments } from '../../api/types'
import { PageTitle, SchemaBadge, StatusBadge } from '../../components/ui'
import { formatDateTime, formatVnd, humanize, parseLocal } from '../../lib/format'
import { useApi } from '../../lib/hooks'
import { LoadState } from './LoadState'

const LIMIT = 50

export function PaymentsPage() {
  const query = useApi<AdminPayments>(`/api/admin/payments?limit=${LIMIT}`)
  const { data } = query

  return (
    <>
      <PageTitle>Payments</PageTitle>
      <LoadState query={query} />
      {data && (
        <div className="space-y-6">
          <section className="card">
            <h2 className="p-4 text-base font-semibold">
              Latest payments
              <SchemaBadge>Ordering.Payment</SchemaBadge>
            </h2>
            {data.payments.length === 0 ? (
              <p className="px-4 pb-4 text-slate-600">No payments yet.</p>
            ) : (
              <div className="relative overflow-x-auto border-t border-slate-200">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Checkout</th>
                      <th>Method</th>
                      <th className="text-right">Amount</th>
                      <th>Status</th>
                      <th>Reference</th>
                      <th>Created</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.payments.map((p) => (
                      <tr key={p.payment_id}>
                        <td className="whitespace-nowrap">
                          #{p.full_order_id}
                          {p.suborder_id !== null && <p className="text-xs text-slate-500">Shop order #{p.suborder_id}</p>}
                        </td>
                        <td className="whitespace-nowrap">
                          {humanize(p.payment_method_type)}
                          {p.provider_name && <p className="text-xs text-slate-500">{p.provider_name}</p>}
                        </td>
                        <td className="text-right whitespace-nowrap tabular-nums">{formatVnd(p.payment_amount)}</td>
                        <td>
                          <StatusBadge status={p.payment_status} />
                        </td>
                        <td>{p.external_transaction_ref}</td>
                        <td className="whitespace-nowrap">{formatDateTime(parseLocal(p.created_timestamp))}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <section className="card">
            <h2 className="p-4 text-base font-semibold">
              Latest refunds
              <SchemaBadge>Ordering.Refund</SchemaBadge>
            </h2>
            {data.refunds.length === 0 ? (
              <p className="px-4 pb-4 text-slate-600">No refunds yet.</p>
            ) : (
              <div className="relative overflow-x-auto border-t border-slate-200">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Shop order</th>
                      <th>Reason</th>
                      <th className="text-right">Amount</th>
                      <th>Status</th>
                      <th>Sent to</th>
                      <th>Created</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.refunds.map((r) => (
                      <tr key={r.refund_id}>
                        <td>{r.suborder_id === null ? 'Whole checkout' : `#${r.suborder_id}`}</td>
                        <td className="whitespace-nowrap">{humanize(r.trigger_type)}</td>
                        <td className="text-right whitespace-nowrap tabular-nums">{formatVnd(r.refund_amount)}</td>
                        <td>
                          <StatusBadge status={r.refund_status} />
                        </td>
                        <td>
                          {humanize(r.refund_method_type)}
                          {r.refund_destination_note && <p className="text-xs text-slate-500">{r.refund_destination_note}</p>}
                        </td>
                        <td className="whitespace-nowrap">{formatDateTime(parseLocal(r.created_timestamp))}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </div>
      )}
    </>
  )
}
