import { useState } from 'react'
import type { SellerVariant } from '../../api/types'
import { Field, SchemaBadge } from '../../components/ui'
import { formatNumber } from '../../lib/format'
import { comboKey, EMPTY_SKU, MAX_AXES, MAX_SKUS, type Axis, type SkuDraft } from './skus'

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase()

function AxisEditor({ axis, onChange, onRemove }: { axis: Axis; onChange: (axis: Axis) => void; onRemove: () => void }) {
  const [text, setText] = useState('')
  const value = text.trim()
  const duplicate = axis.values.some((v) => same(v, value))

  const add = () => {
    if (!value || duplicate) return
    onChange({ ...axis, values: [...axis.values, value] })
    setText('')
  }

  return (
    <div className="rounded-md border border-slate-200 p-3">
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Option name">
          <input
            className="input"
            required
            maxLength={80}
            pattern=".*\S.*"
            placeholder="Color"
            disabled={axis.savedId !== null}
            value={axis.name}
            onChange={(e) => onChange({ ...axis, name: e.target.value })}
          />
        </Field>
        <Field label="Add a value" hint={duplicate ? `${value} is already listed.` : undefined}>
          <span className="flex gap-2">
            <input
              className="input"
              maxLength={100}
              placeholder={axis.savedId === null ? 'Black' : undefined}
              value={text}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key !== 'Enter') return
                e.preventDefault()
                add()
              }}
            />
            <button type="button" className="btn btn-secondary" disabled={!value || duplicate} onClick={add}>
              Add
            </button>
          </span>
        </Field>
      </div>
      <ul className="mt-3 flex flex-wrap gap-2">
        {axis.values.map((v) => (
          <li key={v} className="flex items-center rounded bg-slate-100 px-2 py-1">
            {v}
            {!axis.savedValues.includes(v) && (
              <button
                type="button"
                aria-label={`Remove ${v}`}
                className="ml-1.5 px-1 text-slate-500 hover:text-red-700"
                onClick={() => onChange({ ...axis, values: axis.values.filter((x) => x !== v) })}
              >
                ✕
              </button>
            )}
          </li>
        ))}
      </ul>
      {axis.savedId === null && (
        <button type="button" className="btn btn-danger btn-sm mt-3" onClick={onRemove}>
          Remove option
        </button>
      )}
    </div>
  )
}

export function SkuMatrix({
  isNew,
  axes,
  onAxesChange,
  rows,
  drafts,
  onDraftsChange,
  saved,
}: {
  isNew: boolean
  axes: Axis[]
  onAxesChange: (axes: Axis[]) => void
  rows: string[][]
  drafts: Record<string, SkuDraft>
  onDraftsChange: (drafts: Record<string, SkuDraft>) => void
  saved: Map<string, SellerVariant>
}) {
  const draft = (key: string) => drafts[key] ?? EMPTY_SKU
  const update = (key: string, change: Partial<SkuDraft>) => onDraftsChange({ ...drafts, [key]: { ...draft(key), ...change } })

  const copyFirst = () => {
    const first = rows.map((r) => draft(comboKey(r))).find((d) => d.onSale)
    if (!first) return
    const { basePrice, salePrice, weight } = first
    onDraftsChange({
      ...drafts,
      ...Object.fromEntries(rows.map(comboKey).filter((k) => draft(k).onSale).map((k) => [k, { ...draft(k), basePrice, salePrice, weight }])),
    })
  }

  const cell = (key: string, field: 'sku' | 'basePrice' | 'salePrice' | 'weight' | 'stock', label: string) => ({
    'aria-label': label,
    required: true,
    disabled: !draft(key).onSale,
    value: draft(key)[field],
    onChange: (e: { target: { value: string } }) => update(key, { [field]: e.target.value }),
  })

  return (
    <section className="card p-5">
      <h2 className="text-base font-semibold">
        Options and SKUs
        <SchemaBadge>Catalog.usp_SaveProductWithVariants</SchemaBadge>
      </h2>
      <p className="mt-1 mb-3 text-slate-600">
        {isNew
          ? 'Add options such as color or size if buyers can choose. You can add values later, but not rename or remove them once saved.'
          : 'Saved options are fixed. To stop selling a combination, clear its On sale box.'}
      </p>

      <div className="space-y-3">
        {axes.map((axis, i) => (
          <AxisEditor
            key={axis.savedId ?? `new-${i}`}
            axis={axis}
            onChange={(next) => onAxesChange(axes.map((a, j) => (j === i ? next : a)))}
            onRemove={() => onAxesChange(axes.filter((_, j) => j !== i))}
          />
        ))}
      </div>
      {isNew && axes.length < MAX_AXES && (
        <button
          type="button"
          className="btn btn-secondary btn-sm mt-3"
          onClick={() => onAxesChange([...axes, { savedId: null, name: '', values: [], savedValues: [] }])}
        >
          Add an option
        </button>
      )}

      {rows.length === 0 && <p className="mt-4 text-slate-600">Add at least one value to each option to list the SKUs.</p>}
      {rows.length > MAX_SKUS && (
        <p className="mt-4 text-red-700">
          These options make {formatNumber(rows.length)} SKUs. Remove some values to get to {MAX_SKUS} or fewer.
        </p>
      )}
      {rows.length > 0 && rows.length <= MAX_SKUS && (
        <>
          <div className="-mx-4 mt-4 relative overflow-x-auto">
            <table className="data-table">
              <thead>
                <tr>
                  {axes.length > 0 && <th>On sale</th>}
                  {axes.length > 0 && <th>Options</th>}
                  <th>SKU code</th>
                  <th>List price (₫)</th>
                  <th>Selling price (₫)</th>
                  <th>Weight (g)</th>
                  <th>Stock</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((combo) => {
                  const key = comboKey(combo)
                  const name = combo.join(', ') || 'SKU'
                  const existing = saved.get(key)
                  return (
                    <tr key={key}>
                      {axes.length > 0 && (
                        <td>
                          <input type="checkbox" aria-label={`${name} on sale`} checked={draft(key).onSale} onChange={(e) => update(key, { onSale: e.target.checked })} />
                        </td>
                      )}
                      {axes.length > 0 && <td className="font-medium whitespace-nowrap">{name}</td>}
                      <td>
                        <input className="input min-w-36" maxLength={64} pattern="[!-~]+" title="Letters, digits and symbols without spaces or accents" {...cell(key, 'sku', `${name}: SKU code`)} />
                      </td>
                      <td>
                        <input className="input min-w-32" type="number" min={0} step="any" {...cell(key, 'basePrice', `${name}: list price`)} />
                      </td>
                      <td>
                        <input className="input min-w-32" type="number" min={0} max={draft(key).basePrice || undefined} step="any" {...cell(key, 'salePrice', `${name}: selling price`)} />
                      </td>
                      <td>
                        <input className="input min-w-24" type="number" min={1} step={1} {...cell(key, 'weight', `${name}: weight`)} />
                      </td>
                      <td>
                        {existing ? (
                          <span className="tabular-nums">{formatNumber(existing.stock_on_hand)}</span>
                        ) : (
                          <input className="input min-w-24" type="number" min={0} step={1} {...cell(key, 'stock', `${name}: opening stock`)} />
                        )}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
          {rows.length > 1 && (
            <button type="button" className="btn btn-secondary btn-sm mt-3" onClick={copyFirst}>
              Copy prices and weight from the first SKU on sale
            </button>
          )}
        </>
      )}
    </section>
  )
}
