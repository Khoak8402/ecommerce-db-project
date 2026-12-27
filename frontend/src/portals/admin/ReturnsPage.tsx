import { useState, type FormEvent } from 'react'
import type { AdminReturn } from '../../api/types'
import { RefundFields, RestockNote } from '../../components/RefundFields'
import { ReturnCard } from '../../components/ReturnCard'
import { Empty, Field, FormActions, InlineError, Modal, PageTitle } from '../../components/ui'
import { useRequest } from '../../context/PersonaContext'
import { useAction, useApi } from '../../lib/hooks'
import { newRefund, refundBody } from '../../lib/refund'
import { useShopName } from './access'
import { LoadState } from './LoadState'

type Verdict = 'Approved' | 'Rejected'

const ERRORS = {
  50133: "The shop's wallet doesn't hold enough to take this refund back.",
  50134: "No completed payment is recorded for this order, so it can't be refunded yet.",
}

function ArbitrateForm({ request, verdict, onClose, onSaved }: { request: AdminReturn; verdict: Verdict; onClose: () => void; onSaved: () => void }) {
  const send = useRequest()
  const { run, busy, error } = useAction({ inline: true })
  const [refund, setRefund] = useState(() => newRefund(request.requested_refund_amount))
  const [note, setNote] = useState('')
  const refunding = verdict === 'Approved'

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    const body = { decision: verdict, resolution_note: note.trim(), ...(refunding && refundBody(refund)) }
    const path = `/api/admin/returns/${request.return_request_id}/arbitrate`
    if (await run(() => send(path, { method: 'POST', body }), refunding ? 'Refund issued' : 'Return request rejected', ERRORS)) {
      onSaved()
      onClose()
    }
  }

  return (
    <Modal title={refunding ? 'Decide for the buyer' : 'Decide for the shop'} onClose={onClose}>
      <form className="space-y-4" onSubmit={submit}>
        <p>
          <span className="font-medium">{request.snapshot_product_title}</span> × {request.return_quantity}
        </p>
        {refunding ? (
          <>
            <RestockNote request={request} />
            <RefundFields max={request.requested_refund_amount} value={refund} onChange={setRefund} />
          </>
        ) : (
          <p className="text-slate-600">The buyer gets no refund and the order goes back to its earlier status.</p>
        )}
        <Field label="Reason" hint="The buyer and the shop can both read it. It replaces the note on the request.">
          <textarea className="input" rows={3} required maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
        </Field>
        <InlineError message={error} />
        <FormActions submit={refunding ? 'Refund the buyer' : 'Reject the request'} busy={busy || !note.trim()} onClose={onClose} />
      </form>
    </Modal>
  )
}

export function ReturnsPage() {
  const query = useApi<AdminReturn[]>('/api/admin/returns')
  const shopName = useShopName()
  const [dialog, setDialog] = useState<{ request: AdminReturn; verdict: Verdict } | null>(null)
  const { data } = query
  const waiting = data?.filter((r) => r.resolution_status === 'EscalatedToAdmin')
  const others = data?.filter((r) => r.resolution_status !== 'EscalatedToAdmin')

  return (
    <>
      <PageTitle badge="Ordering.usp_ArbitrateReturnRequest">Returns</PageTitle>
      <LoadState query={query} />
      {waiting && (
        <section className="mb-8 space-y-4">
          <h2 className="text-base font-semibold">Waiting for a decision</h2>
          {waiting.length === 0 && <Empty title="No disputes waiting" />}
          {waiting.map((r) => (
            <ReturnCard key={r.return_request_id} request={r} shopName={shopName(r.shop_id)}>
              <div className="flex flex-wrap gap-2 pt-1">
                <button type="button" className="btn btn-primary btn-sm" onClick={() => setDialog({ request: r, verdict: 'Approved' })}>
                  Refund the buyer
                </button>
                <button type="button" className="btn btn-danger btn-sm" onClick={() => setDialog({ request: r, verdict: 'Rejected' })}>
                  Reject the request
                </button>
              </div>
            </ReturnCard>
          ))}
        </section>
      )}
      {!!others?.length && (
        <section className="space-y-4">
          <h2 className="text-base font-semibold">Other requests</h2>
          {others.map((r) => (
            <ReturnCard key={r.return_request_id} request={r} shopName={shopName(r.shop_id)} />
          ))}
        </section>
      )}
      {dialog && <ArbitrateForm {...dialog} onClose={() => setDialog(null)} onSaved={query.reload} />}
    </>
  )
}
