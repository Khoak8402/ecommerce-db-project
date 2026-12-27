# ShopHub frontend (Phase 4)

React + TypeScript + Vite + Tailwind CSS client for the FastAPI backend in `backend/`.

## Run

Start the backend on `:8001` first (see `backend/README.md`), then:

```powershell
cd frontend
npm install
npm run dev
```

Open http://localhost:5173. To use another API address, copy `.env.example` to `.env.local` and edit `VITE_API_BASE_URL`.

`npm run build` type-checks and builds; `npm run lint` runs oxlint.

## Status

| Portal | Route | Status |
| :--- | :--- | :--- |
| Shared: persona switcher, schema badges, live SQL trace | all | Done |
| Buyer storefront | `/` | Done |
| Seller Center | `/seller` | Done |
| Admin Console | `/admin` | Done |

## Structure

- `src/api/`: fetch client (persona headers, `{ data, trace }` envelope, errors), response types, trace log
- `src/context/`: current persona and toasts
- `src/lib/`: `useApi` / `useAction` hooks, formatting, voucher text, checkout price preview
- `src/components/`: shared UI
- `src/portals/<portal>/`: pages for each portal

## Known limits

- The search API has no category-attribute filter and returns no total, so there is no RAM/fabric facet and the list uses "Show more".
- The project has no image files. `ProductArt` draws an illustration for each `*_img_key`.
- `src/portals/seller/staff.ts` lists which staff roles can use each action, only to hide buttons. SQL Server and the API enforce the rules, so update the list if they change.
- `src/portals/admin/access.ts` lists which admin role opens each page, only for the menu locks. A locked page still calls the API and shows SQL Server's permission error (229).
- The Admin API has no edit or delete for attributes, no edit for vouchers, and lists at most 100 products.
- Saved product options can't be renamed or removed: `Catalog.usp_SaveProductWithVariants` never deletes option groups or values.
- `src/lib/pricing.ts` previews the totals of `Ordering.usp_Checkout`. Update it if the procedure's voucher or shipping rules change.
