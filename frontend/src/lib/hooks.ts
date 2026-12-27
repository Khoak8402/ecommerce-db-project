import { useCallback, useEffect, useState } from 'react'
import { ApiError } from '../api/client'
import { usePersona, useRequest } from '../context/PersonaContext'
import { useToast } from '../context/ToastContext'

interface Loaded<T> {
  key: string
  data?: T
  error?: ApiError
}

const toApiError = (e: unknown) =>
  e instanceof ApiError ? e : new ApiError(0, e instanceof Error ? e.message : 'Unexpected error.')

/**
 * GET `path` as the current persona. Results are tied to persona + path, so switching
 * persona never shows the previous person's data. `reload` keeps old data on screen.
 */
export function useApi<T>(path: string | null) {
  const { persona } = usePersona()
  const send = useRequest()
  const [state, setState] = useState<Loaded<T> | null>(null)
  const [version, setVersion] = useState(0)
  const key = path && persona ? `${JSON.stringify(persona)} ${path}` : null

  useEffect(() => {
    if (!key || !path) return
    const controller = new AbortController()
    send<T>(path, { signal: controller.signal }).then(
      (data) => {
        if (!controller.signal.aborted) setState({ key, data })
      },
      (e: unknown) => {
        if (!controller.signal.aborted) {
          setState((prev) => ({ key, data: prev?.key === key ? prev.data : undefined, error: toApiError(e) }))
        }
      },
    )
    return () => controller.abort()
  }, [key, path, send, version])

  const reload = useCallback(() => setVersion((v) => v + 1), [])
  const current = state?.key === key ? state : null
  return { data: current?.data, error: current?.error, loading: key !== null && !current, reload }
}

/**
 * Run a write and report the outcome. Errors go to a toast, or to `error` when `inline`
 * is set (dialogs sit above toasts, so forms inside one must show errors themselves).
 * `messages` replaces raw constraint errors, keyed by SQL error number.
 */
export function useAction({ inline = false } = {}) {
  const toast = useToast()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const run = useCallback(
    async (work: () => Promise<unknown>, success?: string, messages: Record<number, string> = {}): Promise<boolean> => {
      setBusy(true)
      setError(null)
      try {
        await work()
        if (success) toast(success)
        return true
      } catch (e) {
        const { message: original, errorCode } = toApiError(e)
        const message = (errorCode && messages[errorCode]) || original
        const text = errorCode ? `${message} (SQL ${errorCode})` : message
        if (inline) setError(text)
        else toast(text, 'error')
        return false
      } finally {
        setBusy(false)
      }
    },
    [inline, toast],
  )

  return { run, busy, error }
}
