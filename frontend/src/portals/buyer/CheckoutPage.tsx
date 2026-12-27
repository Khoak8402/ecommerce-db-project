import { useState } from 'react'
import { Link, useNavigate } from 'react-router'
import type { Address, ClaimedVoucher, SavedPaymentMethod, ShippingMethod, VoucherList } from '../../api/types'
import { ProductArt } from '../../components/ProductArt'
import { Empty, ErrorPanel, InlineError, Loading, PageTitle, SchemaBadge } from '../../components/ui'
import { useRequest } from '../../context/PersonaContext'
import { groupByShop, sumLines } from '../../lib/cart'
import { addressLine, formatVnd } from '../../lib/format'
import { useAction, useApi } from '../../lib/hooks'
import { shippingFee, voucherDiscount } from '../../lib/pricing'
import { AddressForm } from './AddressForm'
import { useCart } from './CartContext'
import { describeVoucher } from '../../lib/vouchers'

interface PaymentOption {
  key: string
  type: 'COD' | 'BankTransferQR' | 'CreditCard' | 'DebitCard' | 'EWallet'
  savedId: number | null
  label: string
}

function paymentOptions(saved: SavedPaymentMethod[]): PaymentOption[] {
  const options: PaymentOption[] = saved.flatMap((m) =>
    // Bank accounts are kept for refunds only; checkout does not accept them.
    m.method_type === 'BankAccount'
      ? []
      : [
          {
            key: `saved-${m.user_payment_method_id}`,
            type: m.method_type,
            savedId: m.user_payment_method_id,
            label: `${m.provider_name} ${m.account_display}`,
          },
        ],
  )
  // Without an ID the API falls back to a saved method of the same type, so a one-time
  // payment can only be offered for types that have none saved.
  for (const type of ['EWallet', 'CreditCard'] as const) {
    if (!options.some((o) => o.type === type)) {
      options.push({ key: type, type, savedId: null, label: type === 'EWallet' ? 'E-wallet (one-time)' : 'Credit card (one-time)' })
    }
  }
  options.push({ key: 'BankTransferQR', type: 'BankTransferQR', savedId: null, label: 'Bank transfer by QR code' })
  options.push({ key: 'COD', type: 'COD', savedId: null, label: 'Cash on delivery' })
  return options
}

function VoucherSelect({
  label,
  vouchers,
  merchandise,
  value,
  onChange,
}: {
  label: string
  vouchers: ClaimedVoucher[]
  merchandise: number
  value: number | null
  onChange: (id: number | null) => void
}) {
  return (
    <label className="block">
      <span className="mb-1 block text-slate-600">{label}</span>
      <select className="input" value={value ?? ''} disabled={vouchers.length === 0} onChange={(e) => onChange(e.target.value ? Number(e.target.value) : null)}>
        <option value="">{vouchers.length === 0 ? 'No claimed voucher to use' : 'No voucher'}</option>
        {vouchers.map((v) => {
          const missing = v.min_spend - merchandise
          return (
            <option key={v.user_voucher_id} value={v.user_voucher_id} disabled={missing > 0}>
              {v.voucher_code}: {describeVoucher(v)}
              {missing > 0 ? ` (spend ${formatVnd(missing)} more)` : ''}
            </option>
          )
        })}
      </select>
    </label>
  )
}

function CheckoutForm({
  cart,
  addresses,
  methods,
  shipping,
  vouchers,
  onAddressAdded,
}: {
  cart: NonNullable<ReturnType<typeof useCart>['data']>
  addresses: Address[]
  methods: SavedPaymentMethod[]
  shipping: ShippingMethod[]
  vouchers: VoucherList
  onAddressAdded: () => void
}) {
  const send = useRequest()
  const navigate = useNavigate()
  const { reload: reloadCart } = useCart()
  const { run, busy, error } = useAction({ inline: true })

  const payments = paymentOptions(methods)
  const [addressId, setAddressId] = useState<number | null>(null)
  const [paymentKey, setPaymentKey] = useState(payments[0].key)
  const [shipChoice, setShipChoice] = useState<Record<number, number>>({})
  const [shopVoucher, setShopVoucher] = useState<Record<number, number | null>>({})
  const [platformVoucherId, setPlatformVoucherId] = useState<number | null>(null)
  const [addingAddress, setAddingAddress] = useState(false)

  const address = addresses.find((a) => a.address_id === addressId) ?? addresses[0]
  const payment = payments.find((p) => p.key === paymentKey) ?? payments[0]

  // The claimed list has no validity dates; a voucher is usable only while it is also in `available`.
  const activeIds = new Set(vouchers.available.map((v) => v.voucher_id))
  const usable = vouchers.claimed.filter((v) => v.usage_status === 'Available' && activeIds.has(v.voucher_id))

  const shops = groupByShop(cart).map((shop) => {
    const merchandise = sumLines(shop.items)
    const weight = shop.items.reduce((total, i) => total + i.weight_grams * i.quantity, 0)
    const allowed = shipping.filter((m) => weight <= m.max_weight_grams && (payment.type !== 'COD' || m.supports_cod))
    const method = allowed.find((m) => m.shipping_method_id === shipChoice[shop.shopId]) ?? allowed[0]
    const fee = method ? shippingFee(method, weight) : 0
    const claimed = usable.filter((v) => v.issue_shop_id === shop.shopId)
    const voucher = claimed.find((v) => v.user_voucher_id === shopVoucher[shop.shopId] && merchandise >= v.min_spend)
    const discount = voucher ? voucherDiscount(voucher, { merchandise, shipping: fee, fixedLimit: merchandise }) : 0
    return { ...shop, merchandise, weight, allowed, method, fee, claimed, voucher, discount }
  })

  const merchandise = shops.reduce((t, s) => t + s.merchandise, 0)
  const shippingTotal = shops.reduce((t, s) => t + s.fee, 0)
  const shopDiscount = shops.reduce((t, s) => t + s.discount, 0)
  const platformVouchers = usable.filter((v) => v.issue_shop_id === null)
  const platformVoucher = platformVouchers.find((v) => v.user_voucher_id === platformVoucherId && merchandise >= v.min_spend)
  const platformDiscount = platformVoucher
    ? voucherDiscount(platformVoucher, { merchandise, shipping: shippingTotal, fixedLimit: merchandise - shopDiscount })
    : 0
  const total = merchandise + shippingTotal - shopDiscount - platformDiscount
  const ready = address && shops.every((s) => s.method)

  const placeOrder = async () => {
    let orderId: number | null = null
    const ok = await run(async () => {
      const result = await send<{ fullOrderId: number }>('/api/buyer/checkout', {
        method: 'POST',
        body: {
          shipping_address_id: address.address_id,
          payment_method_type: payment.type,
          user_payment_method_id: payment.savedId,
          platform_user_voucher_id: platformVoucher?.user_voucher_id ?? null,
          shop_options: shops.map((s) => ({
            shop_id: s.shopId,
            shipping_method_id: s.method!.shipping_method_id,
            shop_user_voucher_id: s.voucher?.user_voucher_id ?? null,
          })),
        },
      })
      orderId = result.fullOrderId
    })
    // Navigate before refreshing: an emptied cart would replace this page first.
    if (ok) {
      navigate(`/orders?placed=${orderId}`, { replace: true })
      reloadCart()
    }
  }

  const row = (label: string, amount: number) => (
    <div className="flex justify-between">
      <dt className="text-slate-600">{label}</dt>
      <dd className="tabular-nums">{amount < 0 ? `− ${formatVnd(-amount)}` : formatVnd(amount)}</dd>
    </div>
  )

  return (
    <div className="grid items-start gap-6 lg:grid-cols-[1fr_20rem]">
      <div className="space-y-4">
        <section className="card p-5">
          <h2 className="mb-3 text-base font-semibold">
            Delivery address
            <SchemaBadge>Identity.UserAddress</SchemaBadge>
          </h2>
          {addresses.length === 0 && <p className="mb-3 text-slate-600">Add an address so shops know where to deliver.</p>}
          <div className="space-y-2">
            {addresses.map((a) => (
              <label key={a.address_id} className="flex gap-3">
                <input
                  type="radio"
                  name="address"
                  className="mt-1"
                  checked={a.address_id === address?.address_id}
                  onChange={() => setAddressId(a.address_id)}
                />
                <span>
                  <span className="font-medium">
                    {a.recipient_full_name}, {a.phone_number}
                  </span>
                  <br />
                  <span className="text-slate-600">{addressLine(a)}</span>
                </span>
              </label>
            ))}
          </div>
          <button type="button" className="link mt-3" onClick={() => setAddingAddress(true)}>
            Add an address
          </button>
          {addingAddress && <AddressForm onClose={() => setAddingAddress(false)} onSaved={onAddressAdded} />}
        </section>

        <section className="card p-5">
          <h2 className="mb-3 text-base font-semibold">
            Payment
            <SchemaBadge>Ordering.Payment</SchemaBadge>
          </h2>
          <div className="grid gap-2 sm:grid-cols-2">
            {payments.map((p) => (
              <label key={p.key} className={`flex items-center gap-3 rounded-md border px-3 py-2 ${p.key === payment.key ? 'border-accent bg-accent-soft' : 'border-slate-300'}`}>
                <input type="radio" name="payment" checked={p.key === payment.key} onChange={() => setPaymentKey(p.key)} />
                {p.label}
              </label>
            ))}
          </div>
        </section>

        {shops.map((shop) => (
          <section key={shop.shopId} className="card p-5">
            <h2 className="mb-3 text-base font-semibold">
              {shop.shopName}
              <SchemaBadge>Ordering.SubOrder</SchemaBadge>
            </h2>
            <ul className="mb-4 space-y-3">
              {shop.items.map((i) => (
                <li key={i.variant_id} className="flex items-center gap-3">
                  <ProductArt imgKey={i.thumbnail_img_key} title="" className="w-16 rounded" />
                  <div className="min-w-0 flex-1">
                    <p className="font-medium">{i.product_title}</p>
                    <p className="text-slate-500">
                      {i.option_summary ?? i.sku_code} × {i.quantity}
                    </p>
                  </div>
                  <span className="tabular-nums">{formatVnd(i.line_subtotal)}</span>
                </li>
              ))}
            </ul>
            <div className="grid gap-4 sm:grid-cols-2">
              <label className="block">
                <span className="mb-1 block text-slate-600">Shipping ({(shop.weight / 1000).toFixed(2)} kg)</span>
                <select
                  className="input"
                  value={shop.method?.shipping_method_id ?? ''}
                  onChange={(e) => setShipChoice((c) => ({ ...c, [shop.shopId]: Number(e.target.value) }))}
                >
                  {shop.allowed.length === 0 && <option value="">No carrier available</option>}
                  {shop.allowed.map((m) => (
                    <option key={m.shipping_method_id} value={m.shipping_method_id}>
                      {m.carrier_name} {m.service_tier}: {formatVnd(shippingFee(m, shop.weight))}
                    </option>
                  ))}
                </select>
                {shop.allowed.length === 0 && (
                  <span className="mt-1 block text-red-700">
                    No carrier takes this weight{payment.type === 'COD' ? ' with cash on delivery' : ''}.
                  </span>
                )}
              </label>
              <VoucherSelect
                label="Shop voucher"
                vouchers={shop.claimed}
                merchandise={shop.merchandise}
                value={shop.voucher?.user_voucher_id ?? null}
                onChange={(id) => setShopVoucher((c) => ({ ...c, [shop.shopId]: id }))}
              />
            </div>
          </section>
        ))}
      </div>

      <aside className="card space-y-4 p-5 lg:sticky lg:top-4">
        <VoucherSelect
          label="Platform voucher"
          vouchers={platformVouchers}
          merchandise={merchandise}
          value={platformVoucher?.user_voucher_id ?? null}
          onChange={setPlatformVoucherId}
        />
        <Link to="/vouchers" className="link block">
          Find more vouchers
        </Link>
        <dl className="space-y-1.5 border-t border-slate-200 pt-4">
          {row('Merchandise', merchandise)}
          {row('Shipping', shippingTotal)}
          {shopDiscount > 0 && row('Shop vouchers', -shopDiscount)}
          {platformDiscount > 0 && row('Platform voucher', -platformDiscount)}
          <div className="flex items-baseline justify-between border-t border-slate-200 pt-3">
            <dt className="font-semibold">Total</dt>
            <dd className="text-xl font-bold text-accent tabular-nums">{formatVnd(total)}</dd>
          </div>
        </dl>
        <InlineError message={error} />
        <button type="button" className="btn btn-primary w-full" disabled={!ready || busy} onClick={placeOrder}>
          {busy ? 'Placing order…' : 'Place order'}
        </button>
        <p className="text-xs text-slate-500">
          {payment.type === 'COD' ? 'You pay each courier in cash on delivery.' : 'You pay on the next screen.'}
          <SchemaBadge>Ordering.usp_Checkout</SchemaBadge>
        </p>
      </aside>
    </div>
  )
}

export function CheckoutPage() {
  const cart = useCart()
  const addresses = useApi<Address[]>('/api/buyer/addresses')
  const methods = useApi<SavedPaymentMethod[]>('/api/buyer/payment-methods')
  const shipping = useApi<ShippingMethod[]>('/api/catalog/shipping-methods')
  const vouchers = useApi<VoucherList>('/api/buyer/vouchers')

  const failed = [cart, addresses, methods, shipping, vouchers].find((q) => q.error && !q.data)
  if (failed?.error) return <ErrorPanel error={failed.error} onRetry={failed.reload} />
  if (!cart.data || !addresses.data || !methods.data || !shipping.data || !vouchers.data) {
    return <Loading label="Preparing checkout…" />
  }

  const selected = cart.data.filter((i) => i.is_selected)
  if (selected.length === 0) {
    return (
      <Empty title="Nothing to check out">
        <Link to="/cart" className="btn btn-primary mt-2">
          Select items in your cart
        </Link>
      </Empty>
    )
  }

  return (
    <>
      <PageTitle>Checkout</PageTitle>
      <CheckoutForm
        cart={selected}
        addresses={addresses.data}
        methods={methods.data}
        shipping={shipping.data}
        vouchers={vouchers.data}
        onAddressAdded={addresses.reload}
      />
    </>
  )
}
