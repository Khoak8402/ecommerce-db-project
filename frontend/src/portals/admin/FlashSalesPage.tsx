import { useState, type FormEvent } from 'react'
import type { AdminCampaign, AdminFlashItem, AdminFlashSales, PriceHistoryRow } from '../../api/types'
import { Empty, Field, FormActions, InlineError, Modal, PageTitle, SchemaBadge, StatusBadge } from '../../components/ui'
import { useRequest } from '../../context/PersonaContext'
import { toInput } from '../../lib/dates'
import { formatDateTime, formatNumber, formatVnd, parseLocal } from '../../lib/format'
import { useAction, useApi } from '../../lib/hooks'
import { LoadState } from './LoadState'

type CampaignStatus = 'Active' | 'Ended' | 'Cancelled'

const NEXT: Record<string, { status: CampaignStatus; label: string }[]> = {
  Scheduled: [
    { status: 'Active', label: 'Start' },
    { status: 'Cancelled', label: 'Cancel' },
  ],
  Active: [{ status: 'Ended', label: 'End' }],
}

function CampaignForm({ onClose, onSaved }: { onClose: () => void; onSaved: () => void }) {
  const send = useRequest()
  const { run, busy, error } = useAction({ inline: true })
  const [name, setName] = useState('')
  const [start, setStart] = useState(() => toInput(new Date()))
  const [end, setEnd] = useState(() => toInput(new Date(Date.now() + 86_400_000)))

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    const body = { campaign_name: name.trim(), start_time: start, end_time: end, status: 'Scheduled' }
    const window = { 547: 'The end must be later than the start.' }
    if (await run(() => send('/api/admin/flash-sales/campaigns', { method: 'POST', body }), 'Campaign scheduled', window)) {
      onSaved()
      onClose()
    }
  }

  return (
    <Modal title="Schedule a campaign" onClose={onClose}>
      <form className="space-y-4" onSubmit={submit}>
        <Field label="Name">
          <input className="input" required pattern=".*\S.*" maxLength={150} value={name} onChange={(e) => setName(e.target.value)} />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Starts">
            <input className="input" type="datetime-local" required value={start} onChange={(e) => setStart(e.target.value)} />
          </Field>
          <Field label="Ends">
            <input className="input" type="datetime-local" required min={start} value={end} onChange={(e) => setEnd(e.target.value)} />
          </Field>
        </div>
        <p className="text-slate-600">It doesn't start by itself. Press Start in the campaign list when it should go live.</p>
        <InlineError message={error} />
        <FormActions submit="Schedule campaign" busy={busy} onClose={onClose} />
      </form>
    </Modal>
  )
}

/** Nominations carry only a variant_id, so the SKU and normal price come from its public price history. */
function VariantCells({ item }: { item: AdminFlashItem }) {
  const { data } = useApi<(PriceHistoryRow & { sku_code: string })[]>(`/api/catalog/variants/${item.variant_id}/price-history`)
  const now = data?.at(-1)
  const discount = now ? Math.round((1 - item.flash_price / now.sale_price) * 100) : 0
  return (
    <>
      <td className="font-medium whitespace-nowrap">{now?.sku_code ?? `Variant ${item.variant_id}`}</td>
      <td className="text-right whitespace-nowrap tabular-nums">{now ? formatVnd(now.sale_price) : ''}</td>
      <td className="text-right whitespace-nowrap tabular-nums">
        {formatVnd(item.flash_price)}
        {now && <p className="text-xs text-slate-500">{discount > 0 ? `${discount}% lower` : 'Not lower'}</p>}
      </td>
    </>
  )
}

export function FlashSalesPage() {
  const query = useApi<AdminFlashSales>('/api/admin/flash-sales')
  const send = useRequest()
  const { run, busy } = useAction()
  const [creating, setCreating] = useState(false)
  const { data, reload } = query

  const setCampaign = (c: AdminCampaign, status: CampaignStatus) =>
    run(() => send(`/api/admin/flash-sales/campaigns/${c.campaign_id}`, { method: 'PATCH', body: { status } }), 'Campaign updated').then(reload)
  const setItem = (i: AdminFlashItem, approval_status: 'Approved' | 'Rejected') =>
    run(
      () => send(`/api/admin/flash-sales/items/${i.flash_item_id}`, { method: 'PATCH', body: { approval_status } }),
      approval_status === 'Approved' ? 'Nomination approved' : 'Nomination rejected',
    ).then(reload)

  return (
    <>
      <PageTitle>Flash sales</PageTitle>
      <LoadState query={query} />
      {data && (
        <div className="space-y-6">
          <section className="card">
            <header className="flex flex-wrap items-center justify-between gap-3 p-4">
              <h2 className="text-base font-semibold">
                Campaigns
                <SchemaBadge>Promotion.FlashSaleCampaign</SchemaBadge>
              </h2>
              <button type="button" className="btn btn-primary btn-sm" onClick={() => setCreating(true)}>
                Schedule a campaign
              </button>
            </header>
            <div className="relative overflow-x-auto border-t border-slate-200">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Campaign</th>
                    <th>Runs</th>
                    <th>Status</th>
                    <th>
                      <span className="sr-only">Actions</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {data.campaigns.map((c) => (
                    <tr key={c.campaign_id}>
                      <td className="min-w-40 font-medium">{c.campaign_name}</td>
                      <td className="min-w-44">
                        {formatDateTime(parseLocal(c.start_time))} to {formatDateTime(parseLocal(c.end_time))}
                      </td>
                      <td>
                        <StatusBadge status={c.status} />
                      </td>
                      <td className="space-x-2 text-right whitespace-nowrap">
                        {NEXT[c.status]?.map(({ status, label }) => (
                          <button
                            key={status}
                            type="button"
                            className={`btn btn-sm ${status === 'Active' ? 'btn-secondary' : 'btn-danger'}`}
                            disabled={busy}
                            onClick={() => setCampaign(c, status)}
                          >
                            {label}
                          </button>
                        ))}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <section>
            <h2 className="mb-2 text-base font-semibold">
              Shop nominations
              <SchemaBadge>Promotion.FlashSaleItem</SchemaBadge>
            </h2>
            {data.items.length === 0 && <Empty title="No nominations yet" />}
            {data.items.length > 0 && (
              <div className="card relative overflow-x-auto">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>SKU</th>
                      <th className="text-right">Normal price</th>
                      <th className="text-right">Flash price</th>
                      <th>Campaign</th>
                      <th className="text-right">Sold</th>
                      <th>Status</th>
                      <th>
                        <span className="sr-only">Actions</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.items.map((i) => {
                      const campaign = data.campaigns.find((c) => c.campaign_id === i.campaign_id)
                      const open = campaign && ['Scheduled', 'Active'].includes(campaign.status)
                      return (
                        <tr key={i.flash_item_id}>
                          <VariantCells item={i} />
                          <td className="min-w-40">{campaign?.campaign_name}</td>
                          <td className="text-right whitespace-nowrap tabular-nums">
                            {formatNumber(i.sold_count)} of {formatNumber(i.allocated_stock)}
                          </td>
                          <td>
                            <StatusBadge status={i.approval_status} />
                          </td>
                          <td className="space-x-2 text-right whitespace-nowrap">
                            {open && i.approval_status !== 'Approved' && (
                              <button type="button" className="btn btn-secondary btn-sm" disabled={busy} onClick={() => setItem(i, 'Approved')}>
                                Approve
                              </button>
                            )}
                            {open && i.approval_status !== 'Rejected' && (
                              <button type="button" className="btn btn-danger btn-sm" disabled={busy} onClick={() => setItem(i, 'Rejected')}>
                                Reject
                              </button>
                            )}
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </div>
      )}
      {creating && <CampaignForm onClose={() => setCreating(false)} onSaved={reload} />}
    </>
  )
}
