import { useEffect, useState } from 'react'
import { Link } from 'react-router'
import type { FlashCampaign } from '../../api/types'
import { ProductArt } from '../../components/ProductArt'
import { SchemaBadge } from '../../components/ui'
import { formatVnd, parseLocal } from '../../lib/format'
import { useApi } from '../../lib/hooks'

function countdown(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000))
  const pad = (n: number) => String(n).padStart(2, '0')
  const days = Math.floor(s / 86400)
  return `${days ? `${days}d ` : ''}${pad(Math.floor(s / 3600) % 24)}:${pad(Math.floor(s / 60) % 60)}:${pad(s % 60)}`
}

export function FlashSaleStrip() {
  const { data } = useApi<{ campaigns: FlashCampaign[] }>('/api/catalog/flash-sales')
  const [now, setNow] = useState(() => Date.now())

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [])

  // The endpoint filters on status only, while checkout also requires the current time to be in range.
  const live = data?.campaigns.filter(
    (c) => c.items.length > 0 && parseLocal(c.start_time).getTime() <= now && now < parseLocal(c.end_time).getTime(),
  )

  return live?.map((campaign) => (
    <section key={campaign.campaign_id} aria-label={campaign.campaign_name} className="card mb-6 overflow-hidden">
      <header className="flex flex-wrap items-center justify-between gap-2 bg-accent-soft px-4 py-3">
        <h2 className="text-base font-bold text-accent">
          {campaign.campaign_name}
          <SchemaBadge>Promotion.FlashSaleCampaign</SchemaBadge>
        </h2>
        <p className="text-slate-600">
          Ends in{' '}
          <span className="font-mono font-semibold text-slate-900">
            {countdown(parseLocal(campaign.end_time).getTime() - now)}
          </span>
        </p>
      </header>
      <ul className="grid grid-cols-2 gap-4 p-4 sm:grid-cols-3 lg:grid-cols-5">
        {campaign.items.map((item) => {
          const soldOut = item.remaining_flash_stock <= 0
          return (
            <li key={item.flash_item_id}>
              <Link to={`/products/${item.product_id}`} className="group block">
                <ProductArt imgKey={item.thumbnail_img_key} title={item.product_title} className="w-full rounded-md" />
                <p className="mt-2 line-clamp-1 group-hover:text-accent">{item.product_title}</p>
                <p className="text-base font-bold text-accent">{formatVnd(item.flash_price)}</p>
                <p className="text-xs text-slate-500 line-through">{formatVnd(item.base_price)}</p>
                <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-slate-200">
                  <div className="h-full bg-accent" style={{ width: `${(item.sold_count / item.allocated_stock) * 100}%` }} />
                </div>
                <p className="mt-1 text-xs text-slate-600">
                  {soldOut ? 'Sold out' : `${item.remaining_flash_stock} of ${item.allocated_stock} left`}
                </p>
              </Link>
            </li>
          )
        })}
      </ul>
    </section>
  ))
}
