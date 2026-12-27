import { useState, type FormEvent } from 'react'
import type { Address, ProfileResponse, SavedMethodType, SavedPaymentMethod } from '../../api/types'
import { ErrorPanel, Field, InlineError, Loading, Modal, PageTitle, SchemaBadge, StatusBadge } from '../../components/ui'
import { usePersona, useRequest } from '../../context/PersonaContext'
import { addressLine, humanize } from '../../lib/format'
import { useAction, useApi } from '../../lib/hooks'
import { AddressForm } from './AddressForm'
import { SellerApplication } from './SellerApplication'

function ProfileSection({ data, onSaved }: { data: ProfileResponse; onSaved: () => void }) {
  const send = useRequest()
  const { run, busy } = useAction()
  const { profile } = data
  const [phone, setPhone] = useState(profile.phone_number ?? '')
  const [gender, setGender] = useState(profile.gender ?? '')
  const [dob, setDob] = useState(profile.dob ?? '')

  const submit = (e: FormEvent) => {
    e.preventDefault()
    // The API ignores nulls, so clearing a field keeps its saved value.
    const body = { phone_number: phone || null, gender: gender || null, dob: dob || null }
    void run(() => send('/api/buyer/profile', { method: 'PATCH', body }), 'Profile saved').then((ok) => ok && onSaved())
  }

  return (
    <section className="card p-5">
      <h2 className="mb-1 text-base font-semibold">
        {profile.user_name}
        <SchemaBadge>Identity.User</SchemaBadge>
      </h2>
      <p className="mb-4 text-slate-600">{profile.email_address}</p>
      <form className="grid gap-4 sm:grid-cols-3" onSubmit={submit}>
        <Field label="Phone number">
          <input className="input" type="tel" maxLength={20} value={phone} onChange={(e) => setPhone(e.target.value)} />
        </Field>
        <Field label="Gender">
          <select className="input" value={gender} onChange={(e) => setGender(e.target.value)}>
            <option value="" disabled>
              Not set
            </option>
            <option>Male</option>
            <option>Female</option>
            <option>Other</option>
          </select>
        </Field>
        <Field label="Date of birth">
          <input className="input" type="date" value={dob} onChange={(e) => setDob(e.target.value)} />
        </Field>
        <div className="sm:col-span-3">
          <button type="submit" className="btn btn-primary" disabled={busy}>
            Save profile
          </button>
        </div>
      </form>
    </section>
  )
}

function AddressSection() {
  const { data, error, loading, reload } = useApi<Address[]>('/api/buyer/addresses')
  const send = useRequest()
  const { run, busy } = useAction()
  const [editing, setEditing] = useState<Address | 'new' | null>(null)

  return (
    <section className="card p-5">
      <header className="mb-3 flex items-center justify-between">
        <h2 className="text-base font-semibold">
          Addresses
          <SchemaBadge>Identity.UserAddress</SchemaBadge>
        </h2>
        <button type="button" className="btn btn-secondary btn-sm" onClick={() => setEditing('new')}>
          Add an address
        </button>
      </header>
      {loading && <Loading />}
      {error && !data && <ErrorPanel error={error} onRetry={reload} />}
      {data?.length === 0 && <p className="text-slate-500">No addresses saved.</p>}
      <ul className="divide-y divide-slate-100">
        {data?.map((a) => (
          <li key={a.address_id} className="flex flex-wrap items-start gap-3 py-3">
            <div className="min-w-60 flex-1">
              <p className="font-medium">
                {a.recipient_full_name}, {a.phone_number}
              </p>
              <p className="text-slate-600">{addressLine(a)}</p>
              <p className="text-xs text-slate-500">
                {a.label}
                {a.is_default && ', default'}
              </p>
            </div>
            <div className="flex gap-2">
              {!a.is_default && (
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  disabled={busy}
                  onClick={() =>
                    run(
                      () => send(`/api/buyer/addresses/${a.address_id}`, { method: 'PATCH', body: { is_default: true } }),
                      'Default address changed',
                    ).then(reload)
                  }
                >
                  Make default
                </button>
              )}
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => setEditing(a)}>
                Edit
              </button>
              <button
                type="button"
                className="btn btn-danger btn-sm"
                disabled={busy}
                onClick={() => run(() => send(`/api/buyer/addresses/${a.address_id}`, { method: 'DELETE' }), 'Address deleted').then(reload)}
              >
                Delete
              </button>
            </div>
          </li>
        ))}
      </ul>
      {editing && <AddressForm address={editing === 'new' ? undefined : editing} onClose={() => setEditing(null)} onSaved={reload} />}
    </section>
  )
}

const METHOD_LABELS: Record<SavedMethodType, string> = {
  EWallet: 'E-wallet',
  CreditCard: 'Credit card',
  DebitCard: 'Debit card',
  BankAccount: 'Bank account (for refunds)',
}

/** Collects only the last four digits: full card or account numbers must never reach this app. */
function PaymentMethodForm({ onClose, onSaved }: { onClose: () => void; onSaved: () => void }) {
  const send = useRequest()
  const { run, busy, error } = useAction({ inline: true })
  const [type, setType] = useState<SavedMethodType>('EWallet')
  const [provider, setProvider] = useState('')
  const [lastFour, setLastFour] = useState('')
  const [holder, setHolder] = useState('')
  const [expiry, setExpiry] = useState('')
  const [isDefault, setIsDefault] = useState(false)
  const isCard = type === 'CreditCard' || type === 'DebitCard'

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    const [year, month] = expiry.split('-').map(Number)
    const body = {
      method_type: type,
      provider_name: provider.trim(),
      account_display: isCard ? `**** **** ${lastFour}` : `****${lastFour}`,
      holder_name: holder.trim() || null,
      expiry_month: isCard ? month : null,
      expiry_year: isCard ? year : null,
      is_default: isDefault,
    }
    if (await run(() => send('/api/buyer/payment-methods', { method: 'POST', body }), 'Payment method saved')) {
      onSaved()
      onClose()
    }
  }

  return (
    <Modal title="Add a payment method" onClose={onClose}>
      <form className="space-y-4" onSubmit={submit}>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Type">
            <select className="input" value={type} onChange={(e) => setType(e.target.value as SavedMethodType)}>
              {Object.entries(METHOD_LABELS).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Provider">
            <input className="input" required maxLength={60} placeholder={isCard ? 'Visa' : type === 'EWallet' ? 'MoMo' : 'Vietcombank'} value={provider} onChange={(e) => setProvider(e.target.value)} />
          </Field>
          <Field label="Last 4 digits" hint="Never enter the full number.">
            <input className="input" required inputMode="numeric" pattern="[0-9]{4}" maxLength={4} autoComplete="off" value={lastFour} onChange={(e) => setLastFour(e.target.value)} />
          </Field>
          <Field label="Account holder">
            <input className="input" maxLength={150} required={isCard} value={holder} onChange={(e) => setHolder(e.target.value)} />
          </Field>
          {isCard && (
            <Field label="Expiry" hint="MM and year">
              <input className="input" type="month" required min="2024-01" max="2099-12" placeholder="2029-12" pattern="20[0-9]{2}-(0[1-9]|1[0-2])" value={expiry} onChange={(e) => setExpiry(e.target.value)} />
            </Field>
          )}
        </div>
        <label className="flex items-center gap-2">
          <input type="checkbox" checked={isDefault} onChange={(e) => setIsDefault(e.target.checked)} />
          Use as my default payment method
        </label>
        <InlineError message={error} />
        <div className="flex justify-end gap-3">
          <button type="button" className="btn btn-secondary" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn btn-primary" disabled={busy}>
            Save payment method
          </button>
        </div>
      </form>
    </Modal>
  )
}

function PaymentSection() {
  const { data, error, loading, reload } = useApi<SavedPaymentMethod[]>('/api/buyer/payment-methods')
  const send = useRequest()
  const { run, busy } = useAction()
  const [adding, setAdding] = useState(false)

  return (
    <section className="card p-5">
      <header className="mb-3 flex items-center justify-between">
        <h2 className="text-base font-semibold">
          Payment methods
          <SchemaBadge>Identity.UserPaymentMethod</SchemaBadge>
        </h2>
        <button type="button" className="btn btn-secondary btn-sm" onClick={() => setAdding(true)}>
          Add a payment method
        </button>
      </header>
      {loading && <Loading />}
      {error && !data && <ErrorPanel error={error} onRetry={reload} />}
      {data?.length === 0 && <p className="text-slate-500">No payment methods saved.</p>}
      <ul className="divide-y divide-slate-100">
        {data?.map((m) => (
          <li key={m.user_payment_method_id} className="flex flex-wrap items-center gap-3 py-3">
            <div className="flex-1">
              <p className="font-medium">
                {m.provider_name} {m.account_display}
              </p>
              <p className="text-xs text-slate-500">
                {METHOD_LABELS[m.method_type] ?? humanize(m.method_type)}
                {m.expiry_month !== null && m.expiry_year !== null && `, expires ${String(m.expiry_month).padStart(2, '0')}/${m.expiry_year}`}
                {m.is_default && ', default'}
              </p>
            </div>
            <button
              type="button"
              className="btn btn-danger btn-sm"
              disabled={busy}
              onClick={() =>
                run(() => send(`/api/buyer/payment-methods/${m.user_payment_method_id}`, { method: 'DELETE' }), 'Payment method removed').then(reload)
              }
            >
              Remove
            </button>
          </li>
        ))}
      </ul>
      {adding && <PaymentMethodForm onClose={() => setAdding(false)} onSaved={reload} />}
    </section>
  )
}

function SellerSection({ data, onSubmitted }: { data: ProfileResponse; onSubmitted: () => void }) {
  const [applying, setApplying] = useState(false)
  const { profile, shops } = data
  const ownsShop = shops.some((s) => s.staff_role === 'Owner')

  return (
    <section className="card p-5">
      <h2 className="mb-3 text-base font-semibold">
        Selling on ShopHub
        <SchemaBadge>Identity.UserPersonalInfo</SchemaBadge>
      </h2>
      {profile.kyc_status && (
        <p className="mb-3">
          Identity check <StatusBadge status={profile.kyc_status} />
        </p>
      )}
      <ul className="space-y-2">
        {shops.map((s) => (
          <li key={s.shop_id} className="flex items-center gap-3">
            <span className="font-medium">{s.shop_name}</span>
            <span className="text-slate-600">{s.staff_role}</span>
            <StatusBadge status={s.status} />
          </li>
        ))}
      </ul>
      {!ownsShop && (
        <>
          <p className="mt-3 mb-3 text-slate-600">Open a shop by sending your identity details for review.</p>
          <button type="button" className="btn btn-primary" onClick={() => setApplying(true)}>
            Apply to open a shop
          </button>
        </>
      )}
      {applying && <SellerApplication onClose={() => setApplying(false)} onSubmitted={onSubmitted} />}
    </section>
  )
}

export function AccountPage() {
  const profile = useApi<ProfileResponse>('/api/buyer/profile')
  const { reload: reloadPersonas } = usePersona()

  if (profile.loading) return <Loading label="Loading your account…" />
  if (!profile.data) return profile.error ? <ErrorPanel error={profile.error} onRetry={profile.reload} /> : null

  return (
    <>
      <PageTitle>Account</PageTitle>
      <div className="space-y-5">
        <ProfileSection data={profile.data} onSaved={profile.reload} />
        <AddressSection />
        <PaymentSection />
        <SellerSection
          data={profile.data}
          onSubmitted={() => {
            profile.reload()
            reloadPersonas()
          }}
        />
      </div>
    </>
  )
}
