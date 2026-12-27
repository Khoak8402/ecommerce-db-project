import { useState, type FormEvent } from 'react'
import type { ShopStaff } from '../../api/types'
import { ErrorPanel, Field, FormActions, InlineError, Loading, Modal, SchemaBadge, StatusBadge } from '../../components/ui'
import { usePersona, useRequest } from '../../context/PersonaContext'
import { useAction, useApi } from '../../lib/hooks'
import { RoleNote } from './RoleNote'
import { STAFF_ROLES, useStaff } from './staff'

const roleOptions = STAFF_ROLES.map((role) => <option key={role}>{role}</option>)

function AddStaffForm({ members, onClose, onSaved }: { members: ShopStaff[]; onClose: () => void; onSaved: () => void }) {
  const { list } = usePersona()
  const send = useRequest()
  const { run, busy, error } = useAction({ inline: true })
  const [userId, setUserId] = useState('')
  const [role, setRole] = useState('Packer')
  const candidates = list?.buyers.filter((u) => !members.some((m) => m.user_id === u.user_id)) ?? []

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    const body = { user_id: Number(userId), staff_role: role }
    if (await run(() => send('/api/seller/staff', { method: 'POST', body }), 'Staff member added')) {
      onSaved()
      onClose()
    }
  }

  return (
    <Modal title="Add a staff member" onClose={onClose}>
      <form className="space-y-4" onSubmit={submit}>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="ShopHub user">
            <select className="input" required value={userId} onChange={(e) => setUserId(e.target.value)}>
              <option value="">Choose…</option>
              {candidates.map((u) => (
                <option key={u.user_id} value={u.user_id}>
                  {u.user_name}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Role">
            <select className="input" value={role} onChange={(e) => setRole(e.target.value)}>
              {roleOptions}
            </select>
          </Field>
        </div>
        <InlineError message={error} />
        <FormActions submit="Add staff member" busy={busy} onClose={onClose} />
      </form>
    </Modal>
  )
}

export function StaffSection() {
  const { data, error, loading, reload } = useApi<ShopStaff[]>('/api/seller/staff')
  const { reload: reloadPersonas } = usePersona()
  const { staff, can } = useStaff()
  const send = useRequest()
  const { run, busy } = useAction()
  const [adding, setAdding] = useState(false)

  const refresh = () => {
    reload()
    reloadPersonas()
  }
  const update = (member: ShopStaff, body: { staff_role?: string; is_active?: boolean }) =>
    run(() => send(`/api/seller/staff/${member.user_id}`, { method: 'PATCH', body }), 'Staff member updated').then(refresh)

  return (
    <section className="card p-5">
      <header className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-base font-semibold">
          Staff
          <SchemaBadge>Seller.ShopMember</SchemaBadge>
        </h2>
        {can('manageStaff') && data && (
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => setAdding(true)}>
            Add a staff member
          </button>
        )}
      </header>
      <RoleNote ability="manageStaff" action="change staff" />
      {loading && <Loading />}
      {error && !data && <ErrorPanel error={error} onRetry={reload} />}
      <ul className="divide-y divide-slate-100">
        {data?.map((m) => {
          const name = m.user_name ?? `User ${m.user_id}`
          // Owners can't lock themselves out by changing their own row.
          const editable = can('manageStaff') && m.user_id !== staff?.user_id
          return (
            <li key={m.user_id} className="flex flex-wrap items-center gap-3 py-3">
              <div className="min-w-48 flex-1">
                <p className="font-medium">
                  {name}
                  {m.user_id === staff?.user_id && ' (you)'}
                </p>
                <p className="text-xs text-slate-500">{m.email_address}</p>
              </div>
              {!m.is_active && <StatusBadge status="Inactive" />}
              {editable ? (
                <>
                  <select
                    aria-label={`Role of ${name}`}
                    className="input w-auto"
                    disabled={busy}
                    value={m.staff_role}
                    onChange={(e) => update(m, { staff_role: e.target.value })}
                  >
                    {roleOptions}
                  </select>
                  <button
                    type="button"
                    className={`btn btn-sm ${m.is_active ? 'btn-danger' : 'btn-secondary'}`}
                    disabled={busy}
                    onClick={() => update(m, { is_active: !m.is_active })}
                  >
                    {m.is_active ? 'Deactivate' : 'Reactivate'}
                  </button>
                </>
              ) : (
                <span className="text-slate-600">{m.staff_role}</span>
              )}
            </li>
          )
        })}
      </ul>
      {adding && data && <AddStaffForm members={data} onClose={() => setAdding(false)} onSaved={refresh} />}
    </section>
  )
}
