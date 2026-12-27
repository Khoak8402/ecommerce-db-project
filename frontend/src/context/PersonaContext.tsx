import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { useLocation } from 'react-router'
import { request, type ApiError, type Persona, type RequestOptions } from '../api/client'
import type { PersonaList } from '../api/types'

export type Portal = 'buyer' | 'seller' | 'admin'

/** Selected option per portal: user_id, "user_id:shop_id" or admin_id. */
type Selection = Record<Portal, string>

interface PersonaContextValue {
  list: PersonaList | null
  error: ApiError | null
  reload: () => void
  portal: Portal
  /** Identity for the current portal; null until the list has loaded. */
  persona: Persona | null
  selection: Selection
  select: (portal: Portal, value: string) => void
}

const STORAGE_KEY = 'shophub.persona'
const PersonaContext = createContext<PersonaContextValue | null>(null)

function readStored(): Partial<Selection> {
  try {
    return (JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}') ?? {}) as Partial<Selection>
  } catch {
    return {}
  }
}

export const sellerKey = (s: { user_id: number; shop_id: number }) => `${s.user_id}:${s.shop_id}`

/** Keep a stored choice only while it still exists: IDs change when the database is reseeded. */
function resolveSelection(list: PersonaList | null, stored: Partial<Selection>): Selection {
  const pick = (options: string[], wanted?: string) =>
    wanted && options.includes(wanted) ? wanted : (options[0] ?? '')
  return {
    buyer: pick(list?.buyers.map((b) => String(b.user_id)) ?? [], stored.buyer),
    seller: pick(list?.sellers.map(sellerKey) ?? [], stored.seller),
    admin: pick(list?.admins.map((a) => String(a.admin_id)) ?? [], stored.admin),
  }
}

function toPersona(portal: Portal, value: string): Persona | null {
  if (!value) return null
  if (portal === 'buyer') return { type: 'buyer', userId: Number(value) }
  if (portal === 'admin') return { type: 'admin', adminId: Number(value) }
  const [userId, shopId] = value.split(':').map(Number)
  return { type: 'seller', userId, shopId }
}

export function PersonaProvider({ children }: { children: ReactNode }) {
  const { pathname } = useLocation()
  const portal: Portal = /^\/seller(\/|$)/.test(pathname) ? 'seller' : /^\/admin(\/|$)/.test(pathname) ? 'admin' : 'buyer'

  const [list, setList] = useState<PersonaList | null>(null)
  const [error, setError] = useState<ApiError | null>(null)
  const [stored, setStored] = useState(readStored)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    const controller = new AbortController()
    request<PersonaList>('/api/personas', { signal: controller.signal }).then(
      (data) => {
        setList(data)
        setError(null)
      },
      (e: ApiError) => {
        if (!controller.signal.aborted) setError(e)
      },
    )
    return () => controller.abort()
  }, [attempt])

  const reload = useCallback(() => setAttempt((n) => n + 1), [])
  const select = useCallback((target: Portal, value: string) => {
    setStored((prev) => {
      const next = { ...prev, [target]: value }
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next))
      return next
    })
  }, [])

  const selection = useMemo(() => resolveSelection(list, stored), [list, stored])
  const current = selection[portal]
  const persona = useMemo(() => toPersona(portal, current), [portal, current])

  const value = useMemo(
    () => ({ list, error, reload, portal, persona, selection, select }),
    [list, error, reload, portal, persona, selection, select],
  )
  return <PersonaContext value={value}>{children}</PersonaContext>
}

export function usePersona(): PersonaContextValue {
  const value = useContext(PersonaContext)
  if (!value) throw new Error('usePersona must be used inside PersonaProvider')
  return value
}

/** `request` bound to the current persona's headers. */
export function useRequest() {
  const { persona } = usePersona()
  return useCallback(
    <T,>(path: string, options: Omit<RequestOptions, 'persona'> = {}) => request<T>(path, { ...options, persona }),
    [persona],
  )
}
