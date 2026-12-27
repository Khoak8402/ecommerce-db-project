import type { ReactNode } from 'react'
import type { SellerReturn } from '../api/types'
import { formatDateTime, formatVnd, humanize, parseLocal } from '../lib/format'
import { StatusBadge } from './ui'

export function ReturnCard({ request: r, shopName, children }: { request: SellerReturn; shopName?: string; children?: ReactNode }) {
  return (
    <article className="card space-y-2 p-4">
      <header className="flex flex-wrap items-center gap-3">
        <h2 className="font-semibold">{r.snapshot_product_title}</h2>
        <StatusBadge status={r.resolution_status} />
        <span className="text-slate-600 sm:ml-auto">{formatDateTime(parseLocal(r.created_timestamp))}</span>
      </header>
      <p className="text-slate-600">
        {shopName && `${shopName}, order`}
        {!shopName && 'Order'} #{r.suborder_id}, {r.snapshot_sku_code} × {r.return_quantity}. {humanize(r.request_type)},{' '}
        {humanize(r.reason_category).toLowerCase()}.
      </p>
      <p>{r.description}</p>
      <p>
        Requested {formatVnd(r.requested_refund_amount)}
        {r.approved_refund_amount !== null && `, refunded ${formatVnd(r.approved_refund_amount)}`}
      </p>
      {r.resolution_note && <p className="text-slate-600">Note: {r.resolution_note}</p>}
      {children}
    </article>
  )
}
