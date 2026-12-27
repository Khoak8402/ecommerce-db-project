import type { Address } from '../api/types'

const number = new Intl.NumberFormat('en-US')

export const formatNumber = (n: number) => number.format(n)
export const formatVnd = (n: number) => `${number.format(Math.round(n))} ₫`

/** SQL Server SYSDATETIME() values arrive as local time without an offset. */
export const parseLocal = (value: string) => new Date(value.replace(' ', 'T'))

/** Temporal-table period columns (valid_from / valid_to) are always UTC. */
export const parseUtc = (value: string) => new Date(`${value.replace(' ', 'T')}Z`)

const dateTime = new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeStyle: 'short' })
const dateOnly = new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium' })

export const formatDateTime = (d: Date) => dateTime.format(d)
export const formatDate = (d: Date) => dateOnly.format(d)

/** "PendingPayment" -> "Pending payment"; keeps acronyms such as COD intact. */
export function humanize(value: string): string {
  if (value === 'EWallet') return 'E-wallet'
  const words = value.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2').split(' ')
  return words.map((w, i) => (i === 0 || w === w.toUpperCase() ? w : w.toLowerCase())).join(' ')
}

export function parseJson<T>(value: string | null): T | null {
  if (!value) return null
  try {
    return JSON.parse(value) as T
  } catch {
    return null
  }
}

export const addressLine = (a: Address) =>
  [a.detail_address, a.district_ward, a.region_province, a.country_name].filter(Boolean).join(', ')
