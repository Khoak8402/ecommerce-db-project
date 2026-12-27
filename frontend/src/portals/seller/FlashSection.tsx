import { useState, type FormEvent } from 'react'
import type { FlashNominations, SellerProductDetail, SellerProductRow } from '../../api/types'
import { ErrorPanel, Field, FormActions, InlineError, Loading, Modal, SchemaBadge, StatusBadge } from '../../components/ui'
import { useRequest } from '../../context/PersonaContext'
import { formatDateTime, formatNumber, formatVnd, parseLocal } from '../../lib/format'
import { useAction, useApi } from '../../lib/hooks'
import { useStaff } from './staff'

type Campaign = FlashNominations['campaigns'][number]

function NominateForm({ campaigns, onClose, onSaved }: { campaigns: Campaign[]; onClose: () => void; onSaved: () => void }) {
  const send = useRequest()
  const { run, busy, error } = useAction({ inline: true })
  const products = useApi<SellerProductRow[]>('/api/seller/products?limit=200')
  const [productId, setProductId] = useState('')
  const detail = useApi<SellerProductDetail>(productId ? `/api/seller/products/${productId}` : null)
  const [form, setForm] = useState({ campaign: String(campaigns[0]?.campaign_id ?? ''), variant: '', price: '', stock: '', perUser: '1' })
  const variants = detail.data?.variants.filter((v) => v.is_active) ?? []
  const variant = variants.find((v) => String(v.variant_id) === form.variant)
  const available = variant && variant.stock_on_hand - variant.stock_reserved
  const loadError = products.error ?? detail.error
  const input = (key: keyof typeof form) => ({
    className: 'input',
    required: true,
    value: form[key],
    onChange: (e: { target: { value: string } }) => setForm((f) => ({ ...f, [key]: e.target.value })),
  })

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    const body = {
      campaign_id: Number(form.campaign),
      variant_id: Number(form.variant),
      flash_price: Number(form.price),
      allocated_stock: Number(form.stock),
      limit_per_user: Number(form.perUser),
    }
    const duplicate = { 2601: 'This SKU is already nominated for the campaign.' }
    if (await run(() => send('/api/seller/flash-sales/nominate', { method: 'POST', body }), 'Nomination sent to ShopHub', duplicate)) {
      onSaved()
      onClose()
    }
  }

  return (
    <Modal title="Nominate a flash sale item" onClose={onClose}>
      <form className="space-y-4" onSubmit={submit}>
        <Field label="Campaign">
          <select {...input('campaign')}>
            {campaigns.map((c) => (
              <option key={c.campaign_id} value={c.campaign_id}>
                {c.campaign_name}, ends {formatDateTime(parseLocal(c.end_time))}
              </option>
            ))}
          </select>
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Product">
            <select
              className="input"
              required
              value={productId}
              onChange={(e) => {
                setProductId(e.target.value)
                setForm((f) => ({ ...f, variant: '' }))
              }}
            >
              <option value="">Choose…</option>
              {products.data
                ?.filter((p) => p.status === 'Active')
                .map((p) => (
                  <option key={p.product_id} value={p.product_id}>
                    {p.product_title}
                  </option>
                ))}
            </select>
          </Field>
          <Field label="SKU">
            <select {...input('variant')} disabled={!detail.data}>
              <option value="">Choose…</option>
              {variants.map((v) => (
                <option key={v.variant_id} value={v.variant_id}>
                  {v.option_summary ?? v.sku_code}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Flash price (₫)" hint={variant && `Normal price ${formatVnd(variant.sale_price)}`}>
            <input {...input('price')} type="number" min={1} max={variant?.sale_price} step="any" />
          </Field>
          <Field label="Units for the sale" hint={available !== undefined ? `${formatNumber(available)} available` : undefined}>
            <input {...input('stock')} type="number" min={1} max={available} step={1} />
          </Field>
          <Field label="Limit per buyer">
            <input {...input('perUser')} type="number" min={1} step={1} />
          </Field>
        </div>
        <InlineError message={error ?? loadError?.message ?? null} />
        <FormActions submit="Send nomination" busy={busy} onClose={onClose} />
      </form>
    </Modal>
  )
}

export function FlashSection() {
  const { data, error, loading, reload } = useApi<FlashNominations>('/api/seller/flash-sales')
  const { can } = useStaff()
  const [nominating, setNominating] = useState(false)
  // The API filters by status only, so drop campaigns whose end time has passed.
  const open = data?.campaigns.filter((c) => parseLocal(c.end_time) > new Date()) ?? []

  return (
    <section className="card overflow-hidden">
      <header className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
        <h2 className="text-base font-semibold">
          Flash sale nominations
          <SchemaBadge>Promotion.FlashSaleItem</SchemaBadge>
        </h2>
        {can('promote') && open.length > 0 && (
          <button type="button" className="btn btn-primary btn-sm" onClick={() => setNominating(true)}>
            Nominate an item
          </button>
        )}
      </header>
      {loading && <Loading label="Loading flash sales…" />}
      {error && !data && <ErrorPanel error={error} onRetry={reload} />}
      {data && open.length === 0 && <p className="px-4 pb-3 text-slate-600">No campaign is open for nominations.</p>}
      {data?.nominations.length === 0 && <p className="px-4 pb-4 text-slate-500">No items nominated yet.</p>}
      {!!data?.nominations.length && (
        <div className="relative overflow-x-auto">
          <table className="data-table">
            <thead>
              <tr>
                <th>Item</th>
                <th>Campaign</th>
                <th>Status</th>
                <th className="text-right">Flash price</th>
                <th className="text-right">Sold</th>
                <th className="text-right">Per buyer</th>
              </tr>
            </thead>
            <tbody>
              {data.nominations.map((n) => (
                <tr key={n.flash_item_id}>
                  <td className="min-w-52">
                    <p className="font-medium">{n.product_title}</p>
                    <p className="text-xs text-slate-500">{n.sku_code}</p>
                  </td>
                  <td>{n.campaign_name}</td>
                  <td>
                    <StatusBadge status={n.approval_status} />
                  </td>
                  <td className="text-right whitespace-nowrap tabular-nums">
                    {formatVnd(n.flash_price)}
                    <p className="text-xs text-slate-500">
                      <s>{formatVnd(n.sale_price)}</s>
                    </p>
                  </td>
                  <td className="text-right whitespace-nowrap tabular-nums">
                    {n.sold_count} of {n.allocated_stock}
                  </td>
                  <td className="text-right tabular-nums">{n.limit_per_user}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {nominating && <NominateForm campaigns={open} onClose={() => setNominating(false)} onSaved={reload} />}
    </section>
  )
}
