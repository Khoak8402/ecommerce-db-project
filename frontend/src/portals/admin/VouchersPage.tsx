import { useState } from 'react'
import type { AdminVoucher } from '../../api/types'
import { Empty, PageTitle } from '../../components/ui'
import { VoucherForm } from '../../components/VoucherForm'
import { VoucherTable } from '../../components/VoucherTable'
import { useApi } from '../../lib/hooks'
import { useShopName } from './access'
import { LoadState } from './LoadState'

export function VouchersPage() {
  const query = useApi<AdminVoucher[]>('/api/admin/vouchers')
  const shopName = useShopName()
  const [creating, setCreating] = useState(false)
  const { data } = query

  return (
    <>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <PageTitle badge="Promotion.Voucher">Vouchers</PageTitle>
        {data && (
          <button type="button" className="btn btn-primary btn-sm" onClick={() => setCreating(true)}>
            Create a platform voucher
          </button>
        )}
      </div>
      <LoadState query={query} />
      {data?.length === 0 && <Empty title="No vouchers yet" />}
      {!!data?.length && (
        <div className="card">
          <VoucherTable vouchers={data} issuer={(v) => (v.issue_shop_id === null ? 'ShopHub' : shopName(v.issue_shop_id))} />
        </div>
      )}
      {creating && <VoucherForm path="/api/admin/vouchers" onClose={() => setCreating(false)} onSaved={query.reload} />}
    </>
  )
}
