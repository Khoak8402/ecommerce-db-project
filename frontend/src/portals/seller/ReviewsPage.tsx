import { useState, type FormEvent } from 'react'
import type { SellerReview } from '../../api/types'
import { Empty, ErrorPanel, Field, FormActions, InlineError, Loading, Modal, PageTitle, Stars } from '../../components/ui'
import { useRequest } from '../../context/PersonaContext'
import { formatDate, parseLocal } from '../../lib/format'
import { useAction, useApi } from '../../lib/hooks'
import { RoleNote } from './RoleNote'
import { useStaff } from './staff'

function ReplyForm({ review, onClose, onSaved }: { review: SellerReview; onClose: () => void; onSaved: () => void }) {
  const send = useRequest()
  const { run, busy, error } = useAction({ inline: true })
  const [text, setText] = useState(review.seller_reply ?? '')

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    const body = { seller_reply: text.trim() }
    if (await run(() => send(`/api/seller/reviews/${review.review_id}/reply`, { method: 'POST', body }), 'Reply posted')) {
      onSaved()
      onClose()
    }
  }

  return (
    <Modal title={review.seller_reply ? 'Edit reply' : 'Reply to review'} onClose={onClose}>
      <form className="space-y-4" onSubmit={submit}>
        {review.comment && <blockquote className="border-l-4 border-slate-200 pl-3 text-slate-600">{review.comment}</blockquote>}
        <Field label="Your reply" hint="Everyone who views the product can read it.">
          <textarea className="input" rows={4} required maxLength={1000} value={text} onChange={(e) => setText(e.target.value)} />
        </Field>
        <InlineError message={error} />
        <FormActions submit="Post reply" busy={busy || !text.trim()} onClose={onClose} />
      </form>
    </Modal>
  )
}

export function ReviewsPage() {
  const { data, error, loading, reload } = useApi<SellerReview[]>('/api/seller/reviews')
  const { can } = useStaff()
  const [replying, setReplying] = useState<SellerReview | null>(null)

  return (
    <>
      <PageTitle badge="Ordering.Review">Reviews</PageTitle>
      <RoleNote ability="answerBuyers" action="reply to reviews" />
      {loading && <Loading label="Loading reviews…" />}
      {error && !data && <ErrorPanel error={error} onRetry={reload} />}
      {data?.length === 0 && <Empty title="No reviews yet" />}
      <div className="space-y-4">
        {data?.map((r) => (
          <article key={r.review_id} className="card space-y-2 p-4">
            <header className="flex flex-wrap items-center gap-3">
              <Stars value={r.rating} />
              <h2 className="font-semibold">{r.snapshot_product_title}</h2>
              <span className="text-slate-600">{r.snapshot_sku_code}</span>
              <span className="text-slate-600 sm:ml-auto">{formatDate(parseLocal(r.created_timestamp))}</span>
            </header>
            {r.is_hidden_by_admin && <p className="text-amber-900">ShopHub hid this review. Buyers can't see it.</p>}
            <p className={r.comment ? '' : 'text-slate-500'}>{r.comment ?? 'No comment'}</p>
            {r.seller_reply && (
              <p className="rounded-md bg-accent-soft px-3 py-2">
                <span className="font-medium">Your reply:</span> {r.seller_reply}
              </p>
            )}
            {can('answerBuyers') && (
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => setReplying(r)}>
                {r.seller_reply ? 'Edit reply' : 'Reply'}
              </button>
            )}
          </article>
        ))}
      </div>
      {replying && <ReplyForm review={replying} onClose={() => setReplying(null)} onSaved={reload} />}
    </>
  )
}
