import { useState, type FormEvent } from 'react'
import { useSearchParams } from 'react-router'
import type { SellerOrder, ShippingMethod } from '../../api/types'
import { ProductArt } from '../../components/ProductArt'
import { Empty, ErrorPanel, Field, FormActions, InlineError, Loading, Modal, PageTitle, StatusBadge } from '../../components/ui'
import { useRequest } from '../../context/PersonaContext'
import { formatDateTime, formatVnd, humanize, parseJson, parseLocal } from '../../lib/format'
import { useAction, useApi } from '../../lib/hooks'
import { RoleNote } from './RoleNote'
import { useStaff } from './staff'

const PAGE = 30
const MAX = 100
const FILTERS = [
  { status: '', label: 'All' },
  { status: 'PendingPayment', label: 'Awaiting payment' },
  { status: 'Confirmed', label: 'To pack' },
  { status: 'Packed', label: 'To ship' },
  { status: 'Shipped', label: 'In transit' },
  { status: 'Delivered', label: 'Delivered' },
  { status: 'Completed', label: 'Completed' },
  { status: 'ReturnInProgress', label: 'In return' },
  { status: 'Refunded', label: 'Refunded' },
  { status: 'Cancelled', label: 'Cancelled' },
]

function ShipForm({ order, carrier, onClose, onSaved }: { order: SellerOrder; carrier?: string; onClose: () => void; onSaved: () => void }) {
  const send = useRequest()
  const { run, busy, error } = useAction({ inline: true })
  const [tracking, setTracking] = useState('')

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    const body = { to_status: 'Shipped', tracking_number: tracking.trim() }
    if (await run(() => send(`/api/seller/orders/${order.suborder_id}/advance`, { method: 'POST', body }), 'Order shipped')) {
      onSaved()
      onClose()
    }
  }

  return (
    <Modal title={`Ship order #${order.suborder_id}`} onClose={onClose}>
      <form className="space-y-4" onSubmit={submit}>
        <Field label="Tracking number" hint={carrier && `The buyer chose ${carrier}.`}>
          <input className="input" required maxLength={80} pattern=".*\S.*" value={tracking} onChange={(e) => setTracking(e.target.value)} />
        </Field>
        <InlineError message={error} />
        <FormActions submit="Mark as shipped" busy={busy} onClose={onClose} />
      </form>
    </Modal>
  )
}

function OrderCard({ order, carrier, onChanged }: { order: SellerOrder; carrier?: string; onChanged: () => void }) {
  const send = useRequest()
  const { run, busy } = useAction()
  const { can } = useStaff()
  const [shipping, setShipping] = useState(false)
  const address = parseJson<Record<string, string>>(order.shipping_address_snapshot_json)

  const advance = (to_status: string, success: string) =>
    run(() => send(`/api/seller/orders/${order.suborder_id}/advance`, { method: 'POST', body: { to_status } }), success).then(onChanged)

  const amounts: [string, number][] = [
    ['Merchandise', order.merchandise_subtotal],
    ['Shop voucher', -order.shop_discount_amount],
    ['Platform voucher', -order.allocated_platform_discount],
    ['Shipping', order.shipping_fee],
  ]

  return (
    <article className="card overflow-hidden">
      <header className="flex flex-wrap items-center gap-3 border-b border-slate-200 px-4 py-3">
        <h2 className="font-semibold">Order #{order.suborder_id}</h2>
        <StatusBadge status={order.order_status} />
        <span className="text-slate-600">{formatDateTime(parseLocal(order.order_timestamp))}</span>
        {can('fulfil') && (
          <div className="ml-auto">
            {order.order_status === 'Confirmed' && (
              <button type="button" className="btn btn-primary btn-sm" disabled={busy} onClick={() => advance('Packed', 'Order packed')}>
                Mark as packed
              </button>
            )}
            {order.order_status === 'Packed' && (
              <button type="button" className="btn btn-primary btn-sm" onClick={() => setShipping(true)}>
                Ship order
              </button>
            )}
            {order.order_status === 'Shipped' && (
              <button type="button" className="btn btn-primary btn-sm" disabled={busy} onClick={() => advance('Delivered', 'Order delivered')}>
                Mark as delivered
              </button>
            )}
          </div>
        )}
      </header>

      <ul className="divide-y divide-slate-100 px-4">
        {order.items.map((item) => (
          <li key={item.order_item_id} className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3">
            <ProductArt imgKey={`${item.snapshot_product_title} ${item.snapshot_sku_code}`} title="" className="w-16 rounded" />
            <div className="min-w-40 flex-1">
              <p className="font-medium">{item.snapshot_product_title}</p>
              <p className="text-slate-500">
                {item.snapshot_option_summary && `${item.snapshot_option_summary}, `}
                {item.snapshot_sku_code}
              </p>
            </div>
            <span className="tabular-nums">× {item.quantity}</span>
            <span className="ml-auto w-28 text-right tabular-nums">{formatVnd(item.line_total)}</span>
          </li>
        ))}
      </ul>

      <div className="grid gap-4 border-t border-slate-200 bg-slate-50 px-4 py-3 sm:grid-cols-2">
        <div>
          <p className="font-medium">Deliver to</p>
          {address && (
            <address className="text-slate-600 not-italic">
              {address.recipient_full_name}, {address.phone_number}
              <br />
              {[address.detail_address, address.district_ward, address.region_province].filter(Boolean).join(', ')}
            </address>
          )}
          <p className="mt-1 text-slate-600">
            {carrier}
            {order.tracking_number && `${carrier ? ', tracking' : 'Tracking'} ${order.tracking_number}`}
          </p>
        </div>
        <dl className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-0.5 text-slate-600 tabular-nums">
          {amounts
            .filter(([, value]) => value !== 0)
            .map(([label, value]) => (
              <div key={label} className="contents">
                <dt>{label}</dt>
                <dd className="text-right">{formatVnd(value)}</dd>
              </div>
            ))}
          <dt>Buyer pays</dt>
          <dd className="text-right">{formatVnd(order.buyer_paid_subtotal)}</dd>
          <dt className="font-semibold text-slate-800">Your payout after {+(order.commission_rate_snapshot * 100).toFixed(2)}% commission</dt>
          <dd className="text-right font-semibold text-slate-800">{formatVnd(order.net_seller_payout)}</dd>
          <dt>Settlement</dt>
          <dd className="text-right">{humanize(order.settlement_status)}</dd>
        </dl>
      </div>

      <details className="border-t border-slate-200 px-4 py-3">
        <summary className="cursor-pointer font-medium">History</summary>
        <ol className="mt-2 space-y-1 text-slate-600">
          {order.statusLogs.map((log) => (
            <li key={log.log_id}>
              {formatDateTime(parseLocal(log.changed_timestamp))}: {humanize(log.to_status)} by {log.actor_type.toLowerCase()}
              {log.reason_note && ` (${log.reason_note})`}
            </li>
          ))}
        </ol>
      </details>

      {shipping && <ShipForm order={order} carrier={carrier} onClose={() => setShipping(false)} onSaved={onChanged} />}
    </article>
  )
}

export function OrdersPage() {
  const [params, setParams] = useSearchParams()
  const status = params.get('status') ?? ''
  const [limit, setLimit] = useState(PAGE)
  const orders = useApi<SellerOrder[]>(`/api/seller/orders?limit=${limit}${status ? `&status=${encodeURIComponent(status)}` : ''}`)
  const methods = useApi<ShippingMethod[]>('/api/catalog/shipping-methods')
  const carrierOf = (id: number) => {
    const method = methods.data?.find((m) => m.shipping_method_id === id)
    return method && `${method.carrier_name} ${method.service_tier}`
  }

  return (
    <>
      <PageTitle badge="Seller.vw_MyShopSubOrders">Orders</PageTitle>
      <RoleNote ability="fulfil" action="pack and ship orders" />
      <div role="group" aria-label="Filter by status" className="mb-4 flex flex-wrap gap-2">
        {FILTERS.map((f) => (
          <button
            key={f.status}
            type="button"
            aria-pressed={status === f.status}
            className={`btn btn-sm ${status === f.status ? 'btn-primary' : 'btn-secondary'}`}
            onClick={() => {
              setLimit(PAGE)
              setParams(f.status ? { status: f.status } : {})
            }}
          >
            {f.label}
          </button>
        ))}
      </div>

      {orders.loading && <Loading label="Loading orders…" />}
      {orders.error && !orders.data && <ErrorPanel error={orders.error} onRetry={orders.reload} />}
      {orders.data?.length === 0 && <Empty title={status ? 'No orders with this status' : 'No orders yet'} />}
      <div className="space-y-4">
        {orders.data?.map((order) => (
          <OrderCard key={order.suborder_id} order={order} carrier={carrierOf(order.shipping_method_id)} onChanged={orders.reload} />
        ))}
      </div>
      {orders.data?.length === limit &&
        (limit < MAX ? (
          <button type="button" className="btn btn-secondary mx-auto mt-6 flex" onClick={() => setLimit(MAX)}>
            Show more orders
          </button>
        ) : (
          <p className="mt-6 text-center text-slate-500">Showing the {MAX} newest orders. Filter by status to find older ones.</p>
        ))}
    </>
  )
}
