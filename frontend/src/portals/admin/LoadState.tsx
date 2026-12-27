import type { ApiError } from '../../api/client'
import { ErrorPanel, Loading, Locked } from '../../components/ui'
import { humanize } from '../../lib/format'
import { useAdmin } from './access'

const PERMISSION_DENIED = 229

/** Loading and failure states of a page. A SQL Server permission error becomes a locked panel. */
export function LoadState({ query }: { query: { data?: unknown; error?: ApiError; loading: boolean; reload: () => void } }) {
  const { admin } = useAdmin()
  const { data, error, loading, reload } = query
  if (loading) return <Loading />
  if (!error || data) return null
  if (error.errorCode !== PERMISSION_DENIED) return <ErrorPanel error={error} onRetry={reload} />
  return (
    <Locked title={`Locked for the ${humanize(admin?.admin_role ?? '').toLowerCase()} role`} badge="SQL error 229">
      SQL Server refused: {error.message}
    </Locked>
  )
}
