import { logTrace } from './traceLog'
import type { Trace } from './types'

export const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL ?? 'http://127.0.0.1:8001').replace(/\/$/, '')

/** Identity sent with a request. The backend has no login: these headers are the session. */
export type Persona =
  | { type: 'buyer'; userId: number }
  | { type: 'seller'; userId: number; shopId: number }
  | { type: 'admin'; adminId: number }

export class ApiError extends Error {
  readonly status: number
  readonly errorCode: number | null

  constructor(status: number, message: string, errorCode: number | null = null) {
    super(message)
    this.status = status
    this.errorCode = errorCode
  }
}

export interface RequestOptions {
  method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE'
  body?: unknown
  persona?: Persona | null
  signal?: AbortSignal
}

function personaHeaders(persona: Persona): Record<string, string> {
  if (persona.type === 'admin') {
    return { 'X-Persona-Type': 'admin', 'X-Persona-Id': String(persona.adminId) }
  }
  const headers: Record<string, string> = {
    'X-Persona-Type': persona.type,
    'X-Persona-Id': String(persona.userId),
  }
  if (persona.type === 'seller') headers['X-Shop-Id'] = String(persona.shopId)
  return headers
}

interface ErrorBody {
  errorCode?: number | null
  message?: string
  /** FastAPI request validation (422) reports a list here instead of `message`. */
  detail?: unknown
}

function errorMessage(body: ErrorBody | null, status: number): string {
  if (body?.message) return body.message
  if (Array.isArray(body?.detail)) {
    return (body.detail as { loc?: unknown[]; msg?: string }[])
      .map((d) => `${String(d.loc?.at(-1) ?? 'request')}: ${d.msg ?? 'invalid'}`)
      .join('; ')
  }
  return `Request failed (HTTP ${status}).`
}

export async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const { method = 'GET', body, persona, signal } = options
  const label = path.split('?')[0]

  let response: Response
  try {
    response = await fetch(API_BASE_URL + path, {
      method,
      signal,
      headers: {
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
        ...(persona ? personaHeaders(persona) : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
  } catch (cause) {
    if (signal?.aborted) throw cause
    logTrace({ method, path, status: 0, action: label, sql: null, durationMs: null, errorCode: null })
    throw new ApiError(0, `No response from the API at ${API_BASE_URL}. Check that the backend is running.`)
  }

  const json = (await response.json().catch(() => null)) as unknown

  if (!response.ok) {
    const error = json as ErrorBody | null
    const errorCode = error?.errorCode ?? null
    logTrace({ method, path, status: response.status, action: label, sql: null, durationMs: null, errorCode })
    throw new ApiError(response.status, errorMessage(error, response.status), errorCode)
  }

  const { data, trace } = json as { data: T; trace: Trace }
  logTrace({ method, path, status: response.status, errorCode: null, ...trace })
  return data
}
