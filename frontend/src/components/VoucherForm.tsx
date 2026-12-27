import { useState, type FormEvent } from 'react'
import type { DiscountMode } from '../api/types'
import { useRequest } from '../context/PersonaContext'
import { toInput } from '../lib/dates'
import { useAction } from '../lib/hooks'
import { Field, FormActions, InlineError, Modal } from './ui'

/** Creates a shop or platform voucher, depending on which portal's `path` it posts to. */
export function VoucherForm({ path, onClose, onSaved }: { path: string; onClose: () => void; onSaved: () => void }) {
  const send = useRequest()
  const { run, busy, error } = useAction({ inline: true })
  const [mode, setMode] = useState<DiscountMode>('Percentage')
  const [form, setForm] = useState(() => {
    const start = new Date()
    return {
      code: '',
      value: '',
      cap: '',
      minSpend: '0',
      quota: '100',
      perUser: '1',
      start: toInput(start),
      end: toInput(new Date(start.getTime() + 7 * 86_400_000)),
    }
  })
  const input = (key: keyof typeof form) => ({
    className: 'input',
    required: true,
    value: form[key],
    onChange: (e: { target: { value: string } }) => setForm((f) => ({ ...f, [key]: e.target.value })),
  })

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    const body = {
      voucher_code: form.code,
      discount_mode: mode,
      discount_value: Number(form.value),
      max_discount_cap: mode === 'Percentage' && form.cap ? Number(form.cap) : null,
      min_spend: Number(form.minSpend),
      usage_quota: Number(form.quota),
      limit_per_user: Number(form.perUser),
      valid_start_timestamp: form.start,
      valid_end_timestamp: form.end,
    }
    const taken = { 2627: `The code ${form.code} is already used on ShopHub. Choose another one.` }
    if (await run(() => send(path, { method: 'POST', body }), 'Voucher created', taken)) {
      onSaved()
      onClose()
    }
  }

  return (
    <Modal title="Create a voucher" onClose={onClose}>
      <form className="space-y-4" onSubmit={submit}>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Code" hint="Letters and digits. It must be unique on ShopHub.">
            <input
              {...input('code')}
              minLength={2}
              maxLength={32}
              pattern="[A-Z0-9]+"
              onChange={(e) => setForm((f) => ({ ...f, code: e.target.value.toUpperCase() }))}
            />
          </Field>
          <Field label="Discount">
            <select className="input" value={mode} onChange={(e) => setMode(e.target.value as DiscountMode)}>
              <option value="Percentage">Percentage off</option>
              <option value="FixedAmount">Amount off</option>
              <option value="FreeShipping">Off shipping</option>
            </select>
          </Field>
          <Field label={mode === 'Percentage' ? 'Percent off' : 'Amount off (₫)'}>
            <input {...input('value')} type="number" min={1} max={mode === 'Percentage' ? 100 : undefined} step="any" />
          </Field>
          {mode === 'Percentage' && (
            <Field label="Largest discount (₫, optional)">
              <input {...input('cap')} type="number" required={false} min={1} step="any" />
            </Field>
          )}
          <Field label="Minimum spend (₫)">
            <input {...input('minSpend')} type="number" min={0} step="any" />
          </Field>
          <Field label="Total uses">
            <input {...input('quota')} type="number" min={1} step={1} />
          </Field>
          <Field label="Uses per buyer">
            <input {...input('perUser')} type="number" min={1} step={1} />
          </Field>
          <Field label="Starts">
            <input {...input('start')} type="datetime-local" />
          </Field>
          <Field label="Ends">
            <input {...input('end')} type="datetime-local" min={form.start} />
          </Field>
        </div>
        <InlineError message={error} />
        <FormActions submit="Create voucher" busy={busy} onClose={onClose} />
      </form>
    </Modal>
  )
}
