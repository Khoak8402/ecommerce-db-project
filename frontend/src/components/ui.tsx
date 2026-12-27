import { useEffect, useRef, type ReactNode } from 'react'
import type { ApiError } from '../api/client'
import { humanize } from '../lib/format'

/** SQL object behind a piece of UI. Hidden unless "Schema badges" is switched on. */
export function SchemaBadge({ children }: { children: string }) {
  return <code className="schema-badge">{children}</code>
}

export function Loading({ label = 'Loading…' }: { label?: string }) {
  return (
    <p role="status" className="py-12 text-center text-slate-500">
      {label}
    </p>
  )
}

export function ErrorPanel({ error, onRetry }: { error: ApiError; onRetry?: () => void }) {
  return (
    <div role="alert" className="card border-red-200 p-6 text-center">
      <p className="font-medium text-red-700">{error.message}</p>
      {onRetry && (
        <button type="button" className="btn btn-secondary mt-4" onClick={onRetry}>
          Try again
        </button>
      )}
    </div>
  )
}

export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="card px-6 py-12 text-center">
      <p className="text-base font-semibold">{title}</p>
      {children && <div className="mt-2 text-slate-500">{children}</div>}
    </div>
  )
}

/** Shown when SQL Server itself withholds the data from the current persona. */
export function Locked({ title, badge, children }: { title: string; badge: string; children: ReactNode }) {
  return (
    <div className="card px-6 py-12 text-center">
      <p aria-hidden="true" className="text-3xl">
        🔒
      </p>
      <p className="mt-2 text-base font-semibold">{title}</p>
      <div className="mt-2 text-slate-600">{children}</div>
      <SchemaBadge>{badge}</SchemaBadge>
    </div>
  )
}

export function InlineError({ message }: { message: string | null }) {
  if (!message) return null
  return (
    <p role="alert" className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-red-700">
      {message}
    </p>
  )
}

export function PageTitle({ children, badge }: { children: ReactNode; badge?: string }) {
  return (
    <h1 className="mb-4 text-xl font-semibold">
      {children}
      {badge && <SchemaBadge>{badge}</SchemaBadge>}
    </h1>
  )
}

export function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1 block font-medium text-slate-700">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-xs text-slate-500">{hint}</span>}
    </label>
  )
}

export function FormActions({ submit, busy, onClose }: { submit: string; busy: boolean; onClose: () => void }) {
  return (
    <div className="flex justify-end gap-3">
      <button type="button" className="btn btn-secondary" onClick={onClose}>
        Cancel
      </button>
      <button type="submit" className="btn btn-primary" disabled={busy}>
        {submit}
      </button>
    </div>
  )
}

const GOOD = ['Paid', 'Succeeded', 'Completed', 'Delivered', 'Approved', 'Verified', 'Active', 'Available', 'Transferred']
const BAD = ['Cancelled', 'Expired', 'Failed', 'Rejected', 'Suspended', 'Banned']
const WAITING = [
  'Unpaid',
  'Pending',
  'PendingPayment',
  'PendingShop',
  'CODPending',
  'ReturnInProgress',
  'AwaitingReturnShipment',
  'Inspecting',
  'EscalatedToAdmin',
  'Requested',
  'Scheduled',
]

export function StatusBadge({ status }: { status: string }) {
  const tone = GOOD.includes(status)
    ? 'bg-green-100 text-green-800'
    : BAD.includes(status)
      ? 'bg-red-100 text-red-800'
      : WAITING.includes(status)
        ? 'bg-amber-100 text-amber-900'
        : 'bg-slate-200 text-slate-700'
  return (
    <span className={`inline-block rounded px-2 py-0.5 text-xs font-medium whitespace-nowrap ${tone}`}>
      {humanize(status)}
    </span>
  )
}

export function Stars({ value }: { value: number }) {
  const full = Math.round(value)
  return (
    <span role="img" aria-label={`${value} out of 5 stars`} className="tracking-tight text-amber-500">
      {'★'.repeat(full)}
      <span className="text-slate-300">{'★'.repeat(5 - full)}</span>
    </span>
  )
}

export function QuantityInput({
  value,
  max,
  disabled,
  onChange,
}: {
  value: number
  max: number
  disabled?: boolean
  onChange: (value: number) => void
}) {
  const step = 'h-8 w-8 text-base enabled:hover:bg-slate-100 disabled:text-slate-300'
  return (
    <div className="inline-flex items-center rounded-md border border-slate-300 bg-white">
      <button type="button" aria-label="Decrease quantity" className={step} disabled={disabled || value <= 1} onClick={() => onChange(value - 1)}>
        −
      </button>
      <span aria-live="polite" className="w-9 text-center tabular-nums">
        {value}
      </span>
      <button type="button" aria-label="Increase quantity" className={step} disabled={disabled || value >= max} onClick={() => onChange(value + 1)}>
        +
      </button>
    </div>
  )
}

export function Modal({
  title,
  onClose,
  children,
}: {
  title: string
  onClose: () => void
  children: ReactNode
}) {
  const ref = useRef<HTMLDialogElement>(null)

  useEffect(() => {
    const dialog = ref.current
    dialog?.showModal()
    return () => dialog?.close()
  }, [])

  return (
    <dialog
      ref={ref}
      aria-label={title}
      onCancel={(e) => {
        e.preventDefault()
        onClose()
      }}
      className="m-auto w-[min(36rem,calc(100vw-2rem))] rounded-lg bg-white p-0 text-slate-800 shadow-xl"
    >
      <header className="flex items-center justify-between border-b border-slate-200 px-5 py-3">
        <h2 className="text-base font-semibold">{title}</h2>
        <button type="button" aria-label="Close" className="px-2 py-1 text-slate-500 hover:text-slate-800" onClick={onClose}>
          ✕
        </button>
      </header>
      <div className="p-5">{children}</div>
    </dialog>
  )
}
