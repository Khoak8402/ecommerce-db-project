import { useState, type FormEvent } from 'react'
import { Field, InlineError, Modal } from '../../components/ui'
import { usePersona, useRequest } from '../../context/PersonaContext'
import { useAction } from '../../lib/hooks'

const slugify = (name: string) =>
  name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/gi, 'd')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')

const INITIAL = {
  legal_full_name: '',
  nationality: 'Vietnamese',
  id_type: 'CCCD',
  national_id_number: '',
  permanent_address: '',
  shop_name: '',
  shop_description: '',
  warehouse_province: '',
  warehouse_district: '',
  warehouse_detail: '',
  warehouse_phone: '',
}

export function SellerApplication({ onClose, onSubmitted }: { onClose: () => void; onSubmitted: () => void }) {
  const { list } = usePersona()
  const send = useRequest()
  const { run, busy, error } = useAction({ inline: true })
  const [form, setForm] = useState(INITIAL)
  const [countryId, setCountryId] = useState(list?.countries[0]?.country_id ?? 1)
  const slug = slugify(form.shop_name)

  const bind = (key: keyof typeof INITIAL) => ({
    className: 'input',
    value: form[key],
    onChange: (e: { target: { value: string } }) => setForm((f) => ({ ...f, [key]: e.target.value })),
  })

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    const body = { ...form, shop_description: form.shop_description || null, shop_slug: slug, country_id: countryId }
    if (await run(() => send('/api/buyer/seller-kyc', { method: 'POST', body }), 'Application sent for review')) {
      onSubmitted()
      onClose()
    }
  }

  return (
    <Modal title="Apply to open a shop" onClose={onClose}>
      <form className="space-y-5" onSubmit={submit}>
        <fieldset className="grid gap-4 sm:grid-cols-2">
          <legend className="mb-2 font-semibold">Owner identity</legend>
          <Field label="Legal full name">
            <input required minLength={2} maxLength={150} {...bind('legal_full_name')} />
          </Field>
          <Field label="Nationality">
            <input required maxLength={60} {...bind('nationality')} />
          </Field>
          <Field label="ID document">
            <select {...bind('id_type')}>
              <option value="CCCD">CCCD</option>
              <option value="NationalID">National ID</option>
              <option value="Passport">Passport</option>
            </select>
          </Field>
          <Field label="Document number" hint="Demo database: use a made-up number.">
            <input required minLength={5} maxLength={50} autoComplete="off" {...bind('national_id_number')} />
          </Field>
          <div className="sm:col-span-2">
            <Field label="Permanent address">
              <input required minLength={3} maxLength={500} {...bind('permanent_address')} />
            </Field>
          </div>
        </fieldset>
        <fieldset className="grid gap-4">
          <legend className="mb-2 font-semibold">Shop</legend>
          <Field label="Shop name" hint={slug ? `Shop address: /${slug}` : undefined}>
            <input required minLength={2} maxLength={150} {...bind('shop_name')} />
          </Field>
          <Field label="Description (optional)">
            <textarea rows={2} maxLength={1000} {...bind('shop_description')} />
          </Field>
        </fieldset>
        <fieldset className="grid gap-4 sm:grid-cols-2">
          <legend className="mb-2 font-semibold">Pickup warehouse</legend>
          <Field label="Country">
            <select className="input" value={countryId} onChange={(e) => setCountryId(Number(e.target.value))}>
              {list?.countries.map((c) => (
                <option key={c.country_id} value={c.country_id}>
                  {c.country_name}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Province or city">
            <input required maxLength={100} {...bind('warehouse_province')} />
          </Field>
          <Field label="District and ward">
            <input required maxLength={150} {...bind('warehouse_district')} />
          </Field>
          <Field label="Phone number">
            <input required type="tel" minLength={5} maxLength={20} {...bind('warehouse_phone')} />
          </Field>
          <div className="sm:col-span-2">
            <Field label="Street address">
              <input required maxLength={300} {...bind('warehouse_detail')} />
            </Field>
          </div>
        </fieldset>
        <InlineError message={error} />
        <div className="flex justify-end gap-3">
          <button type="button" className="btn btn-secondary" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn btn-primary" disabled={busy || slug.length < 2}>
            Send application
          </button>
        </div>
      </form>
    </Modal>
  )
}
