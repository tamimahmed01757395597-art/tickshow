# TickShow — Website Overview

**A plain-language guide to the platform, its features, user flows, administration and planned organizer app**

| Document detail | Value |
|---|---|
| Platform | TickShow |
| Public website | `https://tickshow-three.vercel.app` |
| Document date | 30 November 2026 |
| Code revision described | `cb9fe60` |
| Application type | Responsive React single-page website with a Supabase backend |
| Main technologies | React, TypeScript, Vite, Tailwind CSS, Supabase, Stripe TEST MODE, Vercel |
| Purpose of this document | Explain what the website currently does and how the main flows work |

> This document describes the TickShow website as implemented in the current repository. Features marked **planned** are not part of the live website yet.

---

## 1. Executive summary

TickShow is an event discovery and ticketing website. Visitors can browse events, open event detail pages, filter by category, sign in, register for free events, buy tickets for paid events through Stripe TEST MODE, and receive ticket PDFs by email. Administrators manage events, customers, orders, payments, support messages, staff access, platform settings and the public storefront from a hidden admin console.

The platform is built around a clear separation of responsibilities:

- The **public website** shows events and helps people book or register.
- The **customer account area** shows orders and allows ticket emails to be resent.
- The **payment system** uses Stripe in TEST MODE only and never charges real money.
- The **backend** records orders, payments and tickets, and issues tickets only after a trusted server-side confirmation.
- The **admin panel** is hidden, invite-only and server-authorized. It is the only place that shows platform-wide sales and verified revenue.
- The **planned organizer mobile app** will let assigned organizers see ticket counts for their own events and let scanners check tickets at the door. It will not show revenue.

---

## 2. At a glance

| Area | What exists today | Main user |
|---|---|---|
| Event discovery | Home page, event carousel, category filters, upcoming/ongoing/past listings | Public visitors |
| Event pages | Date, venue, price, status, lineup, images and booking call-to-action | Public visitors |
| Accounts | Email sign-up, login, confirmation, password reset and profile name | Customers |
| Free events | Free registration, server-created tickets, ticket PDF emailed | Customers |
| Paid events | Stripe TEST MODE checkout, signed webhooks, paid-only tickets | Customers |
| Ticket delivery | PDF tickets with QR codes, email delivery and resend from account/payment pages | Customers |
| Ticket verification | Public read-only QR verification page | Customers/attendees |
| Admin console | Hidden, invite-only dashboard with eleven management sections | Administrators |
| Storefront management | Admin control of visible, carousel, upcoming, ongoing and past events | Administrators |
| Support | Contact form, booking support form and admin support inbox | Visitors/customers/admin |
| Security | Supabase Auth, RLS, server-only secrets, signed webhooks, no browser payment marking | Platform |
| Organizer app | Planned React Native/Expo scan-only app; not built yet | Organizers/scanners |

---

## 3. The public website

### 3.1 Home page and event discovery

The home page is the main discovery surface. It includes:

- A hero section introducing TickShow.
- A **coverflow-style event carousel** for featured events. The carousel supports drag, arrow buttons, dots and keyboard arrow navigation.
- An events section showing current, past and filtered events.
- A **Categories** section that filters the event lineup by type.
- A promotional section and site footer.
- A sticky mobile call-to-action that changes based on the event and price.

Visitors can browse without an account. However, they must sign in or create an account before they can register or book.

### 3.2 Event detail pages

Each event has its own page with the important decision-making details:

- Event title and image
- Category
- Date and time information
- Venue and location
- Ticket price or free-registration label
- Event status, including cancelled state
- Lineup information when provided
- A call-to-action for registration or checkout

Paid events show **Get tickets**. Events with a display price of `0` show **Register free**. Past or cancelled events do not offer an active booking action.

The public catalog is controlled by administrators through the storefront management area. Public visibility also depends on event approval, publication status and cancellation state.

### 3.3 Event groups

The storefront separates events into groups:

| Group | Meaning |
|---|---|
| Upcoming | Events available for discovery and booking |
| Ongoing | Events currently taking place |
| Past | Events that have already happened |
| Carousel | Featured events shown in the home-page coverflow |

Administrators control which records are visible and which events appear in the carousel.

---

## 4. Customer accounts

TickShow uses Supabase Auth for accounts.

### 4.1 Available account flows

Customers can:

- Create an account with email and password.
- Confirm their email through a secure callback link.
- Log in and log out.
- Request a password reset.
- Choose a new password through a recovery link.
- Update their account name.
- View their verified orders.
- Resend ticket emails where allowed.
- Request permanent account deletion.

### 4.2 Account dashboard

The **Your account** page shows:

- The signed-in user's profile name.
- Orders connected to the account.
- Order number, status, amount, date and ticket email status.
- A button to email or resend ticket PDFs for paid/confirmed orders.
- A profile-name editor.
- A delete-account section.

Order and ticket information is stored in the TickShow database, not in browser storage.

### 4.3 Account deletion

Account deletion is deliberately careful:

- The user must be signed in.
- Deletion is confirmed with the user's password on a dedicated page.
- The sign-in and profile are removed.
- Financial order records are retained for record-keeping, with customer contact details anonymized.

---

## 5. Paid ticket checkout

Paid events use Stripe **TEST MODE** only. No live Stripe keys are used and no real money is charged.

### 5.1 Customer flow

1. The customer opens a paid event.
2. They select **Get tickets**.
3. If not signed in, they are asked to sign in or create an account.
4. They choose a quantity, up to the admin-controlled booking limit.
5. They enter full name, email address and phone number.
6. They continue to Stripe Checkout.
7. Stripe completes the TEST MODE payment.
8. The customer returns to a TickShow payment result page.
9. A signed Stripe webhook confirms the payment in the backend.
10. Tickets are issued and the PDF ticket email is sent.

### 5.2 Payment result pages

TickShow has result pages for:

- Confirmation
- Processing
- Failed payment
- Cancelled checkout

While an order is still pending, the confirmation page automatically refreshes so it can show the verified status after the webhook arrives.

### 5.3 Important payment rule

The browser never decides that an order is paid. Paid status can only be written by trusted server-side webhook processing after Stripe sends a signed event. This prevents a user from marking their own order as paid.

---

## 6. Free event registration

Events with a display price of `0` use a separate free registration flow. This flow does not use Stripe and does not create a payment charge.

### 6.1 Customer flow

1. The customer opens a free event.
2. They select **Register free**.
3. If not signed in, they are asked to sign in or create an account.
4. They choose a quantity, up to the admin-controlled booking limit.
5. They enter their name and phone number. The email is taken from the signed-in account.
6. TickShow validates eligibility on the server.
7. A real zero-total order is created.
8. The order is verified as a free payment and confirmed.
9. Real tickets are issued.
10. The ticket PDF is emailed automatically.

### 6.2 Free registration rules

Free registration checks the public event state, not just old ticket sales-window fields. This means an event that is publicly visible and not cancelled or past can still accept free registration even if operational sales dates are stale.

The server checks:

- The event exists and is publicly eligible.
- The event is not cancelled or past.
- Capacity and booking limits are respected.
- The signed-in user is valid.
- The registration is not abusive or repeated too quickly.

### 6.3 Booking limits

Administrators control **Max tickets per booking**. This limit is stored with the event and ticket type configuration. It is enforced on the server for both:

- Free registration
- Paid Stripe checkout

The browser also reflects the limit in the quantity controls, but the server remains the authority.

---

## 7. Tickets and QR verification

### 7.1 Ticket PDFs

Paid tickets and free-registration tickets are generated as PDFs and emailed to the customer. Each ticket contains a QR code that links to a unique verification URL.

The QR payload follows this pattern:

```text
/#/ticket/<ticket-id>?v=<verification-token>
```

TickShow stores a hashed verification token, not the raw token.

### 7.2 Ticket email delivery

Ticket emails are handled by server-side Edge Functions. Customers can request or resend ticket emails from:

- The payment result page
- The account dashboard
- The free registration confirmation screen

When a ticket email is regenerated, a fresh QR code is produced and earlier ticket PDFs are invalidated.

### 7.3 Public verification page

Scanning a ticket QR opens a public verification page. The page calls a server-side verification function and shows one of these outcomes:

- **Valid ticket** with event title, ticket number, date, venue, location and booking reference
- **Ticket not valid** if the token is invalid, revoked, previously checked in or otherwise not usable

This current verification page is **read-only**. It checks ticket validity; it does not record event attendance and does not act as staff check-in software.

---

## 8. Support, policies and information pages

TickShow includes public information pages that are reachable from the footer and public navigation.

| Page | Purpose |
|---|---|
| Events / Upcoming events / Categories | Browse the public event catalog |
| About | Explain what TickShow is and where it operates |
| How it works | Three-step overview: discover, book, experience |
| Contact | General enquiry form |
| Terms & conditions | Summary of payments, event information, accounts and external links |
| Privacy policy | Data collected, cookies/storage, analytics, account deletion and third parties |
| FAQs | Answers about payments, accounts, events and filters |
| Help center | Guidance for browsing, filtering and booking |
| Booking support | Form for questions about a specific order or ticket |

Contact and booking-support submissions are stored for administrative review. The support email displayed on public pages comes from platform settings managed by the administrator.

---

## 9. Admin console

### 9.1 Access model

The admin console is hidden and not linked from public navigation. Its base hash route is:

```text
#/tickshow-control
```

Old or retired admin paths render a normal application 404 and never redirect to the admin dashboard. Private and admin routes are marked `noindex`.

Administrators do not get access simply by knowing the URL. Every admin read and write is authorized by server-side checks. Staff access is issued through single-use administrator invitations and explicit role assignments.

### 9.2 Admin sections

| Section | What it does |
|---|---|
| Overview | Shows live platform statistics and analytics |
| Events | Review, approve, publish and edit event listings |
| Customers | Find customer accounts and manage account status |
| Orders & tickets | Review orders and update operational order status |
| Payments | Read-only payment records created by trusted webhook processing |
| Support | Review customer support messages and moderate event reviews |
| Activity log | Append-only audit trail of administrative changes |
| Staff & roles | Assign roles and issue single-use admin invitations |
| Event showcase | Control upcoming, ongoing, past and carousel storefront records |
| Ticket design | Create saved event-specific layouts for printable customer tickets |
| Platform settings | Edit public configuration such as support details and announcements |

### 9.3 Admin visibility

The admin overview includes platform-wide information such as:

- Registered users
- Customers and staff
- Total events
- Published events
- Storefront listings and visible listings
- Pending approvals
- Tickets sold
- Successful orders
- Verified revenue
- Payment success rate
- Top-performing events

This is the intended place for platform-wide ticket sales and revenue visibility.

### 9.4 Showcase controls

Administrators can edit storefront fields including:

- Title, slug, category, date and venue
- Images and image alternative text
- Description and lineup
- Display price
- Maximum tickets per booking
- Public visibility
- Event group
- Carousel inclusion and order
- Cancelled state

Setting the display price to `0` turns the event into a free registration event.

### 9.5 Platform settings and audit trail

Administrators can update public platform settings. Administrative mutations are written to an audit log, creating an append-only trail of who changed what and when.

---

## 10. Backend architecture

### 10.1 Main building blocks

| Layer | Role |
|---|---|
| React + Vite frontend | Public website, customer flows and admin console |
| Supabase Auth | User accounts, sessions, confirmation, password reset and staff identity |
| Supabase PostgreSQL | Events, orders, payments, tickets, staff assignments, support data and audit records |
| Row Level Security | Restricts who can read or change records |
| RPC functions | Server-side business logic for privileged operations |
| Edge Functions | Stripe checkout, Stripe webhook processing, free registration and ticket delivery |
| Stripe TEST MODE | Payment checkout and payment events |
| Vercel | Website hosting and deployment |

### 10.2 Important data records

The backend records:

- User profiles and roles
- Event listings
- Storefront showcase records
- Orders and order status
- Payment provider, status, amount and references
- Tickets with hashed QR verification tokens
- Ticket check-in history
- Staff assignments
- Support messages and reviews
- Audit log entries

Financial records are preserved and are not broadly deleted.

### 10.3 Server-authoritative design

Privileged actions are intentionally kept on the server:

- Prices used by checkout are read from the database.
- Paid status is written only by signed Stripe webhook processing.
- Webhook events are signature-verified, idempotent and reject live mode.
- Free registration creates real orders and tickets through a protected server function.
- Ticket emails and QR generation happen in server-side Edge Functions.
- Secrets such as Stripe keys, Brevo credentials and Supabase service-role keys never go to the browser.

The browser only uses public configuration such as the Supabase URL and anonymous key, plus optional site and analytics settings.

---

## 11. Security and privacy overview

### 11.1 Access control

- Public visitors can browse events and read public information pages.
- Customers must sign in to book, register or view account orders.
- Customers can only access their own orders and tickets.
- Administrators are verified server-side before admin reads and writes.
- Payments are read-only in the admin panel.
- Retired admin routes do not redirect and render 404.
- Private routes are excluded from indexing.

### 11.2 Payment safety

- Stripe runs in TEST MODE only.
- No live keys are used.
- The browser sends no price it can manipulate.
- The browser cannot mark an order paid.
- Signed webhooks are the only source of paid Stripe status and paid ticket issuance.
- Webhook processing rejects `livemode` events and uses an event ledger to prevent duplicate processing.

### 11.3 Free registration safety

Free registration uses a separate zero-total, server-only path. It creates real paid-verified orders and tickets, but it does not touch Stripe checkout or webhook handling. This keeps paid Stripe status isolated from free issuance.

### 11.4 Browser storage and analytics

- Supabase authentication keeps a sign-in session in the browser.
- A localStorage preference records dismissal of the cookie notice.
- Orders and confirmations are stored in the database.
- Optional Plausible analytics can be enabled by the site operator and is designed to count page views without advertising cookies.

### 11.5 Content integrity

The website does not present invented team members, authors, credentials, testimonials, reviews, ratings or statistics as real. Support and contact details are driven by platform settings rather than hard-coded invented details.

---

## 12. SEO and public-page handling

Public event and information pages are designed for discovery:

- Public event pages use path-style URLs such as `/event/<slug>`.
- The website pre-renders public HTML for key pages.
- Metadata and structured data are generated where appropriate.
- Private, admin, error and account-required routes are marked `noindex`.
- Images use responsive source sets and lazy loading.
- Optional analytics can be enabled without advertising cookies.

Search Console and Bing verification, Lighthouse checks and some external SEO follow-up remain operational tasks rather than built application features.

---

## 13. Current limitations

| Limitation | Meaning |
|---|---|
| Stripe TEST MODE only | Paid checkout uses test credentials; no real money is charged |
| No live organizer app yet | The Expo/React Native organizer app is planned, not built |
| Ticket verification is read-only | The public QR page checks validity but does not record staff check-in |
| No public admin links | Admin access is deliberately hidden and invite-only |
| No invented proof content | Team, testimonials, reviews and ratings are not fabricated |

---

## 14. Planned organizer mobile app

A React Native/Expo app is planned for event-day operations. It is not part of the current website.

### 14.1 Goals

The app will support:

- Organizer sign-in using Supabase accounts.
- A list of only the events assigned to that organizer.
- Ticket sales counts for those assigned events.
- Attendance and check-in counts.
- QR scanning to verify tickets at the entrance.
- Manager assignment of scanner staff for their own events.
- Admin-controlled access from the web admin panel.

### 14.2 Revenue boundary

Organizers will **not** see revenue.

| User | Can see |
|---|---|
| Organizer/manager | Assigned events only, ticket counts only, check-in counts, scanner staff management |
| Scanner | Assigned event scan screen and scan results only |
| Admin | Platform-wide ticket sales, verified revenue, orders, payments and all administrative controls |

The mobile app will not expose total revenue or other organizers' event sales.

### 14.3 Scan-only decision

The first version will be **scan-only**. It will report clear outcomes such as:

- Checked in successfully
- Already used
- Invalid
- Wrong event
- Not paid or refunded
- Not authorized

It will not support reversing or undoing a check-in in version one.

### 14.4 Backend work required

The app will need new server-authoritative RPCs for:

- Listing assigned events
- Event ticket-count dashboard
- Atomic QR scan and check-in
- Assigning and removing scanner staff
- Returning scan results with strict permission checks

The scan must be race-safe so two simultaneous scans cannot both succeed for the same ticket. The existing hashed QR tokens, ticket check-in ledger, one-success-per-ticket constraint and event-staff permission model provide the foundation.

### 14.5 Deployment order

When implemented, the rollout should follow this order:

1. Database migrations and RPCs
2. Database tests for permission and scan boundaries
3. Admin panel access controls
4. Expo app build and device testing
5. EAS release build for Android/iOS

---

## 15. How to explain TickShow in one minute

TickShow is an event discovery and ticketing website. Visitors browse events, open event pages, filter by category and sign in to book. Paid events use Stripe TEST MODE, so no real money is charged. Free events use a separate registration flow that creates real tickets and emails a QR-code PDF. Stripe webhooks, not the browser, confirm paid orders. Customers can view orders, resend ticket emails and verify QR tickets. Administrators manage events, orders, support, staff, platform settings and the public storefront from a hidden console, and they are the only users who see platform-wide sales and verified revenue. A planned Expo mobile app will let assigned organizers see ticket counts for their own events and let staff scan tickets at the door, without showing revenue.

---

## 16. Glossary

| Term | Meaning |
|---|---|
| Storefront | The public event catalog shown on the website |
| Showcase record | Admin-managed public listing for an event |
| Display price | Public ticket price; `0` means free registration |
| Max tickets per booking | Admin-controlled quantity limit for free and paid bookings |
| Order | A purchase or free registration record |
| Payment | A provider record linked to an order |
| Ticket | An issued admission record with a unique QR verification token |
| QR verification | Read-only check that a scanned QR ticket is valid |
| Check-in | Staff action that records attendance at the event entrance |
| Organizer/manager | Planned app user who manages assigned events and scanner staff |
| Scanner | Planned app user who scans tickets for assigned events |
| TEST MODE | Stripe test environment where no real money is charged |
