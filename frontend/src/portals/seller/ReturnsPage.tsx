import { useState, type FormEvent } from 'react'
import type { SellerReturn } from '../../api/types'
import { RefundFields, RestockNote } from '../../components/RefundFields'
import { ReturnCard } from '../../components/ReturnCard'
import { Empty, ErrorPanel, Field, FormActions, InlineError, Loading, Modal, PageTitle } from '../../components/ui'
import { useRequest } from '../../context/PersonaContext'
import { useAction, useApi } from '../../lib/hooks'
import { newRefund, refundBody } from '../../lib/refund'
import { RoleNote } from './RoleNote'
import { useStaff } from './staff'

type Action = 'Approved' | 'AwaitingReturnShipment' | 'EscalatedToAdmin'

const OPEN = ['PendingShop', 'AwaitingReturnShipment', 'Inspecting']
const ACTIONS: Record<Action, { title: string; submit: string; success: string }> = {
  Approved: { title: 'Approve refund', submit: 'Refund the buyer', success: 'Refund issued' },
  AwaitingReturnShipment: { title: 'Ask for the item back', submit: 'Ask the buyer', success: 'Buyer asked to send the item back' },
  EscalatedToAdmin: { title: 'Send to ShopHub support', submit: 'Send to support', success: 'Sent to ShopHub support' },
}

function RespondForm({ request, action, onClose, onSaved }: { request: SellerReturn; action: Action; onClose: () => void; onSaved: () => void }) {
  const send = useRequest()
  const { run, busy, error } = useAction({ inline: true })
  const [refund, setRefund] = useState(() => newRefund(request.requested_refund_amount))
  const [note, setNote] = useState('')
  const { title, submit, success } = ACTIONS[action]
  const refunding = action === 'Approved'

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault()
    const body = {
      action,
      resolution_note: note.trim() || null,
      ...(refunding && refundBody(refund)),
    }
    const unpaid = { 50124: "No completed payment is recorded for this order, so it can't be refunded yet." }
    if (await run(() => send(`/api/seller/returns/${request.return_request_id}/respond`, { method: 'POST', body }), success, unpaid)) {
      onSaved()
      onClose()
    }
  }

  return (
    <Modal title={title} onClose={onClose}>
      <form className="space-y-4" onSubmit={onSubmit}>
        <p>
          <span className="font-medium">{request.snapshot_product_title}</span> × {request.return_quantity}
        </p>
        {refunding && (
          <>
            <RestockNote request={request} />
            <RefundFields max={request.requested_refund_amount} value={refund} onChange={setRefund} />
          </>
        )}
        <Field label={action === 'EscalatedToAdmin' ? 'Why does support need to decide?' : 'Note to the buyer (optional)'}>
          <textarea className="input" rows={3} required={action === 'EscalatedToAdmin'} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
        </Field>
        <InlineError message={error} />
        <FormActions submit={submit} busy={busy} onClose={onClose} />
      </form>
    </Modal>
  )
}

export function ReturnsPage() {
  const { data, error, loading, reload } = useApi<SellerReturn[]>('/api/seller/returns')
  const { can } = useStaff()
  const [dialog, setDialog] = useState<{ request: SellerReturn; action: Action } | null>(null)

  return (
    <>
      <PageTitle badge="Ordering.ReturnRequest">Returns</PageTitle>
      <RoleNote ability="answerBuyers" action="answer return requests" />
      {loading && <Loading label="Loading returns…" />}
      {error && !data && <ErrorPanel error={error} onRetry={reload} />}
      {data?.length === 0 && <Empty title="No return requests" />}
      <div className="space-y-4">
        {data?.map((r) => (
          <ReturnCard key={r.return_request_id} request={r}>
            {can('answerBuyers') && OPEN.includes(r.resolution_status) && (
              <div className="flex flex-wrap gap-2 pt-1">
                <button type="button" className="btn btn-primary btn-sm" onClick={() => setDialog({ request: r, action: 'Approved' })}>
                  Approve refund
                </button>
                {r.request_type === 'ReturnAndRefund' && r.resolution_status === 'PendingShop' && (
                  <button type="button" className="btn btn-secondary btn-sm" onClick={() => setDialog({ request: r, action: 'AwaitingReturnShipment' })}>
                    Ask for the item back
                  </button>
                )}
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => setDialog({ request: r, action: 'EscalatedToAdmin' })}>
                  Send to support
                </button>
              </div>
            )}
          </ReturnCard>
        ))}
      </div>
      {dialog && <RespondForm {...dialog} onClose={() => setDialog(null)} onSaved={reload} />}
    </>
  )
}
