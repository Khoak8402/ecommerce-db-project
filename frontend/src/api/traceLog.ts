import { useSyncExternalStore } from 'react'

/** One API call as shown in the Live SQL Trace drawer. */
export interface TraceEntry {
  id: number
  at: Date
  method: string
  path: string
  status: number
  action: string
  /** Null when the call failed: the backend returns no trace with errors. */
  sql: string | null
  durationMs: number | null
  errorCode: number | null
}

const MAX_ENTRIES = 60
let entries: TraceEntry[] = []
let nextId = 1
const listeners = new Set<() => void>()

function set(next: TraceEntry[]) {
  entries = next
  listeners.forEach((notify) => notify())
}

export function logTrace(entry: Omit<TraceEntry, 'id' | 'at'>) {
  set([{ ...entry, id: nextId++, at: new Date() }, ...entries].slice(0, MAX_ENTRIES))
}

export const clearTraces = () => set([])

export function useTraces(): TraceEntry[] {
  return useSyncExternalStore(
    (notify) => {
      listeners.add(notify)
      return () => listeners.delete(notify)
    },
    () => entries,
  )
}
