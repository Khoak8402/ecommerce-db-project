import { useState, type FormEvent } from 'react'
import type { Address } from '../../api/types'
import { Field, InlineError, Modal } from '../../components/ui'
import { usePersona, useRequest } from '../../context/PersonaContext'
import { useAction } from '../../lib/hooks'

export function AddressForm({ address, onClose, onSaved }: { address?: Address; onClose: () => void; onSaved: () => void }) {
  const { list } = usePersona()
  const send = useRequest()
  const { run, busy, error } = useAction({ inline: true })
  const [form, setForm] = useState({
    country_id: address?.country_id ?? list?.countries[0]?.country_id ?? 1,
    recipient_full_name: address?.recipient_full_name ?? '',
    phone_number: address?.phone_number ?? '',
    region_province: address?.region_province ?? '',
    district_ward: address?.district_ward ?? '',
    detail_address: address?.detail_address ?? '',
    postal_code: address?.postal_code ?? '',
    label: address?.label ?? 'Home',
    is_default: address?.is_default ?? false,
  })
  const text = (key: 'recipient_full_name' | 'phone_number' | 'region_province' | 'district_ward' | 'detail_address' | 'postal_code') => ({
    className: 'input',
    value: form[key],
    onChange: (e: { target: { value: string } }) => setForm((f) => ({ ...f, [key]: e.target.value })),
  })

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    const { country_id, ...editable } = form
    const saved = await run(
      () =>
        address
          ? send(`/api/buyer/addresses/${address.address_id}`, { method: 'PATCH', body: editable })
          : send('/api/buyer/addresses', { method: 'POST', body: { ...editable, country_id, postal_code: form.postal_code || null } }),
      'Address saved',
    )
    if (saved) {
      onSaved()
      onClose()
    }
  }

  return (
    <Modal title={address ? 'Edit address' : 'Add an address'} onClose={onClose}>
      <form className="space-y-4" onSubmit={submit}>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Recipient">
            <input required maxLength={150} autoComplete="name" {...text('recipient_full_name')} />
          </Field>
          <Field label="Phone number">
            <input required minLength={5} maxLength={20} type="tel" autoComplete="tel" {...text('phone_number')} />
          </Field>
          <Field label="Country">
            {/* The update endpoint cannot change the country. */}
            <select
              className="input"
              disabled={!!address}
              value={form.country_id}
              onChange={(e) => setForm((f) => ({ ...f, country_id: Number(e.target.value) }))}
            >
              {list?.countries.map((c) => (
                <option key={c.country_id} value={c.country_id}>
                  {c.country_name}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Province or city">
            <input required maxLength={100} {...text('region_province')} />
          </Field>
          <Field label="District and ward">
            <input required maxLength={150} {...text('district_ward')} />
          </Field>
          <Field label="Postal code (optional)">
            <input maxLength={20} autoComplete="postal-code" {...text('postal_code')} />
          </Field>
        </div>
        <Field label="Street address">
          <input required maxLength={300} autoComplete="street-address" {...text('detail_address')} />
        </Field>
        <div className="flex flex-wrap items-center gap-6">
          <label className="flex items-center gap-2">
            Label
            <select className="input w-auto" value={form.label} onChange={(e) => setForm((f) => ({ ...f, label: e.target.value }))}>
              <option>Home</option>
              <option>Office</option>
              <option>Other</option>
            </select>
          </label>
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={form.is_default}
              disabled={address?.is_default}
              onChange={(e) => setForm((f) => ({ ...f, is_default: e.target.checked }))}
            />
            Use as my default address
          </label>
        </div>
        <InlineError message={error} />
        <div className="flex justify-end gap-3">
          <button type="button" className="btn btn-secondary" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn btn-primary" disabled={busy}>
            Save address
          </button>
        </div>
      </form>
    </Modal>
  )
}
