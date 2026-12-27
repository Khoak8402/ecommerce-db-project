import type { VoucherList } from '../../api/types'
import { ErrorPanel, Loading, PageTitle, SchemaBadge, StatusBadge } from '../../components/ui'
import { useRequest } from '../../context/PersonaContext'
import { formatDate, formatNumber, formatVnd, parseLocal } from '../../lib/format'
import { useAction, useApi } from '../../lib/hooks'
import { describeVoucher } from '../../lib/vouchers'

export function VouchersPage() {
  const { data, error, loading, reload } = useApi<VoucherList>('/api/buyer/vouchers')
  const send = useRequest()
  const { run, busy } = useAction()

  if (loading) return <Loading label="Loading vouchers…" />
  if (!data) return error ? <ErrorPanel error={error} onRetry={reload} /> : null

  const claim = (code: string) =>
    run(() => send('/api/buyer/vouchers/claim', { method: 'POST', body: { voucher_code: code } }), `${code} claimed`).then(reload)

  return (
    <>
      <PageTitle badge="Promotion.Voucher">Vouchers</PageTitle>
      {data.available.length === 0 && <p className="text-slate-500">No vouchers are running right now.</p>}
      <ul className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {data.available.map((v) => {
          const mine = data.claimed.filter((c) => c.voucher_id === v.voucher_id).length
          const usedUp = v.used_count >= v.usage_quota
          const full = mine >= v.limit_per_user
          return (
            <li key={v.voucher_id} className="card flex flex-col p-4">
              <p className="text-slate-500">{v.shop_name ?? 'All shops'}</p>
              <p className="text-lg font-bold text-accent">{describeVoucher(v)}</p>
              <p className="text-slate-600">Minimum spend {formatVnd(v.min_spend)}</p>
              <p className="mt-1 text-xs text-slate-500">
                Until {formatDate(parseLocal(v.valid_end_timestamp))}. {formatNumber(v.usage_quota - v.used_count)} uses left.
              </p>
              <div className="mt-4 flex items-center justify-between gap-3 border-t border-dashed border-slate-300 pt-3">
                <code className="font-mono font-semibold">{v.voucher_code}</code>
                <button type="button" className="btn btn-primary btn-sm" disabled={busy || full || usedUp} onClick={() => claim(v.voucher_code)}>
                  {usedUp ? 'Used up' : full ? 'Claimed' : `Claim (${mine}/${v.limit_per_user})`}
                </button>
              </div>
            </li>
          )
        })}
      </ul>

      <h2 className="mt-8 mb-3 text-base font-semibold">
        My vouchers
        <SchemaBadge>Promotion.UserVoucher</SchemaBadge>
      </h2>
      {data.claimed.length === 0 ? (
        <p className="text-slate-500">Vouchers you claim appear here and at checkout.</p>
      ) : (
        <ul className="card divide-y divide-slate-100">
          {data.claimed.map((v) => (
            <li key={v.user_voucher_id} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-3">
              <code className="w-36 font-mono font-semibold">{v.voucher_code}</code>
              <span className="flex-1">
                {describeVoucher(v)} <span className="text-slate-500">({v.shop_name ?? 'all shops'})</span>
              </span>
              <span className="text-slate-500">Claimed {formatDate(parseLocal(v.claimed_timestamp))}</span>
              <StatusBadge status={v.usage_status} />
            </li>
          ))}
        </ul>
      )}
    </>
  )
}
