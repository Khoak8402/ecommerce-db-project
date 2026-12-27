import type { ReactNode } from 'react'
import type { ShopVoucher } from '../api/types'
import { formatDateTime, formatNumber, formatVnd, parseLocal } from '../lib/format'
import { describeVoucher } from '../lib/vouchers'
import { StatusBadge } from './ui'

function stateOf(v: ShopVoucher): string {
  const now = new Date()
  if (!v.is_active) return 'Paused'
  if (parseLocal(v.valid_end_timestamp) <= now) return 'Ended'
  if (v.used_count >= v.usage_quota) return 'UsedUp'
  return parseLocal(v.valid_start_timestamp) > now ? 'Scheduled' : 'Active'
}

export function VoucherTable<T extends ShopVoucher>({
  vouchers,
  issuer,
  actions,
}: {
  vouchers: T[]
  /** Adds an "Issued by" column. */
  issuer?: (voucher: T) => string
  actions?: (voucher: T) => ReactNode
}) {
  return (
    <div className="relative overflow-x-auto">
      <table className="data-table">
        <thead>
          <tr>
            <th>Code</th>
            {issuer && <th>Issued by</th>}
            <th>Discount</th>
            <th>Status</th>
            <th>Valid</th>
            <th className="text-right">Used</th>
            {actions && (
              <th>
                <span className="sr-only">Actions</span>
              </th>
            )}
          </tr>
        </thead>
        <tbody>
          {vouchers.map((v) => (
            <tr key={v.voucher_id}>
              <td className="font-semibold">{v.voucher_code}</td>
              {issuer && <td>{issuer(v)}</td>}
              <td className="min-w-48">
                {describeVoucher(v)}
                <p className="text-xs text-slate-500">
                  {v.min_spend > 0 ? `From ${formatVnd(v.min_spend)}` : 'No minimum spend'}, {v.limit_per_user} per buyer
                </p>
              </td>
              <td>
                <StatusBadge status={stateOf(v)} />
              </td>
              <td className="min-w-44 text-slate-600">
                {formatDateTime(parseLocal(v.valid_start_timestamp))} to {formatDateTime(parseLocal(v.valid_end_timestamp))}
              </td>
              <td className="text-right whitespace-nowrap tabular-nums">
                {formatNumber(v.used_count)} of {formatNumber(v.usage_quota)}
              </td>
              {actions && <td className="text-right whitespace-nowrap">{actions(v)}</td>}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
