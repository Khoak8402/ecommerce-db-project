import type { ReactNode } from 'react'
import { Link } from 'react-router'
import type { SellerDashboard } from '../../api/types'
import { ErrorPanel, Loading, PageTitle, SchemaBadge } from '../../components/ui'
import { formatNumber, formatVnd } from '../../lib/format'
import { useApi } from '../../lib/hooks'

const QUEUES = [
  { status: 'Confirmed', label: 'To pack' },
  { status: 'Packed', label: 'To ship' },
  { status: 'Shipped', label: 'In transit' },
  { status: 'ReturnInProgress', label: 'In return' },
]

const SHOP_NOTICES: Record<string, string> = {
  Pending: "This shop is waiting for approval. Buyers can't place orders with it yet.",
  Suspended: "This shop is suspended. Buyers can't place orders with it.",
  Vacation: "This shop is on vacation. Buyers can't place orders with it.",
}

function Tile({ to, label, value, children }: { to: string; label: string; value: ReactNode; children?: ReactNode }) {
  return (
    <Link to={to} className="card block p-4 hover:border-accent">
      <p className="text-slate-600">{label}</p>
      <p className="mt-1 text-2xl font-semibold">{value}</p>
      {children && <p className="mt-1 text-xs text-slate-500">{children}</p>}
    </Link>
  )
}

export function OverviewPage() {
  const { data, error, loading, reload } = useApi<SellerDashboard>('/api/seller/dashboard')

  if (loading) return <Loading label="Loading the shop…" />
  if (!data) return error ? <ErrorPanel error={error} onRetry={reload} /> : null

  const { shop, wallet, orderStatusCounts } = data
  const notice = SHOP_NOTICES[shop.status]

  return (
    <>
      <PageTitle badge="Seller.Shop">Overview</PageTitle>
      {notice && (
        <p className="mb-4 rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-amber-900">
          {notice}
          {shop.moderation_note && ` Reason: ${shop.moderation_note}`}
        </p>
      )}

      <h2 className="mb-2 font-semibold">
        Orders
        <SchemaBadge>Seller.vw_MyShopSubOrders</SchemaBadge>
      </h2>
      <div className="mb-6 grid grid-cols-2 gap-4 lg:grid-cols-4">
        {QUEUES.map(({ status, label }) => (
          <Tile key={status} to={`/seller/orders?status=${status}`} label={label} value={formatNumber(orderStatusCounts[status] ?? 0)} />
        ))}
      </div>

      <h2 className="mb-2 font-semibold">
        Shop
        <SchemaBadge>Seller.sp_SellerCenterRLS</SchemaBadge>
      </h2>
      <div className="grid gap-4 sm:grid-cols-2">
        {data.walletVisible && wallet ? (
          <Tile to="/seller/wallet" label="Available balance" value={formatVnd(wallet.available_balance)} />
        ) : (
          <Tile to="/seller/wallet" label="Available balance" value={<span className="text-slate-500">🔒 Locked</span>}>
            Only Owner and Finance staff can see the wallet.
          </Tile>
        )}
        <Tile to="/seller/products" label="Products" value={formatNumber(data.curatedProductCount)}>
          {data.productCount > data.curatedProductCount &&
            `Plus ${formatNumber(data.productCount - data.curatedProductCount)} benchmark items`}
        </Tile>
      </div>
    </>
  )
}
