import { useState, type FormEvent } from 'react'
import type { AdminCategory, CategoryAttribute } from '../../api/types'
import { Field, FormActions, InlineError, Modal } from '../../components/ui'
import { useRequest } from '../../context/PersonaContext'
import { useAction } from '../../lib/hooks'

const TYPES: Record<CategoryAttribute['data_type'], string> = { Text: 'Text', Number: 'Number', Bool: 'Yes or no', Enum: 'Choice from a list' }

export function AttributeForm({ category, onClose, onSaved }: { category: AdminCategory; onClose: () => void; onSaved: () => void }) {
  const send = useRequest()
  const { run, busy, error } = useAction({ inline: true })
  const [type, setType] = useState<CategoryAttribute['data_type']>('Text')
  const [form, setForm] = useState({ name: '', code: '', unit: '', choices: '' })
  const [required, setRequired] = useState(false)
  const [filterable, setFilterable] = useState(true)
  const input = (key: keyof typeof form) => ({
    className: 'input',
    value: form[key],
    onChange: (e: { target: { value: string } }) => setForm((f) => ({ ...f, [key]: e.target.value })),
  })

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    const choices = [...new Set(form.choices.split(',').map((c) => c.trim()).filter(Boolean))]
    const body = {
      category_id: category.category_id,
      attribute_code: form.code,
      attribute_name: form.name.trim(),
      data_type: type,
      unit: form.unit.trim() || null,
      allowed_values: type === 'Enum' ? choices : null,
      is_required: required,
      is_filterable: filterable,
    }
    const taken = { 2601: `${category.category_name} already has an attribute with the code ${form.code}.` }
    if (await run(() => send('/api/admin/attributes', { method: 'POST', body }), 'Attribute added', taken)) {
      onSaved()
      onClose()
    }
  }

  return (
    <Modal title={`Add an attribute to ${category.category_name}`} onClose={onClose}>
      <form className="space-y-4" onSubmit={submit}>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Name">
            <input {...input('name')} required pattern=".*\S.*" maxLength={120} />
          </Field>
          <Field label="Code" hint="Lowercase letters, digits and underscores, such as screen_size.">
            <input {...input('code')} required pattern="[a-z0-9_]+" maxLength={60} />
          </Field>
          <Field label="Type">
            <select className="input" value={type} onChange={(e) => setType(e.target.value as typeof type)}>
              {Object.entries(TYPES).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Unit (optional)">
            <input {...input('unit')} maxLength={30} />
          </Field>
        </div>
        {type === 'Enum' && (
          <Field label="Choices" hint="Separate them with commas.">
            <input {...input('choices')} required pattern=".*[^\s,].*" />
          </Field>
        )}
        <div className="flex flex-wrap gap-x-6 gap-y-2">
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={required} onChange={(e) => setRequired(e.target.checked)} />
            Sellers must fill it in
          </label>
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={filterable} onChange={(e) => setFilterable(e.target.checked)} />
            Can be used as a filter
          </label>
        </div>
        <InlineError message={error} />
        <FormActions submit="Add attribute" busy={busy} onClose={onClose} />
      </form>
    </Modal>
  )
}
