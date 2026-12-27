import { useState, type FormEvent } from 'react'
import type { ShopVoucher } from '../../api/types'
import { ErrorPanel, Field, FormActions, InlineError, Loading, Modal, SchemaBadge } from '../../components/ui'
import { VoucherForm } from '../../components/VoucherForm'
import { VoucherTable } from '../../components/VoucherTable'
import { useRequest } from '../../context/PersonaContext'
import { formatNumber } from '../../lib/format'
import { useAction, useApi } from '../../lib/hooks'
import { useStaff } from './staff'

function QuotaForm({ voucher, onClose, onSaved }: { voucher: ShopVoucher; onClose: () => void; onSaved: () => void }) {
  const send = useRequest()
  const { run, busy, error } = useAction({ inline: true })
  const [quota, setQuota] = useState(String(voucher.usage_quota))

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    const body = { usage_quota: Number(quota) }
    if (await run(() => send(`/api/seller/vouchers/${voucher.voucher_id}`, { method: 'PATCH', body }), 'Voucher updated')) {
      onSaved()
      onClose()
    }
  }

  return (
    <Modal title={`Change total uses of ${voucher.voucher_code}`} onClose={onClose}>
      <form className="space-y-4" onSubmit={submit}>
        <Field label="Total uses" hint={`Already used ${formatNumber(voucher.used_count)} times`}>
          <input className="input" type="number" required min={Math.max(1, voucher.used_count)} step={1} value={quota} onChange={(e) => setQuota(e.target.value)} />
        </Field>
        <InlineError message={error} />
        <FormActions submit="Save" busy={busy} onClose={onClose} />
      </form>
    </Modal>
  )
}

export function VoucherSection() {
  const { data, error, loading, reload } = useApi<ShopVoucher[]>('/api/seller/vouchers')
  const send = useRequest()
  const { run, busy } = useAction()
  const { can } = useStaff()
  const [dialog, setDialog] = useState<'create' | ShopVoucher | null>(null)

  const toggle = (v: ShopVoucher) =>
    run(
      () => send(`/api/seller/vouchers/${v.voucher_id}`, { method: 'PATCH', body: { is_active: !v.is_active } }),
      v.is_active ? 'Voucher paused' : 'Voucher resumed',
    ).then(reload)

  return (
    <section className="card overflow-hidden">
      <header className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
        <h2 className="text-base font-semibold">
          Shop vouchers
          <SchemaBadge>Promotion.Voucher</SchemaBadge>
        </h2>
        {can('promote') && (
          <button type="button" className="btn btn-primary btn-sm" onClick={() => setDialog('create')}>
            Create a voucher
          </button>
        )}
      </header>
      {loading && <Loading label="Loading vouchers…" />}
      {error && !data && <ErrorPanel error={error} onRetry={reload} />}
      {data?.length === 0 && <p className="px-4 pb-4 text-slate-500">No vouchers yet.</p>}
      {!!data?.length && (
        <VoucherTable
          vouchers={data}
          actions={(v) =>
            can('promote') && (
              <>
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => setDialog(v)}>
                  Change uses
                </button>{' '}
                <button type="button" className="btn btn-secondary btn-sm" disabled={busy} onClick={() => toggle(v)}>
                  {v.is_active ? 'Pause' : 'Resume'}
                </button>
              </>
            )
          }
        />
      )}
      {dialog === 'create' && <VoucherForm path="/api/seller/vouchers" onClose={() => setDialog(null)} onSaved={reload} />}
      {dialog && dialog !== 'create' && <QuotaForm voucher={dialog} onClose={() => setDialog(null)} onSaved={reload} />}
    </section>
  )
}
