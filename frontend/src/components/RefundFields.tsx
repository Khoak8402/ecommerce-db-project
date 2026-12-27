import { formatVnd } from '../lib/format'
import type { RefundDraft } from '../lib/refund'
import { Field } from './ui'

export function RefundFields({ max, value, onChange }: { max: number; value: RefundDraft; onChange: (value: RefundDraft) => void }) {
  const set = (key: keyof RefundDraft) => (e: { target: { value: string } }) => onChange({ ...value, [key]: e.target.value })
  return (
    <>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Refund amount (₫)" hint={`Up to ${formatVnd(max)}`}>
          <input className="input" type="number" required min={1} max={max} step="any" value={value.amount} onChange={set('amount')} />
        </Field>
        <Field label="Refund to" hint="For cash on delivery, use a bank transfer or e-wallet.">
          <select className="input" value={value.method} onChange={set('method')}>
            <option value="OriginalMethod">Original payment method</option>
            <option value="BankTransfer">Bank transfer</option>
            <option value="EWallet">E-wallet</option>
          </select>
        </Field>
      </div>
      {value.method !== 'OriginalMethod' && (
        <Field label="Refund destination" hint="Bank or wallet name and the last 4 digits only.">
          <input className="input" required maxLength={200} pattern=".*\S.*" value={value.destination} onChange={set('destination')} />
        </Field>
      )}
    </>
  )
}

export function RestockNote({ request }: { request: { request_type: string; return_quantity: number } }) {
  if (request.request_type !== 'ReturnAndRefund') return null
  return (
    <p className="text-slate-600">
      Approving also puts {request.return_quantity} {request.return_quantity === 1 ? 'unit' : 'units'} back in stock, so check the item first.
    </p>
  )
}
