import { useState, type FormEvent, type ReactNode } from 'react'
import { Field, FormActions, InlineError, Modal } from '../../components/ui'
import { useRequest } from '../../context/PersonaContext'
import { useAction } from '../../lib/hooks'

export interface Decision {
  title: string
  submit: string
  success: string
  path: string
  method: 'POST' | 'PATCH'
  body: Record<string, unknown>
  /** One text answer added to the body under `key`. */
  text?: { key: string; label: string; required?: boolean; maxLength: number }
  children?: ReactNode
}

/** Confirms one admin decision, optionally with a reason or reference. */
export function DecisionDialog({ decision, onClose, onSaved }: { decision: Decision; onClose: () => void; onSaved: () => void }) {
  const { title, submit, success, path, method, body, text, children } = decision
  const send = useRequest()
  const { run, busy, error } = useAction({ inline: true })
  const [value, setValue] = useState('')

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault()
    const full = text ? { ...body, [text.key]: value.trim() || null } : body
    if (await run(() => send(path, { method, body: full }), success)) {
      onSaved()
      onClose()
    }
  }

  return (
    <Modal title={title} onClose={onClose}>
      <form className="space-y-4" onSubmit={onSubmit}>
        {children}
        {text && (
          <Field label={text.required ? text.label : `${text.label} (optional)`}>
            <input
              className="input"
              required={text.required}
              pattern=".*\S.*"
              maxLength={text.maxLength}
              value={value}
              onChange={(e) => setValue(e.target.value)}
            />
          </Field>
        )}
        <InlineError message={error} />
        <FormActions submit={submit} busy={busy} onClose={onClose} />
      </form>
    </Modal>
  )
}
