import { useState, type FormEvent } from 'react'
import { Link, useSearchParams } from 'react-router'
import type { FullOrder, OrderItem, ReturnRequest, SubOrder } from '../../api/types'
import { ProductArt } from '../../components/ProductArt'
import { Empty, ErrorPanel, Field, InlineError, Loading, Modal, PageTitle, SchemaBadge, Stars, StatusBadge } from '../../components/ui'
import { useRequest } from '../../context/PersonaContext'
import { formatDateTime, formatVnd, humanize, parseJson, parseLocal } from '../../lib/format'
import { useAction, useApi } from '../../lib/hooks'

const LIMIT = 50
const STEPS = ['Confirmed', 'Packed', 'Shipped', 'Delivered', 'Completed']
const RETURNABLE = ['Delivered', 'Completed', 'ReturnInProgress']
const RETURN_REASONS = ['Damaged', 'WrongItem', 'NotAsDescribed', 'MissingParts', 'ChangedMind']

function ReviewForm({ item, onClose, onSaved }: { item: OrderItem; onClose: () => void; onSaved: () => void }) {
  const send = useRequest()
  const { run, busy, error } = useAction({ inline: true })
  const [rating, setRating] = useState(5)
  const [comment, setComment] = useState('')

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    const body = { order_item_id: item.order_item_id, rating, comment: comment.trim() || null }
    if (await run(() => send('/api/buyer/reviews', { method: 'POST', body }), 'Review posted')) {
      onSaved()
      onClose()
    }
  }

  return (
    <Modal title="Write a review" onClose={onClose}>
      <form className="space-y-4" onSubmit={submit}>
        <p className="font-medium">{item.snapshot_product_title}</p>
        <fieldset>
          <legend className="mb-1 font-medium text-slate-700">Rating</legend>
          <div className="flex gap-1">
            {[1, 2, 3, 4, 5].map((n) => (
              <label key={n} className="has-focus-visible:outline-2">
                <input type="radio" name="rating" className="sr-only" checked={rating === n} onChange={() => setRating(n)} aria-label={`${n} star${n > 1 ? 's' : ''}`} />
                <span aria-hidden="true" className={`cursor-pointer text-3xl ${n <= rating ? 'text-amber-500' : 'text-slate-300'}`}>
                  ★
                </span>
              </label>
            ))}
          </div>
        </fieldset>
        <Field label="Comment (optional)">
          <textarea className="input" rows={4} maxLength={1000} value={comment} onChange={(e) => setComment(e.target.value)} />
        </Field>
        <InlineError message={error} />
        <div className="flex justify-end gap-3">
          <button type="button" className="btn btn-secondary" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn btn-primary" disabled={busy}>
            Post review
          </button>
        </div>
      </form>
    </Modal>
  )
}

function ReturnForm({ item, remaining, onClose, onSaved }: { item: OrderItem; remaining: number; onClose: () => void; onSaved: () => void }) {
  const send = useRequest()
  const { run, busy, error } = useAction({ inline: true })
  const [type, setType] = useState('ReturnAndRefund')
  const [reason, setReason] = useState(RETURN_REASONS[0])
  const [quantity, setQuantity] = useState(remaining)
  const [amount, setAmount] = useState(String(item.unit_price_at_purchase * remaining))
  const [description, setDescription] = useState('')

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    const body = {
      order_item_id: item.order_item_id,
      return_quantity: quantity,
      request_type: type,
      reason_category: reason,
      description: description.trim(),
      requested_refund_amount: Number(amount),
    }
    if (await run(() => send('/api/buyer/returns', { method: 'POST', body }), 'Return request sent to the shop')) {
      onSaved()
      onClose()
    }
  }

  return (
    <Modal title="Request a return" onClose={onClose}>
      <form className="space-y-4" onSubmit={submit}>
        <p className="font-medium">{item.snapshot_product_title}</p>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="What do you need?">
            <select className="input" value={type} onChange={(e) => setType(e.target.value)}>
              <option value="ReturnAndRefund">Return the item for a refund</option>
              <option value="RefundOnly">Refund without returning</option>
            </select>
          </Field>
          <Field label="Reason">
            <select className="input" value={reason} onChange={(e) => setReason(e.target.value)}>
              {RETURN_REASONS.map((r) => (
                <option key={r} value={r}>
                  {humanize(r)}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Quantity">
            <select
              className="input"
              value={quantity}
              onChange={(e) => {
                setQuantity(Number(e.target.value))
                setAmount(String(item.unit_price_at_purchase * Number(e.target.value)))
              }}
            >
              {Array.from({ length: remaining }, (_, i) => (
                <option key={i}>{i + 1}</option>
              ))}
            </select>
          </Field>
          <Field label="Refund amount (₫)" hint={`Up to ${formatVnd(item.line_total)}`}>
            <input className="input" type="number" required min={1} max={item.line_total} step="any" value={amount} onChange={(e) => setAmount(e.target.value)} />
          </Field>
        </div>
        <Field label="Describe the problem">
          <textarea className="input" rows={4} required maxLength={1000} value={description} onChange={(e) => setDescription(e.target.value)} />
        </Field>
        <InlineError message={error} />
        <div className="flex justify-end gap-3">
          <button type="button" className="btn btn-secondary" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn btn-primary" disabled={busy || !description.trim()}>
            Send request
          </button>
        </div>
      </form>
    </Modal>
  )
}

function Progress({ status }: { status: string }) {
  const reached = STEPS.indexOf(status)
  if (reached < 0) return null
  return (
    <ol aria-label="Delivery progress" className="flex gap-1 px-4 pt-3 text-xs">
      {STEPS.map((step, i) => (
        <li
          key={step}
          aria-current={i === reached ? 'step' : undefined}
          className={`flex-1 border-t-4 pt-1 ${i <= reached ? 'border-accent text-slate-800' : 'border-slate-200 text-slate-500'} ${i === reached ? 'font-semibold' : ''}`}
        >
          {step}
        </li>
      ))}
    </ol>
  )
}

function SubOrderCard({ sub, returns, onChanged }: { sub: SubOrder; returns: ReturnRequest[]; onChanged: () => void }) {
  const send = useRequest()
  const { run, busy } = useAction()
  const [dialog, setDialog] = useState<{ kind: 'review' | 'return'; item: OrderItem; remaining: number } | null>(null)
  const address = parseJson<Record<string, string>>(sub.shipping_address_snapshot_json)

  return (
    <section className="border-t border-slate-200">
      <header className="flex flex-wrap items-center gap-3 px-4 pt-3">
        <h3 className="font-semibold">{sub.shop_name}</h3>
        <StatusBadge status={sub.order_status} />
        {sub.tracking_number && <span className="text-slate-600">Tracking {sub.tracking_number}</span>}
        <SchemaBadge>Ordering.SubOrder</SchemaBadge>
        {sub.order_status === 'Delivered' && (
          <button
            type="button"
            className="btn btn-primary btn-sm ml-auto"
            disabled={busy}
            onClick={() =>
              run(() => send(`/api/buyer/suborders/${sub.suborder_id}/complete`, { method: 'POST' }), 'Order completed').then(onChanged)
            }
          >
            Confirm receipt
          </button>
        )}
      </header>
      <Progress status={sub.order_status} />
      <ul className="divide-y divide-slate-100 px-4">
        {sub.items.map((item) => {
          const requested = returns
            .filter((r) => r.order_item_id === item.order_item_id && r.resolution_status !== 'Rejected')
            .reduce((total, r) => total + r.return_quantity, 0)
          const remaining = item.quantity - requested
          return (
            <li key={item.order_item_id} className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3">
              <ProductArt imgKey={`${item.snapshot_product_title} ${item.snapshot_sku_code}`} title="" className="w-16 rounded" />
              <div className="min-w-40 flex-1">
                <p className="font-medium">{item.snapshot_product_title}</p>
                <p className="text-slate-500">
                  {item.snapshot_option_summary ?? item.snapshot_sku_code} × {item.quantity}
                </p>
                {requested > 0 && (
                  <Link to="/returns" className="link text-xs">
                    Return requested for {requested}
                  </Link>
                )}
              </div>
              {item.review_rating !== null && <Stars value={item.review_rating} />}
              {sub.order_status === 'Completed' && item.review_id === null && (
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => setDialog({ kind: 'review', item, remaining })}>
                  Write a review
                </button>
              )}
              {RETURNABLE.includes(sub.order_status) && remaining > 0 && (
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => setDialog({ kind: 'return', item, remaining })}>
                  Request a return
                </button>
              )}
              <span className="ml-auto w-28 text-right tabular-nums">{formatVnd(item.line_total)}</span>
            </li>
          )
        })}
      </ul>
      <details className="px-4 pb-3 text-slate-600">
        <summary className="cursor-pointer">Delivery details and history</summary>
        {address && (
          <p className="mt-2">
            Deliver to {address.recipient_full_name}, {address.phone_number}, {address.detail_address}, {address.district_ward},{' '}
            {address.region_province}
          </p>
        )}
        <ol className="mt-2 space-y-1">
          {sub.statusLogs.map((log) => (
            <li key={log.log_id}>
              {formatDateTime(parseLocal(log.changed_timestamp))}: {humanize(log.to_status)} by {log.actor_type.toLowerCase()}
              {log.reason_note && `. ${log.reason_note}`}
            </li>
          ))}
        </ol>
      </details>
      {dialog?.kind === 'review' && <ReviewForm item={dialog.item} onClose={() => setDialog(null)} onSaved={onChanged} />}
      {dialog?.kind === 'return' && (
        <ReturnForm item={dialog.item} remaining={dialog.remaining} onClose={() => setDialog(null)} onSaved={onChanged} />
      )}
    </section>
  )
}

function OrderCard({ order, returns, onChanged }: { order: FullOrder; returns: ReturnRequest[]; onChanged: () => void }) {
  const send = useRequest()
  const { run, busy } = useAction()
  const pending = order.payment_status === 'Unpaid' ? order.payments.find((p) => p.payment_status === 'Pending') : undefined
  const discount = order.total_shop_discount + order.total_platform_discount

  return (
    <article className="card overflow-hidden" aria-label={`Order ${order.full_order_id}`}>
      <header className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-3">
        <h2 className="text-base font-semibold">Order #{order.full_order_id}</h2>
        <StatusBadge status={order.payment_status} />
        <span className="text-slate-500">
          {formatDateTime(parseLocal(order.checkout_timestamp))}, {humanize(order.payment_method_type)}
        </span>
        <SchemaBadge>Ordering.FullOrder</SchemaBadge>
      </header>
      {order.subOrders.map((sub) => (
        <SubOrderCard key={sub.suborder_id} sub={sub} returns={returns} onChanged={onChanged} />
      ))}
      <footer className="flex flex-wrap items-center gap-3 border-t border-slate-200 bg-slate-50 px-4 py-3">
        <p className="flex-1 text-slate-600">
          Items {formatVnd(order.total_merchandise_amount)}, shipping {formatVnd(order.total_shipping_fee)}
          {discount > 0 && `, vouchers − ${formatVnd(discount)}`}
        </p>
        <p className="text-lg font-bold text-accent tabular-nums">{formatVnd(order.final_payable_amount)}</p>
        {order.payment_status === 'Unpaid' && (
          <button
            type="button"
            className="btn btn-danger"
            disabled={busy}
            onClick={() =>
              run(
                () => send(`/api/buyer/orders/${order.full_order_id}/cancel`, { method: 'POST', body: { target_status: 'Cancelled' } }),
                'Order cancelled. Stock and vouchers were released.',
              ).then(onChanged)
            }
          >
            Cancel order
          </button>
        )}
        {pending && (
          <button
            type="button"
            className="btn btn-primary"
            disabled={busy}
            title="Demo: confirms the payment without contacting a gateway"
            onClick={() =>
              run(() => send(`/api/buyer/payments/${pending.payment_id}/confirm`, { method: 'POST' }), 'Payment confirmed').then(onChanged)
            }
          >
            Pay now (demo)
          </button>
        )}
      </footer>
    </article>
  )
}

export function OrdersPage() {
  const [params] = useSearchParams()
  const orders = useApi<FullOrder[]>(`/api/buyer/orders?limit=${LIMIT}`)
  const returns = useApi<ReturnRequest[]>('/api/buyer/returns')
  const placed = params.get('placed')

  const failed = [orders, returns].find((q) => q.error && !q.data)
  if (failed?.error) return <ErrorPanel error={failed.error} onRetry={failed.reload} />
  if (!orders.data || !returns.data) return <Loading label="Loading orders…" />

  const refresh = () => {
    orders.reload()
    returns.reload()
  }
  const placedOrder = orders.data.find((o) => String(o.full_order_id) === placed && ['Unpaid', 'CODPending', 'Paid'].includes(o.payment_status))

  return (
    <>
      <PageTitle>Orders</PageTitle>
      {placedOrder && (
        <p role="status" className="mb-4 rounded-md border border-green-200 bg-green-50 px-4 py-3 text-green-900">
          Order #{placedOrder.full_order_id} is placed
          {placedOrder.subOrders.length > 1 && ` and split between ${placedOrder.subOrders.length} shops`}.
          {placedOrder.payment_status === 'Unpaid' && ' Pay now so the shops can start packing.'}
        </p>
      )}
      {orders.data.length === 0 ? (
        <Empty title="No orders yet">
          <Link to="/" className="btn btn-primary mt-2">
            Browse products
          </Link>
        </Empty>
      ) : (
        <div className="space-y-5">
          {orders.data.map((o) => (
            <OrderCard key={o.full_order_id} order={o} returns={returns.data!} onChanged={refresh} />
          ))}
          {orders.data.length === LIMIT && <p className="text-center text-slate-500">Showing your {LIMIT} most recent orders.</p>}
        </div>
      )}
    </>
  )
}
