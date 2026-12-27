import { useState, type FormEvent } from 'react'
import type { ShopAddress } from '../../api/types'
import { ErrorPanel, Field, FormActions, InlineError, Loading, Modal, SchemaBadge } from '../../components/ui'
import { usePersona, useRequest } from '../../context/PersonaContext'
import { useAction, useApi } from '../../lib/hooks'
import { RoleNote } from './RoleNote'
import { useStaff } from './staff'

function WarehouseForm({ onClose, onSaved }: { onClose: () => void; onSaved: () => void }) {
  const { list } = usePersona()
  const send = useRequest()
  const { run, busy, error } = useAction({ inline: true })
  const [country, setCountry] = useState(list?.countries[0]?.country_id ?? 1)
  const [form, setForm] = useState({
    address_label: '',
    contact_full_name: '',
    phone_number: '',
    region_province: '',
    district_ward: '',
    detail_address: '',
    postal_code: '',
  })
  const [pickup, setPickup] = useState(false)
  const [returns, setReturns] = useState(false)
  const text = (key: keyof typeof form) => ({
    className: 'input',
    value: form[key],
    onChange: (e: { target: { value: string } }) => setForm((f) => ({ ...f, [key]: e.target.value })),
  })

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    const body = {
      ...form,
      country_id: country,
      postal_code: form.postal_code || null,
      is_default_pickup: pickup,
      is_default_return: returns,
    }
    if (await run(() => send('/api/seller/addresses', { method: 'POST', body }), 'Warehouse added')) {
      onSaved()
      onClose()
    }
  }

  return (
    <Modal title="Add a warehouse" onClose={onClose}>
      <form className="space-y-4" onSubmit={submit}>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Warehouse name">
            <input required maxLength={60} {...text('address_label')} />
          </Field>
          <Field label="Contact person">
            <input required maxLength={150} {...text('contact_full_name')} />
          </Field>
          <Field label="Phone number">
            <input required type="tel" minLength={5} maxLength={20} {...text('phone_number')} />
          </Field>
          <Field label="Country">
            <select className="input" value={country} onChange={(e) => setCountry(Number(e.target.value))}>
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
          <Field label="Street address">
            <input required maxLength={300} {...text('detail_address')} />
          </Field>
          <Field label="Postal code (optional)">
            <input maxLength={20} {...text('postal_code')} />
          </Field>
        </div>
        <div className="space-y-2">
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={pickup} onChange={(e) => setPickup(e.target.checked)} />
            Couriers pick up orders here
          </label>
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={returns} onChange={(e) => setReturns(e.target.checked)} />
            Buyers send returns here
          </label>
        </div>
        <InlineError message={error} />
        <FormActions submit="Add warehouse" busy={busy} onClose={onClose} />
      </form>
    </Modal>
  )
}

export function WarehouseSection() {
  const { data, error, loading, reload } = useApi<ShopAddress[]>('/api/seller/addresses')
  const { list } = usePersona()
  const { can } = useStaff()
  const [adding, setAdding] = useState(false)

  return (
    <section className="card p-5">
      <header className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-base font-semibold">
          Warehouses
          <SchemaBadge>Seller.ShopAddress</SchemaBadge>
        </h2>
        {can('manageWarehouses') && (
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => setAdding(true)}>
            Add a warehouse
          </button>
        )}
      </header>
      <RoleNote ability="manageWarehouses" action="add warehouses" />
      {loading && <Loading />}
      {error && !data && <ErrorPanel error={error} onRetry={reload} />}
      {data?.length === 0 && <p className="text-slate-500">No warehouses yet.</p>}
      <ul className="divide-y divide-slate-100">
        {data?.map((a) => (
          <li key={a.shop_address_id} className="py-3">
            <p className="font-medium">{a.address_label}</p>
            <p className="text-slate-600">
              {[a.detail_address, a.district_ward, a.region_province, list?.countries.find((c) => c.country_id === a.country_id)?.country_name]
                .filter(Boolean)
                .join(', ')}
            </p>
            <p className="text-slate-600">
              {a.contact_full_name}, {a.phone_number}
            </p>
            {(a.is_default_pickup || a.is_default_return) && (
              <p className="mt-1 text-xs text-slate-500">
                {[a.is_default_pickup && 'Default pickup', a.is_default_return && 'Default return'].filter(Boolean).join(', ')}
              </p>
            )}
          </li>
        ))}
      </ul>
      {adding && <WarehouseForm onClose={() => setAdding(false)} onSaved={reload} />}
    </section>
  )
}
