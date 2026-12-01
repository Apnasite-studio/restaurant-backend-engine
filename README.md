# ApnaSite Restaurant Backend Engine

A deployable Next.js application for restaurant owners, cashiers, and kitchen staff. Supabase provides Auth and PostgreSQL. Each client fork has its own database, auth accounts and Vercel environment.

## Run a fresh installation

1. Install Node.js 22 or later, the Supabase CLI and Docker. Run `npm ci` and `supabase start`. New hosted projects use the migrations in `supabase/migrations` through `supabase link` and `supabase db push`.
2. Copy `.env.example` to `.env.local` and use the URL, publishable key and database connection from `supabase status` locally or the hosted project Connect panel. Keep the database URL off Vercel. Disable public signup in the hosted Auth settings.
3. Create a confirmed user in Supabase Auth. Run `npm run bootstrap -- <user-uuid> "Sample Restaurant" "Main Outlet"`. Use a database owner connection for this operator command. Sign in at `npm run dev`'s URL.
4. In Owner settings, add menu items with a category, display order, and optional JPEG photo (up to 300 KB). Lower positions appear first. Clear availability to mark an item sold out. Grant outlet assignments to confirmed staff accounts. Place a counter order, advance it in Kitchen, record tender, reprint the demo receipt and have an assigned manager or owner issue a correction. The owner can disable the kitchen queue after active tickets are prepared. New counter orders then start ready.

The default UI refreshes when an operation completes. Use Refresh orders to see changes from another station. Recorded card and UPI tender describe payment taken outside the application.

## Versioned API

Use a verified Supabase staff bearer token or a same-origin staff session. Storefront developers can call the API from their own server-side routes with an appropriate scoped staff identity. Keep staff credentials on the server. A public guest checkout, customer tracking and gateway payments are outside this counter release. Money is integer paise.

| Method | Path after `/api/v1` | JSON fields |
| --- | --- | --- |
| GET | `/outlets` | Assigned outlets |
| GET | `/outlets/{outlet}/workspace` | Outlet and screen capabilities |
| POST | `/outlets/{outlet}/outlets` | `name` creates an outlet in the same restaurant |
| PUT | `/outlets/{outlet}/settings/kitchen` | `enabled` |
| GET, POST | `/outlets/{outlet}/staff` | POST takes `email`, `role` |
| DELETE | `/outlets/{outlet}/staff/{id}` | No body |
| GET, POST | `/outlets/{outlet}/menu` | POST takes `name`, `pricePaise`, `available`, optional `category`, `displayOrder`, and base64 JPEG `photo` |
| PUT | `/outlets/{outlet}/menu/{id}` | Same fields as POST. Omitted presentation fields are preserved. Set `photo` to null to remove an upload. |
| GET, POST | `/outlets/{outlet}/orders` | POST takes UUID `key`, `items` with item IDs and quantities |
| GET | `/outlets/{outlet}/kitchen` | No body |
| POST | `/outlets/{outlet}/orders/{orderId}/kitchen` | `status` of `preparing` or `ready` |
| POST | `/outlets/{outlet}/orders/{orderId}/checkout` | `tender` of `cash`, `card` or `upi`. Live issuance requires `directConsumer: true`. |
| GET | `/outlets/{outlet}/documents/{id}` | No body |
| POST | `/outlets/{outlet}/orders/{orderId}/reprint` | No body |
| POST | `/outlets/{outlet}/orders/{orderId}/corrections` | `reason` for a full reversal |

Retry an order with the same key and items, and retry checkout with the same order and tender. A mismatch returns a conflict. Kitchen access exposes ticket descriptions and quantities. Operations that modify data run through transactional PostgreSQL workflows with explicit role and outlet checks. Direct table access is restricted with grants and row-level security.

## Billing profile

The supported live profile is a single-rate, tax-exclusive counter sale of restaurant services to an unregistered consumer within the supplier's state, below the implemented ₹50,000 gross cap. E-invoicing, mixed rates, B2B, interstate transactions, composition, partial credit notes and reporting integrations need separate implementation. A full credit note references and reverses the original document amounts. It does not move money.

Collect the merchant name, address, GSTIN, state code, SAC, rate in basis points, unused invoice and credit series and written review reference. Save the following fields in a private JSON file outside the repo:

```json
{
  "outletId": "<outlet uuid>",
  "merchantName": "<registered name>",
  "address": "<registered address>",
  "stateCode": "<two-digit code>",
  "gstin": "<GSTIN>",
  "sac": "<six digits>",
  "taxBps": 500,
  "invoiceSeries": "INV",
  "creditSeries": "CR",
  "reviewReference": "<written approval reference>",
  "supportsDirectIntrastateConsumerSales": true,
  "requiresEInvoicing": false
}
```

The rate shown is a test example. Use `npm run billing-profile -- /path/to/profile.json` to save a profile with live mode disabled. In a staging project, test invoices and credit notes using the merchant profile. Have the merchant's reviewer confirm applicability, the rate and rounding, print and signature requirements, allocation of unused series, treatment of credits, and operational controls. After written approval, use `npm run billing-profile -- /path/to/profile.json --enable-reviewed-live` against production. Running the command without the flag disables live issuance. For a registration using multiple outlets, coordinate series across outlets and all other invoicing systems.

## Fork, preview and promote

- Fork the private upstream into the approved organization. Put brand changes in `client/brand.ts`, screen overrides in `client/screens.tsx`, and new client routes in `app/client/`. Keep client changes in these locations to reduce sync conflicts.
- Use separate Supabase projects for staging and production. Import the private fork into a Vercel Pro team that can access the repository. Set Vercel's Production Branch to `production`. Put the staging URL and publishable key in Preview and the production values in Production. Add the correct auth site URL to each Supabase project.
- Use **Sync fork** on the client fork's `main`. For conflicts, open a merge PR and preserve client customization. Verify the checks, migrate staging, and test the preview.
- Back up production before schema changes. Apply forward-compatible migrations to production and advance `production` to the tested `main` commit. Vercel builds using the production project values. Check sign-in, order creation, kitchen and billing after release. Revert the application deployment on an app regression and resolve schema problems with a forward migration. Never reset the production database as part of a release.

## Verify

Run `npm test`, `npm run typecheck`, and `npm run build`. The database tests apply the production migrations to disposable PostgreSQL WASM with an Auth role fixture. On a local Supabase stack, run `npx playwright install chromium` and then `bash scripts/supabase-smoke.sh`. It exercises real Auth, PostgREST, Next.js, overlapping checkout requests, and the counter-to-kitchen workflow in Chromium. The smoke test creates disposable sample accounts and data.
