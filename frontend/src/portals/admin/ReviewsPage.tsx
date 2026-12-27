import type { AdminReview } from '../../api/types'
import { Empty, PageTitle, Stars, StatusBadge } from '../../components/ui'
import { useRequest } from '../../context/PersonaContext'
import { formatDate, parseLocal } from '../../lib/format'
import { useAction, useApi } from '../../lib/hooks'
import { useShopName } from './access'
import { LoadState } from './LoadState'

export function ReviewsPage() {
  const query = useApi<AdminReview[]>('/api/admin/reviews')
  const send = useRequest()
  const { run, busy } = useAction()
  const shopName = useShopName()
  const { data, reload } = query

  const setHidden = (r: AdminReview, hidden: boolean) =>
    run(
      () => send(`/api/admin/reviews/${r.review_id}/moderate`, { method: 'PATCH', body: { is_hidden_by_admin: hidden } }),
      hidden ? 'Review hidden and left out of ratings' : 'Review restored',
    ).then(reload)

  return (
    <>
      <PageTitle badge="Ordering.vw_ProductRatingSummary">Reviews</PageTitle>
      <LoadState query={query} />
      {data?.length === 0 && <Empty title="No reviews yet" />}
      <div className="space-y-4">
        {data?.map((r) => (
          <article key={r.review_id} className="card flex flex-wrap items-start gap-4 p-4">
            <div className="min-w-60 flex-1 space-y-1">
              <header className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <Stars value={r.rating} />
                <h2 className="font-semibold">{r.snapshot_product_title}</h2>
                {r.is_hidden_by_admin && <StatusBadge status="Hidden" />}
              </header>
              <p className="text-slate-600">
                {shopName(r.shop_id)}, {formatDate(parseLocal(r.created_timestamp))}
              </p>
              <p className={r.comment ? '' : 'text-slate-500'}>{r.comment ?? 'No comment'}</p>
              {r.seller_reply && <p className="text-slate-600">Shop reply: {r.seller_reply}</p>}
            </div>
            <button
              type="button"
              className={`btn btn-sm ${r.is_hidden_by_admin ? 'btn-secondary' : 'btn-danger'}`}
              disabled={busy}
              onClick={() => setHidden(r, !r.is_hidden_by_admin)}
            >
              {r.is_hidden_by_admin ? 'Restore' : 'Hide'}
            </button>
          </article>
        ))}
      </div>
    </>
  )
}
