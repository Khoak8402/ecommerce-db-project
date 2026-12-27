import { useState } from 'react'
import type { AdminShop, KycRecord } from '../../api/types'
import { Empty, PageTitle, SchemaBadge, StatusBadge } from '../../components/ui'
import { usePersona } from '../../context/PersonaContext'
import { formatDate, formatDateTime, parseLocal } from '../../lib/format'
import { useApi } from '../../lib/hooks'
import { DecisionDialog, type Decision } from './DecisionDialog'
import { LoadState } from './LoadState'

const NOTE = { key: 'moderation_note', maxLength: 500 }

const reviewKyc = (k: KycRecord, shopName: string | undefined, decision: 'Verified' | 'Rejected'): Decision => {
  const approve = decision === 'Verified'
  const shop = shopName ? `the shop "${shopName}"` : 'their pending shop'
  return {
    title: approve ? 'Approve seller' : 'Reject seller',
    submit: approve ? 'Approve seller' : 'Reject seller',
    success: approve ? 'Seller approved' : 'Seller rejected',
    path: `/api/admin/kyc/${k.user_id}/review`,
    method: 'POST',
    body: { decision },
    text: { ...NOTE, label: approve ? 'Note to the seller' : 'Reason shown to the seller', required: !approve },
    children: (
      <p>
        {approve ? `This verifies ${k.legal_full_name} and opens ${shop}.` : `This rejects ${k.legal_full_name} and suspends ${shop}.`}
      </p>
    ),
  }
}

const moderateShop = (s: AdminShop, status: 'Active' | 'Suspended'): Decision => {
  const suspend = status === 'Suspended'
  return {
    title: suspend ? 'Suspend shop' : 'Reactivate shop',
    submit: suspend ? 'Suspend shop' : 'Reactivate shop',
    success: suspend ? 'Shop suspended' : 'Shop reactivated',
    path: `/api/admin/shops/${s.shop_id}/moderate`,
    method: 'PATCH',
    body: { status },
    text: { ...NOTE, label: suspend ? 'Reason shown to the seller' : 'Note to the seller', required: suspend },
    children: <p>{suspend ? `Buyers won't be able to order from ${s.shop_name}.` : `Buyers will be able to order from ${s.shop_name} again.`}</p>,
  }
}

function KycCard({ record: k, onDecide }: { record: KycRecord; onDecide: (decision: Decision) => void }) {
  const { list } = usePersona()
  const shopName = list?.sellers.find((s) => s.user_id === k.user_id && s.shop_status === 'Pending')?.shop_name
  const facts = [
    ['Account', list?.buyers.find((b) => b.user_id === k.user_id)?.user_name ?? `User ${k.user_id}`],
    ['Shop', shopName ?? 'None pending'],
    [k.id_type, k.national_id_number],
    ['Nationality', k.nationality],
    ['Address', k.permanent_address ?? 'Not given'],
    ['ID photos', [k.id_front_img_key, k.id_back_img_key].filter(Boolean).join(', ') || 'None'],
  ]
  return (
    <article className="card p-4">
      <header className="flex flex-wrap items-center gap-3">
        <h3 className="font-semibold">{k.legal_full_name}</h3>
        <StatusBadge status={k.kyc_status} />
      </header>
      <dl className="my-3 grid gap-x-6 gap-y-2 sm:grid-cols-2 lg:grid-cols-3">
        {facts.map(([label, value]) => (
          <div key={label}>
            <dt className="text-xs text-slate-500">{label}</dt>
            <dd className="break-words">{value}</dd>
          </div>
        ))}
      </dl>
      <div className="flex gap-2">
        <button type="button" className="btn btn-primary btn-sm" onClick={() => onDecide(reviewKyc(k, shopName, 'Verified'))}>
          Approve
        </button>
        <button type="button" className="btn btn-danger btn-sm" onClick={() => onDecide(reviewKyc(k, shopName, 'Rejected'))}>
          Reject
        </button>
      </div>
    </article>
  )
}

export function SellersPage() {
  const kyc = useApi<KycRecord[]>('/api/admin/kyc')
  const shops = useApi<AdminShop[]>('/api/admin/shops')
  const { reload: reloadPersonas } = usePersona()
  const [decision, setDecision] = useState<Decision | null>(null)

  const pending = kyc.data?.filter((k) => k.kyc_status === 'Pending')
  const decided = kyc.data?.filter((k) => k.kyc_status !== 'Pending')
  const refresh = () => {
    kyc.reload()
    shops.reload()
    reloadPersonas()
  }

  // Both lists need the same grants, so one locked panel is enough.
  if (!kyc.data) {
    return (
      <>
        <PageTitle>Sellers</PageTitle>
        <LoadState query={kyc} />
      </>
    )
  }

  return (
    <>
      <PageTitle>Sellers</PageTitle>
      <section className="mb-8">
        <h2 className="mb-2 text-base font-semibold">
          Identity checks
          <SchemaBadge>Identity.usp_ReviewSellerKyc</SchemaBadge>
        </h2>
        <div className="space-y-4">
          {pending?.length === 0 && <Empty title="No sellers waiting for a check" />}
          {pending?.map((k) => (
            <KycCard key={k.user_id} record={k} onDecide={setDecision} />
          ))}
          {!!decided?.length && (
            <div className="card relative overflow-x-auto">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Checked seller</th>
                    <th>Document</th>
                    <th>Status</th>
                    <th>Decided</th>
                  </tr>
                </thead>
                <tbody>
                  {decided.map((k) => (
                    <tr key={k.user_id}>
                      <td>{k.legal_full_name}</td>
                      <td className="whitespace-nowrap">
                        {k.id_type} ••••{k.national_id_number.slice(-4)}
                      </td>
                      <td>
                        <StatusBadge status={k.kyc_status} />
                      </td>
                      <td className="whitespace-nowrap">{k.verified_timestamp && formatDateTime(parseLocal(k.verified_timestamp))}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </section>

      <section>
        <h2 className="mb-2 text-base font-semibold">
          Shops
          <SchemaBadge>Seller.Shop</SchemaBadge>
        </h2>
        <LoadState query={shops} />
        {shops.data && (
          <div className="card relative overflow-x-auto">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Shop</th>
                  <th>Joined</th>
                  <th>Status</th>
                  <th>
                    <span className="sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {shops.data.map((s) => (
                  <tr key={s.shop_id}>
                    <td className="min-w-48">
                      <p className="font-medium">{s.shop_name}</p>
                      {s.moderation_note && <p className="text-xs text-slate-500">{s.moderation_note}</p>}
                    </td>
                    <td className="whitespace-nowrap">{formatDate(parseLocal(s.joined_date))}</td>
                    <td>
                      <StatusBadge status={s.status} />
                    </td>
                    <td className="text-right whitespace-nowrap">
                      {s.status === 'Pending' ? (
                        <span className="text-slate-500">Opens with the identity check</span>
                      ) : (
                        <button
                          type="button"
                          className={`btn btn-sm ${s.status === 'Suspended' ? 'btn-secondary' : 'btn-danger'}`}
                          onClick={() => setDecision(moderateShop(s, s.status === 'Suspended' ? 'Active' : 'Suspended'))}
                        >
                          {s.status === 'Suspended' ? 'Reactivate' : 'Suspend'}
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
      {decision && <DecisionDialog decision={decision} onClose={() => setDecision(null)} onSaved={refresh} />}
    </>
  )
}
