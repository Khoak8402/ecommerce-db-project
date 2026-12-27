import { useState, type FormEvent } from 'react'
import type { AdminAttribute, AdminCategory } from '../../api/types'
import { Field, FormActions, InlineError, Modal, PageTitle, SchemaBadge, StatusBadge } from '../../components/ui'
import { useRequest } from '../../context/PersonaContext'
import { parseJson } from '../../lib/format'
import { useAction, useApi } from '../../lib/hooks'
import { AttributeForm } from './AttributeForm'
import { LoadState } from './LoadState'

type Editing = { category: AdminCategory } | { parent: AdminCategory | null }

function CategoryForm({ editing, onClose, onSaved }: { editing: Editing; onClose: () => void; onSaved: () => void }) {
  const send = useRequest()
  const { run, busy, error } = useAction({ inline: true })
  const category = 'category' in editing ? editing.category : null
  const parent = 'parent' in editing ? editing.parent : null
  const [name, setName] = useState(category?.category_name ?? '')
  const [active, setActive] = useState(category?.is_active ?? true)

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    const save = category
      ? () => send(`/api/admin/categories/${category.category_id}`, { method: 'PATCH', body: { category_name: name.trim(), is_active: active } })
      : () => send('/api/admin/categories', { method: 'POST', body: { category_name: name.trim(), parent_category_id: parent?.category_id ?? null } })
    if (await run(save, category ? 'Category updated' : 'Category added')) {
      onSaved()
      onClose()
    }
  }

  return (
    <Modal title={category ? 'Edit category' : parent ? `Add a category under ${parent.category_name}` : 'Add a top-level category'} onClose={onClose}>
      <form className="space-y-4" onSubmit={submit}>
        <Field label="Name">
          <input className="input" required pattern=".*\S.*" maxLength={120} value={name} onChange={(e) => setName(e.target.value)} />
        </Field>
        {category && (
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} />
            Show in the store menu
          </label>
        )}
        <InlineError message={error} />
        <FormActions submit={category ? 'Save changes' : 'Add category'} busy={busy} onClose={onClose} />
      </form>
    </Modal>
  )
}

export function CategoriesPage() {
  const categories = useApi<AdminCategory[]>('/api/admin/categories')
  const attributes = useApi<AdminAttribute[]>('/api/admin/attributes')
  const [selectedId, setSelectedId] = useState<number | null>(null)
  const [editing, setEditing] = useState<Editing | null>(null)
  const [adding, setAdding] = useState(false)

  const tree = categories.data
  const selected = tree?.find((c) => c.category_id === selectedId) ?? tree?.[0]
  // A category also uses the attributes of every category above it.
  const lineage = tree?.filter((c) => selected?.path.startsWith(c.path)) ?? []
  const rows = lineage.flatMap((c) => attributes.data?.filter((a) => a.category_id === c.category_id).map((a) => ({ ...a, owner: c })) ?? [])

  return (
    <>
      <PageTitle>Categories</PageTitle>
      <LoadState query={categories} />
      {tree && (
        <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-2">
          <section className="card">
            <header className="flex flex-wrap items-center justify-between gap-3 p-4">
              <h2 className="text-base font-semibold">
                Category tree
                <SchemaBadge>Catalog.Category (HIERARCHYID)</SchemaBadge>
              </h2>
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => setEditing({ parent: null })}>
                Add top-level
              </button>
            </header>
            <ul className="border-t border-slate-200 p-2">
              {tree.map((c) => (
                <li
                  key={c.category_id}
                  className={`flex flex-wrap items-center gap-2 rounded px-2 py-1 ${c === selected ? 'bg-accent-soft' : ''}`}
                  style={{ marginLeft: `${(c.level - 1) * 1.25}rem` }}
                >
                  <button
                    type="button"
                    aria-pressed={c === selected}
                    className={`flex-1 py-1 text-left hover:text-accent ${c.level === 1 ? 'font-semibold' : ''}`}
                    onClick={() => setSelectedId(c.category_id)}
                  >
                    {c.category_name}
                    <SchemaBadge>{c.path}</SchemaBadge>
                  </button>
                  {!c.is_active && <StatusBadge status="Inactive" />}
                  <button type="button" aria-label={`Add a category under ${c.category_name}`} className="btn btn-secondary btn-sm" onClick={() => setEditing({ parent: c })}>
                    Add under
                  </button>
                  <button type="button" aria-label={`Edit ${c.category_name}`} className="btn btn-secondary btn-sm" onClick={() => setEditing({ category: c })}>
                    Edit
                  </button>
                </li>
              ))}
            </ul>
          </section>

          {selected && (
            <section className="card">
              <header className="flex flex-wrap items-center justify-between gap-3 p-4">
                <h2 className="text-base font-semibold">
                  Attributes for {selected.category_name}
                  <SchemaBadge>Catalog.CategoryAttribute</SchemaBadge>
                </h2>
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => setAdding(true)}>
                  Add attribute
                </button>
              </header>
              <LoadState query={attributes} />
              {attributes.data && rows.length === 0 && <p className="px-4 pb-4 text-slate-600">Sellers don't fill in any extra details here.</p>}
              {rows.length > 0 && (
                <div className="relative overflow-x-auto border-t border-slate-200">
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>Attribute</th>
                        <th>Type</th>
                        <th>Rules</th>
                      </tr>
                    </thead>
                    <tbody>
                      {rows.map((a) => (
                        <tr key={a.attribute_id}>
                          <td>
                            <p className="font-medium">{a.attribute_name}</p>
                            <p className="text-xs text-slate-500">
                              {a.attribute_code}
                              {a.owner !== selected && `, from ${a.owner.category_name}`}
                            </p>
                          </td>
                          <td>
                            {a.data_type}
                            {a.unit && ` (${a.unit})`}
                            <p className="text-xs text-slate-500">{parseJson<string[]>(a.allowed_values_json)?.join(', ')}</p>
                          </td>
                          <td className="whitespace-nowrap">{[a.is_required ? 'Required' : 'Optional', a.is_filterable && 'filterable'].filter(Boolean).join(', ')}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          )}
        </div>
      )}
      {editing && <CategoryForm editing={editing} onClose={() => setEditing(null)} onSaved={categories.reload} />}
      {adding && selected && <AttributeForm category={selected} onClose={() => setAdding(false)} onSaved={attributes.reload} />}
    </>
  )
}
