/* ============================================================================
 * ShopHub Marketplace — Frontend-Only Interactive Mock Application
 * Demonstrates Buyer, Seller, and Admin workflows aligned with the 36-table
 * MS SQL Server schema (zero backend or database required; persists in localStorage).
 * ============================================================================ */

const STORAGE_KEY = 'shophub_mock_ui_v1';
const COMMISSION_RATE = 0.05;

// ----------------------------------------------------------------------------
// Inline SVG Product Artwork (100% offline, crisp on projectors)
// ----------------------------------------------------------------------------
function productSvg(kind, bg1, bg2, accent = '#ffffff') {
  const icons = {
    phone: `
      <rect x="112" y="28" width="76" height="144" rx="14" fill="#0f172a" stroke="${accent}" stroke-width="3"/>
      <rect x="119" y="42" width="62" height="114" rx="7" fill="${bg2}" opacity="0.9"/>
      <rect x="137" y="33" width="26" height="5" rx="2.5" fill="#334155"/>
      <circle cx="132" cy="56" r="5" fill="#0f172a"/><circle cx="132" cy="70" r="5" fill="#0f172a"/>
      <rect x="128" y="96" width="44" height="8" rx="4" fill="#fff" opacity="0.8"/>
      <rect x="128" y="110" width="30" height="6" rx="3" fill="#fff" opacity="0.5"/>`,
    laptop: `
      <rect x="64" y="40" width="172" height="106" rx="8" fill="#0f172a" stroke="${accent}" stroke-width="3"/>
      <rect x="74" y="50" width="152" height="86" rx="3" fill="${bg2}" opacity="0.92"/>
      <path d="M44 150h212l-14 14H58l-14-14z" fill="#334155"/>
      <rect x="126" y="150" width="48" height="4" rx="2" fill="#94a3b8"/>
      <circle cx="150" cy="92" r="20" fill="#fff" opacity="0.25"/>`,
    earbuds: `
      <rect x="92" y="64" width="116" height="90" rx="36" fill="#f8fafc" stroke="#cbd5e1" stroke-width="3"/>
      <line x1="94" y1="100" x2="206" y2="100" stroke="#cbd5e1" stroke-width="3"/>
      <circle cx="150" cy="118" r="4" fill="#22c55e"/>
      <rect x="115" y="46" width="18" height="32" rx="9" fill="#fff" stroke="#94a3b8" stroke-width="2"/>
      <rect x="167" y="46" width="18" height="32" rx="9" fill="#fff" stroke="#94a3b8" stroke-width="2"/>`,
    hoodie: `
      <path d="M108 52c8-18 76-18 84 0l36 28-20 34-16-10v68H108v-68l-16 10-20-34 36-28z" fill="#1e293b" stroke="${accent}" stroke-width="2.5"/>
      <path d="M126 50c12 18 36 18 48 0" fill="none" stroke="${accent}" stroke-width="3" stroke-linecap="round"/>
      <rect x="128" y="114" width="44" height="24" rx="5" fill="#0f172a" opacity="0.5"/>`,
    tee: `
      <path d="M110 46l20 12h40l20-12 36 26-18 32-18-10v72H110V94L92 104 74 72l36-26z" fill="#f8fafc" stroke="#94a3b8" stroke-width="2.5"/>
      <path d="M130 58c6 12 34 12 40 0" fill="none" stroke="#94a3b8" stroke-width="2.5"/>`,
    sneaker: `
      <path d="M56 124c18-4 42-22 60-44l24 18c18 10 44 10 68 8 24 0 38 12 38 28H56v-10z" fill="#fff" stroke="#334155" stroke-width="3"/>
      <rect x="54" y="134" width="194" height="16" rx="7" fill="#0f172a"/>
      <path d="M112 106l42 18" stroke="${accent}" stroke-width="6" stroke-linecap="round"/>`,
    kettle: `
      <path d="M104 72h84l10 86H94l10-86z" fill="#1e293b" stroke="${accent}" stroke-width="2.5"/>
      <path d="M102 106c-28 0-36-28-46-32" fill="none" stroke="#1e293b" stroke-width="9" stroke-linecap="round"/>
      <path d="M188 86c22 0 26 42 4 46" fill="none" stroke="#1e293b" stroke-width="9" stroke-linecap="round"/>
      <ellipse cx="146" cy="70" rx="40" ry="8" fill="#334155"/>
      <circle cx="146" cy="58" r="6" fill="#0f172a"/>`,
    cups: `
      <rect x="78" y="88" width="56" height="58" rx="10" fill="#fef3c7" stroke="#b45309" stroke-width="2.5"/>
      <path d="M134 102c18 0 18 28 0 28" fill="none" stroke="#b45309" stroke-width="5"/>
      <rect x="160" y="76" width="56" height="70" rx="10" fill="#ffedd5" stroke="#c2410c" stroke-width="2.5"/>
      <path d="M216 94c18 0 18 28 0 28" fill="none" stroke="#c2410c" stroke-width="5"/>
      <rect x="64" y="148" width="172" height="10" rx="5" fill="#78350f" opacity="0.25"/>`
  };
  return `<svg viewBox="0 0 300 200" xmlns="http://www.w3.org/2000/svg">
    <defs>
      <linearGradient id="g_${kind}" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="${bg1}"/>
        <stop offset="100%" stop-color="${bg2}"/>
      </linearGradient>
    </defs>
    <rect width="300" height="200" fill="url(#g_${kind})"/>
    <circle cx="255" cy="30" r="60" fill="#fff" opacity="0.1"/>
    <circle cx="35" cy="175" r="50" fill="#000" opacity="0.06"/>
    ${icons[kind] || icons.phone}
  </svg>`;
}

// ----------------------------------------------------------------------------
// Seed State (mirrors sql/04_seed_and_benchmark.sql + pending Admin queues)
// ----------------------------------------------------------------------------
function buildSeedState() {
  return {
    ui: { portal: 'buyer', sellerPersona: 'tech_owner', sellerTab: 'orders', adminRole: 'SuperAdmin', adminTab: 'kyc' },
    buyer: {
      user_id: 1, name: 'Nguyen Minh', email: 'minh.buyer@example.com', phone: '0901000001',
      addresses: [
        { id: 1, label: 'Home', recipient: 'Nguyen Minh', phone: '0901000001', province: 'Ho Chi Minh', district: 'District 1', detail: '101 Le Loi Street', isDefault: true },
        { id: 2, label: 'Office', recipient: 'Nguyen Minh', phone: '0901000001', province: 'Ho Chi Minh', district: 'District 3', detail: '250 Nguyen Thi Minh Khai', isDefault: false }
      ],
      paymentMethods: [
        { id: 1, type: 'EWallet', provider: 'MoMo', display: '090***01', holder: 'NGUYEN MINH', isDefault: true, isDeleted: false },
        { id: 2, type: 'CreditCard', provider: 'Visa', display: '**** **** 4242', holder: 'NGUYEN MINH', expiry: '12/2029', isDefault: false, isDeleted: false },
        { id: 3, type: 'BankAccount', provider: 'Vietcombank', display: '**** 8899', holder: 'NGUYEN MINH', isDefault: false, isDeleted: false }
      ]
    },
    categories: [
      { id: 1, parentId: null, name: 'Electronics', path: '/1/' },
      { id: 2, parentId: 1, name: 'Smartphones', path: '/1/1/' },
      { id: 3, parentId: 1, name: 'Laptops', path: '/1/2/' },
      { id: 4, parentId: 1, name: 'Audio & Accessories', path: '/1/3/' },
      { id: 5, parentId: null, name: 'Fashion', path: '/2/' },
      { id: 6, parentId: 5, name: 'Mens Apparel', path: '/2/1/' },
      { id: 7, parentId: 5, name: 'Sneakers', path: '/2/2/' },
      { id: 8, parentId: null, name: 'Home & Living', path: '/3/' },
      { id: 9, parentId: 8, name: 'Kitchen & Coffee', path: '/3/1/' }
    ],
    shippingMethods: [
      { id: 1, carrier: 'SPX', tier: 'Standard', baseFee: 15000, feePerKg: 5000, maxWeight: 15000, supportsCod: true },
      { id: 2, carrier: 'GHN', tier: 'Express', baseFee: 25000, feePerKg: 8000, maxWeight: 15000, supportsCod: true },
      { id: 3, carrier: 'GHTK', tier: 'Bulky', baseFee: 35000, feePerKg: 6000, maxWeight: 50000, supportsCod: true },
      { id: 4, carrier: 'SPX', tier: 'Instant', baseFee: 40000, feePerKg: 12000, maxWeight: 8000, supportsCod: false }
    ],
    shops: [
      { id: 1, name: 'TechZone Official', slug: 'techzone-official', province: 'Ho Chi Minh', status: 'Active', walletBalance: 21875000, bank: 'Vietcombank ****1024', holder: 'CONG TY TECHZONE' },
      { id: 2, name: 'UrbanWear Studio', slug: 'urbanwear-studio', province: 'Ha Noi', status: 'Active', walletBalance: 1760500, bank: 'Techcombank ****2048', holder: 'URBANWEAR STUDIO' },
      { id: 3, name: 'HomeCraft Living', slug: 'homecraft-living', province: 'Da Nang', status: 'Active', walletBalance: 995500, bank: 'ACB ****3072', holder: 'HOMECRAFT LIVING' },
      { id: 4, name: 'GlowBeauty Mart', slug: 'glowbeauty-mart', province: 'Ho Chi Minh', status: 'Pending', walletBalance: 0, bank: 'BIDV ****7711', holder: 'GLOWBEAUTY CO.' }
    ],
    products: [
      {
        id: 1, shopId: 1, categoryId: 2, title: 'NovaPhone X15 Pro 5G Smartphone', brand: 'Nova',
        art: ['phone', '#dbeafe', '#60a5fa', '#38bdf8'], sold: 428, status: 'Active',
        desc: 'Flagship 5G OLED 120Hz smartphone with titanium frame and triple pro camera system.',
        specs: { Storage: '256GB / 512GB', Display: '6.3" OLED 120Hz', Chip: 'Nova A18 Pro', Warranty: '12 months' },
        axes: [{ name: 'Color', values: ['Titanium Black', 'Natural Silver'] }, { name: 'Storage', values: ['256GB', '512GB'] }],
        variants: [
          { id: 101, sku: 'NOVA-BLK-256', combo: 'Titanium Black / 256GB', basePrice: 20990000, salePrice: 18990000, stock: 40, weight: 450 },
          { id: 102, sku: 'NOVA-BLK-512', combo: 'Titanium Black / 512GB', basePrice: 23990000, salePrice: 21990000, stock: 18, weight: 450 },
          { id: 103, sku: 'NOVA-SIL-256', combo: 'Natural Silver / 256GB', basePrice: 20990000, salePrice: 18990000, stock: 22, weight: 450 },
          { id: 104, sku: 'NOVA-SIL-512', combo: 'Natural Silver / 512GB', basePrice: 23990000, salePrice: 21990000, stock: 15, weight: 450 }
        ]
      },
      {
        id: 2, shopId: 1, categoryId: 3, title: 'AeroBook 14 Ultralight Laptop', brand: 'AeroTech',
        art: ['laptop', '#e0e7ff', '#818cf8', '#a5b4fc'], sold: 194, status: 'Active',
        desc: 'Ultra-thin 1.2kg aluminum ultrabook tailored for developers and creators with 14-hour battery life.',
        specs: { RAM: '16GB LPDDR5X', SSD: '512GB NVMe', Weight: '1.2 kg', OS: 'Windows 11 Pro' },
        axes: [{ name: 'Memory', values: ['16GB / 512GB', '32GB / 1TB'] }],
        variants: [
          { id: 201, sku: 'AERO14-16-512', combo: '16GB / 512GB', basePrice: 24900000, salePrice: 22500000, stock: 20, weight: 1800 },
          { id: 202, sku: 'AERO14-32-1T', combo: '32GB / 1TB', basePrice: 29900000, salePrice: 27490000, stock: 11, weight: 1800 }
        ]
      },
      {
        id: 3, shopId: 1, categoryId: 4, title: 'SoundPulse ANC Wireless Earbuds', brand: 'SoundPulse',
        art: ['earbuds', '#f1f5f9', '#cbd5e1', '#0ea5e9'], sold: 862, status: 'Active',
        desc: 'Active noise cancellation wireless earbuds with Bluetooth 5.4 and 30-hour charging case.',
        specs: { Wireless: 'Bluetooth 5.4', ANC: 'Up to 45dB', Battery: '30 hrs total', WaterResist: 'IPX5' },
        axes: [{ name: 'Color', values: ['Pearl White'] }],
        variants: [
          { id: 301, sku: 'PULSE-ANC-WHT', combo: 'Pearl White', basePrice: 1690000, salePrice: 1190000, stock: 50, weight: 220 }
        ]
      },
      {
        id: 4, shopId: 2, categoryId: 6, title: 'Urban Essential Heavyweight Hoodie', brand: 'UrbanWear',
        art: ['hoodie', '#ccfbf1', '#5eead4', '#2dd4bf'], sold: 615, status: 'Active',
        desc: '420gsm brushed cotton fleece hoodie with relaxed drop-shoulder silhouette.',
        specs: { Fabric: '100% Cotton Fleece', GSM: '420 gsm', Fit: 'Relaxed' },
        axes: [{ name: 'Color', values: ['Charcoal', 'Slate'] }, { name: 'Size', values: ['M', 'L', 'XL'] }],
        variants: [
          { id: 401, sku: 'HOOD-CHR-M', combo: 'Charcoal / M', basePrice: 590000, salePrice: 490000, stock: 30, weight: 650 },
          { id: 402, sku: 'HOOD-CHR-L', combo: 'Charcoal / L', basePrice: 590000, salePrice: 490000, stock: 35, weight: 680 },
          { id: 403, sku: 'HOOD-CHR-XL', combo: 'Charcoal / XL', basePrice: 590000, salePrice: 490000, stock: 20, weight: 710 },
          { id: 404, sku: 'HOOD-SLT-M', combo: 'Slate / M', basePrice: 590000, salePrice: 490000, stock: 24, weight: 650 },
          { id: 405, sku: 'HOOD-SLT-L', combo: 'Slate / L', basePrice: 590000, salePrice: 490000, stock: 18, weight: 680 },
          { id: 406, sku: 'HOOD-SLT-XL', combo: 'Slate / XL', basePrice: 590000, salePrice: 490000, stock: 12, weight: 710 }
        ]
      },
      {
        id: 5, shopId: 2, categoryId: 6, title: 'Classic Cotton Crewneck Tee', brand: 'UrbanWear',
        art: ['tee', '#f8fafc', '#e2e8f0', '#64748b'], sold: 1240, status: 'Active',
        desc: 'Soft combed cotton everyday crewneck t-shirt designed for breathable comfort.',
        specs: { Fabric: 'Combed Cotton', Weight: '230 gsm', Care: 'Machine Wash' },
        axes: [{ name: 'Size', values: ['M', 'L'] }],
        variants: [
          { id: 501, sku: 'TEE-WHT-M', combo: 'M', basePrice: 260000, salePrice: 220000, stock: 80, weight: 250 },
          { id: 502, sku: 'TEE-WHT-L', combo: 'L', basePrice: 260000, salePrice: 220000, stock: 65, weight: 260 }
        ]
      },
      {
        id: 6, shopId: 2, categoryId: 7, title: 'MetroRunner Low-Top Sneakers', brand: 'UrbanWear',
        art: ['sneaker', '#fee2e2', '#fca5a5', '#ee4d2d'], sold: 338, status: 'Active',
        desc: 'Lightweight cushioned everyday city runner sneakers with breathable knit upper.',
        specs: { Upper: 'Breathable Mesh', Sole: 'EVA Foam', Origin: 'Vietnam' },
        axes: [{ name: 'EU Size', values: ['41', '42', '43'] }],
        variants: [
          { id: 601, sku: 'SNK-GRY-41', combo: '41', basePrice: 1350000, salePrice: 1150000, stock: 18, weight: 880 },
          { id: 602, sku: 'SNK-GRY-42', combo: '42', basePrice: 1350000, salePrice: 1150000, stock: 35, weight: 900 },
          { id: 603, sku: 'SNK-GRY-43', combo: '43', basePrice: 1350000, salePrice: 1150000, stock: 14, weight: 930 }
        ]
      },
      {
        id: 7, shopId: 3, categoryId: 9, title: 'Artisan Gooseneck Pour-Over Kettle', brand: 'HomeCraft',
        art: ['kettle', '#fef3c7', '#fcd34d', '#f59e0b'], sold: 279, status: 'Active',
        desc: 'Precision temperature-control stainless steel gooseneck kettle crafted for specialty pour-over coffee.',
        specs: { Capacity: '900 ml', Material: '304 Stainless Steel', Power: '1200W' },
        axes: [{ name: 'Finish', values: ['Matte Black'] }],
        variants: [
          { id: 701, sku: 'KTL-BLK-900', combo: 'Matte Black', basePrice: 1050000, salePrice: 890000, stock: 40, weight: 850 }
        ]
      },
      {
        id: 8, shopId: 3, categoryId: 9, title: 'Ceramic Espresso Cup Set (4 pcs)', brand: 'HomeCraft',
        art: ['cups', '#ffedd5', '#fdba74', '#ea580c'], sold: 412, status: 'Active',
        desc: 'Hand-glazed stoneware espresso cup set (90ml each) retaining aroma and heat.',
        specs: { Capacity: '90 ml x 4', Material: 'Stoneware', Dishwasher: 'Yes' },
        axes: [{ name: 'Glaze', values: ['Cream Glaze'] }],
        variants: [
          { id: 801, sku: 'CUP-SET-4', combo: 'Cream Glaze', basePrice: 420000, salePrice: 350000, stock: 50, weight: 700 }
        ]
      }
    ],
    flashItems: [
      { id: 1, variantId: 301, productId: 3, shopId: 1, flashPrice: 790000, allocated: 5, sold: 3, limitPerUser: 1, status: 'Approved' },
      { id: 2, variantId: 402, productId: 4, shopId: 2, flashPrice: 349000, allocated: 20, sold: 11, limitPerUser: 2, status: 'Approved' },
      { id: 3, variantId: 701, productId: 7, shopId: 3, flashPrice: 699000, allocated: 15, sold: 0, limitPerUser: 1, status: 'Pending' }
    ],
    vouchers: [
      { id: 1, code: 'SAVE50K', shopId: null, mode: 'FixedAmount', value: 50000, maxCap: null, minSpend: 200000, quota: 500, used: 18, limitPerUser: 2 },
      { id: 2, code: 'FREESHIP30K', shopId: null, mode: 'FreeShipping', value: 30000, maxCap: 30000, minSpend: 150000, quota: 500, used: 42, limitPerUser: 2 },
      { id: 3, code: 'TECH10PCT', shopId: 1, mode: 'Percentage', value: 10, maxCap: 150000, minSpend: 500000, quota: 200, used: 11, limitPerUser: 2 }
    ],
    claimedVouchers: [
      { userVoucherId: 1, voucherId: 1, status: 'Available' }
    ],
    cart: [
      { variantId: 101, qty: 1 },
      { variantId: 801, qty: 2 }
    ],
    fullOrders: [
      {
        id: 1001, buyer: 'Nguyen Minh', paymentMethod: 'EWallet', paymentStatus: 'Paid', createdAt: '2026-12-19 14:22',
        platformVoucherCode: 'SAVE50K', totalMerch: 22500000, totalShipping: 25000, totalShopDisc: 0, totalPlatformDisc: 50000, finalPayable: 22475000
      },
      {
        id: 1002, buyer: 'Nguyen Minh', paymentMethod: 'COD', paymentStatus: 'CODPending', createdAt: '2026-12-20 09:45',
        platformVoucherCode: null, totalMerch: 1150000, totalShipping: 20000, totalShopDisc: 0, totalPlatformDisc: 0, finalPayable: 1170000
      }
    ],
    subOrders: [
      {
        id: 2001, fullOrderId: 1001, shopId: 1, shippingLabel: 'SPX Standard', status: 'Completed', settlement: 'SettledToShopBalance',
        tracking: 'SPX-VN-8801', merchSubtotal: 22500000, shippingFee: 25000, shopDisc: 0, allocPlatDisc: 50000, buyerPaid: 22475000, netPayout: 21375000,
        items: [{ variantId: 201, productId: 2, title: 'AeroBook 14 Ultralight Laptop', combo: '16GB / 512GB', qty: 1, unitPrice: 22500000, reviewed: true }],
        paymentStatus: 'Succeeded'
      },
      {
        id: 2002, fullOrderId: 1002, shopId: 2, shippingLabel: 'SPX Standard', status: 'Delivered', settlement: 'Pending',
        tracking: 'SPX-VN-8802', merchSubtotal: 1150000, shippingFee: 20000, shopDisc: 0, allocPlatDisc: 0, buyerPaid: 1170000, netPayout: 1092500,
        items: [{ variantId: 602, productId: 6, title: 'MetroRunner Low-Top Sneakers', combo: '42', qty: 1, unitPrice: 1150000, reviewed: false }],
        paymentStatus: 'Pending'
      }
    ],
    reviews: [
      { id: 1, productId: 2, buyer: 'Nguyen Minh', rating: 5, comment: 'Blazing fast compile times and featherlight chassis!', sellerReply: 'Thank you for supporting TechZone Official!', hidden: false, date: '2026-12-20' },
      { id: 2, productId: 7, buyer: 'Pham Linh', rating: 5, comment: 'Pour-over spout flow is super steady.', sellerReply: '', hidden: false, date: '2026-12-18' },
      { id: 3, productId: 5, buyer: 'Le Hoa', rating: 4, comment: 'Soft fabric, true to size.', sellerReply: '', hidden: false, date: '2026-12-17' },
      { id: 4, productId: 3, buyer: 'Tran Duc', rating: 1, comment: 'spam promo link buy cheap elsewhere!!!', sellerReply: '', hidden: false, date: '2026-12-21' }
    ],
    kycQueue: [
      { id: 1, shopId: 4, shopName: 'GlowBeauty Mart', legalName: 'Vo Thi Mai', idType: 'CCCD', idNumber: '079194009988', status: 'Pending', verifiedBy: null, submittedAt: '2026-12-20' },
      { id: 2, shopId: 1, shopName: 'TechZone Official', legalName: 'Doan Quoc Bao', idType: 'CCCD', idNumber: '079091001122', status: 'Verified', verifiedBy: 'OperationsAdmin', submittedAt: '2026-11-21' }
    ],
    payouts: [
      { id: 1, shopId: 2, requestedBy: 'urban_owner', amount: 500000, bank: 'Techcombank ****2048', status: 'Requested', ref: null, reviewedBy: null, requestedAt: '2026-12-21 08:30' }
    ],
    returns: [
      { id: 1, subOrderId: 2001, productId: 2, shopId: 1, buyer: 'Pham Linh', qty: 1, type: 'ReturnAndRefund', reason: 'Screen flicker on arrival', amount: 1190000, status: 'EscalatedToAdmin', resolvedBy: null }
    ],
    nextIds: { fo: 1003, so: 2003, uv: 2, voucher: 4, product: 9, variant: 901, flash: 4, payout: 2, review: 5, ret: 2, addr: 3, pm: 4 },
    filters: { categoryId: null, keyword: '', province: '', minPrice: '', maxPrice: '', sortBy: 'TopSales' }
  };
}

let state = loadState();
let pdpCtx = { productId: null, selectedAxes: {} };

function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) return JSON.parse(raw);
  } catch (e) {}
  return buildSeedState();
}

function saveState() {
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(state)); } catch (e) {}
}

function resetDemoState() {
  localStorage.removeItem(STORAGE_KEY);
  state = buildSeedState();
  saveState();
  renderAll();
  toast('Demo data reset to initial baseline.', 'ok');
}

// ----------------------------------------------------------------------------
// Helpers
// ----------------------------------------------------------------------------
const fmt = (n) => Number(n || 0).toLocaleString('en-US');
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;' }[c]));

function findShop(id) { return state.shops.find(s => s.id === id); }
function findProduct(id) { return state.products.find(p => p.id === id); }
function findVariant(vid) {
  for (const p of state.products) {
    const v = p.variants.find(x => x.id === vid);
    if (v) return { product: p, variant: v };
  }
  return null;
}
function activeFlashForVariant(vid) {
  return state.flashItems.find(f => f.variantId === vid && f.status === 'Approved' && f.sold < f.allocated);
}
function productRating(productId) {
  const rs = state.reviews.filter(r => r.productId === productId && !r.hidden);
  if (!rs.length) return { count: 0, avg: null };
  return { count: rs.length, avg: (rs.reduce((a, b) => a + b.rating, 0) / rs.length).toFixed(1) };
}
function categoryDescendants(catId) {
  const root = state.categories.find(c => c.id === catId);
  if (!root) return [];
  return state.categories.filter(c => c.path.startsWith(root.path)).map(c => c.id);
}
function productMinPrice(p) {
  return Math.min(...p.variants.map(v => {
    const fl = activeFlashForVariant(v.id);
    return fl ? fl.flashPrice : v.salePrice;
  }));
}
function sellerPersonaInfo() {
  const map = {
    tech_owner: { shopId: 1, user: 'tech_owner', role: 'Owner', canWallet: true },
    tech_packer: { shopId: 1, user: 'tech_packer', role: 'Packer', canWallet: false },
    urban_owner: { shopId: 2, user: 'urban_owner', role: 'Owner', canWallet: true }
  };
  return map[state.ui.sellerPersona] || map.tech_owner;
}

function toast(msg, type = 'info') {
  const wrap = document.getElementById('toastWrap');
  const el = document.createElement('div');
  el.className = `toast ${type}`;
  el.textContent = msg;
  wrap.appendChild(el);
  setTimeout(() => el.remove(), 3400);
}

function openModal(title, bodyHtml, footerHtml = '', size = '') {
  const box = document.getElementById('modalBox');
  box.className = 'modal' + (size ? ' ' + size : '');
  document.getElementById('modalTitle').innerHTML = title;
  document.getElementById('modalBody').innerHTML = bodyHtml;
  document.getElementById('modalFooter').innerHTML = footerHtml;
  document.getElementById('modalBackdrop').classList.add('open');
}
function closeModal() {
  document.getElementById('modalBackdrop').classList.remove('open');
}

function toggleSchemaBadges(on) {
  document.body.classList.toggle('show-schema', on);
}

function switchPortal(portal) {
  state.ui.portal = portal;
  saveState();
  document.body.classList.remove('theme-buyer', 'theme-seller', 'theme-admin');
  document.body.classList.add('theme-' + portal);
  document.querySelectorAll('.portal-pill').forEach(b => b.classList.toggle('active', b.dataset.portal === portal));
  document.querySelectorAll('.portal-view').forEach(v => v.classList.toggle('active', v.id === 'portal-' + portal));
  renderAll();
}

// ----------------------------------------------------------------------------
// Buyer Storefront
// ----------------------------------------------------------------------------
function renderBuyer() {
  const availVouchers = state.claimedVouchers.filter(uv => uv.status === 'Available').length;
  const cartQty = state.cart.reduce((s, c) => s + c.qty, 0);
  document.getElementById('buyerVoucherCount').textContent = availVouchers;
  document.getElementById('buyerOrderCount').textContent = state.fullOrders.length;
  document.getElementById('buyerCartCount').textContent = cartQty;

  // Quick category bar
  const roots = state.categories.filter(c => c.parentId === null);
  document.getElementById('buyerQuickCats').innerHTML =
    `<button class="${!state.filters.categoryId ? 'active' : ''}" onclick="selectBuyerCategory(null)">All Products</button>` +
    roots.map(c => `<button class="${state.filters.categoryId === c.id ? 'active' : ''}" onclick="selectBuyerCategory(${c.id})">${esc(c.name)}</button>`).join('');

  // Left category tree
  document.getElementById('buyerCatTree').innerHTML =
    `<button class="${!state.filters.categoryId ? 'active' : ''}" onclick="selectBuyerCategory(null)">All Categories</button>` +
    state.categories.map(c => `<button class="${c.parentId ? 'child' : ''} ${state.filters.categoryId === c.id ? 'active' : ''}" onclick="selectBuyerCategory(${c.id})">${esc(c.name)}</button>`).join('');

  // Provinces dropdown
  const provSel = document.getElementById('buyerProvFilter');
  const provs = [...new Set(state.shops.filter(s => s.status === 'Active').map(s => s.province))];
  provSel.innerHTML = '<option value="">All Provinces</option>' +
    provs.map(p => `<option value="${esc(p)}" ${state.filters.province === p ? 'selected' : ''}>${esc(p)}</option>`).join('');

  document.getElementById('buyerSearchInput').value = state.filters.keyword;
  document.getElementById('buyerMinPrice').value = state.filters.minPrice;
  document.getElementById('buyerMaxPrice').value = state.filters.maxPrice;
  document.querySelectorAll('#buyerSortPills button').forEach(b => b.classList.toggle('active', b.dataset.sort === state.filters.sortBy));

  // Approved Flash Sale strip
  const approvedFlash = state.flashItems.filter(f => f.status === 'Approved');
  document.getElementById('flashSaleGrid').innerHTML = approvedFlash.map(f => {
    const prod = findProduct(f.productId);
    const v = prod.variants.find(x => x.id === f.variantId);
    const pct = Math.min(100, Math.round((f.sold / f.allocated) * 100));
    const disc = Math.round((1 - f.flashPrice / v.basePrice) * 100);
    return `
      <div class="flash-card" onclick="openProductModal(${prod.id}, ${v.id})">
        <div class="flash-thumb">
          ${productSvg(prod.art[0], prod.art[1], prod.art[2], prod.art[3])}
          <span class="flash-badge">-${disc}%</span>
        </div>
        <div class="flash-body">
          <div class="flash-name">${esc(prod.title)}</div>
          <div class="flash-price">₫${fmt(f.flashPrice)}<span class="flash-old">₫${fmt(v.basePrice)}</span></div>
          <div class="stock-bar">
            <div class="stock-bar-fill" style="width:${pct}%"></div>
            <div class="stock-bar-txt">${f.sold >= f.allocated ? 'SOLD OUT' : `${f.sold}/${f.allocated} SOLD`}</div>
          </div>
        </div>
      </div>`;
  }).join('') || '<div class="empty-state">No active flash sale items.</div>';

  // Filtered product list
  let list = state.products.filter(p => {
    if (p.status !== 'Active') return false;
    const shop = findShop(p.shopId);
    if (!shop || shop.status !== 'Active') return false;
    if (state.filters.categoryId && !categoryDescendants(state.filters.categoryId).includes(p.categoryId)) return false;
    if (state.filters.keyword) {
      const kw = state.filters.keyword.toLowerCase();
      if (!p.title.toLowerCase().includes(kw) && !p.brand.toLowerCase().includes(kw) && !p.desc.toLowerCase().includes(kw)) return false;
    }
    if (state.filters.province && shop.province !== state.filters.province) return false;
    const minP = productMinPrice(p);
    if (state.filters.minPrice !== '' && minP < Number(state.filters.minPrice)) return false;
    if (state.filters.maxPrice !== '' && minP > Number(state.filters.maxPrice)) return false;
    return true;
  });

  const sorters = {
    TopSales: (a, b) => b.sold - a.sold,
    PriceAsc: (a, b) => productMinPrice(a) - productMinPrice(b),
    PriceDesc: (a, b) => productMinPrice(b) - productMinPrice(a),
    Rating: (a, b) => (Number(productRating(b.id).avg) || 0) - (Number(productRating(a.id).avg) || 0)
  };
  list.sort(sorters[state.filters.sortBy] || sorters.TopSales);

  document.getElementById('buyerResultCount').textContent = list.length;
  document.getElementById('buyerProductGrid').innerHTML = list.length ? list.map(p => {
    const shop = findShop(p.shopId);
    const minP = productMinPrice(p);
    const baseMax = Math.max(...p.variants.map(v => v.basePrice));
    const hasFlash = p.variants.some(v => activeFlashForVariant(v.id));
    const rt = productRating(p.id);
    return `
      <div class="prod-card" onclick="openProductModal(${p.id})">
        <div class="prod-thumb">
          ${productSvg(p.art[0], p.art[1], p.art[2], p.art[3])}
          ${hasFlash ? '<span class="prod-badge-flash">FLASH SALE</span>' : ''}
        </div>
        <div class="prod-body">
          <div class="prod-title">${esc(p.title)}</div>
          <div class="prod-price-row">
            <span class="prod-price">₫${fmt(minP)}</span>
            ${baseMax > minP ? `<span class="prod-old">₫${fmt(baseMax)}</span>` : ''}
          </div>
          <div class="prod-shop">🏪 ${esc(shop.name)} &bull; ${esc(shop.province)}</div>
          <div class="prod-meta">
            <span>${rt.count ? `<span class="stars">★</span> ${rt.avg} (${rt.count})` : 'No reviews yet'}</span>
            <span>${fmt(p.sold)} sold</span>
          </div>
        </div>
      </div>`;
  }).join('') : '<div class="empty-state" style="grid-column:1/-1;">No products match your filters.</div>';
}

function selectBuyerCategory(catId) {
  state.filters.categoryId = catId;
  saveState();
  renderBuyer();
}
function setBuyerSort(sort) {
  state.filters.sortBy = sort;
  saveState();
  renderBuyer();
}
function applyBuyerFilters() {
  state.filters.keyword = document.getElementById('buyerSearchInput').value.trim();
  state.filters.province = document.getElementById('buyerProvFilter').value;
  state.filters.minPrice = document.getElementById('buyerMinPrice').value;
  state.filters.maxPrice = document.getElementById('buyerMaxPrice').value;
  saveState();
  renderBuyer();
}
function clearBuyerFilters() {
  state.filters = { categoryId: null, keyword: '', province: '', minPrice: '', maxPrice: '', sortBy: 'TopSales' };
  saveState();
  renderBuyer();
}

// Product Detail Modal (Multi-Axis SKU Picker)
function openProductModal(productId, preselectVariantId = null) {
  const p = findProduct(productId);
  if (!p) return;
  const targetVar = preselectVariantId ? p.variants.find(v => v.id === preselectVariantId) : p.variants[0];
  const parts = targetVar.combo.split(' / ');
  const selectedAxes = {};
  p.axes.forEach((ax, i) => { selectedAxes[ax.name] = parts[i] || ax.values[0]; });
  pdpCtx = { productId, selectedAxes };
  renderProductModal();
}

function selectPdpAxis(axisName, val) {
  pdpCtx.selectedAxes[axisName] = val;
  renderProductModal();
}

function renderProductModal() {
  const p = findProduct(pdpCtx.productId);
  const shop = findShop(p.shopId);
  const combo = p.axes.map(ax => pdpCtx.selectedAxes[ax.name]).join(' / ');
  const v = p.variants.find(x => x.combo === combo) || p.variants[0];
  const fl = activeFlashForVariant(v.id);
  const price = fl ? fl.flashPrice : v.salePrice;
  const rt = productRating(p.id);
  const reviews = state.reviews.filter(r => r.productId === p.id && !r.hidden);

  const axesHtml = p.axes.map(ax => `
    <div class="axis-row">
      <div class="axis-lbl">${esc(ax.name)} <code class="schema-tag">ProductOptionGroup</code></div>
      <div class="chip-group">
        ${ax.values.map(val => `<button class="chip ${pdpCtx.selectedAxes[ax.name] === val ? 'active' : ''}" onclick="selectPdpAxis('${esc(ax.name)}','${esc(val)}')">${esc(val)}</button>`).join('')}
      </div>
    </div>`).join('');

  const specsHtml = Object.entries(p.specs).map(([k, val]) => `<tr><th style="width:140px;">${esc(k)}</th><td>${esc(val)}</td></tr>`).join('');
  const revHtml = reviews.length ? reviews.map(r => `
    <div class="review-item">
      <div class="flex-gap" style="justify-content:space-between;">
        <strong>${esc(r.buyer)} <span class="stars">${'★'.repeat(r.rating)}${'☆'.repeat(5 - r.rating)}</span></strong>
        <span class="muted">${esc(r.date)}</span>
      </div>
      <div class="mt-8">${esc(r.comment)}</div>
      ${r.sellerReply ? `<div class="reply-box"><strong>Seller reply:</strong> ${esc(r.sellerReply)}</div>` : ''}
    </div>`).join('') : '<div class="muted">No verified reviews yet.</div>';

  openModal(
    `${esc(p.title)} <code class="schema-tag">ProductVariant</code>`,
    `<div class="pdp-grid">
      <div>
        <div class="pdp-img">${productSvg(p.art[0], p.art[1], p.art[2], p.art[3])}</div>
        <div class="muted mt-8">🏪 <strong>${esc(shop.name)}</strong> &bull; Ships from ${esc(shop.province)}</div>
        <div class="muted mt-8">SKU: <span class="mono">${esc(v.sku)}</span> &bull; Weight: ${v.weight}g</div>
      </div>
      <div>
        <div class="flex-gap">
          ${fl ? '<span class="badge warn">⚡ FLASH SALE</span>' : ''}
          <span class="badge ok">${v.stock} in stock</span>
          <span class="badge neutral">${fmt(p.sold)} sold</span>
          ${rt.count ? `<span class="badge info">★ ${rt.avg} (${rt.count} reviews)</span>` : ''}
        </div>
        <div class="pdp-price-box">
          <span class="pdp-price">₫${fmt(price)}</span>
          <span class="prod-old">₫${fmt(v.basePrice)}</span>
          ${fl ? `<span class="muted">Flash limit: ${fl.limitPerUser}/buyer (${fl.allocated - fl.sold} left)</span>` : ''}
        </div>
        ${axesHtml}
        <div class="flex-gap mt-12">
          <label class="muted" style="font-weight:700;">Qty:</label>
          <input id="pdpQty" type="number" class="input" value="1" min="1" max="${v.stock}" style="width:76px;" />
          <button class="btn" ${v.stock < 1 ? 'disabled' : ''} onclick="addCartFromPdp(${v.id})">🛒 Add to Cart</button>
        </div>
        <p class="muted mt-12" style="font-size:13px;color:var(--text);">${esc(p.desc)}</p>
      </div>
    </div>
    <div class="mt-12">
      <h3>Specifications <code class="schema-tag">ProductDetail / ProductAttributeValue</code></h3>
      <table class="mt-8">${specsHtml}</table>
    </div>
    <div class="mt-12">
      <h3>Verified Buyer Reviews <code class="schema-tag">Ordering.Review</code></h3>
      ${revHtml}
    </div>`,
    `<button class="btn sec" onclick="closeModal()">Close</button>`,
    'wide'
  );
}

function addCartFromPdp(variantId) {
  const qty = Math.max(1, Number(document.getElementById('pdpQty').value) || 1);
  const existing = state.cart.find(c => c.variantId === variantId);
  if (existing) existing.qty += qty;
  else state.cart.push({ variantId, qty });
  saveState();
  renderBuyer();
  toast('Added item to cart!', 'ok');
  closeModal();
}

// Voucher Wallet Modal
function openVoucherModal() {
  const rows = state.vouchers.map(v => {
    const claimedCnt = state.claimedVouchers.filter(uv => uv.voucherId === v.id).length;
    const isPlatform = v.shopId === null;
    const shop = isPlatform ? null : findShop(v.shopId);
    const valTxt = v.mode === 'Percentage' ? `${v.value}% OFF (max ₫${fmt(v.maxCap)})` : v.mode === 'FreeShipping' ? `Free Ship up to ₫${fmt(v.value)}` : `₫${fmt(v.value)} OFF`;
    return `
      <div class="voucher-card ${isPlatform ? '' : 'shop'}">
        <div>
          <div class="voucher-code">${esc(v.code)} <span class="badge ${isPlatform ? 'accent' : 'ok'}">${isPlatform ? 'Platform' : esc(shop.name)}</span></div>
          <div style="font-weight:600;margin-top:2px;">${valTxt}</div>
          <div class="muted">Min spend ₫${fmt(v.minSpend)} &bull; Claimed ${claimedCnt}/${v.limitPerUser} &bull; Quota ${v.used}/${v.quota}</div>
        </div>
        <button class="btn sm" ${claimedCnt >= v.limitPerUser ? 'disabled' : ''} onclick="claimVoucher(${v.id})">
          ${claimedCnt >= v.limitPerUser ? 'Max Claimed' : 'Claim'}
        </button>
      </div>`;
  }).join('');

  openModal(
    `Voucher Wallet <code class="schema-tag">Promotion.Voucher / UserVoucher</code>`,
    rows + `<div class="muted mt-8">Supports <code>limit_per_user &gt; 1</code> — each claim creates a distinct <code>UserVoucher</code> row for deterministic cancellation rollback.</div>`,
    `<button class="btn sec" onclick="closeModal()">Done</button>`,
    'narrow'
  );
}

function claimVoucher(voucherId) {
  const v = state.vouchers.find(x => x.id === voucherId);
  const cnt = state.claimedVouchers.filter(uv => uv.voucherId === voucherId).length;
  if (cnt >= v.limitPerUser) return toast('Claim limit reached.', 'warn');
  state.claimedVouchers.push({ userVoucherId: state.nextIds.uv++, voucherId, status: 'Available' });
  saveState();
  renderBuyer();
  toast(`Claimed voucher ${v.code}!`, 'ok');
  openVoucherModal();
}

// Multi-Shop Cart & Split Checkout Modal
let checkoutDraft = { shipByShop: {}, shopVoucherByShop: {}, platUvId: '', paymentMethod: 'EWallet' };

function openCartModal() {
  // Ensure default selections exist for every shop in cart
  const shopIds = [...new Set(state.cart.map(c => findVariant(c.variantId)?.product.shopId).filter(Boolean))];
  shopIds.forEach(sid => {
    if (!checkoutDraft.shipByShop[sid]) checkoutDraft.shipByShop[sid] = 1;
    if (checkoutDraft.shopVoucherByShop[sid] === undefined) checkoutDraft.shopVoucherByShop[sid] = '';
  });
  renderCartModal();
}

function computeVoucherDiscount(v, baseAmount, shippingFee) {
  if (!v || baseAmount < v.minSpend) return 0;
  if (v.mode === 'FixedAmount') return Math.min(v.value, baseAmount);
  if (v.mode === 'Percentage') return Math.min(Math.round(baseAmount * v.value / 100), v.maxCap || Infinity);
  if (v.mode === 'FreeShipping') return Math.min(v.value, shippingFee);
  return 0;
}

function renderCartModal() {
  if (!state.cart.length) {
    openModal('Multi-Shop Cart & Checkout', '<div class="empty-state">Your cart is empty. Click any product card to add variations!</div>', '<button class="btn sec" onclick="closeModal()">Browse Products</button>');
    return;
  }

  const byShop = {};
  state.cart.forEach(ci => {
    const info = findVariant(ci.variantId);
    if (!info) return;
    const sid = info.product.shopId;
    if (!byShop[sid]) byShop[sid] = [];
    const fl = activeFlashForVariant(ci.variantId);
    byShop[sid].push({ ...ci, product: info.product, variant: info.variant, unitPrice: fl ? fl.flashPrice : info.variant.salePrice, isFlash: !!fl });
  });

  const shopTotals = [];
  let totalMerch = 0, totalShip = 0, totalShopDisc = 0;
  let codBlockedBy = null;

  Object.entries(byShop).forEach(([sidStr, items]) => {
    const sid = Number(sidStr);
    const shop = findShop(sid);
    const merch = items.reduce((s, it) => s + it.unitPrice * it.qty, 0);
    const weight = items.reduce((s, it) => s + it.variant.weight * it.qty, 0);
    const sm = state.shippingMethods.find(m => m.id === Number(checkoutDraft.shipByShop[sid])) || state.shippingMethods[0];
    const shipFee = sm.baseFee + Math.ceil(weight / 1000) * sm.feePerKg;
    if (checkoutDraft.paymentMethod === 'COD' && !sm.supportsCod) codBlockedBy = `${shop.name} (${sm.carrier} ${sm.tier})`;

    const svUv = state.claimedVouchers.find(uv => String(uv.userVoucherId) === String(checkoutDraft.shopVoucherByShop[sid]) && uv.status === 'Available');
    const sv = svUv ? state.vouchers.find(v => v.id === svUv.voucherId && v.shopId === sid) : null;
    const sDisc = computeVoucherDiscount(sv, merch, shipFee);

    totalMerch += merch; totalShip += shipFee; totalShopDisc += sDisc;
    shopTotals.push({ sid, shop, items, merch, weight, sm, shipFee, sDisc, svUv, sv, allocPlat: 0 });
  });

  const platUv = state.claimedVouchers.find(uv => String(uv.userVoucherId) === String(checkoutDraft.platUvId) && uv.status === 'Available');
  const platV = platUv ? state.vouchers.find(v => v.id === platUv.voucherId && v.shopId === null) : null;
  const totalPlatDisc = computeVoucherDiscount(platV, totalMerch, totalShip);

  // Prorate platform discount across SubOrders (matches usp_Checkout)
  if (totalPlatDisc > 0 && shopTotals.length) {
    let sumAlloc = 0;
    shopTotals.forEach(st => {
      st.allocPlat = Math.round(totalPlatDisc * (st.merch / totalMerch));
      sumAlloc += st.allocPlat;
    });
    shopTotals[0].allocPlat += (totalPlatDisc - sumAlloc);
  }

  const finalPayable = Math.max(0, totalMerch + totalShip - totalShopDisc - totalPlatDisc);

  const shopsHtml = shopTotals.map(st => {
    const shopVouchers = state.claimedVouchers
      .filter(uv => uv.status === 'Available')
      .map(uv => ({ uv, v: state.vouchers.find(x => x.id === uv.voucherId && x.shopId === st.sid) }))
      .filter(x => x.v);

    return `
      <div class="cart-shop-box">
        <div class="cart-shop-hdr">
          <span>🏪 ${esc(st.shop.name)} <span class="muted">(${esc(st.shop.province)})</span> <code class="schema-tag">SubOrder</code></span>
          <span class="muted">Weight: ${st.weight}g &bull; Sub-payable: <strong>₫${fmt(Math.max(0, st.merch + st.shipFee - st.sDisc - st.allocPlat))}</strong></span>
        </div>
        <table>
          <tbody>
            ${st.items.map(it => `
              <tr>
                <td><strong>${esc(it.product.title)}</strong><div class="muted">${esc(it.variant.combo)} ${it.isFlash ? '<span class="badge warn">FLASH</span>' : ''}</div></td>
                <td class="right">₫${fmt(it.unitPrice)}</td>
                <td style="width:110px;">
                  <input type="number" class="input" min="1" max="${it.variant.stock}" value="${it.qty}" onchange="updateCartQty(${it.variantId}, this.value)" style="width:68px;" />
                </td>
                <td class="right"><strong>₫${fmt(it.unitPrice * it.qty)}</strong></td>
                <td style="width:40px;"><button class="btn sec sm" onclick="removeCartItem(${it.variantId})">✕</button></td>
              </tr>`).join('')}
          </tbody>
        </table>
        <div class="cart-shop-ftr">
          <div class="flex-gap">
            <label class="muted"><strong>Shipping:</strong></label>
            <select class="input" style="width:auto;" onchange="checkoutDraft.shipByShop[${st.sid}]=Number(this.value);renderCartModal();">
              ${state.shippingMethods.map(m => `<option value="${m.id}" ${m.id === st.sm.id ? 'selected' : ''}>${m.carrier} ${m.tier} (₫${fmt(m.baseFee + Math.ceil(st.weight/1000)*m.feePerKg)})${m.supportsCod ? '' : ' • NO COD'}</option>`).join('')}
            </select>
            ${shopVouchers.length ? `<select class="input" style="width:auto;" onchange="checkoutDraft.shopVoucherByShop[${st.sid}]=this.value;renderCartModal();">
              <option value="">No shop voucher</option>
              ${shopVouchers.map(x => `<option value="${x.uv.userVoucherId}" ${String(checkoutDraft.shopVoucherByShop[st.sid])===String(x.uv.userVoucherId)?'selected':''}>${x.v.code}</option>`).join('')}
            </select>` : ''}
          </div>
          <div class="muted">
            ${st.sDisc ? `Shop disc: -₫${fmt(st.sDisc)} &bull; ` : ''}
            ${st.allocPlat ? `Prorated platform disc: <strong>-₫${fmt(st.allocPlat)}</strong>` : ''}
          </div>
        </div>
      </div>`;
  }).join('');

  const platVouchers = state.claimedVouchers
    .filter(uv => uv.status === 'Available')
    .map(uv => ({ uv, v: state.vouchers.find(x => x.id === uv.voucherId && x.shopId === null) }))
    .filter(x => x.v);

  const defAddr = state.buyer.addresses.find(a => a.isDefault) || state.buyer.addresses[0];

  openModal(
    `Multi-Shop Cart & Split Checkout (${shopTotals.length} ${shopTotals.length === 1 ? 'Shop' : 'Shops'}) <code class="schema-tag">FullOrder → SubOrder</code>`,
    `<div class="alert info"><strong>Deliver to:</strong> ${esc(defAddr.recipient)} (${esc(defAddr.phone)}) — ${esc(defAddr.detail)}, ${esc(defAddr.district)}, ${esc(defAddr.province)}</div>
     ${shopsHtml}
     <div class="form-grid mt-12">
       <div class="field">
         <label>Platform Voucher <code class="schema-tag">UserVoucher</code></label>
         <select class="input" onchange="checkoutDraft.platUvId=this.value;renderCartModal();">
           <option value="">No platform voucher</option>
           ${platVouchers.map(x => `<option value="${x.uv.userVoucherId}" ${String(checkoutDraft.platUvId)===String(x.uv.userVoucherId)?'selected':''}>${x.v.code} (min ₫${fmt(x.v.minSpend)})</option>`).join('')}
         </select>
       </div>
       <div class="field">
         <label>Payment Method <code class="schema-tag">Ordering.Payment</code></label>
         <select class="input" onchange="checkoutDraft.paymentMethod=this.value;renderCartModal();">
           <option value="EWallet" ${checkoutDraft.paymentMethod==='EWallet'?'selected':''}>MoMo E-Wallet (1 FullOrder Payment)</option>
           <option value="CreditCard" ${checkoutDraft.paymentMethod==='CreditCard'?'selected':''}>Visa **** 4242 (1 FullOrder Payment)</option>
           <option value="BankTransferQR" ${checkoutDraft.paymentMethod==='BankTransferQR'?'selected':''}>BankTransferQR (One-time, 1 Payment)</option>
           <option value="COD" ${checkoutDraft.paymentMethod==='COD'?'selected':''}>COD — Cash on Delivery (${shopTotals.length} SubOrder Payments)</option>
         </select>
       </div>
     </div>
     ${codBlockedBy ? `<div class="alert err mt-8"><strong>COD Blocked (BR-05):</strong> ${esc(codBlockedBy)} does not support Cash on Delivery. Choose SPX Standard / GHN Express / GHTK Bulky or pay online.</div>` : ''}
     <div class="checkout-summary">
       <div class="sum-line"><span>Merchandise Subtotal</span><span>₫${fmt(totalMerch)}</span></div>
       <div class="sum-line"><span>Total Shipping (${shopTotals.length} parcel${shopTotals.length>1?'s':''})</span><span>₫${fmt(totalShip)}</span></div>
       <div class="sum-line"><span>Shop Vouchers</span><span>-₫${fmt(totalShopDisc)}</span></div>
       <div class="sum-line"><span>Platform Voucher (prorated)</span><span>-₫${fmt(totalPlatDisc)}</span></div>
       <div class="sum-line total"><span>Final Payable Amount</span><span>₫${fmt(finalPayable)}</span></div>
     </div>`,
    `<button class="btn sec" onclick="closeModal()">Continue Shopping</button>
     <button class="btn" ${codBlockedBy ? 'disabled' : ''} onclick="placeOrder()">Place Order (₫${fmt(finalPayable)})</button>`,
    'wide'
  );
}

function updateCartQty(variantId, qty) {
  const c = state.cart.find(x => x.variantId === variantId);
  if (c) c.qty = Math.max(1, Number(qty) || 1);
  saveState();
  renderCartModal();
  renderBuyer();
}
function removeCartItem(variantId) {
  state.cart = state.cart.filter(x => x.variantId !== variantId);
  saveState();
  renderCartModal();
  renderBuyer();
}

function placeOrder() {
  const byShop = {};
  state.cart.forEach(ci => {
    const info = findVariant(ci.variantId);
    const sid = info.product.shopId;
    if (!byShop[sid]) byShop[sid] = [];
    const fl = activeFlashForVariant(ci.variantId);
    byShop[sid].push({ ...ci, product: info.product, variant: info.variant, unitPrice: fl ? fl.flashPrice : info.variant.salePrice, fl });
  });

  const shopEntries = Object.entries(byShop).map(([sidStr, items]) => {
    const sid = Number(sidStr);
    const merch = items.reduce((s, it) => s + it.unitPrice * it.qty, 0);
    const weight = items.reduce((s, it) => s + it.variant.weight * it.qty, 0);
    const sm = state.shippingMethods.find(m => m.id === Number(checkoutDraft.shipByShop[sid])) || state.shippingMethods[0];
    const shipFee = sm.baseFee + Math.ceil(weight / 1000) * sm.feePerKg;
    const svUv = state.claimedVouchers.find(uv => String(uv.userVoucherId) === String(checkoutDraft.shopVoucherByShop[sid]) && uv.status === 'Available');
    const sv = svUv ? state.vouchers.find(v => v.id === svUv.voucherId && v.shopId === sid) : null;
    const sDisc = computeVoucherDiscount(sv, merch, shipFee);
    return { sid, items, merch, weight, sm, shipFee, svUv, sv, sDisc, allocPlat: 0 };
  });

  const totalMerch = shopEntries.reduce((s, e) => s + e.merch, 0);
  const totalShip = shopEntries.reduce((s, e) => s + e.shipFee, 0);
  const totalShopDisc = shopEntries.reduce((s, e) => s + e.sDisc, 0);
  const platUv = state.claimedVouchers.find(uv => String(uv.userVoucherId) === String(checkoutDraft.platUvId) && uv.status === 'Available');
  const platV = platUv ? state.vouchers.find(v => v.id === platUv.voucherId && v.shopId === null) : null;
  const totalPlatDisc = computeVoucherDiscount(platV, totalMerch, totalShip);

  if (totalPlatDisc > 0) {
    let acc = 0;
    shopEntries.forEach(e => { e.allocPlat = Math.round(totalPlatDisc * (e.merch / totalMerch)); acc += e.allocPlat; });
    shopEntries[0].allocPlat += (totalPlatDisc - acc);
  }

  // Reserve stock & flash quota + mark vouchers used
  shopEntries.forEach(e => {
    e.items.forEach(it => {
      it.variant.stock = Math.max(0, it.variant.stock - it.qty);
      if (it.fl) it.fl.sold = Math.min(it.fl.allocated, it.fl.sold + it.qty);
    });
    if (e.svUv && e.sDisc > 0) { e.svUv.status = 'Used'; e.sv.used += 1; }
  });
  if (platUv && totalPlatDisc > 0) { platUv.status = 'Used'; platV.used += 1; }

  const isCod = checkoutDraft.paymentMethod === 'COD';
  const foId = state.nextIds.fo++;
  const finalPayable = Math.max(0, totalMerch + totalShip - totalShopDisc - totalPlatDisc);

  state.fullOrders.unshift({
    id: foId, buyer: state.buyer.name, paymentMethod: checkoutDraft.paymentMethod,
    paymentStatus: isCod ? 'CODPending' : 'Unpaid',
    createdAt: new Date().toISOString().slice(0, 16).replace('T', ' '),
    platformVoucherCode: (platV && totalPlatDisc > 0) ? platV.code : null,
    totalMerch, totalShipping: totalShip, totalShopDisc, totalPlatformDisc: totalPlatDisc, finalPayable
  });

  shopEntries.forEach(e => {
    const paid = Math.max(0, e.merch + e.shipFee - e.sDisc - e.allocPlat);
    const net = Math.round((e.merch - e.sDisc) * (1 - COMMISSION_RATE));
    state.subOrders.unshift({
      id: state.nextIds.so++, fullOrderId: foId, shopId: e.sid, shippingLabel: `${e.sm.carrier} ${e.sm.tier}`,
      status: isCod ? 'Confirmed' : 'PendingPayment', settlement: 'Pending', tracking: null,
      merchSubtotal: e.merch, shippingFee: e.shipFee, shopDisc: e.sDisc, allocPlatDisc: e.allocPlat,
      buyerPaid: paid, netPayout: net, paymentStatus: 'Pending',
      items: e.items.map(it => ({ variantId: it.variantId, productId: it.product.id, title: it.product.title, combo: it.variant.combo, qty: it.qty, unitPrice: it.unitPrice, reviewed: false }))
    });
  });

  state.cart = [];
  checkoutDraft.platUvId = '';
  checkoutDraft.shopVoucherByShop = {};
  saveState();
  renderBuyer();
  toast(`Order #${foId} split into ${shopEntries.length} SubOrder(s)!`, 'ok');
  openOrdersModal();
}

// Buyer Orders Modal
function statusBadge(s) {
  const m = {
    Completed:'ok', Paid:'ok', Succeeded:'ok', Verified:'ok', Approved:'ok', Transferred:'ok', Active:'ok',
    Confirmed:'info', Packed:'info', Shipped:'info', Delivered:'info', Processing:'info',
    PendingPayment:'warn', CODPending:'warn', Unpaid:'warn', Pending:'warn', Requested:'warn', PendingShop:'warn', EscalatedToAdmin:'warn', ReturnInProgress:'warn',
    Cancelled:'err', Rejected:'err', Refunded:'err', Suspended:'err'
  };
  return `<span class="badge ${m[s] || 'neutral'}">${esc(s)}</span>`;
}

function openOrdersModal() {
  const html = state.fullOrders.length ? state.fullOrders.map(fo => {
    const subs = state.subOrders.filter(s => s.fullOrderId === fo.id);
    return `
      <div class="cart-shop-box">
        <div class="cart-shop-hdr">
          <span>FullOrder #${fo.id} &bull; <span class="muted">${esc(fo.createdAt)}</span> <code class="schema-tag">Ordering.FullOrder</code></span>
          <div class="flex-gap">
            <span class="badge neutral">${esc(fo.paymentMethod)}</span>
            ${statusBadge(fo.paymentStatus)}
            <strong>₫${fmt(fo.finalPayable)}</strong>
            ${fo.paymentStatus === 'Unpaid' ? `<button class="btn sm ok" onclick="buyerPayOnline(${fo.id})">Pay Now</button>` : ''}
          </div>
        </div>
        ${subs.map(so => {
          const shop = findShop(so.shopId);
          return `
            <div style="padding:10px 12px;border-top:1px solid var(--border);">
              <div class="flex-gap" style="justify-content:space-between;">
                <span>🏪 <strong>${esc(shop.name)}</strong> &bull; SubOrder #${so.id} (${esc(so.shippingLabel)}${so.tracking ? ` • <span class="mono">${esc(so.tracking)}</span>` : ''})</span>
                <div class="flex-gap">
                  ${statusBadge(so.status)}
                  ${fo.paymentMethod === 'COD' ? `<span class="muted">COD:</span> ${statusBadge(so.paymentStatus)}` : ''}
                  ${so.status === 'Delivered' ? `<button class="btn sm ok" onclick="buyerConfirmReceived(${so.id})">Confirm Received</button>` : ''}
                  ${(so.status === 'Delivered' || so.status === 'Completed') ? `<button class="btn sm sec" onclick="openReturnModal(${so.id})">Request Return</button>` : ''}
                </div>
              </div>
              <div class="mt-8">
                ${so.items.map(it => `
                  <div class="flex-gap" style="justify-content:space-between;padding:4px 0;font-size:12.5px;">
                    <span>${esc(it.title)} (${esc(it.combo)}) × ${it.qty}</span>
                    <div class="flex-gap">
                      <span>₫${fmt(it.unitPrice * it.qty)}</span>
                      ${so.status === 'Completed' && !it.reviewed ? `<button class="btn sm sec" onclick="openReviewModal(${so.id}, ${it.variantId})">★ Review</button>` : ''}
                      ${it.reviewed ? '<span class="badge ok">Reviewed</span>' : ''}
                    </div>
                  </div>`).join('')}
              </div>
            </div>`;
        }).join('')}
      </div>`;
  }).join('') : '<div class="empty-state">No orders yet.</div>';

  openModal(`My Orders <code class="schema-tag">FullOrder / SubOrder / OrderItem</code>`, html, `<button class="btn sec" onclick="closeModal()">Close</button>`, 'wide');
}

function buyerPayOnline(foId) {
  const fo = state.fullOrders.find(f => f.id === foId);
  fo.paymentStatus = 'Paid';
  state.subOrders.filter(s => s.fullOrderId === foId && s.status === 'PendingPayment').forEach(s => {
    s.status = 'Confirmed';
    s.paymentStatus = 'Succeeded';
  });
  saveState();
  toast(`Online payment succeeded for Order #${foId}. Shops can now pack!`, 'ok');
  openOrdersModal();
}

function buyerConfirmReceived(soId) {
  const so = state.subOrders.find(s => s.id === soId);
  const fo = state.fullOrders.find(f => f.id === so.fullOrderId);
  if (fo.paymentMethod === 'COD' && so.paymentStatus !== 'Succeeded') {
    so.paymentStatus = 'Succeeded';
    if (state.subOrders.filter(s => s.fullOrderId === fo.id && s.status !== 'Cancelled').every(s => s.paymentStatus === 'Succeeded')) {
      fo.paymentStatus = 'Paid';
    }
  }
  so.status = 'Completed';
  so.settlement = 'SettledToShopBalance';
  const shop = findShop(so.shopId);
  shop.walletBalance += so.netPayout;
  so.items.forEach(it => { const p = findProduct(it.productId); if (p) p.sold += it.qty; });
  saveState();
  toast(`Order completed! ₫${fmt(so.netPayout)} settled to ${shop.name} wallet (after 5% fee).`, 'ok');
  renderAll();
  openOrdersModal();
}

function openReviewModal(soId, variantId) {
  openModal(
    `Submit Verified Review <code class="schema-tag">Ordering.Review</code>`,
    `<div class="field"><label>Rating (1–5)</label>
       <select id="revRating" class="input"><option value="5">★★★★★ (5)</option><option value="4">★★★★ (4)</option><option value="3">★★★ (3)</option><option value="2">★★ (2)</option><option value="1">★ (1)</option></select>
     </div>
     <div class="field mt-8"><label>Comment</label><textarea id="revComment" class="input" rows="3" placeholder="Share your experience..."></textarea></div>`,
    `<button class="btn sec" onclick="openOrdersModal()">Cancel</button><button class="btn" onclick="submitReview(${soId}, ${variantId})">Submit Review</button>`,
    'narrow'
  );
}

function submitReview(soId, variantId) {
  const so = state.subOrders.find(s => s.id === soId);
  const it = so.items.find(x => x.variantId === variantId);
  const rating = Number(document.getElementById('revRating').value);
  const comment = document.getElementById('revComment').value.trim() || 'Great product!';
  it.reviewed = true;
  state.reviews.unshift({
    id: state.nextIds.review++, productId: it.productId, buyer: state.buyer.name,
    rating, comment, sellerReply: '', hidden: false, date: new Date().toISOString().slice(0, 10)
  });
  saveState();
  toast('Review published! Aggregated into vw_ProductRatingSummary.', 'ok');
  renderBuyer();
  openOrdersModal();
}

function openReturnModal(soId) {
  const so = state.subOrders.find(s => s.id === soId);
  const it = so.items[0];
  openModal(
    `Request Return / Refund <code class="schema-tag">Ordering.ReturnRequest</code>`,
    `<div class="alert warn">This demo request escalates directly to the <strong>Admin Console → Disputes</strong> tab so you can test arbitration.</div>
     <div class="field"><label>Item</label><input class="input" value="${esc(it.title)} (${esc(it.combo)})" disabled /></div>
     <div class="field mt-8"><label>Reason</label><input id="retReason" class="input" value="Item arrived damaged / not as described" /></div>
     <div class="field mt-8"><label>Requested Refund (VND)</label><input id="retAmt" type="number" class="input" value="${it.unitPrice}" max="${so.buyerPaid}" /></div>`,
    `<button class="btn sec" onclick="openOrdersModal()">Cancel</button><button class="btn danger" onclick="submitReturn(${soId})">Submit &amp; Escalate</button>`,
    'narrow'
  );
}

function submitReturn(soId) {
  const so = state.subOrders.find(s => s.id === soId);
  const it = so.items[0];
  const amt = Math.min(so.buyerPaid, Math.max(1000, Number(document.getElementById('retAmt').value) || it.unitPrice));
  so.status = 'ReturnInProgress';
  state.returns.unshift({
    id: state.nextIds.ret++, subOrderId: so.id, productId: it.productId, shopId: so.shopId,
    buyer: state.buyer.name, qty: 1, type: 'ReturnAndRefund',
    reason: document.getElementById('retReason').value.trim(), amount: amt, status: 'EscalatedToAdmin', resolvedBy: null
  });
  saveState();
  toast('Return request opened and escalated to Admin Console!', 'warn');
  renderAll();
  openOrdersModal();
}

// Buyer Account Modal (Addresses & Saved Payment Methods)
function openAccountModal() {
  const addrs = state.buyer.addresses.map(a => `
    <tr>
      <td><strong>${esc(a.label)}</strong> ${a.isDefault ? '<span class="badge ok">Default</span>' : ''}</td>
      <td>${esc(a.recipient)} • ${esc(a.phone)}<div class="muted">${esc(a.detail)}, ${esc(a.district)}, ${esc(a.province)}</div></td>
      <td class="right">${!a.isDefault ? `<button class="btn sm sec" onclick="setDefAddr(${a.id})">Set Default</button>` : ''}</td>
    </tr>`).join('');

  const pms = state.buyer.paymentMethods.filter(p => !p.isDeleted).map(p => `
    <tr>
      <td><strong>${esc(p.provider)}</strong> <span class="badge neutral">${esc(p.type)}</span> ${p.isDefault ? '<span class="badge ok">Default</span>' : ''}</td>
      <td class="mono">${esc(p.display)}</td>
      <td class="right"><button class="btn sm sec" onclick="softDeletePm(${p.id})">Remove</button></td>
    </tr>`).join('');

  openModal(
    `My Account — ${esc(state.buyer.name)} <code class="schema-tag">UserAddress / UserPaymentMethod</code>`,
    `<h3>Delivery Addresses (hard DELETE safe via snapshots)</h3>
     <table class="mt-8">${addrs}</table>
     <h3 class="mt-12">Saved Payment Methods (PCI-DSS tokenized, soft-deleted via <code>is_deleted</code>)</h3>
     <table class="mt-8">${pms}</table>`,
    `<button class="btn sec" onclick="closeModal()">Close</button>`,
    'wide'
  );
}
function setDefAddr(id) {
  state.buyer.addresses.forEach(a => a.isDefault = (a.id === id));
  saveState();
  openAccountModal();
}
function softDeletePm(id) {
  const pm = state.buyer.paymentMethods.find(p => p.id === id);
  if (pm) pm.isDeleted = true;
  saveState();
  toast('Payment method soft-deleted (is_deleted = 1).', 'ok');
  openAccountModal();
}

// ----------------------------------------------------------------------------
// Seller Center (Teal Theme, RLS Persona Simulation)
// ----------------------------------------------------------------------------
function changeSellerPersona(p) {
  state.ui.sellerPersona = p;
  if (p === 'tech_packer' && state.ui.sellerTab === 'wallet') state.ui.sellerTab = 'orders';
  saveState();
  renderSeller();
}

function switchSellerTab(tab) {
  const info = sellerPersonaInfo();
  if (tab === 'wallet' && !info.canWallet) {
    return toast('RLS Blocked: Packer role cannot access ShopWallet or ShopPayout (Owner/Finance only).', 'err');
  }
  state.ui.sellerTab = tab;
  saveState();
  renderSeller();
}

function renderSeller() {
  const info = sellerPersonaInfo();
  const shop = findShop(info.shopId);
  const myOrders = state.subOrders.filter(s => s.shopId === shop.id);
  const myProds = state.products.filter(p => p.shopId === shop.id);
  const pendingShip = myOrders.filter(s => ['Confirmed', 'Packed'].includes(s.status)).length;

  document.getElementById('sellerSubtitle').innerHTML =
    `Signed in as <strong>${esc(info.user)}</strong> (${esc(info.role)}) — scoped exclusively to <strong>${esc(shop.name)}</strong> via RLS.`;

  document.getElementById('sellerKpis').innerHTML = `
    <div class="kpi-card"><div class="k-lbl">Active Shop</div><div class="k-val" style="font-size:17px;">${esc(shop.name)}</div><div class="k-sub">${esc(shop.province)}</div></div>
    <div class="kpi-card"><div class="k-lbl">To Pack / Ship</div><div class="k-val">${pendingShip}</div><div class="k-sub">${myOrders.length} total SubOrders</div></div>
    <div class="kpi-card"><div class="k-lbl">Catalog Products</div><div class="k-val">${myProds.length}</div><div class="k-sub">${myProds.reduce((s,p)=>s+p.variants.length,0)} SKUs</div></div>
    <div class="kpi-card"><div class="k-lbl">Shop Wallet Balance</div><div class="k-val">${info.canWallet ? `₫${fmt(shop.walletBalance)}` : '🔒 Hidden'}</div><div class="k-sub">${info.canWallet ? esc(shop.bank) : 'Owner / Finance RLS only'}</div></div>`;

  document.querySelectorAll('#sellerSubnav button').forEach(b => {
    b.classList.toggle('active', b.dataset.stab === state.ui.sellerTab);
    b.classList.toggle('locked', b.dataset.stab === 'wallet' && !info.canWallet);
  });

  const el = document.getElementById('sellerContent');
  if (state.ui.sellerTab === 'orders') {
    el.innerHTML = `
      <div class="card">
        <div class="card-head"><h2>Orders &amp; Fulfillment <code class="schema-tag">Seller.vw_MyShopSubOrders</code></h2></div>
        <div class="table-wrap"><table>
          <thead><tr><th>SubOrder</th><th>Items</th><th>Buyer Paid</th><th>Net Payout (95%)</th><th>Status</th><th>Action</th></tr></thead>
          <tbody>
            ${myOrders.map(so => {
              let action = '<span class="muted">—</span>';
              if (so.status === 'Confirmed') action = `<button class="btn sm" onclick="advanceOrder(${so.id},'Packed')">Mark Packed</button>`;
              else if (so.status === 'Packed') action = `<button class="btn sm" onclick="advanceOrder(${so.id},'Shipped')">Ship parcel</button>`;
              else if (so.status === 'Shipped') action = `<button class="btn sm ok" onclick="advanceOrder(${so.id},'Delivered')">Mark Delivered</button>`;
              return `<tr>
                <td><strong>#${so.id}</strong><div class="muted">FO #${so.fullOrderId} • ${esc(so.shippingLabel)}</div></td>
                <td>${so.items.map(i => `${esc(i.title)} ×${i.qty}`).join('<br/>')}</td>
                <td>₫${fmt(so.buyerPaid)}</td>
                <td>₫${fmt(so.netPayout)}<div class="muted">${esc(so.settlement)}</div></td>
                <td>${statusBadge(so.status)}</td>
                <td>${action}</td>
              </tr>`;
            }).join('') || '<tr><td colspan="6" class="empty-state">No SubOrders for this shop.</td></tr>'}
          </tbody>
        </table></div>
      </div>`;
  } else if (state.ui.sellerTab === 'products') {
    const myReviews = state.reviews.filter(r => myProds.some(p => p.id === r.productId) && !r.hidden);
    const canCrud = info.role === 'Owner';
    el.innerHTML = `
      <div class="card">
        <div class="card-head">
          <h2>Products &amp; SKUs <code class="schema-tag">Catalog.Product / ProductVariant / FlashSaleItem</code></h2>
          <div class="flex-gap">
            <button class="btn sm" ${canCrud ? '' : 'disabled'} onclick="openProductEditorModal(null)">+ Add Product</button>
            <button class="btn sm sec" onclick="openNominateFlashModal(${shop.id})">⚡ Nominate SKU to Flash Sale</button>
          </div>
        </div>
        ${!canCrud ? '<div class="alert warn">Read-only catalog mode for <strong>Packer</strong> role. Switch persona to <strong>Owner</strong> to Create, Edit, Hide, or Delete products (FR-07).</div>' : ''}
        <div class="table-wrap"><table>
          <thead><tr><th>Product / Status</th><th>SKU Variants</th><th>Price</th><th>Stock</th><th>Flash</th><th>Actions</th></tr></thead>
          <tbody>
            ${myProds.map(p => {
              const firstVar = p.variants[0];
              const isPub = p.status === 'Active';
              const rows = p.variants.map((v, idx) => {
                const fl = state.flashItems.find(f => f.variantId === v.id);
                return `<tr>
                  ${idx === 0 ? `<td rowspan="${p.variants.length}" style="vertical-align:top;min-width:210px;">
                    <strong>${esc(p.title)}</strong>
                    <div class="muted">${esc(p.brand)} &bull; ${esc(state.categories.find(c=>c.id===p.categoryId)?.name || '')}</div>
                    <div class="mt-8">${statusBadge(p.status)}</div>
                    ${canCrud ? `<div class="flex-gap mt-8">
                      <button class="btn sm sec" onclick="openProductEditorModal(${p.id})">Edit</button>
                      <button class="btn sm sec" onclick="toggleProductStatus(${p.id})">${isPub ? 'Hide' : 'Publish'}</button>
                      <button class="btn sm danger" onclick="deleteSellerProduct(${p.id})">Delete</button>
                    </div>` : ''}
                  </td>` : ''}
                  <td><span class="mono">${esc(v.sku)}</span><div class="muted">${esc(v.combo)}</div></td>
                  <td>₫${fmt(v.salePrice)}${v.basePrice > v.salePrice ? `<div class="muted" style="text-decoration:line-through;">₫${fmt(v.basePrice)}</div>` : ''}</td>
                  <td>${v.stock}</td>
                  <td>${fl ? `${statusBadge(fl.status)} (₫${fmt(fl.flashPrice)})` : '<span class="muted">—</span>'}</td>
                  <td><button class="btn sm sec" onclick="restockSku(${v.id})">+10 Stock</button></td>
                </tr>`;
              }).join('');
              return rows;
            }).join('') || '<tr><td colspan="6" class="empty-state">No products yet. Click "+ Add Product" to create one.</td></tr>'}
          </tbody>
        </table></div>
      </div>
      <div class="card">
        <div class="card-head"><h2>Customer Reviews</h2></div>
        ${myReviews.map(r => {
          const p = findProduct(r.productId);
          return `<div class="review-item">
            <div class="flex-gap" style="justify-content:space-between;">
              <span><strong>${esc(p.title)}</strong> — ${esc(r.buyer)} <span class="stars">${'★'.repeat(r.rating)}</span></span>
              ${!r.sellerReply ? `<button class="btn sm sec" onclick="replyReview(${r.id})">Reply</button>` : '<span class="badge ok">Replied</span>'}
            </div>
            <div class="mt-8">${esc(r.comment)}</div>
            ${r.sellerReply ? `<div class="reply-box">${esc(r.sellerReply)}</div>` : ''}
          </div>`;
        }).join('') || '<div class="muted">No reviews yet.</div>'}
      </div>`;
  } else if (state.ui.sellerTab === 'vouchers') {
    const myV = state.vouchers.filter(v => v.shopId === shop.id);
    el.innerHTML = `
      <div class="card">
        <div class="card-head"><h2>Create Shop Voucher <code class="schema-tag">Promotion.Voucher (issue_shop_id)</code></h2></div>
        <div class="form-grid">
          <div class="field"><label>Code</label><input id="svCode" class="input" placeholder="e.g. FLASH25K" /></div>
          <div class="field"><label>Fixed Discount (VND)</label><input id="svVal" type="number" class="input" value="25000" /></div>
          <div class="field"><label>Min Spend (VND)</label><input id="svMin" type="number" class="input" value="200000" /></div>
          <div class="field"><label>&nbsp;</label><button class="btn" onclick="createShopVoucher(${shop.id})">+ Issue Voucher</button></div>
        </div>
      </div>
      <div class="card">
        <h3>Active Shop Vouchers</h3>
        <div class="table-wrap mt-8"><table>
          <thead><tr><th>Code</th><th>Mode</th><th>Value</th><th>Min Spend</th><th>Used / Quota</th></tr></thead>
          <tbody>${myV.map(v => `<tr><td class="mono"><strong>${esc(v.code)}</strong></td><td>${v.mode}</td><td>${v.mode==='Percentage'?v.value+'%':'₫'+fmt(v.value)}</td><td>₫${fmt(v.minSpend)}</td><td>${v.used} / ${v.quota}</td></tr>`).join('') || '<tr><td colspan="5" class="muted">No shop vouchers yet.</td></tr>'}</tbody>
        </table></div>
      </div>`;
  } else if (state.ui.sellerTab === 'wallet') {
    const myPayouts = state.payouts.filter(p => p.shopId === shop.id);
    el.innerHTML = `
      <div class="card">
        <div class="card-head"><h2>Request Bank Payout <code class="schema-tag">Seller.ShopWallet / ShopPayout</code></h2></div>
        <div class="alert info">Available Balance: <strong>₫${fmt(shop.walletBalance)}</strong> &bull; Payout Bank: <strong>${esc(shop.bank)}</strong> (${esc(shop.holder)})</div>
        <div class="flex-gap">
          <input id="payoutAmt" type="number" class="input" value="200000" min="50000" style="width:180px;" />
          <button class="btn" onclick="requestSellerPayout(${shop.id},'${esc(info.user)}')">Request Withdrawal</button>
        </div>
      </div>
      <div class="card">
        <h3>Payout History</h3>
        <div class="table-wrap mt-8"><table>
          <thead><tr><th>ID</th><th>Requested By</th><th>Amount</th><th>Bank Snapshot</th><th>Status</th><th>Transfer Ref</th></tr></thead>
          <tbody>${myPayouts.map(p => `<tr><td>#${p.id}</td><td class="mono">${esc(p.requestedBy)}</td><td>₫${fmt(p.amount)}</td><td>${esc(p.bank)}</td><td>${statusBadge(p.status)}</td><td class="mono">${esc(p.ref || '—')}</td></tr>`).join('') || '<tr><td colspan="6" class="muted">No payout requests yet.</td></tr>'}</tbody>
        </table></div>
      </div>`;
  }
}

function advanceOrder(soId, nextStatus) {
  const so = state.subOrders.find(s => s.id === soId);
  so.status = nextStatus;
  if (nextStatus === 'Shipped' && !so.tracking) so.tracking = `SPX-VN-${Math.floor(1000 + Math.random() * 9000)}`;
  saveState();
  toast(`SubOrder #${soId} → ${nextStatus}`, 'ok');
  renderSeller();
}
function restockSku(variantId) {
  const info = findVariant(variantId);
  info.variant.stock += 10;
  saveState();
  toast(`Restocked ${info.variant.sku} (+10 units).`, 'ok');
  renderSeller();
}

// ----------------------------------------------------------------------------
// Seller Product & SKU CRUD (FR-07)
// ----------------------------------------------------------------------------
let prodEditorDraft = null;

function openProductEditorModal(productId = null) {
  const info = sellerPersonaInfo();
  if (info.role !== 'Owner') return toast('Only Owner can create or edit products.', 'err');
  const existing = productId ? findProduct(productId) : null;
  const leafCats = state.categories.filter(c => c.parentId !== null);
  prodEditorDraft = existing
    ? {
        id: existing.id,
        shopId: existing.shopId,
        title: existing.title,
        brand: existing.brand,
        categoryId: existing.categoryId,
        status: existing.status,
        artKind: existing.art[0],
        desc: existing.desc,
        variants: existing.variants.map(v => ({ ...v }))
      }
    : {
        id: null,
        shopId: info.shopId,
        title: '',
        brand: '',
        categoryId: leafCats[0]?.id || 2,
        status: 'Active',
        artKind: 'phone',
        desc: '',
        variants: [{ id: null, sku: '', combo: 'Standard', basePrice: 250000, salePrice: 199000, stock: 20, weight: 500 }]
      };
  renderProductEditorModal();
}

function syncEditorDraftFromDom() {
  if (!prodEditorDraft) return;
  const t = document.getElementById('peTitle');
  if (!t) return;
  prodEditorDraft.title = t.value;
  prodEditorDraft.brand = document.getElementById('peBrand').value;
  prodEditorDraft.categoryId = Number(document.getElementById('peCat').value);
  prodEditorDraft.status = document.getElementById('peStatus').value;
  prodEditorDraft.artKind = document.getElementById('peArt').value;
  prodEditorDraft.desc = document.getElementById('peDesc').value;
  prodEditorDraft.variants.forEach((v, i) => {
    const skuEl = document.getElementById(`peSku_${i}`);
    if (!skuEl) return;
    v.sku = skuEl.value;
    v.combo = document.getElementById(`peCombo_${i}`).value;
    v.basePrice = Number(document.getElementById(`peBase_${i}`).value);
    v.salePrice = Number(document.getElementById(`peSale_${i}`).value);
    v.stock = Number(document.getElementById(`peStock_${i}`).value);
    v.weight = Number(document.getElementById(`peWeight_${i}`).value);
  });
}

function addEditorSkuRow() {
  syncEditorDraftFromDom();
  prodEditorDraft.variants.push({ id: null, sku: '', combo: '', basePrice: 250000, salePrice: 199000, stock: 10, weight: 500 });
  renderProductEditorModal();
}

function removeEditorSkuRow(idx) {
  syncEditorDraftFromDom();
  if (prodEditorDraft.variants.length <= 1) return toast('A product must have at least 1 SKU variant (BR-03).', 'warn');
  prodEditorDraft.variants.splice(idx, 1);
  renderProductEditorModal();
}

function renderProductEditorModal() {
  const d = prodEditorDraft;
  const leafCats = state.categories.filter(c => c.parentId !== null);
  const artOpts = ['phone', 'laptop', 'earbuds', 'hoodie', 'tee', 'sneaker', 'kettle', 'cups'];
  const skuRows = d.variants.map((v, i) => `
    <tr>
      <td><input id="peSku_${i}" class="input mono" value="${esc(v.sku)}" placeholder="SKU-001" /></td>
      <td><input id="peCombo_${i}" class="input" value="${esc(v.combo)}" placeholder="Black / 256GB" /></td>
      <td><input id="peBase_${i}" class="input" type="number" min="0" value="${v.basePrice}" style="width:110px;" /></td>
      <td><input id="peSale_${i}" class="input" type="number" min="0" value="${v.salePrice}" style="width:110px;" /></td>
      <td><input id="peStock_${i}" class="input" type="number" min="0" value="${v.stock}" style="width:76px;" /></td>
      <td><input id="peWeight_${i}" class="input" type="number" min="1" value="${v.weight}" style="width:80px;" /></td>
      <td><button class="btn sm sec" onclick="removeEditorSkuRow(${i})" title="Remove SKU">✕</button></td>
    </tr>`).join('');

  openModal(
    `${d.id ? 'Edit' : 'Create'} Product <code class="schema-tag">Catalog.Product / ProductVariant</code>`,
    `<div id="peErr"></div>
     <div class="form-grid">
       <div class="field" style="grid-column:span 2;"><label>Product Title *</label><input id="peTitle" class="input" value="${esc(d.title)}" placeholder="e.g. Studio Wireless Headphones" /></div>
       <div class="field"><label>Brand</label><input id="peBrand" class="input" value="${esc(d.brand)}" placeholder="e.g. TechZone" /></div>
       <div class="field"><label>Category</label><select id="peCat" class="input">${leafCats.map(c => `<option value="${c.id}" ${c.id===d.categoryId?'selected':''}>${esc(c.name)}</option>`).join('')}</select></div>
       <div class="field"><label>Status</label><select id="peStatus" class="input">${['Active','Draft','Hidden'].map(s => `<option value="${s}" ${s===d.status?'selected':''}>${s}</option>`).join('')}</select></div>
       <div class="field"><label>Artwork Icon</label><select id="peArt" class="input">${artOpts.map(a => `<option value="${a}" ${a===d.artKind?'selected':''}>${a}</option>`).join('')}</select></div>
     </div>
     <div class="field mt-8"><label>Description</label><textarea id="peDesc" class="input" rows="2" placeholder="Short product overview...">${esc(d.desc)}</textarea></div>
     <div class="card-head mt-12">
       <h3>SKU Variants <code class="schema-tag">UNIQUE (product_id, sku_code)</code></h3>
       <button class="btn sm sec" onclick="addEditorSkuRow()">+ Add SKU Variant</button>
     </div>
     <div class="table-wrap"><table>
       <thead><tr><th>SKU Code *</th><th>Option Combo</th><th>Base Price</th><th>Sale Price</th><th>Stock</th><th>Weight (g)</th><th></th></tr></thead>
       <tbody>${skuRows}</tbody>
     </table></div>
     <div class="muted mt-8">Enforces <code>sale_price &le; base_price</code>, <code>weight_grams &gt; 0</code>, <code>stock &ge; 0</code>, and unique SKU codes per product.</div>`,
    `<button class="btn sec" onclick="closeModal()">Cancel</button><button class="btn" onclick="saveProductEditor()">${d.id ? 'Save Changes' : 'Create Product'}</button>`,
    'wide'
  );
}

function saveProductEditor() {
  syncEditorDraftFromDom();
  const d = prodEditorDraft;
  const errEl = document.getElementById('peErr');
  const fail = (msg) => { errEl.innerHTML = `<div class="alert err">${esc(msg)}</div>`; };

  if (!d.title.trim()) return fail('Product title is required.');
  if (!d.variants.length) return fail('At least one SKU variant is required (BR-03).');

  const seenSkus = new Set();
  for (const v of d.variants) {
    const sku = (v.sku || '').trim().toUpperCase();
    if (!sku) return fail('Every SKU row must have a SKU Code.');
    if (seenSkus.has(sku)) return fail(`Duplicate SKU Code "${sku}" (violates UX_ProductVariant_Sku).`);
    seenSkus.add(sku);
    if (isNaN(v.basePrice) || v.basePrice < 0) return fail(`SKU ${sku}: base_price must be >= 0.`);
    if (isNaN(v.salePrice) || v.salePrice < 0 || v.salePrice > v.basePrice) return fail(`SKU ${sku}: sale_price must be between 0 and base_price (CK_ProductVariant_SalePrice).`);
    if (isNaN(v.stock) || v.stock < 0) return fail(`SKU ${sku}: stock must be >= 0.`);
    if (isNaN(v.weight) || v.weight <= 0) return fail(`SKU ${sku}: weight_grams must be > 0 (CK_ProductVariant_Weight).`);
  }

  const artPalette = {
    phone: ['phone', '#dbeafe', '#60a5fa', '#38bdf8'],
    laptop: ['laptop', '#e0e7ff', '#818cf8', '#a5b4fc'],
    earbuds: ['earbuds', '#f1f5f9', '#cbd5e1', '#0ea5e9'],
    hoodie: ['hoodie', '#ccfbf1', '#5eead4', '#2dd4bf'],
    tee: ['tee', '#f8fafc', '#e2e8f0', '#64748b'],
    sneaker: ['sneaker', '#fee2e2', '#fca5a5', '#ee4d2d'],
    kettle: ['kettle', '#fef3c7', '#fcd34d', '#f59e0b'],
    cups: ['cups', '#ffedd5', '#fdba74', '#ea580c']
  };

  const normVariants = d.variants.map(v => ({
    id: v.id || state.nextIds.variant++,
    sku: v.sku.trim().toUpperCase(),
    combo: (v.combo || 'Standard').trim(),
    basePrice: Math.round(v.basePrice),
    salePrice: Math.round(v.salePrice),
    stock: Math.round(v.stock),
    weight: Math.round(v.weight)
  }));

  const comboParts = normVariants.map(v => v.combo.split(' / ').map(s => s.trim()));
  const axisCount = Math.max(1, ...comboParts.map(p => p.length));
  const axes = Array.from({ length: axisCount }, (_, i) => ({
    name: axisCount === 1 ? 'Option' : `Option ${i + 1}`,
    values: [...new Set(comboParts.map(p => p[i] || p[0] || 'Standard'))]
  }));

  if (d.id) {
    const prod = findProduct(d.id);
    prod.title = d.title.trim();
    prod.brand = d.brand.trim() || 'Generic';
    prod.categoryId = d.categoryId;
    prod.status = d.status;
    prod.art = artPalette[d.artKind] || artPalette.phone;
    prod.desc = d.desc.trim() || prod.title;
    prod.variants = normVariants;
    prod.axes = axes;
    toast(`Updated "${prod.title}" (${normVariants.length} SKU${normVariants.length > 1 ? 's' : ''}).`, 'ok');
  } else {
    const newProd = {
      id: state.nextIds.product++,
      shopId: d.shopId,
      categoryId: d.categoryId,
      title: d.title.trim(),
      brand: d.brand.trim() || 'Generic',
      art: artPalette[d.artKind] || artPalette.phone,
      sold: 0,
      status: d.status,
      desc: d.desc.trim() || d.title.trim(),
      specs: { Brand: d.brand.trim() || 'Generic', Variants: `${normVariants.length} SKU(s)` },
      axes,
      variants: normVariants
    };
    state.products.unshift(newProd);
    toast(`Created "${newProd.title}"! ${newProd.status === 'Active' ? 'Now live in Buyer Storefront.' : `Saved as ${newProd.status}.`}`, 'ok');
  }

  saveState();
  closeModal();
  renderAll();
}

function toggleProductStatus(productId) {
  const prod = findProduct(productId);
  if (!prod) return;
  prod.status = prod.status === 'Active' ? 'Hidden' : 'Active';
  saveState();
  toast(`"${prod.title}" is now ${prod.status}.`, 'info');
  renderAll();
}

function deleteSellerProduct(productId) {
  const prod = findProduct(productId);
  if (!prod) return;
  const hasOrders = state.subOrders.some(so => so.items.some(it => it.productId === productId));
  if (hasOrders) {
    toast(`FK Protected (NO ACTION): "${prod.title}" has historical orders — click Hide instead.`, 'err');
    return;
  }
  const vIds = new Set(prod.variants.map(v => v.id));
  state.cart = state.cart.filter(c => !vIds.has(c.variantId));
  state.flashItems = state.flashItems.filter(f => f.productId !== productId);
  state.reviews = state.reviews.filter(r => r.productId !== productId);
  state.products = state.products.filter(p => p.id !== productId);
  saveState();
  toast(`Deleted "${prod.title}".`, 'ok');
  renderAll();
}
function replyReview(reviewId) {
  const r = state.reviews.find(x => x.id === reviewId);
  r.sellerReply = 'Thank you for your review! We appreciate your support.';
  saveState();
  toast('Seller reply saved.', 'ok');
  renderSeller();
}
function openNominateFlashModal(shopId) {
  const mySkus = state.products.filter(p => p.shopId === shopId).flatMap(p => p.variants.map(v => ({ p, v })));
  openModal(
    `Nominate SKU to Flash Sale <code class="schema-tag">Promotion.FlashSaleItem</code>`,
    `<div class="field"><label>SKU</label><select id="nomSku" class="input">${mySkus.map(x => `<option value="${x.v.id}">${esc(x.p.title)} — ${esc(x.v.combo)} (₫${fmt(x.v.salePrice)})</option>`).join('')}</select></div>
     <div class="form-grid mt-8">
       <div class="field"><label>Flash Price (VND)</label><input id="nomPrice" type="number" class="input" value="399000" /></div>
       <div class="field"><label>Allocated Stock</label><input id="nomStock" type="number" class="input" value="10" /></div>
     </div>
     <div class="alert info mt-8">Starts as <strong>Pending</strong> until approved in the <strong>Admin Console → Flash Sales</strong> tab.</div>`,
    `<button class="btn sec" onclick="closeModal()">Cancel</button><button class="btn" onclick="submitNomination(${shopId})">Submit Nomination</button>`,
    'narrow'
  );
}
function submitNomination(shopId) {
  const vid = Number(document.getElementById('nomSku').value);
  const info = findVariant(vid);
  const price = Math.max(1000, Number(document.getElementById('nomPrice').value) || 399000);
  const alloc = Math.max(1, Number(document.getElementById('nomStock').value) || 10);
  state.flashItems.push({ id: state.nextIds.flash++, variantId: vid, productId: info.product.id, shopId, flashPrice: price, allocated: alloc, sold: 0, limitPerUser: 1, status: 'Pending' });
  saveState();
  closeModal();
  toast('Nominated SKU! Awaiting Admin approval.', 'ok');
  renderSeller();
}
function createShopVoucher(shopId) {
  const code = (document.getElementById('svCode').value || 'SHOP25K').trim().toUpperCase();
  const val = Math.max(1000, Number(document.getElementById('svVal').value) || 25000);
  const min = Math.max(0, Number(document.getElementById('svMin').value) || 0);
  state.vouchers.push({ id: state.nextIds.voucher++, code, shopId, mode: 'FixedAmount', value: val, maxCap: null, minSpend: min, quota: 100, used: 0, limitPerUser: 1 });
  saveState();
  toast(`Shop voucher ${code} created! Buyers can claim it now.`, 'ok');
  renderSeller();
}
function requestSellerPayout(shopId, user) {
  const shop = findShop(shopId);
  const amt = Math.max(0, Number(document.getElementById('payoutAmt').value) || 0);
  if (amt <= 0 || amt > shop.walletBalance) return toast('Insufficient wallet balance or invalid amount.', 'err');
  shop.walletBalance -= amt;
  state.payouts.unshift({ id: state.nextIds.payout++, shopId, requestedBy: user, amount: amt, bank: shop.bank, status: 'Requested', ref: null, reviewedBy: null, requestedAt: new Date().toISOString().slice(0, 16).replace('T', ' ') });
  saveState();
  toast(`Payout of ₫${fmt(amt)} requested! Sent to Admin approval queue.`, 'ok');
  renderSeller();
}

// ----------------------------------------------------------------------------
// Platform Admin Console (Indigo Theme)
// ----------------------------------------------------------------------------
function changeAdminRole(role) { state.ui.adminRole = role; saveState(); renderAdmin(); }
function switchAdminTab(tab) { state.ui.adminTab = tab; saveState(); renderAdmin(); }

function renderAdmin() {
  const pKyc = state.kycQueue.filter(k => k.status === 'Pending').length;
  const pFlash = state.flashItems.filter(f => f.status === 'Pending').length;
  const pPayout = state.payouts.filter(p => p.status === 'Requested').length;
  const pDispute = state.returns.filter(r => r.status === 'EscalatedToAdmin').length;

  document.getElementById('badgeKyc').textContent = pKyc;
  document.getElementById('badgeFlash').textContent = pFlash;
  document.getElementById('badgePayout').textContent = pPayout;
  document.getElementById('badgeDispute').textContent = pDispute;

  const gmv = state.subOrders.reduce((s, o) => s + o.merchSubtotal, 0);
  document.getElementById('adminKpis').innerHTML = `
    <div class="kpi-card"><div class="k-lbl">Total Platform GMV</div><div class="k-val">₫${fmt(gmv)}</div><div class="k-sub">${state.subOrders.length} SubOrders</div></div>
    <div class="kpi-card"><div class="k-lbl">Pending KYC Reviews</div><div class="k-val">${pKyc}</div><div class="k-sub">UserPersonalInfo</div></div>
    <div class="kpi-card"><div class="k-lbl">Pending Flash Approvals</div><div class="k-val">${pFlash}</div><div class="k-sub">FlashSaleItem</div></div>
    <div class="kpi-card"><div class="k-lbl">Payout &amp; Dispute Queue</div><div class="k-val">${pPayout + pDispute}</div><div class="k-sub">${pPayout} payouts • ${pDispute} disputes</div></div>`;

  document.querySelectorAll('#adminSubnav button').forEach(b => b.classList.toggle('active', b.dataset.atab === state.ui.adminTab));
  const el = document.getElementById('adminContent');

  if (state.ui.adminTab === 'kyc') {
    el.innerHTML = `
      <div class="card">
        <div class="card-head"><h2>Seller KYC &amp; Shop Activation Queue <code class="schema-tag">UserPersonalInfo.verified_by_admin_id</code></h2></div>
        <div class="queue-grid">
          ${state.kycQueue.map(k => `
            <div class="queue-card">
              <div class="qc-top"><div class="qc-title">${esc(k.shopName)}</div>${statusBadge(k.status)}</div>
              <div class="qc-meta">Applicant: <strong>${esc(k.legalName)}</strong> &bull; ${esc(k.idType)} <span class="mono">${esc(k.idNumber)}</span><br/>Submitted: ${esc(k.submittedAt)}${k.verifiedBy ? ` • Reviewed by ${esc(k.verifiedBy)}` : ''}</div>
              <div class="qc-actions">
                ${k.status === 'Pending' ? `<button class="btn sm ok" onclick="decideKyc(${k.id},'Verified')">Verify &amp; Activate Shop</button><button class="btn sm danger" onclick="decideKyc(${k.id},'Rejected')">Reject</button>` : '<span class="muted">Decision recorded</span>'}
              </div>
            </div>`).join('')}
        </div>
      </div>`;
  } else if (state.ui.adminTab === 'promos') {
    el.innerHTML = `
      <div class="card">
        <div class="card-head"><h2>Flash Sale Item Nominations <code class="schema-tag">Promotion.FlashSaleItem</code></h2></div>
        <div class="table-wrap"><table>
          <thead><tr><th>Product / SKU</th><th>Shop</th><th>Flash Price</th><th>Allocated</th><th>Status</th><th>Action</th></tr></thead>
          <tbody>
            ${state.flashItems.map(f => {
              const info = findVariant(f.variantId);
              const shop = findShop(f.shopId);
              return `<tr>
                <td><strong>${esc(info.product.title)}</strong><div class="muted">${esc(info.variant.combo)}</div></td>
                <td>${esc(shop.name)}</td>
                <td>₫${fmt(f.flashPrice)} <span class="prod-old">₫${fmt(info.variant.basePrice)}</span></td>
                <td>${f.sold} / ${f.allocated}</td>
                <td>${statusBadge(f.status)}</td>
                <td>${f.status === 'Pending' ? `<button class="btn sm ok" onclick="decideFlash(${f.id},'Approved')">Approve</button> <button class="btn sm danger" onclick="decideFlash(${f.id},'Rejected')">Reject</button>` : '<span class="muted">Reviewed</span>'}</td>
              </tr>`;
            }).join('')}
          </tbody>
        </table></div>
      </div>
      <div class="card">
        <div class="card-head"><h2>Launch Platform Voucher <code class="schema-tag">Promotion.Voucher (created_by_admin_id)</code></h2></div>
        <div class="form-grid">
          <div class="field"><label>Code</label><input id="pvCode" class="input" placeholder="e.g. MEGA100K" /></div>
          <div class="field"><label>Fixed Discount (VND)</label><input id="pvVal" type="number" class="input" value="100000" /></div>
          <div class="field"><label>Min Spend (VND)</label><input id="pvMin" type="number" class="input" value="500000" /></div>
          <div class="field"><label>&nbsp;</label><button class="btn" onclick="createPlatformVoucher()">+ Launch Voucher</button></div>
        </div>
      </div>`;
  } else if (state.ui.adminTab === 'payouts') {
    el.innerHTML = `
      <div class="card">
        <div class="card-head"><h2>Seller Payout Approval Queue <code class="schema-tag">Seller.ShopPayout.reviewed_by_admin_id</code></h2></div>
        <div class="table-wrap"><table>
          <thead><tr><th>Payout</th><th>Shop / Requester</th><th>Amount</th><th>Bank</th><th>Status</th><th>Action</th></tr></thead>
          <tbody>
            ${state.payouts.map(p => {
              const shop = findShop(p.shopId);
              return `<tr>
                <td>#${p.id}</td>
                <td><strong>${esc(shop.name)}</strong><div class="muted">by ${esc(p.requestedBy)}</div></td>
                <td><strong>₫${fmt(p.amount)}</strong></td>
                <td class="mono">${esc(p.bank)}</td>
                <td>${statusBadge(p.status)}${p.ref ? `<div class="muted mono">${esc(p.ref)}</div>` : ''}</td>
                <td>${p.status === 'Requested' ? `<button class="btn sm ok" onclick="decidePayout(${p.id},'Transferred')">Approve &amp; Transfer</button> <button class="btn sm danger" onclick="decidePayout(${p.id},'Rejected')">Reject</button>` : `<span class="muted">${esc(p.reviewedBy || '')}</span>`}</td>
              </tr>`;
            }).join('')}
          </tbody>
        </table></div>
      </div>`;
  } else if (state.ui.adminTab === 'disputes') {
    el.innerHTML = `
      <div class="card">
        <div class="card-head"><h2>Escalated Return Disputes <code class="schema-tag">ReturnRequest.arbitrated_by_admin_id</code></h2></div>
        <div class="queue-grid">
          ${state.returns.map(r => {
            const p = findProduct(r.productId);
            const shop = findShop(r.shopId);
            return `<div class="queue-card">
              <div class="qc-top"><div class="qc-title">Return #${r.id} — ${esc(p.title)}</div>${statusBadge(r.status)}</div>
              <div class="qc-meta">Shop: <strong>${esc(shop.name)}</strong> &bull; Buyer: ${esc(r.buyer)}<br/>Reason: ${esc(r.reason)}<br/>Requested Refund: <strong>₫${fmt(r.amount)}</strong></div>
              <div class="qc-actions">
                ${r.status === 'EscalatedToAdmin' ? `<button class="btn sm ok" onclick="decideReturn(${r.id},'Approved')">Approve Refund</button><button class="btn sm danger" onclick="decideReturn(${r.id},'Rejected')">Reject Claim</button>` : `<span class="muted">Resolved by ${esc(r.resolvedBy || 'Admin')}</span>`}
              </div>
            </div>`;
          }).join('')}
        </div>
      </div>
      <div class="card">
        <div class="card-head"><h2>Review Moderation <code class="schema-tag">Ordering.Review.is_hidden_by_admin</code></h2></div>
        <div class="table-wrap"><table>
          <thead><tr><th>Product</th><th>Buyer</th><th>Rating</th><th>Comment</th><th>Visibility</th><th>Action</th></tr></thead>
          <tbody>
            ${state.reviews.map(r => {
              const p = findProduct(r.productId);
              return `<tr><td>${esc(p.title)}</td><td>${esc(r.buyer)}</td><td><span class="stars">${'★'.repeat(r.rating)}</span></td><td>${esc(r.comment)}</td><td>${r.hidden ? '<span class="badge err">Hidden</span>' : '<span class="badge ok">Visible</span>'}</td><td><button class="btn sm sec" onclick="toggleHideReview(${r.id})">${r.hidden ? 'Restore' : 'Hide'}</button></td></tr>`;
            }).join('')}
          </tbody>
        </table></div>
      </div>
      <div class="card">
        <div class="card-head"><h2>Shipping Method Rate Cards <code class="schema-tag">Ordering.ShippingMethod</code></h2></div>
        <div class="table-wrap"><table>
          <thead><tr><th>Carrier</th><th>Tier</th><th>Base Fee</th><th>Per Kg</th><th>Max Weight</th><th>Supports COD</th></tr></thead>
          <tbody>
            ${state.shippingMethods.map(m => `<tr><td><strong>${m.carrier}</strong></td><td>${m.tier}</td><td>₫${fmt(m.baseFee)}</td><td>₫${fmt(m.feePerKg)}</td><td>${fmt(m.maxWeight)}g</td><td>${m.supportsCod ? '<span class="badge ok">Yes</span>' : '<span class="badge err">No</span>'}</td></tr>`).join('')}
          </tbody>
        </table></div>
      </div>`;
  }
}

function decideKyc(id, status) {
  const k = state.kycQueue.find(x => x.id === id);
  k.status = status; k.verifiedBy = state.ui.adminRole;
  const shop = findShop(k.shopId);
  if (shop) shop.status = status === 'Verified' ? 'Active' : 'Suspended';
  saveState();
  toast(`${k.shopName} KYC ${status}!`, status === 'Verified' ? 'ok' : 'warn');
  renderAdmin();
}
function decideFlash(id, status) {
  const f = state.flashItems.find(x => x.id === id);
  f.status = status;
  saveState();
  toast(`Flash sale nomination ${status}! ${status === 'Approved' ? 'Now live in Buyer Storefront.' : ''}`, status === 'Approved' ? 'ok' : 'warn');
  renderAdmin();
}
function createPlatformVoucher() {
  const code = (document.getElementById('pvCode').value || 'MEGA100K').trim().toUpperCase();
  const val = Math.max(1000, Number(document.getElementById('pvVal').value) || 100000);
  const min = Math.max(0, Number(document.getElementById('pvMin').value) || 0);
  state.vouchers.push({ id: state.nextIds.voucher++, code, shopId: null, mode: 'FixedAmount', value: val, maxCap: null, minSpend: min, quota: 500, used: 0, limitPerUser: 1 });
  saveState();
  toast(`Platform voucher ${code} launched!`, 'ok');
  renderAdmin();
}
function decidePayout(id, status) {
  const p = state.payouts.find(x => x.id === id);
  p.status = status; p.reviewedBy = state.ui.adminRole;
  if (status === 'Transferred') p.ref = `VCB-TXN-${Math.floor(100000 + Math.random() * 900000)}`;
  else { const shop = findShop(p.shopId); if (shop) shop.walletBalance += p.amount; }
  saveState();
  toast(`Payout #${id} ${status}!`, status === 'Transferred' ? 'ok' : 'warn');
  renderAdmin();
}
function decideReturn(id, status) {
  const r = state.returns.find(x => x.id === id);
  r.status = status; r.resolvedBy = state.ui.adminRole;
  const so = state.subOrders.find(s => s.id === r.subOrderId);
  if (so) so.status = status === 'Approved' ? 'Refunded' : 'Completed';
  saveState();
  toast(`Return #${id} ${status}!`, status === 'Approved' ? 'ok' : 'warn');
  renderAdmin();
}
function toggleHideReview(id) {
  const r = state.reviews.find(x => x.id === id);
  r.hidden = !r.hidden;
  saveState();
  toast(`Review ${r.hidden ? 'hidden from' : 'restored to'} product ratings.`, 'info');
  renderAll();
}

// ----------------------------------------------------------------------------
// Flash Sale Countdown & Init
// ----------------------------------------------------------------------------
let secsLeft = 4 * 3600 + 28 * 60 + 19;
setInterval(() => {
  if (secsLeft > 0) secsLeft--;
  const h = String(Math.floor(secsLeft / 3600)).padStart(2, '0');
  const m = String(Math.floor((secsLeft % 3600) / 60)).padStart(2, '0');
  const s = String(secsLeft % 60).padStart(2, '0');
  const ch = document.getElementById('cdH'), cm = document.getElementById('cdM'), cs = document.getElementById('cdS');
  if (ch) { ch.textContent = h; cm.textContent = m; cs.textContent = s; }
}, 1000);

function renderAll() {
  renderBuyer();
  renderSeller();
  renderAdmin();
}

document.getElementById('sellerPersonaSelect').value = state.ui.sellerPersona;
document.getElementById('adminRoleSelect').value = state.ui.adminRole;
switchPortal(state.ui.portal || 'buyer');
