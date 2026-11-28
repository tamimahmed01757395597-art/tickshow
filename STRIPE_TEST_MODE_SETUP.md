# Stripe TEST MODE setup

TickShow accepts **Stripe TEST MODE only**. The Edge Functions reject live keys and live webhook events before doing any work.

## 1. Required environment variables

Copy `.env.example` and fill the values in the appropriate place.

Browser-only (public by design):

```env
VITE_SUPABASE_URL=https://your-project.supabase.co
VITE_SUPABASE_ANON_KEY=your-supabase-anon-key
VITE_SITE_URL=https://your-site.vercel.app
```

Edge Function secrets (server-only; never prefix these with `VITE_`):

```env
STRIPE_MODE=test
STRIPE_SECRET_KEY=sk_test_...
STRIPE_PUBLISHABLE_KEY=pk_test_...
STRIPE_WEBHOOK_SECRET=whsec_...
SITE_URL=https://your-site.vercel.app
BREVO_API_KEY=...
BREVO_FROM_EMAIL=tickets@your-verified-domain
BREVO_FROM_NAME=TickShow
```

Supabase automatically injects `SUPABASE_URL`, `SUPABASE_ANON_KEY` and `SUPABASE_SERVICE_ROLE_KEY` into Edge Functions. Do **not** add custom secrets beginning with `SUPABASE_`; the platform rejects them.

`SITE_URL` must be the exact public origin used by `create-checkout-session` for Stripe return URLs and by ticket QR links. CORS accepts that origin plus local Vite origins.

## 2. Set secrets and deploy with Supabase CLI v3

Create `supabase/functions/.env` with the non-`SUPABASE_` values above. That file is gitignored.

```powershell
npx supabase@latest secrets set --env-file supabase/functions/.env --remote=jwwlvhfmdjzesamaxtkw --yes
```

Apply the migration:

```powershell
npx supabase@latest db push --remote=jwwlvhfmdjzesamaxtkw --yes
```

Ensure `supabase/config.toml` contains:

```toml
[functions.create-checkout-session]
verify_jwt = false

[functions.stripe-webhook]
verify_jwt = false

[functions.send-storefront-ticket]
verify_jwt = true
```

Then deploy:

```powershell
npx supabase@latest functions deploy create-checkout-session --remote=jwwlvhfmdjzesamaxtkw --yes
npx supabase@latest functions deploy stripe-webhook --remote=jwwlvhfmdjzesamaxtkw --yes
npx supabase@latest functions deploy send-storefront-ticket --remote=jwwlvhfmdjzesamaxtkw --yes
```

CLI v3 configures JWT verification through `supabase/config.toml`, not the removed `--no-verify-jwt` deploy flag. `create-checkout-session` verifies the caller's Supabase JWT itself. `stripe-webhook` verifies the Stripe signature itself.

Secret changes are read by functions without redeploying. If a deployed function is missing or stale, list/redeploy it:

```powershell
npx supabase@latest functions list --remote=jwwlvhfmdjzesamaxtkw
```

## 3. Configure the Stripe webhook

In Stripe **Test mode → Developers → Webhooks**, add an endpoint named `TickShow Stripe TEST Webhook`:

```text
https://jwwlvhfmdjzesamaxtkw.supabase.co/functions/v1/stripe-webhook
```

Subscribe to these events:

- `checkout.session.completed`
- `checkout.session.async_payment_succeeded`
- `checkout.session.async_payment_failed`
- `checkout.session.expired`
- `payment_intent.succeeded`
- `payment_intent.payment_failed`

Copy the endpoint's Test-mode signing secret into `STRIPE_WEBHOOK_SECRET` in `supabase/functions/.env`, then push secrets again. The webhook handler:

1. Verifies `Stripe-Signature` against the raw request body.
2. Rejects `livemode: true`.
3. Records the event once in `payment_webhook_events`.
4. Rechecks amount, currency and order state in the database.
5. Marks the order paid only through `mark_stripe_order_paid`, which also confirms inventory and issues tickets.
6. Releases the ledger claim on failure so Stripe can retry.

A non-2xx response is intentional on processing failures: it asks Stripe to retry.

## 4. Test the flow

Use a Stripe test card such as `4242 4242 4242 4242`, any future expiry and any CVC. Do **not** use a real card.

1. Sign in and open an event with a visible, linked catalog record and active ticket type.
2. Enter quantity and contact details. The browser never sends a price.
3. `create-checkout-session` creates a pending order, server-priced line item and inventory reservation, then redirects to Stripe Checkout.
4. Pay with the test card.
5. Stripe redirects to `/#/payment/confirmation?order=...`; the page polls the database while the webhook is pending.
6. Verify the order is `paid`, the payment is `succeeded`, the reservation is `confirmed`, and tickets exist.
7. Email tickets from the confirmation page or account dashboard.

## 5. Currency check before rollout

The server converts database currency units with `round(total_amount * 100)`. Stripe documentation indicates BDT uses 100 minor units, but confirm this for the specific Stripe account and adjust the conversion in `0035_stripe_test_checkout_and_api_hardening.sql` and `create-checkout-session/index.ts` if Stripe reports a different exponent for your account.

## 6. Verification status in this workspace

- Database migration logic, RPC roles, amount checks, idempotency and state transitions: **140/140 PGlite tests passed** (`npm run db:test`).
- TypeScript: `npx tsc --noEmit` passed.
- Production build: `npm run build` passed.
- Live Stripe checkout, live webhook delivery, Brevo email delivery and deployed Supabase secrets: **not tested** because no credentials or dashboard access were available in this workspace.

No live keys should ever be added to `.env.local` or to any `VITE_` variable.

## 7. `Failed to send a request to the Edge Function`

That message means the browser's `fetch()` did not receive a readable response. It is not the same as an HTTP error from the function.

Check these in order:

1. Browser Network tab: find the `POST .../functions/v1/create-checkout-session` or `send-storefront-ticket` request. Look for `CORS`, `blocked:mixed-content`, `ERR_NAME_NOT_RESOLVED`, `ERR_CONNECTION_REFUSED`, or a non-2xx status with no CORS headers.
2. Confirm the deployed function exists: `npx supabase@latest functions list --remote=jwwlvhfmdjzesamaxtkw`.
3. Confirm `VITE_SUPABASE_URL` is `https://jwwlvhfmdjzesamaxtkw.supabase.co` and the anon key is from the same project. Both are public and are inlined into the frontend build, so redeploy Vercel after changing them.
4. Confirm the `SITE_URL` secret is the exact browser origin, including `https://` and no trailing slash. Preview deployments need their own exact origin; `VITE_SITE_URL` only affects generated SEO files.
5. Redeploy the function after fixing `supabase/config.toml` or deployment state.
6. If the request appears to succeed in Network but the UI still shows the error, check the Supabase Edge Function log for the invocation.

## 8. Managed Payments tax-code error

If the Edge Function log says `the product tax code is missing`, the Stripe account has Managed Payments enabled by default. Managed Payments supports eligible digital products only; live in-person event tickets are not eligible. TickShow opts out on every Checkout Session with `managed_payments: { enabled: false }` in `supabase/functions/create-checkout-session/index.ts`.

After changing that option, redeploy the function:

```bash
npx supabase@latest functions deploy create-checkout-session --remote=jwwlvhfmdjzesamaxtkw --yes
```

Do not try to work around this by assigning an arbitrary tax code to event tickets; that would misclassify the product and can still fail Stripe eligibility checks.

## 9. Minimum charge amount

Stripe requires every Checkout Session to total at least the equivalent of about $0.50. In this project Stripe reported that BDT 21.00 converts to about $0.17 and rejected the session.

Prices are database-owned, so the browser cannot fix this. Raise the affected event's price in both `public.storefront_events.price_amount` and the active `public.ticket_types.price_amount`. `supabase/migrations/0039_raise_robiul_price_to_stripe_minimum.sql` raises `robiul-er-niye` from BDT 21.00 to BDT 100.00 for future orders; it does not alter existing orders, payments, reservations or tickets.
