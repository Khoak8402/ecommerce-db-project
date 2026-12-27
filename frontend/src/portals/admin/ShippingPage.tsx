import { useState, type FormEvent } from 'react'
import type { AdminShippingMethod } from '../../api/types'
import { Field, FormActions, InlineError, Modal, PageTitle, StatusBadge } from '../../components/ui'
import { useRequest } from '../../context/PersonaContext'
import { formatNumber, formatVnd } from '../../lib/format'
import { useAction, useApi } from '../../lib/hooks'
import { LoadState } from './LoadState'

const TIERS = ['Instant', 'Express', 'Standard', 'Bulky']

function RateCardForm({ method, onClose, onSaved }: { method: AdminShippingMethod | null; onClose: () => void; onSaved: () => void }) {
  const send = useRequest()
  const { run, busy, error } = useAction({ inline: true })
  const [form, setForm] = useState({
    carrier: method?.carrier_name ?? '',
    tier: method?.service_tier ?? 'Standard',
    baseFee: String(method?.base_fee ?? ''),
    perKg: String(method?.fee_per_kg ?? ''),
    maxWeight: String(method?.max_weight_grams ?? ''),
  })
  const [cod, setCod] = useState(method?.supports_cod ?? true)
  const [active, setActive] = useState(method?.is_active ?? true)
  const input = (key: keyof typeof form) => ({
    className: 'input',
    required: true,
    value: form[key],
    onChange: (e: { target: { value: string } }) => setForm((f) => ({ ...f, [key]: e.target.value })),
  })

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    const rates = {
      base_fee: Number(form.baseFee),
      fee_per_kg: Number(form.perKg),
      max_weight_grams: Number(form.maxWeight),
      supports_cod: cod,
    }
    const save = method
      ? () => send(`/api/admin/shipping-methods/${method.shipping_method_id}`, { method: 'PATCH', body: { ...rates, is_active: active } })
      : () => send('/api/admin/shipping-methods', { method: 'POST', body: { carrier_name: form.carrier.trim(), service_tier: form.tier, ...rates } })
    const taken = { 2601: `${form.carrier.trim()} already has a rate card for the ${form.tier} service.` }
    if (await run(save, method ? 'Rate card updated' : 'Rate card added', taken)) {
      onSaved()
      onClose()
    }
  }

  return (
    <Modal title={method ? `Edit ${method.carrier_name} ${method.service_tier}` : 'Add a rate card'} onClose={onClose}>
      <form className="space-y-4" onSubmit={submit}>
        <div className="grid gap-4 sm:grid-cols-2">
          {!method && (
            <>
              <Field label="Carrier">
                <input {...input('carrier')} pattern=".*\S.*" maxLength={80} />
              </Field>
              <Field label="Service">
                <select {...input('tier')}>
                  {TIERS.map((t) => (
                    <option key={t}>{t}</option>
                  ))}
                </select>
              </Field>
            </>
          )}
          <Field label="Base fee (₫)">
            <input {...input('baseFee')} type="number" min={0} step="any" />
          </Field>
          <Field label="Fee per kg (₫)">
            <input {...input('perKg')} type="number" min={0} step="any" />
          </Field>
          <Field label="Weight limit (g)">
            <input {...input('maxWeight')} type="number" min={1} step={1} />
          </Field>
        </div>
        <div className="flex flex-wrap gap-x-6 gap-y-2">
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={cod} onChange={(e) => setCod(e.target.checked)} />
            Accepts cash on delivery
          </label>
          {method && (
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} />
              Offer at checkout
            </label>
          )}
        </div>
        <InlineError message={error} />
        <FormActions submit={method ? 'Save changes' : 'Add rate card'} busy={busy} onClose={onClose} />
      </form>
    </Modal>
  )
}

export function ShippingPage() {
  const query = useApi<AdminShippingMethod[]>('/api/admin/shipping-methods')
  const [dialog, setDialog] = useState<AdminShippingMethod | 'new' | null>(null)
  const { data } = query

  return (
    <>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <PageTitle badge="Ordering.ShippingMethod">Shipping rate cards</PageTitle>
        {data && (
          <button type="button" className="btn btn-primary btn-sm" onClick={() => setDialog('new')}>
            Add a rate card
          </button>
        )}
      </div>
      <LoadState query={query} />
      {data && (
        <div className="card relative overflow-x-auto">
          <table className="data-table">
            <thead>
              <tr>
                <th>Carrier</th>
                <th>Service</th>
                <th className="text-right">Base fee</th>
                <th className="text-right">Per kg</th>
                <th className="text-right">Weight limit</th>
                <th>Cash on delivery</th>
                <th>Status</th>
                <th>
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {data.map((m) => (
                <tr key={m.shipping_method_id}>
                  <td className="font-medium">{m.carrier_name}</td>
                  <td>{m.service_tier}</td>
                  <td className="text-right whitespace-nowrap tabular-nums">{formatVnd(m.base_fee)}</td>
                  <td className="text-right whitespace-nowrap tabular-nums">{formatVnd(m.fee_per_kg)}</td>
                  <td className="text-right whitespace-nowrap tabular-nums">{formatNumber(m.max_weight_grams / 1000)} kg</td>
                  <td>{m.supports_cod ? 'Yes' : 'No'}</td>
                  <td>
                    <StatusBadge status={m.is_active ? 'Active' : 'Inactive'} />
                  </td>
                  <td className="text-right">
                    <button type="button" className="btn btn-secondary btn-sm" onClick={() => setDialog(m)}>
                      Edit
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {dialog && <RateCardForm method={dialog === 'new' ? null : dialog} onClose={() => setDialog(null)} onSaved={query.reload} />}
    </>
  )
}
