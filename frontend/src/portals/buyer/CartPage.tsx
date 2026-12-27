import { Link } from 'react-router'
import type { CartItem } from '../../api/types'
import { ProductArt } from '../../components/ProductArt'
import { Empty, ErrorPanel, Loading, PageTitle, QuantityInput } from '../../components/ui'
import { useRequest } from '../../context/PersonaContext'
import { groupByShop, sumLines } from '../../lib/cart'
import { formatVnd } from '../../lib/format'
import { useAction } from '../../lib/hooks'
import { useCart } from './CartContext'

export function CartPage() {
  const { data, error, loading, reload } = useCart()
  const send = useRequest()
  const { run, busy } = useAction()

  if (loading) return <Loading label="Loading your cart…" />
  if (!data) return error ? <ErrorPanel error={error} onRetry={reload} /> : null
  if (data.length === 0) {
    return (
      <Empty title="Your cart is empty">
        <Link to="/" className="btn btn-primary mt-2">
          Browse products
        </Link>
      </Empty>
    )
  }

  const change = (work: () => Promise<unknown>) => run(work).then(reload)
  const patch = (item: CartItem, body: { quantity?: number; is_selected?: boolean }) =>
    send(`/api/buyer/cart/items/${item.variant_id}`, { method: 'PATCH', body })

  const selected = data.filter((i) => i.is_selected)
  const short = selected.some((i) => i.quantity > i.available_stock)

  return (
    <>
      <PageTitle badge="Ordering.CartItem">Cart</PageTitle>
      <div className="grid items-start gap-6 lg:grid-cols-[1fr_20rem]">
        <div className="space-y-4">
          {groupByShop(data).map((shop) => {
            const allSelected = shop.items.every((i) => i.is_selected)
            return (
              <section key={shop.shopId} className="card">
                <label className="flex items-center gap-3 border-b border-slate-200 px-4 py-3 font-semibold">
                  <input
                    type="checkbox"
                    checked={allSelected}
                    disabled={busy}
                    onChange={() =>
                      change(() =>
                        Promise.all(
                          shop.items
                            .filter((i) => i.is_selected === allSelected)
                            .map((i) => patch(i, { is_selected: !allSelected })),
                        ),
                      )
                    }
                  />
                  {shop.shopName}
                </label>
                <ul className="divide-y divide-slate-100">
                  {shop.items.map((item) => (
                    <li key={item.variant_id} className="flex flex-wrap items-center gap-x-4 gap-y-3 px-4 py-3">
                      <input
                        type="checkbox"
                        aria-label={`Select ${item.product_title}`}
                        checked={item.is_selected}
                        disabled={busy}
                        onChange={() => change(() => patch(item, { is_selected: !item.is_selected }))}
                      />
                      <ProductArt imgKey={item.thumbnail_img_key} title="" className="w-20 rounded" />
                      <div className="min-w-40 flex-1">
                        <Link to={`/products/${item.product_id}`} className="font-medium hover:text-accent">
                          {item.product_title}
                        </Link>
                        <p className="text-slate-500">{item.option_summary ?? item.sku_code}</p>
                        <p>
                          <span className="font-medium">{formatVnd(item.effective_unit_price)}</span>
                          {item.flash_item_id !== null && <span className="ml-2 text-xs font-semibold text-accent">Flash sale</span>}
                        </p>
                        {item.quantity > item.available_stock && (
                          <p className="text-red-700">Only {Math.max(item.available_stock, 0)} in stock. Lower the quantity or remove this item.</p>
                        )}
                      </div>
                      <QuantityInput
                        value={item.quantity}
                        max={item.available_stock}
                        disabled={busy}
                        onChange={(quantity) => change(() => patch(item, { quantity }))}
                      />
                      <p className="w-28 text-right font-semibold tabular-nums">{formatVnd(item.line_subtotal)}</p>
                      <button
                        type="button"
                        aria-label={`Remove ${item.product_title}`}
                        className="text-slate-500 hover:text-red-700"
                        disabled={busy}
                        onClick={() => change(() => send(`/api/buyer/cart/items/${item.variant_id}`, { method: 'DELETE' }))}
                      >
                        Remove
                      </button>
                    </li>
                  ))}
                </ul>
              </section>
            )
          })}
        </div>

        <aside className="card p-5 lg:sticky lg:top-4">
          <p className="flex justify-between">
            <span>
              Items selected: <span className="tabular-nums">{selected.length}</span>
            </span>
            <span className="text-lg font-bold text-accent tabular-nums">{formatVnd(sumLines(selected))}</span>
          </p>
          <p className="mt-1 text-xs text-slate-500">Shipping and vouchers are added at checkout.</p>
          {selected.length > 0 && !short ? (
            <Link to="/checkout" className="btn btn-primary mt-4 w-full">
              Go to checkout
            </Link>
          ) : (
            <button type="button" className="btn btn-primary mt-4 w-full" disabled>
              Go to checkout
            </button>
          )}
        </aside>
      </div>
    </>
  )
}
