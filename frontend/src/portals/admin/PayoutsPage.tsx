import { useState } from 'react'
import type { AdminPayout } from '../../api/types'
import { Empty, PageTitle, StatusBadge } from '../../components/ui'
import { formatDateTime, formatVnd, parseLocal } from '../../lib/format'
import { useApi } from '../../lib/hooks'
import { useShopName } from './access'
import { DecisionDialog, type Decision } from './DecisionDialog'
import { LoadState } from './LoadState'

type Target = 'Approved' | 'Transferred' | 'Rejected'

const ACTIONS: Record<Target, { label: string; title: string; success: string; button: string }> = {
  Approved: { label: 'Approve', title: 'Approve payout', success: 'Payout approved', button: 'btn-secondary' },
  Transferred: { label: 'Mark as transferred', title: 'Mark payout as transferred', success: 'Payout marked as transferred', button: 'btn-secondary' },
  Rejected: { label: 'Reject', title: 'Reject payout', success: 'Payout rejected', button: 'btn-danger' },
}
const NEXT: Record<string, Target[]> = {
  Requested: ['Approved', 'Transferred', 'Rejected'],
  Approved: ['Transferred', 'Rejected'],
}

const review = (p: AdminPayout, shop: string, target: Target): Decision => {
  const { title, success } = ACTIONS[target]
  const amount = formatVnd(p.payout_amount)
  const effect = {
    Approved: `${amount} for ${shop} is ready to be transferred.`,
    Transferred: `Record that ${amount} was sent to ${shop} at ${p.payout_bank_name} ${p.payout_account_masked}. No money moves from here.`,
    Rejected: `${amount} goes back to the ${shop} wallet.`,
  }[target]
  return {
    title,
    submit: title,
    success,
    path: `/api/admin/payouts/${p.payout_id}/review`,
    method: 'POST',
    body: { decision: target },
    text: target === 'Transferred' ? { key: 'external_transfer_ref', label: 'Bank transfer reference', required: true, maxLength: 100 } : undefined,
    children: <p>{effect}</p>,
  }
}

export function PayoutsPage() {
  const query = useApi<AdminPayout[]>('/api/admin/payouts')
  const shopName = useShopName()
  const [decision, setDecision] = useState<Decision | null>(null)
  const { data } = query

  return (
    <>
      <PageTitle badge="Seller.usp_ReviewShopPayout">Payouts</PageTitle>
      <LoadState query={query} />
      {data?.length === 0 && <Empty title="No payout requests" />}
      {!!data?.length && (
        <div className="card relative overflow-x-auto">
          <table className="data-table">
            <thead>
              <tr>
                <th>Shop</th>
                <th className="text-right">Amount</th>
                <th className="text-right">Left in wallet</th>
                <th>Bank account</th>
                <th>Requested</th>
                <th>Status</th>
                <th>
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {data.map((p) => (
                <tr key={p.payout_id}>
                  <td className="min-w-36 font-medium">{shopName(p.shop_id)}</td>
                  <td className="text-right whitespace-nowrap tabular-nums">{formatVnd(p.payout_amount)}</td>
                  <td className="text-right whitespace-nowrap tabular-nums">{formatVnd(p.available_balance)}</td>
                  <td className="whitespace-nowrap">
                    {p.payout_bank_name} {p.payout_account_masked}
                    {p.external_transfer_ref && <p className="text-xs text-slate-500">Ref {p.external_transfer_ref}</p>}
                  </td>
                  <td className="whitespace-nowrap">{formatDateTime(parseLocal(p.requested_timestamp))}</td>
                  <td>
                    <StatusBadge status={p.payout_status} />
                  </td>
                  <td className="space-x-2 text-right whitespace-nowrap">
                    {NEXT[p.payout_status]?.map((target) => (
                      <button
                        key={target}
                        type="button"
                        className={`btn btn-sm ${ACTIONS[target].button}`}
                        onClick={() => setDecision(review(p, shopName(p.shop_id), target))}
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
      {decision && <DecisionDialog decision={decision} onClose={() => setDecision(null)} onSaved={query.reload} />}
    </>
  )
}
