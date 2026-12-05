# TickShow — database foundation, admin authentication and event showcase

This directory contains the Supabase/PostgreSQL foundation, invite-only administrator access, the admin-managed storefront event showcase, Stripe TEST MODE checkout/webhooks, and real paid orders/tickets. Legacy demo bookings are preserved as private records but are not client-callable or valid for entry.

## 1. Files created

```text
.env.example
.gitignore                              (updated to ignore real env files)
package.json                            (backend scripts, Supabase JS client, PGlite)
src/types/database.ts                   (strong TypeScript database definitions)
src/vite-env.d.ts                       (typed VITE_ environment variables)
src/lib/supabase.ts                     (publishable Supabase client)
src/lib/auth.tsx                        (customer/staff auth, recovery, profile and deletion)
src/lib/tokens.ts                       (SHA-256 hashing + invite token generation)
src/lib/admin.ts                        (admin reads and management mutations)
src/lib/storefront.ts                   (storefront showcase data from Supabase)
src/components/AdminPanel.tsx           (live, backend-connected admin panel)
src/components/AdminPanel.css           (live data UI styles)
src/App.tsx                             (customer/staff auth routes and callback pages)
src/main.tsx                            (AuthProvider)
src/components/AccountDashboard.tsx     (customer bookings, profile and account controls)
supabase/config.toml
supabase/bootstrap.sql                  (all migrations combined; regenerate with db:bundle)
supabase/build-bootstrap.mjs            (regenerates bootstrap.sql)
supabase/seed.sql                       (intentionally empty of business data)
supabase/migrations/
  0001_extensions_and_enums.sql
  0002_identity_and_organizers.sql
  0003_events.sql
  0004_tickets_and_inventory.sql
  0005_orders_and_payments.sql
  0006_tickets_and_checkins.sql
  0007_finance.sql
  0008_engagement_and_admin.sql
  0009_indexes.sql
  0010_functions_and_triggers.sql
  0011_row_level_security.sql
  0012_storage_buckets_and_policies.sql
  0013_admin_auth_and_invitations.sql
  0014_admin_management_writes.sql
  0015_storefront_event_showcase.sql
  0016_grants_and_privileges.sql
  0017_storefront_bookings.sql
  0018_storefront_booking_availability.sql
  0019_remove_seeded_showcase_data.sql
  0020_customer_accounts_and_bookings.sql
  0021_ticket_delivery_and_one_time_download.sql
  0022_secure_storefront_tickets.sql
  0023_link_showcase_events_to_catalog.sql
  0024_event_ticket_designs.sql
  0025_organizer_invitations.sql
  0026_admin_organizer_deletion.sql
  0027_remove_organizer_subsystem.sql
  0028_backfill_existing_customer_profiles.sql
  0029_admin_customer_directory.sql
  0030_repair_showcase_catalog_links.sql
  0031_admin_event_directory.sql
  0032_customer_support_messages.sql
  0033_custom_ticket_designs_and_paid_delivery.sql
   0034_paid_ticket_resend_reissue.sql
  0035_stripe_test_checkout_and_api_hardening.sql
   0036_repair_ticket_inventory.sql
   0037_repair_event_public_helper.sql
   0038_publish_visible_storefront_events.sql
   0039_raise_robiul_price_to_stripe_minimum.sql
   0040_repair_missing_security_helpers_and_policies.sql
   0041_admin_access_guard.sql
   0042_admin_user_management_and_event_cancellation.sql
   0043_rejected_event_status_sync.sql
   0044_ticket_logo_fit_defaults.sql
   0045_ticket_background_fit_defaults.sql
   0046_ticket_background_custom_placement.sql
   0047_editable_platform_settings.sql
   0048_free_event_registration_and_admin_limits.sql
   0049_free_registration_public_date_gate.sql
   0050_organizer_mobile_app.sql
   0051_organizer_staff_email_invites.sql
   0052_replace_event_ticket_logos.sql
   0053_shared_rate_limits_and_profile_email_guard.sql
supabase/functions/create-checkout-session/index.ts
supabase/functions/register-free-event/index.ts
supabase/functions/stripe-webhook/index.ts
supabase/functions/_shared/http.ts
supabase/functions/_shared/stripe-env.ts
supabase/functions/send-storefront-ticket/index.ts
  src/components/TicketDesignSection.tsx
src/lib/ticket-pdf.ts                  (shared multi-ticket PDF renderer)
supabase/tests/run-tests.mjs
```

## 2. Schema overview

All application tables use UUID primary keys, `timestamptz` timestamps, explicit currency codes, `numeric(14,2)` money columns, check constraints, foreign keys and indexes.

| Group | Tables |
| --- | --- |
| Identity / permissions | `profiles`, `roles`, `user_roles`, `admin_invitations` |
| Staff assignments | `event_staff`, `organizer_app_access`, `organizer_app_event_assignments` |
| Events | `event_categories`, `events`, `event_lineup_items` |
| Tickets / inventory | `ticket_types`, `ticket_inventory`, `ticket_inventory_reservations` |
| Orders / payments | `orders`, `order_items`, `payments`, `payment_webhook_events` |
| Verification | `tickets`, `ticket_checkins`, `organizer_app_scan_activity` |
| Finance | `refunds` |
| Storefront showcase | `storefront_events`, `storefront_bookings`, `storefront_tickets` |
| Additional | `notifications`, `reviews`, `platform_settings`, `audit_logs`, `api_rate_limits` |

`event_staff` provides explicit per-event scanner assignments. `organizer_app_access` is provisioned only by the existing website administrator; `organizer_app_event_assignments` scopes organizer permissions to specific events. The mobile app uses protected RPCs rather than direct table reads or writes. `event_lineup_items` mirrors the existing frontend lineup structure. `storefront_events` supplies the public grid, event detail pages and coverflow carousel. An administrator enters the organizer name as plain text in the event editor; with start/end times and capacity, the showcase record creates a linked draft/pending catalog event and General Admission inventory. Editing the showcase record keeps its linked event and ticket inventory synchronized. Older showcase rows stay unlinked until those operational details are supplied. Removing a showcase row does not delete its normalized event.

Checkout is created server-side. The browser calls `create-checkout-session`, which verifies the Supabase session and invokes the service-role `create_stripe_checkout_order` RPC. That RPC reads the current event price, reserves inventory, and creates a pending `orders`/`payments` pair. The browser never supplies a price. Stripe TEST MODE Checkout redirects back to a payment result page; a signed `stripe-webhook` event is the only path that marks a paid order paid and issues its tickets.

An event with display price `0` is a free registration event. The browser calls `register-free-event`, which verifies the Supabase session and invokes the service-role `create_free_registration_order` RPC. That RPC rechecks price, visibility, inventory and the admin-configured booking limit, then creates a zero-total paid order, a verified `free` payment record and real tickets. It automatically requests the ticket PDF email through `send-storefront-ticket`; the dashboard and confirmation page can resend it. Free registrations never touch Stripe. Eligibility follows the public showcase status and display date, so a stale operational sales window cannot close a publicly upcoming free event. The **Max tickets per booking** showcase field is synced to the linked General Admission ticket type and limits both free and paid orders.

Legacy `storefront_bookings` rows remain in the database for authorized review/export only. Their RPCs are revoked from `anon` and `authenticated` in migration `0035`. They are not payments and cannot produce valid entry tickets.

Admins can edit per-event ticket designs in **Ticket design**, including colors, artwork, text, visibility, alignment and QR placement. Designs are structured JSON on the event records; uploaded JPEG/PNG files live in the private `ticket-design-assets` bucket. The shared A6 renderer uses the same design for browser downloads and Edge Function PDFs.

The authenticated `send-storefront-ticket` Edge Function issues/resends tickets only when an order is already marked paid with a verified, successful, unrefunded payment covering its total. Ticket issuance and email sending use database claims so concurrent requests do not create duplicates; email status is recorded for retry. It accepts only `send`/`resend` with an order UUID, validates and bounds its request body, enforces allow-list CORS and a per-user rate limit, and never trusts a browser-provided recipient.

An explicit **Resend ticket email** re-renders the ticket using the event's current design, rather than a cached PDF. This reissues QR tokens; the previous emailed PDF's QR codes are invalidated.

Migration `0027` removes organizer accounts, organizer invitations, organizer staff, and payout/commission history. Existing organizer names are retained on event and showcase rows as plain text. Event create/update/delete permissions are administrator-only; `event_staff` remains for event-level operational assignments. Administrator invitations remain in **Staff & roles**.

Migration `0028` creates missing `profiles` rows for Auth users who signed up before the profile trigger was installed. Existing profile data is not overwritten, and the original Auth signup date is retained for backfilled accounts.

Migration `0029` makes the admin Customers directory repair any missing profile rows when it loads. Its database function is restricted to administrators and reads Auth account details without exposing `auth.users` to the browser.

Migration `0030` links complete but previously unlinked showcase records to the catalog. In **Event showcase**, records still marked **Showcase only** can be linked with the **Link to Events** action after entering the organizer name, valid start/end date and time, and ticket capacity.

Migration `0031` provides the admin Events page with an administrator-only catalog read function, so event rows are not silently hidden by stale or incomplete SELECT policies.

Migration `0032` stores Contact and Booking support form submissions in a private admin inbox. Visitors can submit messages but cannot read them; administrators can review and update their status in **Support**. This inbox does not send email notifications. Migration `0053` rate-limits support submissions per sender (five per ten minutes) using the shared limiter.

Migration `0053` moves Edge Function rate limiting out of per-isolate memory and into `api_rate_limits`, so checkout, free registration, paid-ticket email and staff invitations share one global fixed-window limit across all Edge Function isolates and regions. The limiter is readable and callable only by `service_role`, and profile owners can no longer change the email address stored on their profile; only an administrator/service-role caller may do that.

### Important invariants

- Event status: `draft | pending | published | rejected | cancelled | completed`. Public reads require `published` + `approved` + no cancellation.
- Approval, publication and cancellation timestamps cannot be set by non-admins.
- `ticket_inventory.available_quantity` is generated as `total - reserved - sold`.
- Payment records store Stripe identifiers/status only — no card numbers or CVCs.
- Tickets store only a SHA-256-shaped `qr_token_hash`; the raw token is never stored.
- `payments.payment_intent_id`, `checkout_session_id` and webhook `event_id` are unique for idempotency.
- Admin panel updates cannot change order amounts or ownership; database triggers enforce immutability.
- Payment records and refunds remain read-only to clients; only trusted server/webhook code writes them.
- Showcase edits synchronize linked catalog event details and General Admission inventory. They do not change normalized orders or payments.
- Stripe TEST MODE only: live keys and `livemode: true` events are rejected; a signed webhook ledger is the source of truth for paid Stripe state.
- Free events are zero-total, service-role-verified registrations; they never create Stripe sessions or rely on a payment webhook.
- Checkout and registration orders are priced by the database, reserved in inventory by a service-role RPC, and never marked paid from a browser role.
- `storefront_events.max_per_order` is the admin-controlled cap for one booking and is synced to `ticket_types.max_per_order`.
- Legacy demo bookings are retained as private historical records but are service-role only and cannot verify as paid entry tickets.
- Account deletion removes the auth account, profile, and profile-cascaded data. Historical normalized orders are retained for financial integrity with customer contact details anonymized.

## 3. Customer accounts and administrator authentication

### Customer account flows

- Customer login and signup are available at `#/login` and `#/signup`. The customer pages contain no staff login or invitation controls.
- Checkout requires a signed-in account; the server ties the order to that user and reserves inventory.
- The account dashboard supports real order history, paid-ticket delivery status and explicit email retry, name updates, sign-out, and password-confirmed account deletion.
- `#/forgot-password` sends a Supabase recovery email. `/auth/callback` handles confirmation and recovery links and redirects recovery sessions to `#/reset-password`.
- Ticket delivery uses Brevo's transactional email API. Supabase Auth confirmation and recovery emails use Supabase's configured Auth SMTP provider; changing the ticket email provider does not change Auth SMTP or the required Auth redirect URL and Vercel callback rewrite.
- Account deletion is immediate after password reauthentication; deletion-confirmation email delivery is not implemented. Financial order records are retained but anonymized.
- Configure Supabase Auth **Site URL** and add the production `https://YOUR_DOMAIN/auth/callback` URL to **Redirect URLs**. Also allow the local callback URL when developing. Vercel rewrites `/auth/callback` to the SPA.

### Invite-only signup

1. An existing administrator opens **Staff & roles** in the admin panel and enters the invitee's email.
2. The browser generates a random 48-character token, computes its SHA-256 hash, and calls `public.create_admin_invitation`. Only the hash is stored; the raw token is shown once.
3. The invitee opens the unlinked route `#/tickshow-control/invite`, enters name, email, password and the raw token.
4. `supabase.auth.signUp` creates the auth user and `handle_new_user()` creates the profile.
5. `public.accept_admin_invitation` verifies the token hash, expiry and email match, marks the token used, and inserts the `admin` role assignment.
6. The browser never assigns roles directly. Self-assignment is blocked by `assign_user_role` and the `prevent_user_role_self_escalation` trigger.

If email confirmation is enabled, the account is created but the user must confirm their email before logging in. The invitation is consumed at signup, not at first login.

### Route protection

`#/tickshow-control` and its nested sections require an authenticated Supabase session and the `admin` role. The route calls the `SECURITY DEFINER` function `public.admin_verify_access()` before rendering any panel code or admin data; it fails closed for anon, customers and staff. The hidden URL is not linked from customer pages, and retired `#/admin`, `#/staff-access` and `#/staff-invite` URLs render a 404 instead of redirecting. Role state is also checked through `public.has_role('admin')` and readable role tables, so an assignment made by the first-admin SQL bootstrap is still visible. All writes remain authorized by database RLS and role-checked RPCs.

### Admin panel capabilities

| Section | Live behaviour |
| --- | --- |
| Overview | Live counts and derived analytics from authorized reads |
| Events | Create from the showcase editor; approve/reject, publish, cancel and edit event details; event writes are admin-only |
| Customers | View accounts and roles; suspend/activate; edit name/email/status |
| Orders & tickets | View normalized orders and legacy storefront bookings (read-only); order amounts immutable and status changes use the role-checked RPC |
| Payments | Read-only payment/webhook metadata |
| Support | Moderate reviews and edit their status/comment |
| Activity log | Read-only append-only audit trail written by triggers |
| Staff & roles | Assign/remove roles through secure functions; issue single-use admin invites |
| Event showcase | Create/edit/delete upcoming, ongoing and past event cards; toggle visibility and carousel membership; edit all display copy, images, lineup and ordering |

## 4. Row Level Security

RLS is enabled on all 28 application tables. The default is deny.

- **Anonymous**: published + approved events, approved reviews, active categories, public settings and visible storefront showcase records. Cannot create or read bookings.
- **Customers**: read their own profile, orders, tickets, payments, notifications, reviews and historical bookings. Financial table writes are granted only to trusted server/webhook code; per-ticket token hashes are not granted to client roles.
- **Staff**: only events with an active `event_staff` assignment.
- **Admins**: create, update and delete events, manage the storefront showcase and roles, but cannot self-escalate or alter immutable financial amounts.
- **Role writes**: only `public.assign_user_role` / `public.remove_user_role`; no direct client DML.
- **Service role**: server-only, bypasses RLS, never exposed through `VITE_`.

Security helpers use `SECURITY DEFINER` with a pinned `search_path`.

## 5. Storage

| Bucket | Public read | Path convention |
| --- | --- | --- |
| `event-images` | Yes | `{event_id}/{filename}` |
| `event-gallery` | Yes | `{event_id}/{filename}` |
| `user-avatars` | Yes | `{user_id}/{filename}` |
| `ticket-files` | No | private paid-ticket PDFs under normalized order paths; legacy test PDF paths remain readable only by authorized service/admin tooling |
| `ticket-design-assets` | No | `{storefront_event_id}/{logo|background}/{random_filename}` |

The admin event editor uploads cover images to `event-images/{event_id}/{filename}`. The bucket accepts JPEG, PNG, WebP and AVIF files up to 10 MiB.

Uploaded logos are auto-fitted into a 22 × 14 mm art panel, and background images fill the 105 × 148 mm A6 page by default. Backgrounds can be switched to **Custom size & position** and placed anywhere with presets (Top banner, Bottom banner, Centered art) or exact width/height/X/Y values in millimetres. All fit, zoom, and placement settings are saved per event in `ticket_design` JSON and used by both the admin preview and the emailed PDF.

`ticket-design-assets` is private and its storage policies permit only admins to read, upload, update or delete files under an existing showcase-event UUID. Bucket creation uses `ON CONFLICT DO NOTHING`, so existing settings are not overwritten. Migration 0012 does not run `ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY`: Supabase enables that RLS by default and blocks `ALTER TABLE` on storage-owned tables for project roles. Only the RLS policies are created by the migration. Apply migrations 0001–0035 in order. Before applying 0027, use the Supabase Storage Dashboard to remove organizer logo objects and delete the now-empty `organizer-logos` bucket; the migration checks that the managed bucket is already gone.

## 6. Environment variables

Copy `.env.example` to `.env.local` and fill values locally only.

| Variable | Scope | Purpose |
| --- | --- | --- |
| `VITE_SUPABASE_URL` | client | Supabase project URL |
| `VITE_SUPABASE_ANON_KEY` | client | Publishable key; safe with RLS |
| `VITE_SITE_URL` | build time | Build-generated `robots.txt`/`sitemap.xml` origin |
| `SUPABASE_URL` / `SUPABASE_ANON_KEY` / `SUPABASE_SERVICE_ROLE_KEY` | Edge Functions | Injected automatically by Supabase; do not add as custom secrets |
| `STRIPE_MODE` | Edge Functions | Must be exactly `test` |
| `STRIPE_SECRET_KEY` / `STRIPE_PUBLISHABLE_KEY` | Edge Functions | Test-only Stripe keys; live keys are rejected |
| `STRIPE_WEBHOOK_SECRET` | Edge Functions | Stripe webhook signature verification |
| `SUPABASE_PROJECT_REF` / `SUPABASE_DB_PASSWORD` | CLI | Remote linking |
| `SUPABASE_LOCAL_DB_PORT` / `SUPABASE_LOCAL_STUDIO_PORT` | local | CLI ports |

Real credentials are not committed. `.gitignore` ignores `.env` and `.env.*` except `.env.example`.

Set these as Supabase Edge Function secrets (not Vercel/frontend variables):

| Secret | Purpose |
| --- | --- |
| `BREVO_API_KEY` | Brevo API key used for transactional ticket email |
| `BREVO_FROM_EMAIL` | Sender email address verified in Brevo |
| `BREVO_FROM_NAME` | Optional sender display name; defaults to `TickShow` |
| `SITE_URL` | Deployed storefront origin used for Stripe return URLs, QR verification URLs and CORS |

Brevo sends PDF attachments using `BREVO_FROM_EMAIL`. Verify the sender in Brevo before testing.

For Vercel deployments, `.env.local` is intentionally not uploaded. Add `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` under **Vercel Project → Settings → Environment Variables** for Production/Preview/Development, then **Redeploy**. Vite inlines these values at build time, so changing them requires a fresh deployment. Do not add `SUPABASE_SERVICE_ROLE_KEY` to Vercel or any other `VITE_` variable.

If you are applying SQL manually in the Supabase SQL editor instead of using the CLI, regenerate `supabase/bootstrap.sql` with `npm run db:bundle`, then run the bundle once. It contains migrations in order, so helper functions such as `public.is_admin()` and `public.set_updated_at()` exist before policies and triggers that use them. Running individual later files first will otherwise produce `42883: function ... does not exist` errors.

## 7. Setup and commands

```powershell
npm install
Copy-Item .env.example .env.local   # then fill the VITE_ values locally
npx supabase@latest login
npx supabase@latest link jwwlvhfmdjzesamaxtkw
npx supabase@latest db push --remote=jwwlvhfmdjzesamaxtkw --yes
npx supabase@latest gen types typescript --remote=jwwlvhfmdjzesamaxtkw > src/types/database.ts
# Create supabase/functions/.env with the STRIPE_*, SITE_URL, and BREVO_* values only.
npx supabase@latest secrets set --env-file supabase/functions/.env --remote=jwwlvhfmdjzesamaxtkw --yes
npx supabase@latest functions deploy create-checkout-session --remote=jwwlvhfmdjzesamaxtkw --yes
npx supabase@latest functions deploy stripe-webhook --remote=jwwlvhfmdjzesamaxtkw --yes
npx supabase@latest functions deploy send-storefront-ticket --remote=jwwlvhfmdjzesamaxtkw --yes
npm run dev
```

JWT verification is controlled by `supabase/config.toml`: `create-checkout-session` and `stripe-webhook` are `false`; `send-storefront-ticket` is `true`. You can set Edge Function secrets in **Supabase Dashboard → Edge Functions → Secrets** instead of using the CLI. Never put the Brevo API key in a `VITE_` variable or add custom secrets starting with `SUPABASE_`.

Local only:

```powershell
npx supabase start
npm run db:migrate:local
npm run db:test
```

| Command | Purpose |
| --- | --- |
| `npm run db:migrate` | Apply pending migrations to the linked project |
| `npm run db:migrate:local` | Apply pending migrations locally without reset |
| `npm run db:types:local` / `:remote` | Regenerate `src/types/database.ts` |
| `npm run db:test` | Run in-memory PostgreSQL validation suite |
| `npm run db:bundle` | Regenerate `supabase/bootstrap.sql` from all migrations |
| `npm run build` | Production frontend build |

Most migrations use guarded DDL; apply each migration once in order. Migration 0019 deletes only the known seeded showcase examples and associated demo bookings. Migration 0027 is an intentional, irreversible cleanup that permanently deletes organizer payout/commission history; take a database backup before applying it.

Apply migrations in numeric order through `0050_organizer_mobile_app.sql`. Migration `0050` is additive and forward-only: it creates admin-provisioned app access and event-scoped organizer permissions, audit-backed scanner assignment, restricted summary/history RPCs, and transactional ticket check-in. It does not restore the retired organizer role, payouts, commissions, or self-service onboarding. Run `npm run db:test` before deployment; `npx supabase db push` applies pending migrations to the linked project. Regenerate the manual SQL bundle with `npm run db:bundle`.

## 8. First administrator bootstrap

1. Sign up once through `#/signup` **without** an invite token (this creates a customer account).
2. In the Supabase SQL editor, run the template in `supabase/seed.sql` to assign the `admin` role to that user.
3. Use the unlinked `#/tickshow-control/login` route to sign in as the bootstrapped admin, open **Staff & roles**, and invite the remaining administrators.
4. Assign the `staff` role only to trusted staff who need event-level access. Users cannot grant roles to themselves.

## 9. Validation performed

`npm run db:test` applies all migrations through 0050 to an in-memory PostgreSQL database (PGlite) with auth/storage shims and verifies:

- All application tables are created with RLS enabled.
- Constraints, duplicate IDs, invalid event windows and over-refunds.
- Inventory counters, one-time check-in and immutability guards.
- Public/private visibility, tenant isolation and role separation.
- Invite-only admin registration, token reuse prevention and email matching.
- Admin order status updates plus audit-log writes.
- `public.has_role('admin')` returning the correct result for admin and customer sessions.
- Explicit client table/function privileges, so RLS decisions are not blocked by missing `GRANT`s.
- Storefront showcase visibility, non-admin write blocking, and admin grouping/carousel updates.
- Showcase-to-catalog event creation, draft moderation state, ticket inventory creation, and edit synchronization.
- Per-event ticket design validation and booking snapshots.
- Removal of organizer tables and IDs, plus administrator-only event writes.
- Retired demo RPCs are denied to browser roles, while controlled service-role migration preserves historical records.
- Per-ticket token hashing, duplicate email suppression, paid-only QR verification, and checked-in ticket rejection.
- Server-priced Stripe checkout orders, inventory reservation release, idempotent webhook claims, amount/currency mismatch rejection, paid/failed/expired state transitions and paid ticket issuance.
- Removal of the seeded showcase rows, authenticated order ownership and account deletion/anonymization.
- Organizer app boundaries: customer rejection, admin-only provisioning, event isolation, manager-only staff assignment, immediate revocation, scan token validation, paid/refunded/revoked outcomes, duplicate protection and audit history.

Latest local validation results are recorded in the implementation handoff; mobile builds require EAS credentials and Supabase project configuration. Live Stripe TEST checkout/webhook delivery, Brevo delivery and deployed Supabase secrets have not been tested. See `DEMO_REMOVAL_REPORT.md` and `SECURITY_AUDIT.md`.

## 10. Organizer mobile application

The native Expo app lives in `mobile/`; it is not embedded in or served by the Vite website. An administrator grants an existing active account **Organizer** access and event scope from the website's **Staff & roles** section. An event manager can then send a 7-day, event-scoped scanner invitation by email from the app. The invited person signs in or creates a TickShow account with that exact email and accepts the invite on the website; acceptance grants scanner access only for the invited event. Organizers may also assign scanner accounts already authorized by an administrator. All invitation and assignment mutations are role-checked and audited.

Migration `0050_organizer_mobile_app.sql` adds the app access and organizer event-assignment tables, admin provisioning RPCs, server-calculated event summaries, scanner staff RPCs, and an atomic ticket check-in RPC. Migration `0051_organizer_staff_email_invites.sql` adds hashed, expiring invitations and acceptance RPCs. The invitation email is sent by the authenticated `invite-event-staff` Edge Function using the existing Brevo configuration; service-role credentials never enter the mobile app. The scan RPC locks a ticket row, validates the SHA-256 QR token against the stored hash, checks the current account and event permissions, confirms paid/unrefunded eligibility, and records the check-in in the same transaction. The existing unique successful-check-in index remains the final duplicate guard. Every protected RPC reevaluates active app authorization and event scope. Revoking access disables app assignments and scanner assignments immediately. Event/order/payment/ticket/check-in history is never removed by those revocations; the existing admin account deletion/anonymization RPC preserves and anonymizes order records.

The dashboard RPCs expose ticket counts only; they do not return order totals, payment records or revenue. The app supports organizer and scanner role-specific navigation, labeled icon tabs, event attendance/history, event-scoped staff invitations and assignments, native Expo Camera QR scanning, SecureStore-backed Supabase sessions, password recovery, pull-to-refresh and access rechecks. It uses only `EXPO_PUBLIC_SUPABASE_URL` and `EXPO_PUBLIC_SUPABASE_ANON_KEY`; never place a service-role key in the mobile environment.

### Mobile development

```powershell
Copy-Item mobile\.env.example mobile\.env.local
# Set the Supabase project URL and publishable/anon key in mobile\.env.local
Set-Location mobile
npm install
npm run typecheck
npx expo start --tunnel --go
```

Use Expo Go for development and verify camera behavior and secure-storage session persistence on a physical Android device. The native camera permission is declared by the Expo Camera config plugin. Email/password login uses the existing Supabase Auth project; configure the `tickshoworganizer://reset-password` recovery redirect under Supabase Auth URL settings.

### Android builds

```powershell
Set-Location mobile
npx eas login
npx eas build:configure
npm run build:apk       # internal Android APK, EAS profile "preview"
npm run build:android   # signed Android App Bundle, profile "production"
```

The `preview` profile produces an installable APK. The production profile produces an AAB. EAS must be linked to the project and Android signing credentials must be configured before a distributable build can be generated. Store EAS build-time `EXPO_PUBLIC_` values as public build variables; they are client configuration, not secrets. Never commit signing keys or private credentials.

Apply and validate the new database migration before releasing the app:

```powershell
# From the repository root, after reviewing the migration
npm run db:test
supabase db push
supabase functions deploy invite-event-staff
npm run db:bundle
```

Migration `0051` is forward-only and does not restore the retired organizer marketplace, role enum value, payouts or commissions. The website remains the administrator authorization console. The invite function requires the existing `BREVO_API_KEY`, `BREVO_FROM_EMAIL`, and `SITE_URL` Supabase Function secrets; `BREVO_FROM_NAME` is optional. No service-role key is needed in the app. Review access changes in the existing **Activity log** section. Administrator account deletion uses the existing anonymization flow, preserving transaction and check-in history.

## 11. Not included

Live Stripe TEST checkout/webhook delivery, Brevo delivery and deployed Supabase secrets require production-like credentials and have not been tested here. The public event grid, detail pages and carousel read the admin-managed showcase; there are no bundled sample-event fallbacks. Preserved DEMO / TEST PDFs are not valid for paid event entry.
