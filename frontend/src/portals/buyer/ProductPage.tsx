import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import type { PriceHistoryRow, ProductDetail, ProductVariant } from '../../api/types'
import { ProductArt } from '../../components/ProductArt'
import { ErrorPanel, Loading, QuantityInput, SchemaBadge, Stars } from '../../components/ui'
import { useRequest } from '../../context/PersonaContext'
import { formatDate, formatDateTime, formatNumber, formatVnd, parseJson, parseLocal, parseUtc } from '../../lib/format'
import { useAction, useApi } from '../../lib/hooks'
import { useCart } from './CartContext'

const hasOption = (variant: ProductVariant, optionValueId: number) =>
  variant.options.some((o) => o.option_value_id === optionValueId)

/** Best SKU for a newly clicked value: the one sharing most options with the current SKU. */
function closestVariant(variants: ProductVariant[], optionValueId: number, current: ProductVariant) {
  const overlap = (v: ProductVariant) => v.options.filter((o) => hasOption(current, o.option_value_id)).length
  return variants.filter((v) => hasOption(v, optionValueId)).sort((a, b) => overlap(b) - overlap(a))[0]
}

function VariantPicker({
  detail,
  variants,
  selected,
  onSelect,
}: {
  detail: ProductDetail
  variants: ProductVariant[]
  selected: ProductVariant
  onSelect: (variant: ProductVariant) => void
}) {
  const pill = (active: boolean) =>
    `rounded-md border px-3 py-1.5 ${active ? 'border-accent bg-accent-soft font-medium text-accent' : 'border-slate-300 bg-white hover:border-slate-500'} disabled:border-dashed disabled:text-slate-400 disabled:hover:border-slate-300`

  // Seeded simple products have SKUs without option rows, so those are picked by summary instead.
  const matrix = detail.axes.length > 0 && variants.every((v) => v.options.length === detail.axes.length)
  if (!matrix) {
    return (
      <div role="group" aria-label="Variant" className="flex flex-wrap gap-2">
        {variants.map((v) => (
          <button key={v.variant_id} type="button" aria-pressed={v === selected} className={pill(v === selected)} onClick={() => onSelect(v)}>
            {v.option_summary ?? v.sku_code}
          </button>
        ))}
      </div>
    )
  }

  return detail.axes.map((axis) => (
    <div key={axis.option_group_id} role="group" aria-label={axis.group_name} className="mb-3">
      <p className="mb-1.5 text-slate-600">{axis.group_name}</p>
      <div className="flex flex-wrap gap-2">
        {axis.values.map((value) => {
          const target = closestVariant(variants, value.option_value_id, selected)
          const active = hasOption(selected, value.option_value_id)
          return (
            <button
              key={value.option_value_id}
              type="button"
              aria-pressed={active}
              disabled={!target}
              className={pill(active)}
              onClick={() => target && onSelect(target)}
            >
              {value.value_label}
            </button>
          )
        })}
      </div>
    </div>
  ))
}

/** Every stock change also writes a temporal row, so merge neighbours whose prices are equal. */
function priceChanges(rows: PriceHistoryRow[]): PriceHistoryRow[] {
  const merged: PriceHistoryRow[] = []
  for (const row of rows) {
    const last = merged.at(-1)
    if (last && last.sale_price === row.sale_price && last.base_price === row.base_price) last.valid_to = row.valid_to
    else merged.push({ ...row })
  }
  return merged.reverse()
}

function PriceHistory({ rows }: { rows: PriceHistoryRow[] }) {
  return (
    <section className="card p-5">
      <h2 className="mb-3 text-base font-semibold">
        Price history
        <SchemaBadge>ProductVariant FOR SYSTEM_TIME ALL</SchemaBadge>
      </h2>
      <table className="w-full">
        <thead className="text-left text-slate-500">
          <tr>
            <th className="pb-2 font-medium">From</th>
            <th className="pb-2 font-medium">Until</th>
            <th className="pb-2 text-right font-medium">Price</th>
          </tr>
        </thead>
        <tbody>
          {priceChanges(rows).map((row) => (
            <tr key={row.valid_from} className="border-t border-slate-100">
              <td className="py-2">{formatDateTime(parseUtc(row.valid_from))}</td>
              <td className="py-2">{row.valid_to.startsWith('9999') ? 'Now' : formatDateTime(parseUtc(row.valid_to))}</td>
              <td className="py-2 text-right font-medium tabular-nums">{formatVnd(row.sale_price)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  )
}

function Reviews({ detail }: { detail: ProductDetail }) {
  return (
    <section className="card p-5">
      <h2 className="mb-3 text-base font-semibold">
        Reviews ({detail.reviews.length})
        <SchemaBadge>Ordering.Review</SchemaBadge>
      </h2>
      {detail.reviews.length === 0 && <p className="text-slate-500">No reviews yet. Buyers can review after an order is completed.</p>}
      <ul className="divide-y divide-slate-100">
        {detail.reviews.map((r) => (
          <li key={r.review_id} className="py-3">
            <p className="flex flex-wrap items-center gap-x-2">
              <span className="font-medium">{r.buyer_name}</span>
              <Stars value={r.rating} />
              <span className="text-xs text-slate-500">{formatDate(parseLocal(r.created_timestamp))}</span>
            </p>
            {r.option_summary && <p className="text-xs text-slate-500">{r.option_summary}</p>}
            {r.comment && <p className="mt-1">{r.comment}</p>}
            {r.seller_reply && (
              <p className="mt-2 rounded-md bg-slate-50 px-3 py-2">
                <span className="font-medium">{detail.product.shop_name}:</span> {r.seller_reply}
              </p>
            )}
          </li>
        ))}
      </ul>
    </section>
  )
}

function Description({ detail }: { detail: ProductDetail }) {
  const { product, attributes } = detail
  const blocks = parseJson<{ type?: string; body?: string }[]>(product.rich_description_json)
  const paragraphs = (Array.isArray(blocks) ? blocks : []).flatMap((b) => (b.body ? [b.body] : []))
  if (paragraphs.length === 0 && product.plain_description_text) paragraphs.push(product.plain_description_text)

  return (
    <section className="card p-5">
      <h2 className="mb-3 text-base font-semibold">
        About this product
        <SchemaBadge>Catalog.ProductDetail</SchemaBadge>
      </h2>
      {paragraphs.length === 0 && attributes.length === 0 && <p className="text-slate-500">The shop has not added a description.</p>}
      {paragraphs.map((text, i) => (
        <p key={i} className="mb-3 max-w-prose">
          {text}
        </p>
      ))}
      {attributes.length > 0 && (
        <dl className="grid max-w-md grid-cols-2 gap-y-2">
          {attributes.map((a) => (
            <div key={a.attribute_id} className="contents">
              <dt className="text-slate-500">{a.attribute_name}</dt>
              <dd>
                {a.attribute_value} {a.unit}
              </dd>
            </div>
          ))}
        </dl>
      )}
    </section>
  )
}

function PurchasePanel({
  detail,
  variants,
  selected,
  onSelect,
}: {
  detail: ProductDetail
  variants: ProductVariant[]
  selected: ProductVariant
  onSelect: (variant: ProductVariant) => void
}) {
  const send = useRequest()
  const navigate = useNavigate()
  const cart = useCart()
  const { run, busy } = useAction()
  const [quantity, setQuantity] = useState(1)

  const flashLeft =
    selected.flash_price === null ? 0 : (selected.flash_allocated_stock ?? 0) - (selected.flash_sold_count ?? 0)
  const onFlash = selected.flash_price !== null && flashLeft > 0
  const price = onFlash ? selected.flash_price! : selected.sale_price
  const stock = selected.available_stock
  const amount = Math.min(quantity, Math.max(stock, 1))

  const add = (success?: string) =>
    run(async () => {
      await send('/api/buyer/cart/items', { method: 'POST', body: { variant_id: selected.variant_id, quantity: amount } })
      cart.reload()
    }, success)

  return (
    <>
      <div className="my-4 rounded-md bg-slate-50 px-4 py-3">
        <p className="flex flex-wrap items-baseline gap-x-3">
          <span className="text-2xl font-bold text-accent">{formatVnd(price)}</span>
          {selected.base_price > price && <span className="text-slate-500 line-through">{formatVnd(selected.base_price)}</span>}
        </p>
        {onFlash && (
          <p className="mt-1 font-medium text-accent">
            Flash sale: {flashLeft} left, limit {selected.flash_limit_per_user} per buyer
          </p>
        )}
        {selected.flash_price !== null && !onFlash && (
          // usp_Checkout still matches the campaign and rejects the order (50005) until it ends.
          <p className="mt-1 text-amber-800">Flash sale stock is sold out. You can order this item again once the sale ends.</p>
        )}
      </div>

      <VariantPicker detail={detail} variants={variants} selected={selected} onSelect={onSelect} />

      <div className="mt-4 flex items-center gap-3">
        <QuantityInput value={amount} max={stock} disabled={stock === 0} onChange={setQuantity} />
        <span className={stock === 0 ? 'font-medium text-red-700' : 'text-slate-600'}>
          {stock === 0 ? 'Out of stock' : `${formatNumber(stock)} in stock`}
        </span>
      </div>
      <p className="mt-2 text-xs text-slate-500">
        SKU {selected.sku_code}
        <SchemaBadge>Catalog.ProductVariant</SchemaBadge>
      </p>

      <div className="mt-5 flex flex-wrap gap-3">
        <button type="button" className="btn btn-soft" disabled={busy || stock === 0} onClick={() => add('Added to cart')}>
          Add to cart
        </button>
        <button
          type="button"
          className="btn btn-primary"
          disabled={busy || stock === 0}
          onClick={async () => {
            if (await add()) navigate('/cart')
          }}
        >
          Buy now
        </button>
      </div>
    </>
  )
}

export function ProductPage() {
  const { productId } = useParams()
  const { data, error, loading, reload } = useApi<ProductDetail>(`/api/catalog/products/${productId}`)
  const [variantId, setVariantId] = useState<number | null>(null)
  const [mediaKey, setMediaKey] = useState<string | null>(null)

  if (loading) return <Loading label="Loading product…" />
  if (!data) return error ? <ErrorPanel error={error} onRetry={reload} /> : null

  const { product, media } = data
  const variants = data.variants.filter((v) => v.is_active)
  const selected =
    variants.find((v) => v.variant_id === variantId) ?? variants.find((v) => v.available_stock > 0) ?? variants[0]
  const purchasable = product.status === 'Active' && selected

  return (
    <>
      <nav aria-label="Breadcrumb" className="mb-4 text-slate-500">
        <Link to="/" className="hover:text-accent">
          Products
        </Link>
        {' / '}
        <Link to={`/?category=${product.category_id}`} className="hover:text-accent">
          {product.category_name}
        </Link>
      </nav>

      <div className="card mb-6 grid gap-8 p-5 md:grid-cols-2">
        <div>
          <ProductArt
            imgKey={mediaKey ?? selected?.variant_img_key ?? product.thumbnail_img_key}
            title={product.product_title}
            className="w-full rounded-md"
          />
          {media.length > 1 && (
            <div className="mt-3 flex gap-2">
              {media.map((m, i) => (
                <button
                  key={m.media_id}
                  type="button"
                  aria-label={`Show image ${i + 1}`}
                  onClick={() => setMediaKey(m.media_key)}
                  className={`w-20 overflow-hidden rounded border-2 ${(mediaKey ?? media[0].media_key) === m.media_key ? 'border-accent' : 'border-transparent'}`}
                >
                  <ProductArt imgKey={m.media_key} title="" className="w-full" />
                </button>
              ))}
            </div>
          )}
        </div>

        <div>
          <h1 className="text-xl font-semibold">{product.product_title}</h1>
          <p className="mt-1 flex flex-wrap items-center gap-x-2 text-slate-600">
            {product.avg_rating !== null && (
              <>
                <Stars value={product.avg_rating} /> {product.avg_rating.toFixed(1)} ·
              </>
            )}
            <span>{formatNumber(product.total_sold_count)} sold</span>
          </p>
          <p className="mt-1 text-slate-600">
            Sold by <span className="font-medium text-slate-800">{product.shop_name}</span>
            {product.ship_from_province && `, ships from ${product.ship_from_province}`}
          </p>
          {purchasable ? (
            <PurchasePanel
              key={selected.variant_id}
              detail={data}
              variants={variants}
              selected={selected}
              onSelect={(v) => setVariantId(v.variant_id)}
            />
          ) : (
            <p className="mt-4 rounded-md bg-slate-100 px-4 py-3">This product is not available right now.</p>
          )}
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <div className="space-y-6">
          <Description detail={data} />
          {selected && <PriceHistory rows={data.priceHistory.filter((h) => h.variant_id === selected.variant_id)} />}
        </div>
        <Reviews detail={data} />
      </div>
    </>
  )
}
