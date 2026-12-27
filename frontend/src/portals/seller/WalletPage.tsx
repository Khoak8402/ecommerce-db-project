import { useState, type FormEvent } from 'react'
import type { ShopWallet, WalletResponse } from '../../api/types'
import { ErrorPanel, Field, FormActions, InlineError, Loading, Locked, Modal, PageTitle, SchemaBadge, StatusBadge } from '../../components/ui'
import { usePersona, useRequest } from '../../context/PersonaContext'
import { formatDateTime, formatVnd, parseLocal } from '../../lib/format'
import { useAction, useApi } from '../../lib/hooks'
import { useStaff } from './staff'

function BankForm({ wallet, onClose, onSaved }: { wallet: ShopWallet; onClose: () => void; onSaved: () => void }) {
  const send = useRequest()
  const { run, busy, error } = useAction({ inline: true })
  const [bank, setBank] = useState(wallet.payout_bank_name ?? '')
  const [holder, setHolder] = useState(wallet.payout_holder_name ?? '')
  const [last4, setLast4] = useState(wallet.payout_account_masked?.slice(-4) ?? '')

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    const body = { payout_bank_name: bank.trim(), payout_holder_name: holder.trim(), payout_account_masked: `****${last4}` }
    if (await run(() => send('/api/seller/wallet', { method: 'PATCH', body }), 'Bank details saved')) {
      onSaved()
      onClose()
    }
  }

  return (
    <Modal title="Payout bank account" onClose={onClose}>
      <form className="space-y-4" onSubmit={submit}>
        <Field label="Bank">
          <input className="input" required minLength={2} maxLength={100} value={bank} onChange={(e) => setBank(e.target.value)} />
        </Field>
        <Field label="Account holder">
          <input className="input" required minLength={2} maxLength={150} value={holder} onChange={(e) => setHolder(e.target.value)} />
        </Field>
        <Field label="Last 4 digits of the account" hint="ShopHub never stores the full number.">
          <input className="input" required inputMode="numeric" pattern="[0-9]{4}" maxLength={4} value={last4} onChange={(e) => setLast4(e.target.value)} />
        </Field>
        <InlineError message={error} />
        <FormActions submit="Save bank details" busy={busy} onClose={onClose} />
      </form>
    </Modal>
  )
}

function PayoutForm({ wallet, onClose, onChanged }: { wallet: ShopWallet; onClose: () => void; onChanged: () => void }) {
  const send = useRequest()
  const { run, busy, error } = useAction({ inline: true })
  const [amount, setAmount] = useState('')

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    const body = { payout_amount: Number(amount), expected_row_version: wallet.row_version }
    const sent = await run(() => send('/api/seller/payouts', { method: 'POST', body }), 'Payout requested')
    // Reload after a failure too: a ROWVERSION conflict means the balance shown is out of date.
    onChanged()
    if (sent) onClose()
  }

  return (
    <Modal title="Request a payout" onClose={onClose}>
      <form className="space-y-4" onSubmit={submit}>
        <p className="text-slate-600">
          To {wallet.payout_bank_name} {wallet.payout_account_masked}, {wallet.payout_holder_name}. The amount leaves your balance now and ShopHub reviews the transfer.
        </p>
        <Field label="Amount (₫)" hint={`Available: ${formatVnd(wallet.available_balance)}`}>
          <input className="input" type="number" required min={1} max={wallet.available_balance} step="any" value={amount} onChange={(e) => setAmount(e.target.value)} />
        </Field>
        <InlineError message={error} />
        <FormActions submit="Request payout" busy={busy} onClose={onClose} />
      </form>
    </Modal>
  )
}

export function WalletPage() {
  const { data, error, loading, reload } = useApi<WalletResponse>('/api/seller/wallet')
  const { list } = usePersona()
  const { staff } = useStaff()
  const [dialog, setDialog] = useState<'bank' | 'payout' | null>(null)

  if (loading) return <Loading label="Loading the wallet…" />
  if (!data) return error ? <ErrorPanel error={error} onRetry={reload} /> : null

  const { wallet, payouts } = data
  if (!wallet) {
    return (
      <>
        <PageTitle badge="Seller.ShopWallet">Wallet</PageTitle>
        <Locked title={`The wallet is locked for ${staff?.staff_role} staff`} badge="Seller.fn_rls_ShopWalletAccess">
          Row-level security in SQL Server returned no wallet row. Only the shop's Owner and Finance staff can see it.
        </Locked>
      </>
    )
  }

  const hasBank = !!(wallet.payout_bank_name && wallet.payout_account_masked && wallet.payout_holder_name)
  const nameOf = (id: number) => list?.buyers.find((u) => u.user_id === id)?.user_name ?? `user ${id}`

  return (
    <>
      <PageTitle badge="Seller.ShopWallet">Wallet</PageTitle>
      <div className="mb-5 grid gap-4 sm:grid-cols-2">
        <section className="card p-5">
          <h2 className="text-slate-600">Available balance</h2>
          <p className="mt-1 text-2xl font-semibold">{formatVnd(wallet.available_balance)}</p>
          <button
            type="button"
            className="btn btn-primary mt-4"
            disabled={!hasBank || wallet.available_balance <= 0}
            onClick={() => setDialog('payout')}
          >
            Request a payout
          </button>
          {!hasBank && <p className="mt-2 text-slate-600">Add a bank account first.</p>}
        </section>
        <section className="card p-5">
          <h2 className="text-slate-600">Payout bank account</h2>
          {hasBank ? (
            <p className="mt-1">
              <span className="font-semibold">
                {wallet.payout_bank_name} {wallet.payout_account_masked}
              </span>
              <br />
              {wallet.payout_holder_name}
            </p>
          ) : (
            <p className="mt-1">Not set up</p>
          )}
          <button type="button" className="btn btn-secondary mt-4" onClick={() => setDialog('bank')}>
            {hasBank ? 'Change bank account' : 'Add a bank account'}
          </button>
        </section>
      </div>

      <section className="card overflow-hidden">
        <h2 className="px-4 py-3 text-base font-semibold">
          Payouts
          <SchemaBadge>Seller.ShopPayout</SchemaBadge>
        </h2>
        {payouts.length === 0 ? (
          <p className="px-4 pb-4 text-slate-500">No payouts requested yet.</p>
        ) : (
          <div className="relative overflow-x-auto">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Requested</th>
                  <th>By</th>
                  <th>Status</th>
                  <th>Processed</th>
                  <th>Bank reference</th>
                  <th className="text-right">Amount</th>
                </tr>
              </thead>
              <tbody>
                {payouts.map((p) => (
                  <tr key={p.payout_id}>
                    <td className="whitespace-nowrap">{formatDateTime(parseLocal(p.requested_timestamp))}</td>
                    <td>{nameOf(p.requested_by_user_id)}</td>
                    <td>
                      <StatusBadge status={p.payout_status} />
                    </td>
                    <td className="whitespace-nowrap">{p.processed_timestamp ? formatDateTime(parseLocal(p.processed_timestamp)) : '–'}</td>
                    <td>{p.external_transfer_ref ?? '–'}</td>
                    <td className="text-right whitespace-nowrap tabular-nums">{formatVnd(p.payout_amount)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
      {dialog === 'bank' && <BankForm wallet={wallet} onClose={() => setDialog(null)} onSaved={reload} />}
      {dialog === 'payout' && <PayoutForm wallet={wallet} onClose={() => setDialog(null)} onChanged={reload} />}
    </>
  )
}
