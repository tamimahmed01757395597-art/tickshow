# Security audit

## Summary

TickShow no longer contains a demo payment flow. Purchases are created server-side through a Supabase service-role RPC, priced from the database, paid through Stripe TEST MODE, and finalized only by a signed webhook. Browser roles cannot write order money fields, finalize paid state, or call webhook ledger functions. Private storage and account/admin surfaces remain protected by RLS and server-side role checks.

## Findings and remediation

| Area | Previous risk | Current control | Status |
| --- | --- | --- | --- |
| Demo payments | Fake checkout and DB writes could be mistaken for purchases | Removed demo checkout, fake bookings and localStorage store; real Stripe TEST Checkout only | Implemented |
| Browser-set prices | Client could influence totals | `create_stripe_checkout_order` reads price/currency from the database; browser sends no amount | Implemented |
| Paid-status forgery | Client/admin could mark orders paid | `admin_set_order_status` rejects `paid`; only `mark_stripe_order_paid` sets it, service-role only | Implemented |
| Webhook spoofing | Unsigned events could change order state | Raw-body `Stripe-Signature` verification, `livemode` rejection, event ledger idempotency | Implemented in code; live delivery untested |
| Amount mismatch | Provider event could disagree with stored order | `mark_stripe_order_paid` rechecks minor units and currency | Implemented |
| Order immutability | Money/identity fields writable from admin client | Client write grants revoked; trigger exception limited to status timestamps or exact account anonymization | Implemented |
| Demo ticket verification | Legacy demo QR reported as valid | `verify_ticket_by_id` paid-only; legacy verification RPCs revoked from browser roles; PDF DEMO banner removed | Implemented |
| Account deletion | Destructive unfiltered deletes possible | `delete_own_account()` uses auth.uid and exact anonymization; financial rows retained | Implemented |
| Admin exposure | Admin links/routes discoverable by role guessing | Hidden base `#/tickshow-control`; no public nav links; `admin_verify_access()` server gate; retired URLs return 404 | Implemented |
| Private storage | Ticket PDFs/design artwork could be enumerated | Private buckets; service-role and role-checked RPC access only | Implemented |
| API validation | Unbounded/untyped request bodies | Zod schemas, bounded JSON, method/origin checks and rate limits on all functions | Implemented |
| Error leakage | Internal error strings returned to browser | Safe mapping to public statuses/messages; fallback in client error helper | Implemented |
| SEO leakage | Private routes indexable | Dynamic noindex meta, robots.txt disallows for old/new admin paths, `X-Robots-Tag` headers, root-only sitemap | Implemented |
| Secrets | Risk of secret keys in `VITE_` variables | `.env.example` separates browser values from server secrets; functions reject missing/live keys | Implemented |

## Hidden admin route

The admin console lives at `#/tickshow-control` with nested section URLs (`#/tickshow-control/login`, `/dashboard`, `/users`, `/organizers`, `/events`, `/orders`, `/payments`, `/refunds`, `/settings`, and the remaining sections). The custom path is obscurity only: before any panel component or admin query renders, the route calls `public.admin_verify_access()`, a `SECURITY DEFINER` RPC granted only to `authenticated`. It rejects anonymous sessions, customers and staff with `42501`, so an unauthorized manual visit receives the same 404 page as a missing route. Existing RLS policies, role-checked RPCs and audit triggers still authorize every underlying read and write. Retired `#/admin`, `#/staff-access` and `#/staff-invite` routes render 404 without redirecting.

## Secrets policy

- `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `SUPABASE_SERVICE_ROLE_KEY`, `BREVO_API_KEY` are server-only.
- Only `pk_test_...` may be returned to the browser, and the current client does not need it for Checkout redirects.
- `STRIPE_MODE` must be exactly `test`; `sk_live_` and `pk_live_` are rejected.
- Missing credentials fail closed with 503-style errors; there is no mock fallback.

## Data preservation

No destructive cleanup was executed against a live database. No broad unfiltered `DELETE` was run. The cleanup migration is forward-only and additive: it revokes privileges and replaces functions while preserving existing rows. Historical demo records remain readable only to authorized service/admin tooling and can never verify as entry-valid.

## Verification performed in this workspace

- `npm run db:test`: **144 passed, 0 failed** (PGlite in-memory PostgreSQL, all migrations through 0041).
- `npm run test:routes`: **6 passed, 0 failed** (hidden base, nested sections, retired URLs, non-admin routes).
- `npx tsc --noEmit`: passed.
- `npm run build`: passed.

## Not verified here

- Deployed Supabase project state or applied migrations.
- Live Stripe TEST checkout, webhook endpoint signature and retry behavior.
- Brevo ticket email delivery.
- ESLint and E2E tests: no configuration exists.
- Deno function type-checking: Deno is not installed in this workspace.
- Production deployment; all changes are uncommitted in the local workspace.

## Recommended deployment checks

1. Apply migrations to a staging database from a backup and re-run `npm run db:test`.
2. Set Edge secrets and deploy the three functions.
3. Configure the Stripe Test webhook and send a test event; confirm the ledger row becomes processed.
4. Run a real TEST-mode checkout with `4242 4242 4242 4242` and confirm paid order, tickets and private PDF email.
5. Confirm BDT minor-unit handling for the Stripe account.
6. Verify robots/sitemap output with a valid `VITE_SITE_URL` build.

## Independent audit — 2026-12-04 (live + white-box)

### Scope and method

- Live, non-destructive probes against `https://tickshow-three.vercel.app` and the deployed Supabase project (`https://jwwlvhfmdjzesamaxtkw.supabase.co`) using the public publishable key from the client bundle.
- White-box review of migrations `0001`–`0052`, `supabase/functions/*`, and the browser client (`src/`).
- No destructive writes, no paid scans, no credentials beyond the public publishable key. Domain ownership was verified through the Strix `public/.well-known/strix-verify.txt` challenge before testing.

### Findings

| ID | Severity | Area | Evidence | Detail and recommendation |
| --- | --- | --- | --- | --- |
| F-1 | Low | Missing `Content-Security-Policy` | `vercel.json:33-44`; `index.html:1-25`; `vite.config.ts:24` | Live response has HSTS, `X-Frame-Options: DENY`, `nosniff`, `Referrer-Policy` and `Permissions-Policy`, but no CSP. The `viteSingleFile` build inlines scripts, so use a hash/nonce-based `script-src` or at minimum `default-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'`. No XSS sink exists today (`dangerouslySetInnerHTML`/`innerHTML`/`eval` absent), so this is defense-in-depth. |
| F-2 | Medium (scanner) / Low (effective) | `zod < 4.6.6` advisory | `package.json` (`zod ^3.24.2`); `npm audit` → GHSA-mrhx-c7xc-m3w5; `supabase/functions/*/index.ts:2-4` (`npm:zod@3.24.2`) | `npm audit` reports 1 high: memory exhaustion while validating oversized constrained collections; fix is `zod@4.6.7` (semver-major). Effective reachability is low: Edge Functions parse bounded bodies with fixed object schemas and the webhook verifies the Stripe signature before parsing; the client only parses responses from its own trusted functions. Plan the 4.x upgrade and re-test the schemas. |
| F-3 | Low | Profile email desync | `supabase/migrations/0002_identity_and_organizers.sql:7`; `0010_functions_and_triggers.sql:347-360`; `0016_grants_and_privileges.sql:23`; `0040_repair_missing_security_helpers_and_policies.sql:74-78` | Owners can update their own `profiles.email`, and `enforce_profile_update()` blocks only `status`/`id`. Authorization paths use `auth.users.email`/JWT email (invite acceptance at `0013:139-144`, `owns_order` at `0010:181`), so this does not escalate privileges, but it can mislead admins and desync displayed email from the login identity. Either block `email` changes in the trigger or treat it as display data only. |
| F-4 | Low | Per-isolate rate limits | `supabase/functions/_shared/http.ts` | In-memory limits reset per Edge Function isolate. Add platform/WAF or a shared store (e.g. Upstash) for a hard global limit, especially on `register-free-event` and `support` submissions. |
| F-5 | Low | Anonymous support-message spam | `supabase/migrations/0032_customer_support_messages.sql:31-36,47-51` | `anon` may insert `(sender_email, form_type, message)` with `status='open'`; there is no SELECT grant to `anon`, so no PII exposure, but the form is open to spam. Add CAPTCHA/rate limiting if abuse appears. |
| F-6 | Info | `Access-Control-Allow-Origin: *` on the static page | Live `HEAD /` | The HTML asset is public and unauthenticated, so `*` is not exploitable here. Keep API responses on the explicit origin allow-list (already the case). |
| F-7 | Info | Anonymous read oracles | `0037_repair_event_public_helper.sql:10`; `0033_custom_ticket_designs_and_paid_delivery.sql` (`is_verified_paid_order`) | `is_event_public(uuid)` and `is_verified_paid_order(uuid)` are callable by `anon`, but require an unguessable UUID and return only a boolean. No action needed. |

### Controls confirmed by live probe

- **Edge CORS**: `OPTIONS` and `POST` from `https://evil.example` to `create-checkout-session` and `register-free-event` → `403 Origin is not allowed.`
- **Edge auth**: `create-checkout-session` without a session → `400 Sign in to continue.`; `send-storefront-ticket` without a session → `401 Sign in to access your paid order.`
- **Webhook**: `stripe-webhook` without `Stripe-Signature` → `400 Missing Stripe signature.` (signature verified before event handling).
- **RPC deny-by-default**: `admin_verify_access`, `delete_own_account`, `admin_delete_user` and `create_free_registration_order` called as `anon` → `42501 permission denied for function`.
- **Invites**: `accept_admin_invitation` with a bogus hash → `P0001 Invitation is invalid, expired, or already used`; the removed `accept_organizer_invitation` → `404 PGRST202` (no such function).
- **Ticket verification**: `verify_ticket_by_id` with a random UUID/token → `200 []` (no ticket disclosed).
- **RLS default-deny**: anonymous `SELECT` on `orders`, `profiles`, `tickets`, `payments`, `payment_webhook_events` and `admin_invitations` → `200 []`; `storefront_bookings` and `support_messages` → `401 permission denied for table`; only visible `storefront_events` and `is_public` `platform_settings` rows are readable.
- **Client bundle**: contains only the Supabase URL and publishable key (`sb_publishable_…`); no `service_role`, `sk_test_`/`sk_live_`, `whsec_` or `BREVO_API_KEY` strings.
- **Headers/TLS**: HSTS `max-age=63072000; includeSubDomains; preload`, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy` and `Permissions-Policy` present; TLS certificate valid and issued by Google Trust Services.
- **Surface reduction**: `/admin`, `/tickshow-control`, `/staff-access`, `/.env` and `/.git/config` return `404` at the edge; retired organizer RPCs are dropped.

### Remediation applied — 2026-12-04

| ID | Status | Change |
| --- | --- | --- |
| F-1 | Fixed | Added a `Content-Security-Policy` header for every Vercel route with `default-src 'self'`, `object-src 'none'`, `base-uri 'self'`, `form-action 'self'` and `frame-ancestors 'none'`. The policy also allow-lists the resources the app actually uses: Google Fonts, Pexels media, Supabase REST/Realtime/Functions and the optional Plausible analytics script. `script-src` retains `'unsafe-inline'` because `viteSingleFile` inlines the app bundle and the prerendered pages contain inline JSON-LD; a build-time hash pipeline remains a future hardening step. |
| F-2 | Fixed | Upgraded the browser client and every Edge Function to `zod@4.6.7`, including the `z.record()` call sites that changed signature in Zod 4. `npm audit` now reports **0 vulnerabilities**. |
| F-3 | Fixed | Migration `0053_shared_rate_limits_and_profile_email_guard.sql` replaces `enforce_profile_update()` so non-admins cannot change `profiles.email` (or `status`/`id`). Display-name and other non-identity edits still work. Authorization was already based on `auth.users.email`/JWT, so this removes the display/audit desync rather than an escalation path. |
| F-4 | Fixed | Migration `0053` adds `api_rate_limits` plus the atomic `consume_rate_limit()` RPC. Checkout, free registration, paid-ticket email and staff invitation functions now consume a shared PostgreSQL-backed fixed window instead of relying only on per-isolate memory. The limiter is `service_role`-only and fails closed. The per-isolate limiter remains only as a first-line guard for unsigned Stripe webhook floods. |
| F-5 | Fixed | Migration `0053` adds a `BEFORE INSERT` trigger on `support_messages` that consumes the shared limiter per signed-in user or anonymous sender email (five messages per ten minutes). Anonymous callers still cannot read messages or call the limiter directly. |
| F-6 | Accepted | The static HTML asset is public; API responses continue to use the explicit origin allow-list. |
| F-7 | Accepted | `is_event_public(uuid)` and `is_verified_paid_order(uuid)` require unguessable UUIDs and disclose only a boolean. |

A low-severity test regression unrelated to the findings was also corrected: migration `0052` had reset the default A6 ticket background rectangle to 148×210 mm while the renderer, editor presets and tests use 105×148 mm. Because `0052` had already been applied to production, the corrected `default_ticket_design()` is also defined forward-only in `0053`.

### Verification after remediation

- `npm run db:test`: **224 passed, 0 failed** (PGlite in-memory PostgreSQL, all migrations through 0053, including new profile-email, shared-limiter and support-spam tests).
- `npm run test:routes`: **6 passed, 0 failed**.
- `npx tsc --noEmit`: passed.
- `npm run build`: passed with the Zod 4 client bundle.
- `vercel.json`: parsed successfully and the rendered `Content-Security-Policy` header resolves on the catch-all route.
- `npm audit`: **0 vulnerabilities**.

### Production deployment — 2026-12-04

- `supabase db push` applied `0053_shared_rate_limits_and_profile_email_guard.sql` to `TickShow-Backend` (`jwwlvhfmdjzesamaxtkw`); the remote migration history now matches local through `0053`.
- Redeployed Edge Functions: `create-checkout-session`, `register-free-event`, `send-storefront-ticket`, `invite-event-staff` and `stripe-webhook`, all on the Zod 4 build and shared limiter.
- Remote smoke checks: production-origin CORS preflight returns `204` with the correct `Access-Control-Allow-Origin`; unauthenticated checkout and unsigned webhook requests return safe JSON errors; `anon` is denied on `api_rate_limits` and `consume_rate_limit` (`42501`); `default_ticket_design()` returns `backgroundWidth: 105`, `backgroundHeight: 148`.
- F-1 becomes active on the next Vercel deployment of `vercel.json`; the Vercel CLI is not logged in locally, so this must go through the normal git/pipeline deploy.

### Residual risks

1. Live Stripe webhook delivery, TEST-card checkout, and Brevo ticket email were not executed (no credentials); the signed-webhook path is verified by code review only.
2. Confirm BDT minor-unit handling against the actual Stripe account before rollout.
3. The shared limiter is a PostgreSQL fixed window: it stops per-key abuse across isolates, but volumetric/distributed attacks still need a platform WAF or edge rate limit. Anonymous support spam can still rotate sender addresses; add CAPTCHA if abuse continues.
4. A build-time CSP hash/nonce pipeline can remove `'unsafe-inline'` from `script-src` later. The current policy still blocks unlisted script origins.
5. Hidden admin routes and the per-isolate webhook guard remain defense-in-depth, not access controls; RLS and `admin_verify_access()` are authoritative.

