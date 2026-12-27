import { Link } from 'react-router'
import type { AdminFlashSales, AdminPayout, AdminReturn, KycRecord } from '../../api/types'
import { PageTitle, SchemaBadge } from '../../components/ui'
import { humanize } from '../../lib/format'
import { useApi } from '../../lib/hooks'
import { AREAS, DB_ROLES, useAdmin } from './access'

type Area = (typeof AREAS)[number]

const countOf = (n: number | undefined) => (n === undefined ? null : n === 0 ? 'Nothing waiting' : `${n} waiting`)

/** Number of items waiting per page, loaded only for pages this admin can open. */
function useQueues(allowed: (role: Area['role']) => boolean): Record<string, string | null> {
  const operations = allowed('OperationsAdmin')
  const kyc = useApi<KycRecord[]>(operations ? '/api/admin/kyc?status=Pending' : null).data
  const flash = useApi<AdminFlashSales>(operations ? '/api/admin/flash-sales' : null).data
  const payouts = useApi<AdminPayout[]>(allowed('FinanceAdmin') ? '/api/admin/payouts' : null).data
  const returns = useApi<AdminReturn[]>(allowed('SupportAdmin') ? '/api/admin/returns?status=EscalatedToAdmin' : null).data
  return {
    '/admin/sellers': countOf(kyc?.length),
    '/admin/flash-sales': countOf(flash?.items.filter((i) => i.approval_status === 'Pending').length),
    '/admin/payouts': countOf(payouts?.filter((p) => ['Requested', 'Approved'].includes(p.payout_status)).length),
    '/admin/returns': countOf(returns?.length),
  }
}

export function OverviewPage() {
  const { admin, allowed } = useAdmin()
  const queues = useQueues(allowed)
  const roles = [...new Set(AREAS.map((a) => a.role))]

  return (
    <>
      <PageTitle badge="Identity.AdminAccount">Overview</PageTitle>
      <p className="mb-6 text-slate-600">
        {admin?.full_name} signed in as {humanize(admin?.admin_role ?? '').toLowerCase()}. SQL Server role grants decide which pages open.
      </p>
      <div className="space-y-6">
        {roles.map((role) => (
          <section key={role}>
            <h2 className="mb-2 font-semibold">
              {humanize(role)}
              <SchemaBadge>{DB_ROLES[role]}</SchemaBadge>
            </h2>
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {AREAS.filter((a) => a.role === role).map((area) => {
                const queue = queues[area.to]
                return (
                  <Link key={area.to} to={area.to} className={`card block p-4 hover:border-accent ${allowed(role) ? '' : 'bg-slate-50'}`}>
                    <p className="flex items-center justify-between gap-3 font-semibold">
                      {area.label}
                      {!allowed(role) && <span className="text-xs font-medium text-slate-600">🔒 Locked</span>}
                      {queue && (
                        <span className={`rounded px-2 py-0.5 text-xs font-medium ${queue.startsWith('N') ? 'text-slate-600' : 'bg-amber-100 text-amber-900'}`}>
                          {queue}
                        </span>
                      )}
                    </p>
                    <p className="mt-1 text-slate-600">{area.about}</p>
                  </Link>
                )
              })}
            </div>
          </section>
        ))}
      </div>
    </>
  )
}
