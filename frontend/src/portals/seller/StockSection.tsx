import { useState, type FormEvent } from 'react'
import type { SellerVariant } from '../../api/types'
import { Field, FormActions, InlineError, Modal, SchemaBadge } from '../../components/ui'
import { useRequest } from '../../context/PersonaContext'
import { formatNumber } from '../../lib/format'
import { useAction } from '../../lib/hooks'
import { RoleNote } from './RoleNote'
import { useStaff } from './staff'

function AdjustForm({ variant, onClose, onSaved }: { variant: SellerVariant; onClose: () => void; onSaved: () => void }) {
  const send = useRequest()
  const { run, busy, error } = useAction({ inline: true })
  const [type, setType] = useState('Restock')
  const [delta, setDelta] = useState('')
  const available = variant.stock_on_hand - variant.stock_reserved
  const change = Number(delta) || 0

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    const body = { quantity_delta: change, transaction_type: type }
    if (await run(() => send(`/api/seller/variants/${variant.variant_id}/stock`, { method: 'POST', body }), 'Stock updated')) {
      onSaved()
      onClose()
    }
  }

  return (
    <Modal title={`Adjust stock of ${variant.sku_code}`} onClose={onClose}>
      <form className="space-y-4" onSubmit={submit}>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Reason">
            <select className="input" value={type} onChange={(e) => setType(e.target.value)}>
              <option value="Restock">New stock arrived</option>
              <option value="ManualAdjust">Correct the count</option>
            </select>
          </Field>
          <Field
            label={type === 'Restock' ? 'Units to add' : 'Change (use a minus sign to remove)'}
            hint={`On hand: ${formatNumber(variant.stock_on_hand)}, after this change: ${formatNumber(variant.stock_on_hand + change)}`}
          >
            <input
              className="input"
              type="number"
              required
              step={1}
              min={type === 'Restock' ? 1 : -available}
              max={1_000_000}
              value={delta}
              onChange={(e) => setDelta(e.target.value)}
            />
          </Field>
        </div>
        <InlineError message={error} />
        <FormActions submit="Update stock" busy={busy || change === 0} onClose={onClose} />
      </form>
    </Modal>
  )
}

export function StockSection({ variants, onChanged }: { variants: SellerVariant[]; onChanged: () => void }) {
  const { can } = useStaff()
  const [adjusting, setAdjusting] = useState<SellerVariant | null>(null)

  return (
    <section className="card mb-5 p-5">
      <h2 className="mb-3 text-base font-semibold">
        Stock
        <SchemaBadge>Catalog.usp_AdjustVariantStock</SchemaBadge>
      </h2>
      <RoleNote ability="adjustStock" action="adjust stock" />
      <div className="-mx-4 relative overflow-x-auto">
        <table className="data-table tabular-nums">
          <thead>
            <tr>
              <th>SKU</th>
              <th>Options</th>
              <th className="text-right">On hand</th>
              <th className="text-right">Reserved</th>
              <th className="text-right">Available</th>
              <th>
                <span className="sr-only">Actions</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {variants.map((v) => (
              <tr key={v.variant_id} className={v.is_active ? '' : 'text-slate-500'}>
                <td className="font-medium whitespace-nowrap">{v.sku_code}</td>
                <td>
                  {v.option_summary}
                  {!v.is_active && ' (not on sale)'}
                </td>
                <td className="text-right">{formatNumber(v.stock_on_hand)}</td>
                <td className="text-right">{formatNumber(v.stock_reserved)}</td>
                <td className="text-right">{formatNumber(v.stock_on_hand - v.stock_reserved)}</td>
                <td className="text-right">
                  {can('adjustStock') && (
                    <button type="button" className="btn btn-secondary btn-sm" onClick={() => setAdjusting(v)}>
                      Adjust
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {adjusting && <AdjustForm variant={adjusting} onClose={() => setAdjusting(null)} onSaved={onChanged} />}
    </section>
  )
}
