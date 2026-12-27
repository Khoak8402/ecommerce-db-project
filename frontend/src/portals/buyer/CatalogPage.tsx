import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import type { ApiError } from '../../api/client'
import type { Category, ProductSummary } from '../../api/types'
import { ProductArt } from '../../components/ProductArt'
import { Empty, ErrorPanel, Loading, SchemaBadge } from '../../components/ui'
import { useRequest } from '../../context/PersonaContext'
import { formatNumber, formatVnd } from '../../lib/format'
import { useApi } from '../../lib/hooks'
import { FlashSaleStrip } from './FlashSaleStrip'

const PAGE_SIZE = 20
const SORTS = [
  { value: 'Rating', label: 'Top rated' },
  { value: 'TopSales', label: 'Best selling' },
  { value: 'PriceAsc', label: 'Price: low to high' },
  { value: 'PriceDesc', label: 'Price: high to low' },
]
const FILTER_KEYS = ['category', 'q', 'min', 'max', 'province']

interface Results {
  query: string
  items: ProductSummary[]
  page: number
  /** The search API returns no total, so a full page is the only sign that more may follow. */
  hasMore: boolean
}

function useProductSearch(query: string) {
  const send = useRequest()
  const [results, setResults] = useState<Results | null>(null)
  const [failure, setFailure] = useState<{ query: string; error: ApiError } | null>(null)
  const [loadingMore, setLoadingMore] = useState(false)
  const active = useRef<AbortController | null>(null)

  const load = useCallback(
    async (page: number) => {
      active.current?.abort()
      const controller = new AbortController()
      active.current = controller
      try {
        const rows = await send<ProductSummary[]>(
          `/api/catalog/products?${query}&pageNumber=${page}&pageSize=${PAGE_SIZE}`,
          { signal: controller.signal },
        )
        if (controller.signal.aborted) return
        setFailure(null)
        setResults((prev) => ({
          query,
          page,
          items: page > 1 && prev?.query === query ? [...prev.items, ...rows] : rows,
          hasMore: rows.length === PAGE_SIZE,
        }))
      } catch (error) {
        if (!controller.signal.aborted) setFailure({ query, error: error as ApiError })
      } finally {
        if (!controller.signal.aborted) setLoadingMore(false)
      }
    },
    [query, send],
  )

  useEffect(() => {
    void load(1)
    return () => active.current?.abort()
  }, [load])

  const current = results?.query === query ? results : null
  return {
    results: current,
    error: failure?.query === query ? failure.error : null,
    loadingMore,
    loadNext: () => {
      setLoadingMore(true)
      void load((current?.page ?? 0) + 1)
    },
  }
}

function ProductCard({ product }: { product: ProductSummary }) {
  return (
    <Link
      to={`/products/${product.product_id}`}
      className="card group flex flex-col overflow-hidden transition-shadow hover:shadow-md"
    >
      <ProductArt imgKey={product.thumbnail_img_key} title={product.product_title} className="w-full" />
      <div className="flex flex-1 flex-col p-3">
        <p className="line-clamp-2 min-h-10 group-hover:text-accent">{product.product_title}</p>
        <p className="mt-1 text-base font-bold text-accent">{formatVnd(product.min_display_price)}</p>
        <p className="mt-1 text-xs text-slate-600">
          {product.avg_rating !== null && (
            <>
              <span className="text-amber-600">★</span> {product.avg_rating.toFixed(1)} ({product.review_count}) ·{' '}
            </>
          )}
          {formatNumber(product.total_sold_count)} sold
        </p>
        <p className="mt-auto pt-2 text-xs text-slate-500">
          {product.shop_name}
          {product.ship_from_province && `, ${product.ship_from_province}`}
        </p>
      </div>
    </Link>
  )
}

function CategoryTree({ selected, onSelect }: { selected: string | null; onSelect: (id: string | null) => void }) {
  const { data } = useApi<Category[]>('/api/catalog/categories')
  const item = (id: string | null, label: string, nested = false) => (
    <button
      type="button"
      aria-pressed={selected === id}
      onClick={() => onSelect(id)}
      className={`block w-full rounded px-2 py-1 text-left hover:bg-slate-100 ${nested ? 'pl-5' : 'font-medium'} ${
        selected === id ? 'bg-accent-soft font-semibold text-accent' : ''
      }`}
    >
      {label}
    </button>
  )
  const renderLevel = (parent: number | null) => (
    <ul>
      {data
        ?.filter((c) => c.parent_category_id === parent)
        .map((c) => (
          <li key={c.category_id} className={parent === null ? '' : 'ml-1'}>
            {item(String(c.category_id), c.category_name, parent !== null)}
            {data.some((child) => child.parent_category_id === c.category_id) && renderLevel(c.category_id)}
          </li>
        ))}
    </ul>
  )
  return (
    <div>
      {item(null, 'All categories')}
      {renderLevel(null)}
    </div>
  )
}

function PriceFilter({ min, max, onApply }: { min: string; max: string; onApply: (min: string, max: string) => void }) {
  const [low, setLow] = useState(min)
  const [high, setHigh] = useState(max)
  const invalid = low !== '' && high !== '' && Number(low) > Number(high)

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        if (!invalid) onApply(low, high)
      }}
    >
      <div className="flex gap-2">
        <input type="number" min="0" aria-label="Minimum price" placeholder="Min" className="input" value={low} onChange={(e) => setLow(e.target.value)} />
        <input type="number" min="0" aria-label="Maximum price" placeholder="Max" className="input" value={high} onChange={(e) => setHigh(e.target.value)} />
      </div>
      {invalid && <p className="mt-1 text-xs text-red-700">Minimum must be below maximum.</p>}
      <button type="submit" className="btn btn-secondary mt-2 w-full" disabled={invalid}>
        Apply price
      </button>
    </form>
  )
}

export function CatalogPage() {
  const [params, setParams] = useSearchParams()
  const [showFilters, setShowFilters] = useState(false)
  const provinces = useApi<string[]>('/api/catalog/provinces')
  const value = (key: string) => params.get(key) ?? ''
  const sort = SORTS.some((s) => s.value === params.get('sort')) ? value('sort') : 'Rating'
  const filtered = FILTER_KEYS.some((key) => params.has(key))

  const update = (changes: Record<string, string | null>) => {
    const next = new URLSearchParams(params)
    for (const [key, v] of Object.entries(changes)) {
      if (v) next.set(key, v)
      else next.delete(key)
    }
    setParams(next)
  }

  const query = new URLSearchParams({ sortBy: sort })
  const mapping = { category: 'categoryId', q: 'keyword', min: 'minPrice', max: 'maxPrice', province: 'shipFromProvince' }
  for (const [key, apiName] of Object.entries(mapping)) {
    if (value(key)) query.set(apiName, value(key))
  }
  const { results, error, loadingMore, loadNext } = useProductSearch(query.toString())

  return (
    <>
      {!filtered && <FlashSaleStrip />}
      <div className="grid gap-6 lg:grid-cols-[14rem_1fr]">
        <button
          type="button"
          aria-expanded={showFilters}
          className="btn btn-secondary lg:hidden"
          onClick={() => setShowFilters((shown) => !shown)}
        >
          {showFilters ? 'Hide filters' : 'Show filters'}
        </button>
        <aside aria-label="Filters" className={`card h-fit space-y-5 p-4 lg:block ${showFilters ? '' : 'hidden'}`}>
          <section>
            <h2 className="mb-2 font-semibold">
              Categories
              <SchemaBadge>Catalog.Category</SchemaBadge>
            </h2>
            <CategoryTree selected={params.get('category')} onSelect={(id) => update({ category: id })} />
          </section>
          <section>
            <h2 className="mb-2 font-semibold">
              Ships from
              <SchemaBadge>Seller.ShopAddress</SchemaBadge>
            </h2>
            <select aria-label="Ships from" className="input" value={value('province')} onChange={(e) => update({ province: e.target.value })}>
              <option value="">All provinces</option>
              {provinces.data?.map((p) => <option key={p}>{p}</option>)}
            </select>
          </section>
          <section>
            <h2 className="mb-2 font-semibold">Price (₫)</h2>
            <PriceFilter
              key={`${value('min')}-${value('max')}`}
              min={value('min')}
              max={value('max')}
              onApply={(min, max) => update({ min, max })}
            />
          </section>
          {filtered && (
            <button type="button" className="link" onClick={() => setParams(params.has('sort') ? { sort } : {})}>
              Clear all filters
            </button>
          )}
        </aside>

        <section aria-label="Products" className="min-w-0">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <h1 className="text-lg font-semibold">
              {value('q') ? `Results for “${value('q')}”` : 'Products'}
              <SchemaBadge>Catalog.usp_SearchProducts</SchemaBadge>
            </h1>
            <label className="flex items-center gap-2">
              <span className="text-slate-600">Sort by</span>
              <select className="input w-auto" value={sort} onChange={(e) => update({ sort: e.target.value })}>
                {SORTS.map((s) => (
                  <option key={s.value} value={s.value}>
                    {s.label}
                  </option>
                ))}
              </select>
            </label>
          </div>

          {error && <ErrorPanel error={error} onRetry={loadNext} />}
          {!results && !error && <Loading label="Loading products…" />}
          {results?.items.length === 0 && (
            <Empty title="No products match these filters">Try a wider price range or another category.</Empty>
          )}
          {results && results.items.length > 0 && (
            <>
              <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 xl:grid-cols-4">
                {results.items.map((p) => (
                  <ProductCard key={p.product_id} product={p} />
                ))}
              </div>
              {results.hasMore && (
                <div className="mt-6 text-center">
                  <button type="button" className="btn btn-secondary" disabled={loadingMore} onClick={loadNext}>
                    {loadingMore ? 'Loading…' : 'Show more products'}
                  </button>
                </div>
              )}
            </>
          )}
        </section>
      </div>
    </>
  )
}
