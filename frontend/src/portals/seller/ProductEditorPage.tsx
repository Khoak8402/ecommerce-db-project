import { useState, type FormEvent } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import type { Category, CategoryAttribute, SellerProductDetail, SellerVariant } from '../../api/types'
import { ErrorPanel, Field, InlineError, Loading, PageTitle, SchemaBadge, StatusBadge } from '../../components/ui'
import { useRequest } from '../../context/PersonaContext'
import { parseJson } from '../../lib/format'
import { useAction, useApi } from '../../lib/hooks'
import { RoleNote } from './RoleNote'
import { SkuMatrix } from './SkuMatrix'
import { StockSection } from './StockSection'
import { combinations, comboKey, draftOf, EMPTY_SKU, MAX_SKUS, readAxes, readVariants, type Axis } from './skus'
import { useStaff } from './staff'

/** Buyers see the rich description when there is one, so edit that text and fall back to the plain one. */
function readDescription(product: SellerProductDetail['product']): string {
  const blocks = parseJson<{ body?: string }[]>(product.rich_description_json)
  const text = Array.isArray(blocks) ? blocks.flatMap((b) => (b.body ? [b.body] : [])).join('\n\n') : ''
  return text || (product.plain_description_text ?? '')
}

const toBlocks = (text: string) =>
  text
    .split(/\n\s*\n/)
    .map((body) => body.trim())
    .filter(Boolean)
    .map((body) => ({ type: 'text', body }))

function AttributeInput({ attribute, value, required, onChange }: { attribute: CategoryAttribute; value: string; required: boolean; onChange: (value: string) => void }) {
  const { data_type: type, attribute_name: name, unit } = attribute
  const common = { className: 'input', required, value, onChange: (e: { target: { value: string } }) => onChange(e.target.value) }
  const allowed = parseJson<string[]>(attribute.allowed_values_json) ?? []

  return (
    <Field label={`${name}${unit ? ` (${unit})` : ''}${attribute.is_required ? '' : ' (optional)'}`}>
      {type === 'Enum' || type === 'Bool' ? (
        <select {...common}>
          <option value="">Choose…</option>
          {type === 'Bool' ? (
            <>
              <option value="true">Yes</option>
              <option value="false">No</option>
            </>
          ) : (
            [...new Set([...allowed, value])].filter(Boolean).map((v) => <option key={v}>{v}</option>)
          )}
        </select>
      ) : (
        <input {...common} type={type === 'Number' ? 'number' : 'text'} step="any" maxLength={255} />
      )}
    </Field>
  )
}

function ProductForm({ detail, categories }: { detail?: SellerProductDetail; categories: Category[] }) {
  const navigate = useNavigate()
  const send = useRequest()
  const { run, busy, error } = useAction({ inline: true })
  const { can } = useStaff()
  const product = detail?.product
  const saved: Map<string, SellerVariant> = detail ? readVariants(detail) : new Map()

  const [form, setForm] = useState({
    category_id: product ? String(product.category_id) : '',
    product_title: product?.product_title ?? '',
    brand: product?.brand ?? '',
    thumbnail_img_key: product?.thumbnail_img_key ?? '',
    status: product && product.status !== 'Banned' ? product.status : 'Active',
  })
  const [originalDescription] = useState(() => (product ? readDescription(product) : ''))
  const [description, setDescription] = useState(originalDescription)
  const [attributes, setAttributes] = useState<Record<number, string>>(() =>
    Object.fromEntries(detail?.attributes.map((a) => [a.attribute_id, a.attribute_value]) ?? []),
  )
  const [axes, setAxes] = useState<Axis[]>(() => (detail ? readAxes(detail) : []))
  const rows = combinations(axes)
  const [drafts, setDrafts] = useState(() =>
    // Combinations the shop never offered start switched off; ones added while editing start on.
    Object.fromEntries(
      (detail ? combinations(axes) : []).map((combo) => {
        const variant = saved.get(comboKey(combo))
        return [comboKey(combo), variant ? draftOf(variant) : { ...EMPTY_SKU, onSale: false }]
      }),
    ),
  )
  const [formError, setFormError] = useState<string | null>(null)

  const definitions = useApi<CategoryAttribute[]>(form.category_id ? `/api/catalog/categories/${form.category_id}/attributes` : null)
  const input = (key: 'product_title' | 'brand' | 'thumbnail_img_key') => ({
    className: 'input',
    value: form[key],
    onChange: (e: { target: { value: string } }) => setForm((f) => ({ ...f, [key]: e.target.value })),
  })

  const validate = () => {
    const names = axes.map((a) => a.name.trim().toLowerCase())
    if (new Set(names).size !== names.length) return 'Two options have the same name.'
    if (rows.length === 0) return 'Add at least one value to each option.'
    if (rows.length > MAX_SKUS) return `A product can have up to ${MAX_SKUS} SKUs.`
    const onSale = rows.flatMap((r) => drafts[comboKey(r)] ?? EMPTY_SKU).filter((d) => d.onSale)
    if (onSale.length === 0) return 'Put at least one SKU on sale. To stop selling the product, set its status to Hidden.'
    const codes = onSale.map((d) => d.sku.toLowerCase())
    if (new Set(codes).size !== codes.length) return 'Two SKUs have the same code.'
    return null
  }

  const save = async () => {
    // The procedure overwrites stock_on_hand, so send the current figure rather than the one loaded with the page.
    const current = product ? await send<SellerProductDetail>(`/api/seller/products/${product.product_id}`) : null
    const variants = rows.flatMap((combo) => {
      const draft = drafts[comboKey(combo)] ?? EMPTY_SKU
      if (!draft.onSale) return [] // Omitted SKUs are deactivated by the procedure.
      const id = saved.get(comboKey(combo))?.variant_id
      return {
        sku_code: draft.sku,
        base_price: Number(draft.basePrice),
        sale_price: Number(draft.salePrice),
        weight_grams: Number(draft.weight),
        stock_on_hand: current?.variants.find((v) => v.variant_id === id)?.stock_on_hand ?? Number(draft.stock),
        options: axes.map((axis, i) => ({ group_name: axis.name.trim(), value_label: combo[i] })),
      }
    })
    const body = {
      category_id: Number(form.category_id),
      product_title: form.product_title.trim(),
      brand: form.brand.trim() || null,
      thumbnail_img_key: form.thumbnail_img_key.trim() || null,
      target_status: form.status,
      // Null leaves the stored text as it is.
      ...(description !== originalDescription && {
        plain_description_text: description.trim(),
        rich_description_json: JSON.stringify(toBlocks(description)),
      }),
      attributes: definitions.data?.flatMap(({ attribute_id }) => {
        const attribute_value = attributes[attribute_id]?.trim()
        return attribute_value ? { attribute_id, attribute_value } : []
      }),
      axes: axes.map((axis, i) => ({ group_name: axis.name.trim(), display_order: i + 1, values: axis.values })),
      variants,
    }
    await send(product ? `/api/seller/products/${product.product_id}` : '/api/seller/products', { method: product ? 'PUT' : 'POST', body })
  }

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    const problem = validate()
    setFormError(problem)
    if (!problem && (await run(save, 'Product saved'))) navigate('/seller/products')
  }

  return (
    <form onSubmit={submit}>
      <RoleNote ability="editProducts" action="edit products" />
      <fieldset disabled={!can('editProducts') || product?.status === 'Banned'} className="min-w-0 space-y-5">
        <section className="card space-y-4 p-5">
          <h2 className="text-base font-semibold">
            Details
            <SchemaBadge>Catalog.ProductDetail</SchemaBadge>
          </h2>
          <Field label="Title">
            <input required maxLength={255} pattern=".*\S.*" {...input('product_title')} />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Category">
              <select className="input" required value={form.category_id} onChange={(e) => setForm((f) => ({ ...f, category_id: e.target.value }))}>
                <option value="">Choose…</option>
                {categories.map((c) => (
                  <option key={c.category_id} value={c.category_id}>
                    {'\u00a0\u00a0\u00a0'.repeat(c.level - 1)}
                    {c.category_name}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Brand (optional)">
              <input maxLength={100} {...input('brand')} />
            </Field>
            <Field label="Image key (optional)" hint="Path of an image already on the CDN, such as prod/kettle_1.jpg.">
              <input maxLength={255} {...input('thumbnail_img_key')} />
            </Field>
            <Field label="Status">
              <select className="input" value={form.status} onChange={(e) => setForm((f) => ({ ...f, status: e.target.value }))}>
                <option value="Active">Active: buyers can find it</option>
                <option value="Draft">Draft: not finished</option>
                <option value="Hidden">Hidden: not for sale now</option>
              </select>
            </Field>
          </div>
          <Field label="Description (optional)" hint="Leave an empty line between paragraphs.">
            <textarea className="input" rows={5} value={description} onChange={(e) => setDescription(e.target.value)} />
          </Field>
        </section>

        {form.category_id && definitions.data?.length !== 0 && (
          <section className="card p-5">
            <h2 className="mb-3 text-base font-semibold">
              Specifications
              <SchemaBadge>Catalog.ProductAttributeValue</SchemaBadge>
            </h2>
            {definitions.loading && <Loading />}
            {definitions.error && !definitions.data && <ErrorPanel error={definitions.error} onRetry={definitions.reload} />}
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {definitions.data?.map((a) => (
                <AttributeInput
                  key={a.attribute_id}
                  attribute={a}
                  value={attributes[a.attribute_id] ?? ''}
                  required={a.is_required && form.status === 'Active'}
                  onChange={(value) => setAttributes((all) => ({ ...all, [a.attribute_id]: value }))}
                />
              ))}
            </div>
          </section>
        )}

        <SkuMatrix isNew={!product} axes={axes} onAxesChange={setAxes} rows={rows} drafts={drafts} onDraftsChange={setDrafts} saved={saved} />

        <InlineError message={formError ?? error} />
        {can('editProducts') && (
          <div className="flex justify-end gap-3">
            <Link to="/seller/products" className="btn btn-secondary">
              Cancel
            </Link>
            <button type="submit" className="btn btn-primary" disabled={busy || !definitions.data}>
              Save product
            </button>
          </div>
        )}
      </fieldset>
    </form>
  )
}

export function ProductEditorPage() {
  const { productId } = useParams()
  const detail = useApi<SellerProductDetail>(productId ? `/api/seller/products/${encodeURIComponent(productId)}` : null)
  const categories = useApi<Category[]>('/api/catalog/categories')
  const failed = [detail, categories].find((r) => r.error && !r.data)

  return (
    <>
      <Link to="/seller/products" className="link">
        ← Products
      </Link>
      <div className="mt-2 flex flex-wrap items-start gap-3">
        <PageTitle badge="Catalog.Product">{productId ? (detail.data?.product.product_title ?? 'Product') : 'Add a product'}</PageTitle>
        {detail.data && (
          <span className="py-1">
            <StatusBadge status={detail.data.product.status} />
          </span>
        )}
      </div>
      {failed?.error ? (
        <ErrorPanel error={failed.error} onRetry={failed.reload} />
      ) : !categories.data || (productId && !detail.data) ? (
        <Loading />
      ) : (
        <>
          {detail.data?.product.status === 'Banned' && (
            <p className="mb-4 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-red-700">
              ShopHub banned this product, so it can't be edited.
              {detail.data.product.moderation_note && ` Reason: ${detail.data.product.moderation_note}`}
            </p>
          )}
          {detail.data && <StockSection variants={detail.data.variants} onChanged={detail.reload} />}
          <ProductForm key={productId ?? 'new'} detail={detail.data} categories={categories.data} />
        </>
      )}
    </>
  )
}
