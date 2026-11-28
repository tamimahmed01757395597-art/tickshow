# Error handling

## User-facing error routes

TickShow uses hash routing, so private and error states are rendered by `ErrorPage` at `/#/error/<state>`.

| State | Code | Meaning |
| --- | --- | --- |
| `400` | 400 | Invalid request details |
| `401` | 401 | Sign-in required |
| `403` | 403 | Access denied |
| `404` | 404 | Unknown route or record |
| `409` | 409 | Conflict with an existing record |
| `419` | 419 | Session or secure link expired |
| `429` | 429 | Rate limit reached |
| `500` | 500 | Unexpected server failure |
| `502` | 502 | Payment provider unavailable |
| `503` | 503 | Service unavailable/not configured |
| `maintenance` | 503 | Scheduled maintenance |
| `origin` | 403 | Request origin rejected |
| `token` | 419 | Secure link invalid or expired |
| `rate-limit` | 429 | Too many attempts |
| `payment` | 502 | Payment could not be completed |

Unknown routes return the 404 state. Admin-only destinations reached by non-admin sessions are routed to `403`, not silently redirected into the admin panel.

## Payment result pages

- `/#/payment/confirmation?order=<reference>` — success return from Stripe; polls the database while a webhook is pending.
- `/#/payment/processing?order=<reference>` — payment still being confirmed.
- `/#/payment/failed?order=<reference>` — failed attempt; no tickets issued.
- `/#/payment/cancelled?order=<reference>` — buyer cancelled checkout; no payment taken and no reservation retained.

All payment pages clearly state that Stripe TEST MODE is active. `fetchOrder()` validates the order reference and the returned shape before rendering.

## API error mapping

Edge Functions return JSON with a short `error` string and appropriate status:

| Status | Used for |
| --- | --- |
| 400 | Validation failure, missing signature, invalid provider event |
| 401 | Missing or invalid Supabase JWT |
| 403 | Disallowed origin or insufficient role/ownership |
| 405 | Unsupported HTTP method |
| 409 | Duplicate ticket generation/email claim |
| 413 | Body above the function limit |
| 429 | Per-user or per-IP rate limit |
| 500 | Unexpected internal failure |
| 502 | Stripe or email provider failure |
| 503 | Missing server configuration |

Internal messages (database errors, Stripe library errors, Brevo provider text) are logged or narrowed to safe public messages. Browser code parses `FunctionsHttpError.context` through `src/lib/function-error.ts` and falls back to a generic message when the body is not usable.

`Failed to send a request to the Edge Function` is `FunctionsFetchError`, not a `FunctionsHttpError`: the browser's `fetch()` never got a readable response. Common causes are a function that is not deployed, a wrong `VITE_SUPABASE_URL`, a CORS rejection because `SITE_URL` does not match the exact browser origin, a blocked request, or a network/TLS failure. A preflight that returns `500 EDGE_FUNCTION_ERROR` can also be caused by returning a body with HTTP `204`; use `new Response(null, { status: 204, headers })`. The browser helper turns this into an actionable message; check the Network tab for the real cause.

Stripe Managed Payments errors appear in the Edge Function log as `the product tax code is missing`. Managed Payments supports digital goods, not live in-person events, and this account enables it by default. `create-checkout-session` therefore opts out per session with `managed_payments: { enabled: false }`. If that log message returns, the deployed function is stale; redeploy `create-checkout-session` and retry.

A Stripe error saying `the total amount must convert to at least 50 cents` means the database price for the event is below the processor minimum. The browser cannot raise it: prices are intentionally server-owned. Raise the event's `storefront_events.price_amount` and matching `ticket_types.price_amount`; `0039_raise_robiul_price_to_stripe_minimum.sql` does this for the current BDT 21.00 event. When Stripe rejects a session, `create-checkout-session` now marks the newly created order failed and releases its inventory reservation, so rejected attempts do not strand stock.

`We could not find that order for your account` after a successful payment means the order exists but the signed-in user's `orders` query returned no row. On an existing Supabase project this is usually a missing `orders_select` RLS policy (and often other core policies/helpers from `0011`), so default-deny RLS hides the row. `0040_repair_missing_security_helpers_and_policies.sql` restores them without changing any data. The confirmation page also polls while an order is pending, so a brief delay is normal while the signed webhook is delivered.

## Webhook retries and idempotency

`stripe-webhook` claims an event by its Stripe event ID before mutating order state:

- Duplicate claims return `200 { duplicate: true }` without re-processing.
- A processing failure releases the claim and returns an error so Stripe retries.
- Success marks the ledger row processed.
- Amount, currency, paid status and order state are rechecked in `mark_stripe_order_paid`; mismatches fail closed.

## SEO/error hygiene

- `index.html` defaults to `index,follow`; private routes switch the robots meta to `noindex,nofollow,noarchive`.
- `robots.txt` disallows `/auth/callback` and `/supabase/`; it is not a security control.
- `sitemap.xml` is generated at build time from `VITE_SITE_URL`/`SITE_URL`. Hash fragments are not independent crawlable URLs, so only the public root is listed.
- `vercel.json` rewrites unknown non-asset paths to the SPA shell and applies security headers.

## Operational limits

No ESLint configuration, unit-test runner or E2E framework exists in this repository. Do not treat those checks as passed. The database suite (`npm run db:test`), TypeScript check and production build were run in this workspace; results are recorded in `DEMO_REMOVAL_REPORT.md` and `SECURITY_AUDIT.md`.
