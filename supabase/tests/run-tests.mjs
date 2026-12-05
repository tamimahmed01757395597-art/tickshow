import { PGlite } from "@electric-sql/pglite";
import { readFile, readdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "..", "..");
const migrationsDir = path.join(root, "supabase", "migrations");

const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const USER = {
  admin: id(1),
  userA: id(2),
  userB: id(3),
  staff: id(4),
  customerA: id(5),
  customerB: id(6),
  legacy: id(90),
  missingProfile: id(91),
};
const EVENT = { publicA: id(201), draftA: id(202), publicB: id(203), draftB: id(204) };
const TICKET_TYPE = id(301);
const ORDER = { a: id(401), b: id(402) };
const ORDER_ITEM = { a: id(411), b: id(412) };
const PAYMENT = id(501);
const TICKET = { a: id(601), b: id(602), paid: id(603) };
const PAID_TICKET_TOKEN = "c".repeat(64);
const STRIPE_TICKET_TOKEN = "d".repeat(64);
const STORAGE_OBJECT = { event: id(801), ticketFile: id(802), avatar: id(803) };

const db = new PGlite();
let passed = 0;
let failed = 0;

function ok(name, condition, detail = "") {
  if (condition) {
    passed += 1;
    console.log(`  PASS  ${name}`);
  } else {
    failed += 1;
    console.error(`  FAIL  ${name}${detail ? ` :: ${detail}` : ""}`);
  }
}

async function q(sql, params = []) {
  return db.query(sql, params);
}

async function setClaims(claims) {
  await q("SELECT set_config('request.jwt.claims', $1, false)", [JSON.stringify(claims)]);
}

async function resetSession() {
  await db.exec("RESET ROLE");
  await setClaims({});
}

async function asRole(role, claims, fn) {
  await resetSession();
  await setClaims(claims);
  await db.exec(`SET ROLE ${role}`);
  try {
    return await fn();
  } finally {
    await resetSession();
  }
}

const asAnon = (fn) => asRole("anon", {}, fn);
const asAuth = (userId, email, fn) =>
  asRole("authenticated", { sub: userId, role: "authenticated", email }, fn);
const asService = (fn) => asRole("service_role", { role: "service_role" }, fn);
const asServiceAs = (userId, email, fn) =>
  asRole("service_role", { sub: userId, role: "service_role", email }, fn);

async function expectError(name, sql, params = []) {
  try {
    await q(sql, params);
    ok(name, false, "expected an error but the statement succeeded");
  } catch (error) {
    ok(name, true, String(error.message).slice(0, 120));
  }
}

async function count(sql, params = []) {
  const result = await q(sql, params);
  return Number(result.rows[0].count);
}

async function ids(sql, params = []) {
  const result = await q(sql, params);
  return result.rows.map((row) => row.id);
}

async function applyShims() {
  await db.exec(`
    CREATE ROLE anon NOLOGIN;
    CREATE ROLE authenticated NOLOGIN;
    CREATE ROLE service_role NOLOGIN BYPASSRLS;

    CREATE SCHEMA auth;
    CREATE SCHEMA extensions;
    GRANT USAGE ON SCHEMA extensions TO anon, authenticated, service_role;
    CREATE FUNCTION extensions.gen_random_bytes(p_bytes integer)
    RETURNS bytea
    LANGUAGE sql
    VOLATILE
    AS $$
      SELECT decode(
        substr(repeat(md5(gen_random_uuid()::text), ceil(p_bytes / 16.0)::integer), 1, p_bytes * 2),
        'hex'
      );
    $$;
    CREATE FUNCTION extensions.digest(p_data bytea, p_algorithm text)
    RETURNS bytea
    LANGUAGE sql
    IMMUTABLE
    AS $$
      SELECT decode(
        md5(encode(p_data, 'hex')) || md5(p_algorithm || encode(p_data, 'hex')),
        'hex'
      );
    $$;

    CREATE TABLE auth.users (
      id uuid PRIMARY KEY,
      email text,
      raw_user_meta_data jsonb NOT NULL DEFAULT '{}'::jsonb,
      created_at timestamptz NOT NULL DEFAULT now()
    );

    CREATE FUNCTION auth.jwt() RETURNS jsonb
    LANGUAGE sql STABLE
    AS $$
      SELECT coalesce(
        nullif(current_setting('request.jwt.claims', true), '')::jsonb,
        jsonb_build_object(
          'sub', nullif(current_setting('request.jwt.claim.sub', true), ''),
          'role', nullif(current_setting('request.jwt.claim.role', true), ''),
          'email', nullif(current_setting('request.jwt.claim.email', true), '')
        )
      );
    $$;

    CREATE FUNCTION auth.uid() RETURNS uuid
    LANGUAGE sql STABLE
    AS $$
      SELECT (auth.jwt() ->> 'sub')::uuid;
    $$;

    CREATE SCHEMA storage;
    CREATE TABLE storage.buckets (
      id text PRIMARY KEY,
      name text NOT NULL,
      public boolean NOT NULL DEFAULT false,
      file_size_limit bigint,
      allowed_mime_types text[]
    );
    CREATE TABLE storage.objects (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      bucket_id text NOT NULL REFERENCES storage.buckets(id),
      name text NOT NULL,
      owner uuid,
      metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now()
    );
    -- Supabase enables RLS on storage.objects by default. The shim must do the
    -- same because migration 0012 intentionally does not ALTER that table.
    ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;

    GRANT USAGE ON SCHEMA auth TO anon, authenticated, service_role;
    GRANT SELECT, INSERT ON auth.users TO service_role;
    GRANT SELECT ON auth.users TO anon, authenticated;
    GRANT USAGE ON SCHEMA storage TO anon, authenticated, service_role;
    GRANT SELECT ON storage.buckets TO anon, authenticated, service_role;
    GRANT SELECT, INSERT, UPDATE, DELETE ON storage.objects TO anon, authenticated, service_role;
  `);
}

async function applyMigrations() {
  const files = (await readdir(migrationsDir))
    .filter((file) => file.endsWith(".sql"))
    .sort();
  for (const file of files) {
    if (file === "0013_admin_auth_and_invitations.sql") {
      await q(
        `INSERT INTO auth.users (id, email, raw_user_meta_data, created_at)
         VALUES ($1, 'legacy-customer@tickshow.test', '{"full_name":"Legacy Customer"}'::jsonb,
                 '2024-01-02T03:04:05Z')`,
        [USER.legacy],
      );
    }
    let sql = await readFile(path.join(migrationsDir, file), "utf8");
    if (file === "0021_ticket_delivery_and_one_time_download.sql") {
      sql = sql.replace(
        "CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA extensions;",
        "-- pgcrypto is represented by deterministic test shims in PGlite.",
      );
    }
    if (file === "0027_remove_organizer_subsystem.sql") {
      // Simulate deleting the empty managed bucket through Supabase Storage.
      await db.exec("DELETE FROM storage.buckets WHERE id = 'organizer-logos'");
    }
    if (file === "0030_repair_showcase_catalog_links.sql") {
      await db.exec(
        "ALTER TABLE public.storefront_events DISABLE TRIGGER trg_sync_storefront_event_to_catalog",
      );
      await q(
        `INSERT INTO public.storefront_events (
          slug, title, category, date_label, date_value, organizer_name,
          starts_at, ends_at, capacity, is_visible
        ) VALUES (
          'legacy-unlinked-event', 'Legacy Unlinked Event', 'Concerts & Music',
          'Test date', CURRENT_DATE + 10, 'Legacy Organizer',
          now() + interval '10 days', now() + interval '11 days', 12, false
        )`,
      );
      await db.exec(
        "ALTER TABLE public.storefront_events ENABLE TRIGGER trg_sync_storefront_event_to_catalog",
      );
    }
    await db.exec(sql);
    console.log(`  APPLIED ${file}`);
  }
}

async function seedTestContext() {
  await asService(async () => {
    const users = [
      [USER.admin, "admin@tickshow.test"],
      [USER.userA, "user-a@tickshow.test"],
      [USER.userB, "user-b@tickshow.test"],
      [USER.staff, "staff@tickshow.test"],
      [USER.customerA, "customer-a@tickshow.test"],
      [USER.customerB, "customer-b@tickshow.test"],
    ];
    for (const [userId, email] of users) {
      await q("INSERT INTO auth.users (id, email) VALUES ($1, $2)", [userId, email]);
      await q(
        `INSERT INTO public.profiles (id, full_name, email)
         VALUES ($1, $2, $3)
         ON CONFLICT (id) DO NOTHING`,
        [userId, email.split("@")[0], email],
      );
    }

    const roleId = async (name) => {
      const result = await q("SELECT id FROM public.roles WHERE name = $1", [name]);
      return result.rows[0].id;
    };
    for (const [userId, roleName] of [
      [USER.admin, "admin"],
      [USER.userA, "customer"],
      [USER.userB, "customer"],
      [USER.staff, "staff"],
      [USER.customerA, "customer"],
      [USER.customerB, "customer"],
    ]) {
      await q(
        `INSERT INTO public.user_roles (user_id, role_id, assigned_by)
         VALUES ($1, $2, $3)`,
        [userId, await roleId(roleName), USER.admin],
      );
    }

    const categoryResult = await q(
      "SELECT id FROM public.event_categories WHERE slug = 'concerts-music'",
    );
    const categoryId = categoryResult.rows[0].id;

    await q(
      `INSERT INTO public.events (id, organizer_name, category_id, created_by, title, slug, starts_at, ends_at, status, approval_status, approved_at, published_at)
       VALUES ($1, 'Organizer Alpha', $2, $3, 'Public Alpha', 'public-alpha', now() + interval '1 day', now() + interval '2 days', 'published', 'approved', now(), now())`,
      [EVENT.publicA, categoryId, USER.userA],
    );
    await q(
      `INSERT INTO public.events (id, organizer_name, category_id, created_by, title, slug, starts_at, ends_at, status, approval_status)
       VALUES ($1, 'Organizer Alpha', $2, $3, 'Draft Alpha', 'draft-alpha', now() + interval '3 day', now() + interval '4 days', 'draft', 'pending')`,
      [EVENT.draftA, categoryId, USER.userA],
    );
    await q(
      `INSERT INTO public.events (id, organizer_name, category_id, created_by, title, slug, starts_at, ends_at, status, approval_status, approved_at, published_at)
       VALUES ($1, 'Organizer Beta', $2, $3, 'Public Beta', 'public-beta', now() + interval '5 day', now() + interval '6 days', 'published', 'approved', now(), now())`,
      [EVENT.publicB, categoryId, USER.userB],
    );
    await q(
      `INSERT INTO public.events (id, organizer_name, category_id, created_by, title, slug, starts_at, ends_at, status, approval_status)
       VALUES ($1, 'Organizer Beta', $2, $3, 'Draft Beta', 'draft-beta', now() + interval '7 day', now() + interval '8 days', 'draft', 'pending')`,
      [EVENT.draftB, categoryId, USER.userB],
    );

    await q(
      `INSERT INTO public.event_staff (event_id, user_id, permission, status, assigned_by)
       VALUES ($1, $2, 'checkin', 'active', $3)`,
      [EVENT.publicA, USER.staff, USER.admin],
    );

    await q(
      `INSERT INTO public.ticket_types (id, event_id, name, price_amount, currency, quantity_total, max_per_order, sales_start_at, sales_end_at)
       VALUES ($1, $2, 'General admission', 1200, 'BDT', 100, 8, now() - interval '1 day', now() + interval '10 days')`,
      [TICKET_TYPE, EVENT.publicA],
    );

    for (const [orderId, eventId, customerId, email] of [
      [ORDER.a, EVENT.publicA, USER.customerA, "customer-a@tickshow.test"],
      [ORDER.b, EVENT.publicB, USER.customerB, "customer-b@tickshow.test"],
    ]) {
      await q(
        `INSERT INTO public.orders (id, customer_id, event_id, status, currency, subtotal_amount, total_amount, buyer_name, buyer_email, paid_at)
         VALUES ($1, $2, $3, 'paid', 'BDT', 2400, 2400, 'Test Buyer', $4, now())`,
        [orderId, customerId, eventId, email],
      );
      await q(
        `INSERT INTO public.order_items (id, order_id, ticket_type_id, quantity, unit_price_amount, line_total_amount, currency)
         VALUES ($1, $2, $3, 2, 1200, 2400, 'BDT')`,
        [orderId === ORDER.a ? ORDER_ITEM.a : ORDER_ITEM.b, orderId, TICKET_TYPE],
      );
    }

    await q(
      `INSERT INTO public.payments (id, order_id, payment_intent_id, amount, currency, status, payment_method, verified_at)
       VALUES ($1, $2, 'pi_phase1_test', 2400, 'BDT', 'succeeded', 'card', now())`,
      [PAYMENT, ORDER.a],
    );

    for (const [ticketId, orderId, orderItemId, customerId, hash] of [
      [TICKET.a, ORDER.a, ORDER_ITEM.a, USER.customerA, "a".repeat(64)],
      [TICKET.b, ORDER.b, ORDER_ITEM.b, USER.customerB, "b".repeat(64)],
    ]) {
      await q(
        `INSERT INTO public.tickets (
           id, order_id, order_item_id, customer_id, event_id, ticket_type_id,
           qr_token_hash, order_item_ticket_number, order_ticket_number
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, 1, 1)`,
          [ticketId, orderId, orderItemId, customerId, EVENT.publicA, TICKET_TYPE, hash],
      );
    }
    await q(
      `INSERT INTO public.tickets (
           id, order_id, order_item_id, customer_id, event_id, ticket_type_id,
           qr_token_hash, order_item_ticket_number, order_ticket_number
       ) VALUES (
           $1, $2, $3, $4, $5, $6,
           encode(extensions.digest(convert_to($7, 'UTF8'), 'sha256'), 'hex'), 2, 2
       )`,
      [
          TICKET.paid,
          ORDER.a,
          ORDER_ITEM.a,
          USER.customerA,
          EVENT.publicA,
          TICKET_TYPE,
          PAID_TICKET_TOKEN,
      ],
    );

    await q(
      `INSERT INTO public.reviews (event_id, customer_id, rating, comment, status)
       VALUES ($1, $2, 5, 'Pending review', 'pending')`,
      [EVENT.publicA, USER.customerA],
    );
    await q(
      `INSERT INTO public.reviews (event_id, customer_id, rating, comment, status)
       VALUES ($1, $2, 4, 'Approved review', 'approved')`,
      [EVENT.publicA, USER.customerB],
    );

    await q(
      `INSERT INTO public.notifications (user_id, type, title) VALUES ($1, 'system', 'Customer A notice')`,
      [USER.customerA],
    );
    await q(
      `INSERT INTO public.notifications (user_id, type, title) VALUES ($1, 'system', 'Customer B notice')`,
      [USER.customerB],
    );

    await q(
      `INSERT INTO public.platform_settings (key, value, is_public) VALUES ('public.notice', '"hello"'::jsonb, true)`,
    );
    await q(
      `INSERT INTO public.platform_settings (key, value, is_public) VALUES ('internal.rate', '"secret"'::jsonb, false)`,
    );

    await db.exec(`
      INSERT INTO storage.objects (id, bucket_id, name)
      VALUES ('${STORAGE_OBJECT.event}', 'event-images', '${EVENT.publicA}/cover.jpg');
      INSERT INTO storage.objects (id, bucket_id, name)
      VALUES ('${STORAGE_OBJECT.ticketFile}', 'ticket-files', '${ORDER.a}/${TICKET.a}/pass.pdf');
      INSERT INTO storage.objects (id, bucket_id, name)
      VALUES ('${STORAGE_OBJECT.avatar}', 'user-avatars', '${USER.customerA}/avatar.png');
    `);
  });
}

async function testSchema() {
  console.log("\n[1] Schema, constraints and triggers");
  const legacyProfile = await q(
    `SELECT email, full_name, created_at FROM public.profiles WHERE id = $1`,
    [USER.legacy],
  );
  ok(
    "migration backfills profiles for existing Auth users and preserves their signup date",
    legacyProfile.rows[0]?.email === "legacy-customer@tickshow.test" &&
      legacyProfile.rows[0]?.full_name === "Legacy Customer" &&
      new Date(legacyProfile.rows[0]?.created_at).toISOString() === "2024-01-02T03:04:05.000Z",
    JSON.stringify(legacyProfile.rows[0]),
  );
  const repairedShowcase = await q(
    `SELECT showcase.normalized_event_id, event.title, ticket_type.name
     FROM public.storefront_events showcase
     JOIN public.events event ON event.id = showcase.normalized_event_id
     JOIN public.ticket_types ticket_type ON ticket_type.event_id = event.id
     WHERE showcase.slug = 'legacy-unlinked-event'`,
  );
  ok(
    "migration links complete legacy showcase events to the admin catalog",
    repairedShowcase.rows[0]?.normalized_event_id &&
      repairedShowcase.rows[0]?.title === "Legacy Unlinked Event" &&
      repairedShowcase.rows[0]?.name === "General Admission",
    JSON.stringify(repairedShowcase.rows[0]),
  );
  await q("DELETE FROM public.events WHERE slug = 'legacy-unlinked-event'");
  await q("DELETE FROM public.storefront_events WHERE slug = 'legacy-unlinked-event'");

  const tableCount = await count(
    `SELECT count(*) FROM information_schema.tables
     WHERE table_schema = 'public' AND table_type = 'BASE TABLE'`,
  );
  ok("all application tables created", tableCount === 31, `found ${tableCount}`);

  const rlsCount = await count(
    `SELECT count(*) FROM pg_tables
     WHERE schemaname = 'public' AND rowsecurity = true`,
  );
  ok("RLS enabled on all application tables", rlsCount === 31, `found ${rlsCount}`);
  const designBucket = await q(
    "SELECT public FROM storage.buckets WHERE id = 'ticket-design-assets'",
  );
  ok("ticket design artwork uses a private storage bucket", designBucket.rows[0]?.public === false);
  const removedTables = await count(
    `SELECT count(*) FROM information_schema.tables
     WHERE table_schema = 'public'
       AND table_name IN (
         'organizers', 'organizer_staff', 'organizer_invitations',
         'organizer_payouts', 'organizer_commissions'
       )`,
  );
  ok("organizer and payout tables are removed", removedTables === 0);
  const organizerColumns = await count(
    `SELECT count(*) FROM information_schema.columns
     WHERE table_schema = 'public' AND column_name = 'organizer_id'`,
  );
  ok("event records no longer depend on organizer IDs", organizerColumns === 0);

  await q("ALTER TABLE auth.users DISABLE TRIGGER on_auth_user_created");
  await q(
    `INSERT INTO auth.users (id, email, raw_user_meta_data, created_at)
     VALUES ($1, 'missing-profile@tickshow.test', '{"full_name":"Recovered Customer"}'::jsonb,
             '2025-03-04T05:06:07Z')`,
    [USER.missingProfile],
  );
  await q("ALTER TABLE auth.users ENABLE TRIGGER on_auth_user_created");
  await asAuth(USER.admin, "admin@tickshow.test", async () => {
    const rows = await q(
      `SELECT id, full_name, email, created_at
       FROM public.admin_list_customers()
       WHERE id = $1`,
      [USER.missingProfile],
    );
    ok(
      "admin customer directory repairs and returns Auth users missing profiles",
      rows.rows[0]?.id === USER.missingProfile &&
        rows.rows[0]?.full_name === "Recovered Customer" &&
        rows.rows[0]?.email === "missing-profile@tickshow.test" &&
        new Date(rows.rows[0]?.created_at).toISOString() === "2025-03-04T05:06:07.000Z",
      JSON.stringify(rows.rows[0]),
    );
  });
  await asAuth(USER.customerA, "customer-a@tickshow.test", async () => {
    await expectError(
      "customers cannot call the admin customer directory",
      "SELECT * FROM public.admin_list_customers()",
    );
    await expectError(
      "customers cannot call the admin event directory",
      "SELECT * FROM public.admin_list_events()",
    );
  });

  await expectError(
    "negative ticket price rejected",
    `INSERT INTO public.ticket_types (event_id, name, price_amount, quantity_total, sales_start_at, sales_end_at)
     VALUES ($1, 'Negative', -1, 5, now(), now() + interval '1 day')`,
    [EVENT.publicA],
  );
  await expectError(
    "event end before start rejected",
    `INSERT INTO public.events (organizer_name, category_id, title, slug, starts_at, ends_at)
     SELECT 'Test Organizer', id, 'Bad window', 'bad-window', now(), now() - interval '1 day'
     FROM public.event_categories WHERE slug = 'sports'`,
  );
  await expectError(
    "duplicate event slug rejected",
    `INSERT INTO public.events (organizer_name, category_id, title, slug, starts_at, ends_at)
     SELECT 'Test Organizer', id, 'Duplicate slug', 'public-alpha', now(), now() + interval '1 day'
     FROM public.event_categories WHERE slug = 'sports'`,
  );
  await expectError(
    "duplicate payment intent rejected",
    `INSERT INTO public.payments (order_id, payment_intent_id, amount, currency)
     VALUES ($1, 'pi_phase1_test', 100, 'BDT')`,
    [ORDER.b],
  );
  await expectError(
    "refund above payment amount rejected",
    `INSERT INTO public.refunds (payment_id, order_id, amount, currency, status, processed_at)
     VALUES ($1, $2, 3000, 'BDT', 'succeeded', now())`,
    [PAYMENT, ORDER.a],
  );

  const inventoryBefore = await q(
    "SELECT available_quantity FROM public.ticket_inventory WHERE ticket_type_id = $1",
    [TICKET_TYPE],
  );
  ok("inventory counter created with ticket type", inventoryBefore.rows[0]?.available_quantity === 100);

  await q(
    `INSERT INTO public.ticket_inventory_reservations (ticket_type_id, order_id, quantity, status, expires_at, idempotency_key, confirmed_at)
     VALUES ($1, $2, 2, 'confirmed', now() + interval '10 min', 'phase1-check-1', now())`,
    [TICKET_TYPE, ORDER.a],
  );
  const inventoryAfter = await q(
    "SELECT reserved_quantity, sold_quantity, available_quantity FROM public.ticket_inventory WHERE ticket_type_id = $1",
    [TICKET_TYPE],
  );
  ok(
    "reservation updates inventory counters atomically",
    inventoryAfter.rows[0]?.sold_quantity === 2 &&
      inventoryAfter.rows[0]?.available_quantity === 98,
    JSON.stringify(inventoryAfter.rows[0]),
  );
  await expectError(
    "reservation beyond total inventory rejected",
    `INSERT INTO public.ticket_inventory_reservations (ticket_type_id, order_id, quantity, status, expires_at, confirmed_at)
     VALUES ($1, $2, 200, 'confirmed', now() + interval '10 min', now())`,
    [TICKET_TYPE, ORDER.a],
  );

  await q(
    `INSERT INTO public.ticket_checkins (ticket_id, event_id, scanned_by, result)
     VALUES ($1, $2, $3, 'success')`,
    [TICKET.a, EVENT.publicA, USER.staff],
  );
  await expectError(
    "second successful check-in rejected",
    `INSERT INTO public.ticket_checkins (ticket_id, event_id, scanned_by, result)
     VALUES ($1, $2, $3, 'success')`,
    [TICKET.a, EVENT.publicA, USER.staff],
  );
  const ticketAfterCheckin = await q(
    "SELECT status, checkin_status FROM public.tickets WHERE id = $1",
    [TICKET.a],
  );
  ok(
    "successful check-in updates ticket state",
    ticketAfterCheckin.rows[0]?.status === "used" &&
      ticketAfterCheckin.rows[0]?.checkin_status === "checked_in",
  );
  await expectError(
    "duplicate per-order ticket numbering is rejected",
    `INSERT INTO public.tickets (
       order_id, order_item_id, customer_id, event_id, ticket_type_id,
       qr_token_hash, order_item_ticket_number, order_ticket_number
     ) VALUES ($1, $2, $3, $4, $5, $6, 1, 1)`,
    [ORDER.a, ORDER_ITEM.a, USER.customerA, EVENT.publicA, TICKET_TYPE, "d".repeat(64)],
  );
  await asAnon(async () => {
    const paidTicket = await q(
      "SELECT valid, ticket_number, is_demo FROM public.verify_ticket_by_id($1, $2)",
      [TICKET.paid, PAID_TICKET_TOKEN],
    );
    ok(
      "paid-ticket QR verification requires a verified payment",
      paidTicket.rows[0]?.valid === true &&
        paidTicket.rows[0]?.ticket_number === 2 &&
        paidTicket.rows[0]?.is_demo === false,
      JSON.stringify(paidTicket.rows[0]),
    );
  });

  const privileges = await q(`
    SELECT
      has_table_privilege('authenticated', 'public.profiles', 'SELECT') AS profiles_select,
      has_table_privilege('authenticated', 'public.profiles', 'UPDATE') AS profiles_update,
      has_table_privilege('authenticated', 'public.storefront_events', 'INSERT') AS showcase_insert,
      has_table_privilege('anon', 'public.storefront_events', 'SELECT') AS showcase_public_select,
      has_function_privilege('authenticated', 'public.has_role(public.app_role)', 'EXECUTE') AS has_role_execute
  `);
  const p = privileges.rows[0] ?? {};
  ok(
    "explicit client table and function privileges are granted",
    p.profiles_select === true &&
      p.profiles_update === true &&
      p.showcase_insert === true &&
      p.showcase_public_select === true &&
      p.has_role_execute === true,
    JSON.stringify(p),
  );
}

async function testRls() {
  console.log("\n[2] RLS, role separation and cross-tenant isolation");

  await asAnon(async () => {
    const visible = await ids("SELECT id FROM public.events");
    ok(
      "anon sees only published approved events",
      visible.length === 2 && visible.includes(EVENT.publicA) && visible.includes(EVENT.publicB),
      JSON.stringify(visible),
    );
    const reviews = await ids("SELECT id FROM public.reviews");
    ok("anon sees only approved reviews", reviews.length === 1, JSON.stringify(reviews));
    const settingsResult = await q("SELECT key FROM public.platform_settings");
    const settingKeys = settingsResult.rows.map((row) => row.key);
    ok(
      "anon sees only public settings",
      settingKeys.length === 3 &&
        settingKeys.includes("public.notice") &&
        settingKeys.includes("public.announcement") &&
        settingKeys.includes("public.support_email") &&
        !settingKeys.includes("internal.rate"),
      JSON.stringify(settingKeys),
    );
    const audit = await count("SELECT count(*) FROM public.audit_logs");
    ok("anon cannot read audit logs", audit === 0);
  });

  await asAuth(USER.userA, "user-a@tickshow.test", async () => {
    const visible = await ids("SELECT id FROM public.events");
    ok(
      "regular user cannot see private event drafts",
      visible.includes(EVENT.publicA) && !visible.includes(EVENT.draftA) && !visible.includes(EVENT.draftB),
      JSON.stringify(visible),
    );
    const orders = await ids("SELECT id FROM public.orders");
    ok("regular user cannot read other customers' orders", orders.length === 0, JSON.stringify(orders));
    await expectError(
      "regular user cannot create catalog events",
      `INSERT INTO public.events (organizer_name, category_id, title, slug, starts_at, ends_at)
       SELECT 'Unauthorized', id, 'Unauthorized event', 'unauthorized-event', now(), now() + interval '1 day'
       FROM public.event_categories WHERE slug = 'sports'`,
    );
    await q("DELETE FROM public.events WHERE id = $1", [EVENT.publicA]);
    const publicEventRemains = await count(
      "SELECT count(*) FROM public.events WHERE id = $1",
      [EVENT.publicA],
    );
    ok("regular user cannot delete catalog events", publicEventRemains === 1);
  });

  await asAuth(USER.userB, "user-b@tickshow.test", async () => {
    const events = await ids("SELECT id FROM public.events");
    ok(
      "regular users cannot see unpublished events",
      events.length === 2 && !events.includes(EVENT.draftA) && !events.includes(EVENT.draftB),
      JSON.stringify(events),
    );
    await expectError(
      "non-admin cannot write event images",
      `INSERT INTO storage.objects (bucket_id, name) VALUES ('event-images', $1)`,
      [`${EVENT.publicA}/intruder.jpg`],
    );
  });

  await asAuth(USER.staff, "staff@tickshow.test", async () => {
    const events = await ids("SELECT id FROM public.events");
    ok(
      "staff sees no private events outside explicit assignments",
      events.includes(EVENT.publicA) && !events.includes(EVENT.draftA) && !events.includes(EVENT.draftB),
      JSON.stringify(events),
    );
    await expectError(
      "staff cannot check in ticket from unassigned event",
      `INSERT INTO public.ticket_checkins (ticket_id, event_id, scanned_by, result)
       VALUES ($1, $2, $3, 'success')`,
      [TICKET.b, EVENT.publicB, USER.staff],
    );
  });

  await asAuth(USER.customerA, "customer-a@tickshow.test", async () => {
    const orders = await ids("SELECT id FROM public.orders");
    ok("customer A sees only own orders", orders.length === 1 && orders[0] === ORDER.a, JSON.stringify(orders));
    const tickets = await ids("SELECT id FROM public.tickets");
    ok(
      "customer A sees only own tickets",
      tickets.length === 2 && tickets.includes(TICKET.a) && tickets.includes(TICKET.paid),
      JSON.stringify(tickets),
    );
    const notifications = await ids("SELECT id FROM public.notifications");
    ok("customer A sees only own notifications", notifications.length === 1, JSON.stringify(notifications));
    await expectError(
      "customer cannot insert an order directly",
      `INSERT INTO public.orders (customer_id, event_id, subtotal_amount, total_amount, buyer_name, buyer_email)
       VALUES ($1, $2, 100, 100, 'Hacker', 'hacker@tickshow.test')`,
      [USER.customerA, EVENT.publicA],
    );
    await expectError(
      "customer cannot insert a role assignment",
      `INSERT INTO public.user_roles (user_id, role_id) SELECT $1, id FROM public.roles WHERE name = 'admin'`,
      [USER.customerA],
    );
    await expectError(
      "customer cannot self-assign admin via secure function",
      "SELECT public.assign_user_role($1, 'admin')",
      [USER.customerA],
    );
    await expectError(
      "customer cannot write a check-in",
      `INSERT INTO public.ticket_checkins (ticket_id, event_id, scanned_by, result)
       VALUES ($1, $2, $3, 'success')`,
      [TICKET.a, EVENT.publicA, USER.customerA],
    );
    await expectError(
      "customer cannot approve own review on insert",
      `INSERT INTO public.reviews (event_id, customer_id, rating, comment, status)
       VALUES ($1, $2, 5, 'Self approved', 'approved')`,
      [EVENT.draftA, USER.customerA],
    );
    await expectError(
      "customer cannot change the email on their profile",
      "UPDATE public.profiles SET email = 'hijacked@tickshow.test' WHERE id = $1",
      [USER.customerA],
    );
    await q("UPDATE public.profiles SET full_name = 'Customer A' WHERE id = $1", [USER.customerA]);
    const ownName = await q("SELECT full_name FROM public.profiles WHERE id = $1", [USER.customerA]);
    ok("customer can still update their display name", ownName.rows[0]?.full_name === "Customer A");
  });

  await asAuth(USER.customerB, "customer-b@tickshow.test", async () => {
    const tickets = await ids("SELECT id FROM public.tickets");
    ok("customer B cannot see customer A tickets", !tickets.includes(TICKET.a) && tickets.includes(TICKET.b), JSON.stringify(tickets));
    const privateFiles = await count("SELECT count(*) FROM storage.objects WHERE bucket_id = 'ticket-files'");
    ok("customer B cannot read customer A private ticket file", privateFiles === 0);
    await expectError(
      "customer B cannot upload into customer A ticket folder",
      `INSERT INTO storage.objects (bucket_id, name) VALUES ('ticket-files', $1)`,
      [`${ORDER.a}/${TICKET.a}/fake.pdf`],
    );
    await expectError(
      "customer B cannot write another user's avatar",
      `INSERT INTO storage.objects (bucket_id, name) VALUES ('user-avatars', $1)`,
      [`${USER.customerA}/hijack.png`],
    );
  });

  await asAuth(USER.admin, "admin@tickshow.test", async () => {
    const events = await ids("SELECT id FROM public.events");
    ok("admin sees all events", events.length === 4, JSON.stringify(events));
    const directoryEvents = await ids("SELECT id FROM public.admin_list_events()");
    ok(
      "admin event directory returns every catalog event",
      directoryEvents.length === 4 && events.every((eventId) => directoryEvents.includes(eventId)),
      JSON.stringify(directoryEvents),
    );
    const audit = await count("SELECT count(*) FROM public.audit_logs");
    ok("admin can read audit logs", audit === 0);
    const assigned = await q("SELECT public.assign_user_role($1, 'staff') AS role_id", [USER.customerB]);
    ok("admin can assign a role to another user", Boolean(assigned.rows[0]?.role_id));
    await q("SELECT public.remove_user_role($1, 'staff')", [USER.customerB]);
  });

  await asAnon(async () => {
    const publicAssets = await count(
      "SELECT count(*) FROM storage.objects WHERE bucket_id = 'event-images'",
    );
    ok("anon can read public event image", publicAssets === 1);
    const privateAssets = await count(
      "SELECT count(*) FROM storage.objects WHERE bucket_id = 'ticket-files'",
    );
    ok("anon cannot read private ticket files", privateAssets === 0);
  });

  await asAuth(USER.customerA, "customer-a@tickshow.test", async () => {
    const ownFile = await count("SELECT count(*) FROM storage.objects WHERE bucket_id = 'ticket-files'");
    ok("order owner can read private ticket file", ownFile === 1);
    await q(
      `INSERT INTO storage.objects (bucket_id, name) VALUES ('ticket-files', $1)`,
      [`${ORDER.a}/${TICKET.a}/notes.pdf`],
    );
    ok("order owner can upload private ticket file", true);
  });
}

async function testSupportMessages() {
  console.log("\n[3] Customer support submissions");

  await asAnon(async () => {
    await q(
      `INSERT INTO public.support_messages (sender_email, form_type, message)
       VALUES ('visitor@tickshow.test', 'support', 'Please help with my booking.')`,
    );
    await expectError(
      "anonymous visitors cannot read support messages",
      "SELECT id FROM public.support_messages",
    );
  });

  await asAuth(USER.customerA, "customer-a@tickshow.test", async () => {
    await q(
      `INSERT INTO public.support_messages (sender_email, form_type, message)
       VALUES ('customer-a@tickshow.test', 'contact', 'I have a question about an event.')`,
    );
    await q(
      `UPDATE public.support_messages SET status = 'resolved'
       WHERE sender_email = 'visitor@tickshow.test'`,
    );
  });

  await asAuth(USER.admin, "admin@tickshow.test", async () => {
    const messages = await q(
      `SELECT sender_email, form_type, status, user_id
       FROM public.support_messages
       ORDER BY created_at`,
    );
    const messagesByEmail = new Map(messages.rows.map((row) => [row.sender_email, row]));
    ok(
      "admin can read anonymous and signed-in support messages",
      messages.rows.length === 2 &&
        messagesByEmail.get("visitor@tickshow.test")?.user_id === null &&
        messagesByEmail.get("customer-a@tickshow.test")?.user_id === USER.customerA &&
        messagesByEmail.get("visitor@tickshow.test")?.status === "open",
      JSON.stringify(messages.rows),
    );
    await q(
      `UPDATE public.support_messages SET status = 'in_progress'
       WHERE sender_email = 'visitor@tickshow.test'`,
    );
    const status = await q(
      `SELECT status FROM public.support_messages
       WHERE sender_email = 'visitor@tickshow.test'`,
    );
    ok("admin can update support message status", status.rows[0]?.status === "in_progress");
  });
}

async function testSharedRateLimits() {
  console.log("\n[4] Shared rate limits");

  await asService(async () => {
    const first = await q("SELECT public.consume_rate_limit($1, 2, 60) AS allowed", [
      "test:shared-limit",
    ]);
    const second = await q("SELECT public.consume_rate_limit($1, 2, 60) AS allowed", [
      "test:shared-limit",
    ]);
    const third = await q("SELECT public.consume_rate_limit($1, 2, 60) AS allowed", [
      "test:shared-limit",
    ]);
    const other = await q("SELECT public.consume_rate_limit($1, 1, 60) AS allowed", [
      "test:other-limit",
    ]);
    ok(
      "the shared limiter allows the configured number of requests and rejects the next one",
      first.rows[0]?.allowed === true &&
        second.rows[0]?.allowed === true &&
        third.rows[0]?.allowed === false,
      JSON.stringify({ first: first.rows[0], second: second.rows[0], third: third.rows[0] }),
    );
    ok("shared rate-limit buckets are isolated by key", other.rows[0]?.allowed === true);
  });

  await asAnon(async () => {
    await expectError(
      "anonymous clients cannot call the shared rate limiter directly",
      "SELECT public.consume_rate_limit('anon-direct', 1, 60)",
    );
    for (let index = 0; index < 5; index += 1) {
      await q(
        `INSERT INTO public.support_messages (sender_email, form_type, message)
         VALUES ('rate-limit@tickshow.test', 'contact', $1)`,
        [`Rate limit test ${index}`],
      );
    }
    await expectError(
      "the support form is rate limited per sender",
      `INSERT INTO public.support_messages (sender_email, form_type, message)
       VALUES ('rate-limit@tickshow.test', 'contact', 'One message too many')`,
    );
  });
}

async function testAdminInvitations() {
  console.log("\n[5] Invite-only admin registration");
  const invitee = id(7);
  const inviteHash = "c".repeat(64);

  await asService(async () => {
    const seededRows = await count("SELECT count(*) FROM public.storefront_events");
    ok("migration removes all bundled showcase examples", seededRows === 0, `found ${seededRows}`);
    await q(
      `INSERT INTO auth.users (id, email, raw_user_meta_data)
       VALUES ($1, 'invite-admin@tickshow.test', '{"full_name":"Invited Admin"}'::jsonb)`,
      [invitee],
    );
  });

  await asAuth(USER.customerA, "customer-a@tickshow.test", async () => {
    await expectError(
      "customer cannot create an admin invitation",
      "SELECT public.create_admin_invitation($1, $2)",
      ["hacker@tickshow.test", "d".repeat(64)],
    );
  });

  await asAuth(USER.admin, "admin@tickshow.test", async () => {
    await q("SELECT public.create_admin_invitation($1, $2)", [
      "invite-admin@tickshow.test",
      inviteHash,
    ]);
    const visible = await count("SELECT count(*) FROM public.admin_invitations");
    ok("admin can create an invitation", visible === 1, `found ${visible}`);
  });

  await asAnon(async () => {
    const visible = await count("SELECT count(*) FROM public.admin_invitations");
    ok("anon cannot read admin invitations", visible === 0);
    await expectError(
      "wrong invite token is rejected",
      "SELECT public.accept_admin_invitation($1, $2)",
      [invitee, "e".repeat(64)],
    );
    const accepted = await q("SELECT public.accept_admin_invitation($1, $2) AS accepted", [
      invitee,
      inviteHash,
    ]);
    ok("valid invite grants admin role", accepted.rows[0]?.accepted === true);
    await expectError(
      "invite token cannot be reused",
      "SELECT public.accept_admin_invitation($1, $2)",
      [invitee, inviteHash],
    );
  });

  await asService(async () => {
    const roles = await ids(
      `SELECT r.name AS id FROM public.user_roles ur
       JOIN public.roles r ON r.id = ur.role_id WHERE ur.user_id = $1`,
      [invitee],
    );
    ok("invited user has admin role", roles.includes("admin"), JSON.stringify(roles));
    const profile = await count("SELECT count(*) FROM public.profiles WHERE id = $1", [invitee]);
    ok("auth trigger created the profile", profile === 1);
  });
}

async function testAdminManagement() {
  console.log("\n[6] Controlled administrative management");

  await asService(async () => {
    const paid = await q(
      "SELECT public.is_verified_paid_order($1) AS verified",
      [ORDER.a],
    );
    const unpaid = await q(
      "SELECT public.is_verified_paid_order($1) AS verified",
      [ORDER.b],
    );
    ok(
      "only an order with verified successful payment is ticket-eligible",
      paid.rows[0]?.verified === true && unpaid.rows[0]?.verified === false,
    );
  });

  await asAuth(USER.customerA, "customer-a@tickshow.test", async () => {
    const assetClaim = await q(
      "SELECT public.claim_order_ticket_assets($1) AS claimed",
      [ORDER.a],
    );
    const duplicateAssetClaim = await q(
      "SELECT public.claim_order_ticket_assets($1) AS claimed",
      [ORDER.a],
    );
    ok(
      "paid ticket PDF generation can be claimed once",
      assetClaim.rows[0]?.claimed === true && duplicateAssetClaim.rows[0]?.claimed === false,
    );
  });
  await asService(async () => {
    await q(
      "SELECT public.finish_order_ticket_assets($1, true, 'paid-orders/test.pdf')",
      [ORDER.a],
    );
  });
  await asAuth(USER.customerA, "customer-a@tickshow.test", async () => {
    const reissueClaim = await q(
      "SELECT public.claim_order_ticket_assets_for_resend($1) AS claimed",
      [ORDER.a],
    );
    const duplicateReissueClaim = await q(
      "SELECT public.claim_order_ticket_assets_for_resend($1) AS claimed",
      [ORDER.a],
    );
    ok(
      "explicit paid-ticket resend claims a fresh PDF reissue once",
      reissueClaim.rows[0]?.claimed === true && duplicateReissueClaim.rows[0]?.claimed === false,
    );
  });
  await asService(async () => {
    await q(
      "SELECT public.finish_order_ticket_assets($1, true, 'paid-orders/test.pdf')",
      [ORDER.a],
    );
  });

  await asService(async () => {
    await q(
      `UPDATE public.orders
       SET ticket_email_status = 'sending',
           ticket_email_claimed_at = now() - interval '15 minutes'
       WHERE id = $1`,
      [ORDER.a],
    );
  });

  await asAuth(USER.customerA, "customer-a@tickshow.test", async () => {
    await expectError(
      "customers cannot write paid ticket delivery fields directly",
      "UPDATE public.orders SET ticket_email_status = 'sent' WHERE id = $1",
      [ORDER.a],
    );
    const deliveryStatus = await q(
      "SELECT ticket_email_status FROM public.orders WHERE id = $1",
      [ORDER.a],
    );
    ok(
      "customers cannot change paid ticket delivery state directly",
      deliveryStatus.rows[0]?.ticket_email_status === "sending",
    );
  });

  await asAuth(USER.customerA, "customer-a@tickshow.test", async () => {
    await expectError(
      "customers cannot query the private paid-order verification helper",
      "SELECT public.is_verified_paid_order($1)",
      [ORDER.a],
    );
    await expectError(
      "customers cannot finalize paid ticket delivery state",
      "SELECT public.finish_order_ticket_email($1, true, NULL)",
      [ORDER.a],
    );
    const staleClaim = await q(
      "SELECT public.claim_order_ticket_email($1, false) AS claimed",
      [ORDER.a],
    );
    const duplicateClaim = await q(
      "SELECT public.claim_order_ticket_email($1, false) AS claimed",
      [ORDER.a],
    );
    ok(
      "ticket email claims recover after a stale worker and block concurrent duplicates",
      staleClaim.rows[0]?.claimed === true && duplicateClaim.rows[0]?.claimed === false,
    );
  });
  await asService(async () => {
    await q(
      "SELECT public.finish_order_ticket_email($1, false, 'simulated delivery error')",
      [ORDER.a],
    );
  });
  await asAuth(USER.customerA, "customer-a@tickshow.test", async () => {
    const retryClaim = await q(
      "SELECT public.claim_order_ticket_email($1, false) AS claimed",
      [ORDER.a],
    );
    ok("failed paid ticket emails can be retried", retryClaim.rows[0]?.claimed === true);
  });
  await asService(async () => {
    await q("SELECT public.finish_order_ticket_email($1, true, NULL)", [ORDER.a]);
  });
  await asAuth(USER.customerA, "customer-a@tickshow.test", async () => {
    const alreadySent = await q(
      "SELECT public.claim_order_ticket_email($1, false) AS claimed",
      [ORDER.a],
    );
    ok("paid ticket emails are not repeated after successful delivery", alreadySent.rows[0]?.claimed === false);

    await expectError(
      "customers cannot change order status directly",
      "UPDATE public.orders SET status = 'cancelled' WHERE id = $1",
      [ORDER.a],
    );
  });
  await asAuth(USER.customerB, "customer-b@tickshow.test", async () => {
    await expectError(
      "unpaid orders cannot claim ticket generation",
      "SELECT public.claim_order_ticket_assets($1)",
      [ORDER.b],
    );
  });
  await asService(async () => {
    const order = await q("SELECT status FROM public.orders WHERE id = $1", [ORDER.a]);
    ok("customer cannot change an order status", order.rows[0]?.status === "paid", order.rows[0]?.status);
  });

  await asAuth(USER.admin, "admin@tickshow.test", async () => {
    await expectError(
      "admin cannot alter order amounts",
      "UPDATE public.orders SET total_amount = 1 WHERE id = $1",
      [ORDER.a],
    );
    await q(
      "SELECT public.admin_set_order_status($1, 'refunded'::public.order_status)",
      [ORDER.a],
    );
    const orderStatus = await q("SELECT status FROM public.orders WHERE id = $1", [ORDER.a]);
    ok("admin can update order status through the role-checked RPC", orderStatus.rows[0]?.status === "refunded");

    const auditCount = await count(
      "SELECT count(*) FROM public.audit_logs WHERE actor_id = $1",
      [USER.admin],
    );
    ok("admin mutations write audit entries", auditCount >= 1, `found ${auditCount}`);

    const adminRole = await q("SELECT public.has_role('admin') AS value");
    ok("has_role reports admin for an admin session", adminRole.rows[0]?.value === true);
  });

  await asAuth(USER.customerA, "customer-a@tickshow.test", async () => {
    const customerRole = await q("SELECT public.has_role('admin') AS value");
    ok("has_role reports false for a customer session", customerRole.rows[0]?.value === false);
  });
}

async function testStorefrontShowcase() {
  console.log("\n[7] Storefront showcase management");

  await asService(async () => {
    await q(
      `INSERT INTO public.storefront_events (
        slug, title, category, date_label, date_value, price_amount, event_group, is_visible
      ) VALUES
        ('showcase-alpha', 'Test Event Alpha', 'Concerts & Music', 'Test date', CURRENT_DATE, 500, 'upcoming', true),
        ('showcase-hidden', 'Test Event Hidden', 'Sports', 'Test date', CURRENT_DATE, 400, 'upcoming', true)`,
    );

    const defaults = await q("SELECT public.default_ticket_design() AS design");
    const defaultDesign = defaults.rows[0]?.design ?? {};
    ok(
      "ticket design defaults include logo fit controls",
      defaultDesign.logoFit === "contain" &&
        Number(defaultDesign.logoScale) === 1 &&
        Number(defaultDesign.logoOffsetX) === 0 &&
        Number(defaultDesign.logoOffsetY) === 0,
      JSON.stringify(defaultDesign),
    );
    ok(
      "ticket design defaults include background fit controls",
      defaultDesign.backgroundFit === "cover" &&
        Number(defaultDesign.backgroundScale) === 1 &&
        Number(defaultDesign.backgroundOffsetX) === 0 &&
        Number(defaultDesign.backgroundOffsetY) === 0,
      JSON.stringify(defaultDesign),
    );
    ok(
      "ticket design defaults include custom background placement",
      defaultDesign.backgroundMode === "fit" &&
        Number(defaultDesign.backgroundWidth) === 105 &&
        Number(defaultDesign.backgroundHeight) === 148 &&
        Number(defaultDesign.backgroundX) === 0 &&
        Number(defaultDesign.backgroundY) === 0,
      JSON.stringify(defaultDesign),
    );

    const backfilled = await q(
      `SELECT ticket_design ? 'logoFit' AS has_logo_fit,
              ticket_design ? 'backgroundFit' AS has_background_fit,
              ticket_design ? 'backgroundMode' AS has_background_mode
         FROM public.storefront_events WHERE slug = 'showcase-alpha'`,
    );
    ok(
      "showcase designs receive image placement defaults",
      backfilled.rows[0]?.has_logo_fit === true &&
        backfilled.rows[0]?.has_background_fit === true &&
        backfilled.rows[0]?.has_background_mode === true,
    );
  });

  await asAnon(async () => {
    const visible = await count("SELECT count(*) FROM public.storefront_events WHERE is_visible");
    ok("showcase test fixtures are publicly visible", visible === 2, `found ${visible}`);
    await expectError(
      "anon cannot edit showcase events",
      "UPDATE public.storefront_events SET title = 'Hacked' WHERE slug = 'showcase-alpha'",
    );
  });

  await asAuth(USER.customerA, "customer-a@tickshow.test", async () => {
    const before = await q(
      "SELECT price_amount, ticket_design->>'primaryColor' AS ticket_primary FROM public.storefront_events WHERE slug = 'showcase-alpha'",
    );
    await q(
      "UPDATE public.storefront_events SET price_amount = 1 WHERE slug = 'showcase-alpha'",
    );
    const after = await q(
      "SELECT price_amount FROM public.storefront_events WHERE slug = 'showcase-alpha'",
    );
    ok(
      "customer cannot edit showcase events",
      Number(before.rows[0]?.price_amount) === Number(after.rows[0]?.price_amount),
      `${before.rows[0]?.price_amount} → ${after.rows[0]?.price_amount}`,
    );
    await q(
      `UPDATE public.storefront_events
       SET ticket_design = jsonb_set(ticket_design, '{primaryColor}', '"#000000"')
       WHERE slug = 'showcase-alpha'`,
    );
    const designAfter = await q(
      "SELECT ticket_design->>'primaryColor' AS ticket_primary FROM public.storefront_events WHERE slug = 'showcase-alpha'",
    );
    ok(
      "customer cannot edit ticket design JSON",
      before.rows[0]?.ticket_primary === designAfter.rows[0]?.ticket_primary,
      `${before.rows[0]?.ticket_primary} → ${designAfter.rows[0]?.ticket_primary}`,
    );
  });

  await asAuth(USER.admin, "admin@tickshow.test", async () => {
    await q(
      `UPDATE public.storefront_events
       SET event_group = 'ongoing', is_carousel = true, carousel_order = 1
       WHERE slug = 'showcase-alpha'`,
    );
    const moved = await q(
      `SELECT event_group, is_carousel, carousel_order
       FROM public.storefront_events WHERE slug = 'showcase-alpha'`,
    );
    ok(
      "admin can move an event to ongoing and the carousel",
      moved.rows[0]?.event_group === "ongoing" &&
        moved.rows[0]?.is_carousel === true &&
        moved.rows[0]?.carousel_order === 1,
      JSON.stringify(moved.rows[0]),
    );
    await q(
      "UPDATE public.storefront_events SET is_visible = false WHERE slug = 'showcase-hidden'",
    );

    await expectError(
      "showcase catalog event requires complete operational details",
      `INSERT INTO public.storefront_events (
        slug, title, category, date_label, date_value, organizer_name, starts_at
      ) VALUES (
        'showcase-incomplete', 'Incomplete Catalog Event', 'Concerts & Music',
        'Test date', CURRENT_DATE, 'Test Organizer', now()
      )`,
    );

    const linked = await q(
      `INSERT INTO public.storefront_events (
        slug, title, category, date_label, date_value, price_amount, event_group,
        organizer_name, starts_at, ends_at, capacity
      ) VALUES (
        'showcase-linked', 'Linked Showcase Event', 'Concerts & Music',
        'Test date', CURRENT_DATE + 10, 950, 'upcoming', 'Test Organizer',
        now() + interval '10 days', now() + interval '11 days', 60
      )
      RETURNING normalized_event_id`,
    );
    const catalogEvent = await q(
      `SELECT title, organizer_name, status, approval_status, capacity
       FROM public.events WHERE id = $1`,
      [linked.rows[0]?.normalized_event_id],
    );
    const ticketType = await q(
      `SELECT id, name, price_amount, quantity_total, max_per_order
       FROM public.ticket_types WHERE event_id = $1`,
      [linked.rows[0]?.normalized_event_id],
    );
    const inventory = await q(
      `SELECT total_quantity, available_quantity FROM public.ticket_inventory
       WHERE ticket_type_id = $1`,
      [ticketType.rows[0]?.id],
    );
    ok(
      "showcase creation adds a pending catalog event and General Admission inventory",
      catalogEvent.rows[0]?.title === "Linked Showcase Event" &&
        catalogEvent.rows[0]?.organizer_name === "Test Organizer" &&
        catalogEvent.rows[0]?.status === "draft" &&
        catalogEvent.rows[0]?.approval_status === "pending" &&
        Number(catalogEvent.rows[0]?.capacity) === 60 &&
        ticketType.rows[0]?.name === "General Admission" &&
        Number(ticketType.rows[0]?.price_amount) === 950 &&
        Number(ticketType.rows[0]?.quantity_total) === 60 &&
        Number(ticketType.rows[0]?.max_per_order) === 8 &&
        Number(inventory.rows[0]?.total_quantity) === 60 &&
        Number(inventory.rows[0]?.available_quantity) === 60,
      JSON.stringify({ event: catalogEvent.rows[0], ticketType: ticketType.rows[0], inventory: inventory.rows[0] }),
    );

    await q(
      `UPDATE public.storefront_events
       SET title = 'Updated Showcase Event', organizer_name = 'Updated Test Organizer',
           capacity = 45,
           ticket_design = '{"version":1,"backgroundColor":"#fffdf6","primaryColor":"#f2c744","secondaryColor":"#111111"}'::jsonb
       WHERE slug = 'showcase-linked'`,
    );
    const synced = await q(
      `SELECT e.title, e.organizer_name, e.capacity, e.ticket_design->>'primaryColor' AS ticket_primary,
              tt.quantity_total, ti.total_quantity
       FROM public.storefront_events se
       JOIN public.events e ON e.id = se.normalized_event_id
       JOIN public.ticket_types tt ON tt.event_id = e.id
       JOIN public.ticket_inventory ti ON ti.ticket_type_id = tt.id
       WHERE se.slug = 'showcase-linked'`,
    );
    ok(
      "showcase edits keep linked catalog details and inventory synchronized",
      synced.rows[0]?.title === "Updated Showcase Event" &&
        synced.rows[0]?.organizer_name === "Updated Test Organizer" &&
      synced.rows[0]?.ticket_primary === "#f2c744" &&
        Number(synced.rows[0]?.capacity) === 45 &&
        Number(synced.rows[0]?.quantity_total) === 45 &&
        Number(synced.rows[0]?.total_quantity) === 45,
      JSON.stringify(synced.rows[0]),
    );
    const showcase = await q(
        "SELECT id FROM public.storefront_events WHERE slug = 'showcase-linked'",
    );
    await q(
        `INSERT INTO storage.objects (bucket_id, name)
         VALUES ('ticket-design-assets', $1)`,
        [`${showcase.rows[0]?.id}/logo/test.png`],
    );
  });

  await asAuth(USER.customerB, "customer-b@tickshow.test", async () => {
    const designAssets = await count(
        "SELECT count(*) FROM storage.objects WHERE bucket_id = 'ticket-design-assets'",
    );
    ok("customers cannot read private ticket design artwork", designAssets === 0);
    await expectError(
        "customers cannot upload ticket design artwork",
        `INSERT INTO storage.objects (bucket_id, name)
         SELECT 'ticket-design-assets', id::text || '/logo/blocked.png'
         FROM public.storefront_events WHERE slug = 'showcase-linked'`,
    );
  });
  await asAuth(USER.admin, "admin@tickshow.test", async () => {
    const designAssets = await count(
        "SELECT count(*) FROM storage.objects WHERE bucket_id = 'ticket-design-assets'",
    );
    ok("admins can read ticket design artwork", designAssets === 1);
  });

  await asAnon(async () => {
    const hidden = await count(
      "SELECT count(*) FROM public.storefront_events WHERE slug = 'showcase-hidden'",
    );
    ok("hidden showcase event is not public", hidden === 0, `found ${hidden}`);
  });
}

async function testStorefrontBookings() {
  console.log("\n[8] Retired demo bookings and private legacy tickets");
  let primaryBookingReference = "";
  let firstTicketId = "";
  const firstTicketToken = "a".repeat(64);
  const secondTicketToken = "b".repeat(64);

  await asService(async () => {
    await q(
      `INSERT INTO public.storefront_events (
        slug, title, category, date_label, date_value, time_label, venue, location,
        price_amount, event_group, is_visible, ticket_design_style, ticket_design_image_path
      ) VALUES
        ('booking-upcoming', 'Booking Test Event', 'Concerts & Music', 'Old sample date', DATE '2000-01-01', '8:00 PM', 'Test Hall', 'Dhaka', 1200, 'upcoming', true, 'festival', 'booking-upcoming/ticket-design.png'),
        ('booking-ongoing', 'Ongoing Test Event', 'Sports', 'Old sample date', DATE '2000-01-01', '7:00 PM', 'Test Ground', 'Dhaka', 800, 'ongoing', true, 'classic', NULL),
        ('booking-hidden', 'Hidden Test Event', 'Sports', 'Test date', CURRENT_DATE, '6:00 PM', 'Test Hall', 'Dhaka', 400, 'upcoming', false, 'classic', NULL),
        ('booking-past', 'Past Test Event', 'Sports', 'Test date', CURRENT_DATE, '6:00 PM', 'Test Hall', 'Dhaka', 400, 'past', true, 'classic', NULL)`,
    );
    await expectError(
      "unsupported event ticket design is rejected",
      `INSERT INTO public.storefront_events (
        slug, title, category, date_label, date_value, ticket_design_style
      ) VALUES (
        'invalid-ticket-design', 'Invalid Ticket Design', 'Sports',
        'Test date', CURRENT_DATE, 'unknown'
      )`,
    );
  });

  await asAnon(async () => {
    await expectError(
      "anonymous visitors cannot create legacy bookings",
      `SELECT * FROM public.create_storefront_booking(
        'booking-upcoming', 1, 'Demo Buyer', 'buyer@example.test', '01234567890'
      )`,
    );
    await expectError(
      "anonymous clients cannot read legacy booking details",
      "SELECT * FROM public.storefront_bookings",
    );
    await expectError(
      "anonymous clients cannot claim legacy ticket emails",
      "SELECT public.claim_storefront_ticket_email('TS-0000000000', false)",
    );
    await expectError(
      "anonymous clients cannot call the retired verification RPC",
      "SELECT * FROM public.verify_storefront_ticket_by_id($1, $2)",
      [id(999), firstTicketToken],
    );
  });

  await asAuth(USER.customerA, "customer-a@tickshow.test", async () => {
    await expectError(
      "signed-in clients cannot create legacy demo bookings",
      `SELECT * FROM public.create_storefront_booking(
        'booking-upcoming', 2, 'Demo Buyer', 'customer-a@tickshow.test', '01234567890'
      )`,
    );
    await expectError(
      "clients cannot claim legacy ticket emails",
      "SELECT public.claim_storefront_ticket_email('TS-0000000000', false)",
    );
    await expectError(
      "clients cannot claim legacy ticket downloads",
      "SELECT public.claim_storefront_ticket_download('TS-0000000000')",
    );
    await expectError(
      "clients cannot call the retired verification RPC",
      "SELECT * FROM public.verify_storefront_ticket_by_id($1, $2)",
      [id(999), firstTicketToken],
    );
  });

  await asServiceAs(USER.customerA, "customer-a@tickshow.test", async () => {
    const result = await q(
      `SELECT * FROM public.create_storefront_booking(
        'booking-upcoming', 2, 'Legacy Buyer', 'customer-a@tickshow.test', '01234567890'
      )`,
    );
    ok(
      "controlled service migration can preserve a legacy booking at its historical price",
      result.rows[0]?.booking_reference?.startsWith("TS-") &&
        Number(result.rows[0]?.total_amount) === 2400 &&
        !Object.hasOwn(result.rows[0] ?? {}, "ticket_token"),
      JSON.stringify(result.rows[0]),
    );
    primaryBookingReference = result.rows[0]?.booking_reference;
    const snapshot = await q(
      `SELECT event_date_label, event_time_label, event_venue, event_location,
              ticket_design_style, ticket_design_image_path,
              ticket_design->>'primaryColor' AS ticket_primary
       FROM public.storefront_bookings WHERE booking_reference = $1`,
      [primaryBookingReference],
    );
    ok(
      "legacy booking snapshots event details for historical review",
      snapshot.rows[0]?.event_date_label === "Old sample date" &&
        snapshot.rows[0]?.event_time_label === "8:00 PM" &&
        snapshot.rows[0]?.event_venue === "Test Hall" &&
        snapshot.rows[0]?.event_location === "Dhaka" &&
        snapshot.rows[0]?.ticket_design_style === "festival" &&
        snapshot.rows[0]?.ticket_design_image_path === "booking-upcoming/ticket-design.png" &&
        snapshot.rows[0]?.ticket_primary === "#f2c744",
      JSON.stringify(snapshot.rows[0]),
    );
    const ongoing = await q(
      `SELECT * FROM public.create_storefront_booking(
        'booking-ongoing', 1, 'Legacy Buyer', 'customer-a@tickshow.test', '01234567890'
      )`,
    );
    ok(
      "ongoing legacy bookings remain readable even when their display date has passed",
      Number(ongoing.rows[0]?.total_amount) === 800,
      JSON.stringify(ongoing.rows[0]),
    );
    await expectError(
      "legacy booking migration still rejects more than eight tickets",
      `SELECT * FROM public.create_storefront_booking(
        'booking-upcoming', 9, 'Legacy Buyer', 'customer-a@tickshow.test', '01234567890'
      )`,
    );
    await expectError(
      "legacy booking migration still rejects an invalid email",
      `SELECT * FROM public.create_storefront_booking(
        'booking-upcoming', 1, 'Legacy Buyer', 'not-an-email', '01234567890'
      )`,
    );
    await expectError(
      "legacy booking migration still requires the account email",
      `SELECT * FROM public.create_storefront_booking(
        'booking-upcoming', 1, 'Legacy Buyer', 'someone-else@example.test', '01234567890'
      )`,
    );
    await expectError(
      "legacy booking migration still rejects a hidden event",
      `SELECT * FROM public.create_storefront_booking(
        'booking-hidden', 1, 'Legacy Buyer', 'customer-a@tickshow.test', '01234567890'
      )`,
    );
    await expectError(
      "legacy booking migration still rejects an event marked past",
      `SELECT * FROM public.create_storefront_booking(
        'booking-past', 1, 'Legacy Buyer', 'customer-a@tickshow.test', '01234567890'
      )`,
    );
  });

  await asAuth(USER.customerA, "customer-a@tickshow.test", async () => {
    const visible = await count("SELECT count(*) FROM public.storefront_bookings");
    ok("legacy buyers can read only their own booking records", visible === 2, `found ${visible}`);
  });

  await asAuth(USER.customerB, "customer-b@tickshow.test", async () => {
    const visible = await count("SELECT count(*) FROM public.storefront_bookings");
    ok("customers cannot read other buyers' legacy booking details", visible === 0);
    await expectError(
      "customers cannot query private legacy ticket hashes",
      "SELECT * FROM public.storefront_tickets",
    );
  });

  await asService(async () => {
    const booking = await q(
      "SELECT id FROM public.storefront_bookings WHERE booking_reference = $1",
      [primaryBookingReference],
    );
    await q(
      `INSERT INTO public.storefront_tickets (booking_id, ticket_number, token_hash)
       VALUES
         ($1, 1, encode(extensions.digest(convert_to($2, 'UTF8'), 'sha256'), 'hex')),
         ($1, 2, encode(extensions.digest(convert_to($3, 'UTF8'), 'sha256'), 'hex'))`,
      [booking.rows[0].id, firstTicketToken, secondTicketToken],
    );
    const tickets = await q(
      `SELECT id, ticket_number FROM public.storefront_tickets
       WHERE booking_id = $1 ORDER BY ticket_number`,
      [booking.rows[0].id],
    );
    firstTicketId = tickets.rows[0]?.id;
    ok(
      "a legacy multi-ticket booking keeps one private record per ticket",
      tickets.rows.length === 2 &&
        tickets.rows[0]?.ticket_number !== tickets.rows[1]?.ticket_number,
      JSON.stringify(tickets.rows),
    );
    const rawTokenColumn = await count(
      `SELECT count(*) FROM information_schema.columns
       WHERE table_schema = 'public'
         AND table_name IN ('storefront_bookings', 'storefront_tickets')
         AND column_name = 'ticket_token'`,
    );
    ok("raw legacy ticket tokens are not stored in readable columns", rawTokenColumn === 0);
  });

  await asAuth(USER.admin, "admin@tickshow.test", async () => {
    const booking = await q(
      `SELECT booking_reference, buyer_email, total_amount
       FROM public.storefront_bookings`,
    );
    ok(
      "admins can review preserved legacy booking records",
      booking.rows.length === 2 &&
        booking.rows.some((row) =>
          row.buyer_email === "customer-a@tickshow.test" && Number(row.total_amount) === 2400,
        ),
      JSON.stringify(booking.rows),
    );
  });
}

async function testStripeCheckoutAndWebhooks() {
  console.log("\n[9] Stripe TEST MODE checkout and signed webhook state transitions");
  const stripePrice = 1750;
  const payableAmountMinor = stripePrice * 2 * 100;
  let payableOrderId = "";
  let payableOrderNumber = "";
  let failedOrderId = "";
  let paidTicketId = "";

  await asService(async () => {
    await q(
      "UPDATE public.ticket_types SET name = 'General Admission' WHERE id = $1",
      [TICKET_TYPE],
    );
    await q(
      `INSERT INTO public.storefront_events (
         slug, title, category, date_label, date_value, organizer_name,
         price_amount, currency, event_group, is_visible, starts_at, ends_at,
         capacity, normalized_event_id
       ) VALUES (
         'stripe-test-event', 'Stripe Checkout Test Event', 'Concerts & Music',
         'Test date', CURRENT_DATE + 10, 'Stripe Test Organizer',
         $1, 'BDT', 'upcoming', true,
         now() + interval '10 days', now() + interval '11 days', 100,
         $2
       )`,
      [stripePrice, EVENT.publicA],
    );
    await q(
      `UPDATE public.events
          SET status = 'published', approval_status = 'approved',
              approved_at = now(), published_at = now()
        WHERE id = $1`,
      [EVENT.publicA],
    );
    await q(
      `UPDATE public.ticket_types
          SET status = 'active', is_active = true, price_amount = $2,
              currency = 'BDT', sales_start_at = now() - interval '1 hour',
              sales_end_at = now() + interval '10 days', quantity_total = 100
        WHERE id = $1`,
      [TICKET_TYPE, stripePrice],
    );
    await q(
      `UPDATE public.ticket_inventory
          SET total_quantity = 100, reserved_quantity = 0, sold_quantity = 0
        WHERE ticket_type_id = $1`,
      [TICKET_TYPE],
    );
  });

  await asAuth(USER.customerA, "customer-a@tickshow.test", async () => {
    await expectError(
      "browser clients cannot create server-priced checkout orders",
      `SELECT * FROM public.create_stripe_checkout_order(
        'stripe-test-event', 1, 'Buyer', 'customer-a@tickshow.test', '01234567890', $1
      )`,
      [USER.customerA],
    );
    await expectError(
      "browser clients cannot finalize a paid webhook state",
      "SELECT public.mark_stripe_order_paid($1, 'cs_test_client', 'pi_test_client', 350000, 'BDT')",
      [id(710)],
    );
  });
  await asAnon(async () => {
    await expectError(
      "anonymous callers cannot claim provider webhook events",
      "SELECT public.claim_payment_webhook_event('evt_test_anon', 'checkout.session.completed', '{}'::jsonb)",
    );
  });

  await asServiceAs(USER.customerA, "customer-a@tickshow.test", async () => {
    const created = await q(
      `SELECT * FROM public.create_stripe_checkout_order(
        'stripe-test-event', 2, 'Stripe Buyer', 'customer-a@tickshow.test', '01234567890', $1
      )`,
      [USER.customerA],
    );
    payableOrderId = created.rows[0]?.order_id;
    payableOrderNumber = created.rows[0]?.order_number;
    ok(
      "server-created checkout order uses the database price for Stripe minor units",
      Number(created.rows[0]?.amount_minor) === payableAmountMinor &&
        created.rows[0]?.currency === "BDT",
      JSON.stringify(created.rows[0]),
    );
    const order = await q(
      "SELECT status, total_amount FROM public.orders WHERE id = $1",
      [payableOrderId],
    );
    const payment = await q(
      "SELECT status, provider FROM public.payments WHERE order_id = $1",
      [payableOrderId],
    );
    const reservation = await q(
      "SELECT status FROM public.ticket_inventory_reservations WHERE order_id = $1",
      [payableOrderId],
    );
    const ticketCount = await count(
      "SELECT count(*) FROM public.tickets WHERE order_id = $1",
      [payableOrderId],
    );
    ok(
      "a pending order reserves inventory and issues no tickets before payment",
      order.rows[0]?.status === "pending" &&
        Number(order.rows[0]?.total_amount) === stripePrice * 2 &&
        payment.rows[0]?.status === "pending" &&
        payment.rows[0]?.provider === "stripe" &&
        reservation.rows[0]?.status === "pending" &&
        ticketCount === 0,
      JSON.stringify({ order: order.rows[0], payment: payment.rows[0], reservation: reservation.rows[0], ticketCount }),
    );
  });

  await asService(async () => {
    await expectError(
      "a verified payment with the wrong amount cannot mark an order paid",
      "SELECT public.mark_stripe_order_paid($1, 'cs_test_bad', 'pi_test_bad', 1, 'BDT')",
      [payableOrderId],
    );
    await expectError(
      "a verified payment with the wrong currency cannot mark an order paid",
      "SELECT public.mark_stripe_order_paid($1, 'cs_test_bad', 'pi_test_bad2', $2, 'USD')",
      [payableOrderId, payableAmountMinor],
    );
    const stillPending = await q(
      "SELECT status FROM public.orders WHERE id = $1",
      [payableOrderId],
    );
    ok("failed amount checks leave the order pending", stillPending.rows[0]?.status === "pending");

    const claim = await q(
      "SELECT public.claim_payment_webhook_event($1, $2, $3::jsonb) AS claimed",
      ["evt_test_paid", "checkout.session.completed", JSON.stringify({ order_id: payableOrderId })],
    );
    const duplicate = await q(
      "SELECT public.claim_payment_webhook_event($1, $2, $3::jsonb) AS claimed",
      ["evt_test_paid", "checkout.session.completed", JSON.stringify({ order_id: payableOrderId })],
    );
    ok(
      "provider webhook events are claimed exactly once",
      claim.rows[0]?.claimed === true && duplicate.rows[0]?.claimed === false,
    );
    await q("SELECT public.mark_stripe_order_processing($1)", [payableOrderId]);
    await q(
      "SELECT public.mark_stripe_order_paid($1, $2, $3, $4, $5)",
      [payableOrderId, "cs_test_paid", "pi_test_paid", payableAmountMinor, "bdt"],
    );
    await q("SELECT public.finish_payment_webhook_event($1)", ["evt_test_paid"]);

    const state = await q(
      `SELECT o.status AS order_status, p.status AS payment_status,
              p.checkout_session_id, p.payment_intent_id, r.status AS reservation_status,
              (SELECT count(*) FROM public.tickets t WHERE t.order_id = o.id)::int AS ticket_count
         FROM public.orders o
         JOIN public.payments p ON p.order_id = o.id
         JOIN public.ticket_inventory_reservations r ON r.order_id = o.id
        WHERE o.id = $1`,
      [payableOrderId],
    );
    ok(
      "verified webhook state marks the order paid, confirms inventory and issues tickets",
      state.rows[0]?.order_status === "paid" &&
        state.rows[0]?.payment_status === "succeeded" &&
        state.rows[0]?.checkout_session_id === "cs_test_paid" &&
        state.rows[0]?.payment_intent_id === "pi_test_paid" &&
        state.rows[0]?.reservation_status === "confirmed" &&
        Number(state.rows[0]?.ticket_count) === 2,
      JSON.stringify(state.rows[0]),
    );

    const paidTicket = await q(
      "SELECT id FROM public.tickets WHERE order_id = $1 ORDER BY id LIMIT 1",
      [payableOrderId],
    );
    paidTicketId = paidTicket.rows[0].id;
    await q(
      "UPDATE public.tickets SET qr_token_hash = encode(extensions.digest(convert_to($2, 'UTF8'), 'sha256'), 'hex') WHERE id = $1",
      [paidTicketId, STRIPE_TICKET_TOKEN],
    );
  });

  await asAnon(async () => {
    const verified = await q(
      "SELECT * FROM public.verify_ticket_by_id($1, $2)",
      [paidTicketId, STRIPE_TICKET_TOKEN],
    );
    ok(
      "paid tickets verify as non-demo tickets only after webhook issuance",
      verified.rows[0]?.valid === true && verified.rows[0]?.is_demo === false,
      JSON.stringify(verified.rows[0]),
    );
  });

  await asServiceAs(USER.customerB, "customer-b@tickshow.test", async () => {
    const failed = await q(
      `SELECT * FROM public.create_stripe_checkout_order(
        'stripe-test-event', 1, 'Failed Buyer', 'customer-b@tickshow.test', '01234567890', $1
      )`,
      [USER.customerB],
    );
    failedOrderId = failed.rows[0]?.order_id;
  });

  await asService(async () => {
    await q(
      "SELECT public.claim_payment_webhook_event($1, $2, $3::jsonb)",
      ["evt_test_expired", "checkout.session.expired", JSON.stringify({ order_id: failedOrderId })],
    );
    await q(
      "SELECT public.mark_stripe_order_unpaid($1, $2, $3, $4)",
      [failedOrderId, "expired", "cs_test_expired", "pi_test_expired"],
    );
    await q("SELECT public.finish_payment_webhook_event($1)", ["evt_test_expired"]);
    const state = await q(
      `SELECT o.status AS order_status, p.status AS payment_status,
              r.status AS reservation_status,
              (SELECT count(*) FROM public.tickets t WHERE t.order_id = o.id)::int AS ticket_count
         FROM public.orders o
         JOIN public.payments p ON p.order_id = o.id
         JOIN public.ticket_inventory_reservations r ON r.order_id = o.id
        WHERE o.id = $1`,
      [failedOrderId],
    );
    ok(
      "expired checkout releases inventory and issues no tickets",
      state.rows[0]?.order_status === "expired" &&
        state.rows[0]?.payment_status === "cancelled" &&
        state.rows[0]?.reservation_status === "expired" &&
        Number(state.rows[0]?.ticket_count) === 0,
      JSON.stringify(state.rows[0]),
    );
  });

  await asAuth(USER.admin, "admin@tickshow.test", async () => {
    await expectError(
      "admins cannot mark an order paid from a client",
      "SELECT public.admin_set_order_status($1, 'paid'::public.order_status)",
      [payableOrderId],
    );
    await expectError(
      "admins cannot change order amounts directly",
      "UPDATE public.orders SET total_amount = 1 WHERE id = $1",
      [payableOrderId],
    );
    await q(
      "SELECT public.admin_set_order_status($1, 'refunded'::public.order_status)",
      [payableOrderId],
    );
    const refunded = await q(
      "SELECT status FROM public.orders WHERE id = $1",
      [payableOrderId],
    );
    ok(
      "admins can refund through the role-checked status RPC",
      refunded.rows[0]?.status === "refunded",
    );
  });

  await asAuth(USER.customerA, "customer-a@tickshow.test", async () => {
    await expectError(
      "customers cannot call the admin status RPC",
      "SELECT public.admin_set_order_status($1, 'cancelled'::public.order_status)",
      [payableOrderId],
    );
  });

  await asService(async () => {
    const scope = await q(
      "SELECT public.is_verified_paid_order($1) AS paid",
      [payableOrderId],
    );
    ok("refunded orders no longer verify as paid", scope.rows[0]?.paid === false);
    ok("server-created order reference is available for support", payableOrderNumber.startsWith("TS-"));
  });
}

async function testFreeEventRegistration() {
  console.log("\n[10] Free event registration and admin booking limits");
  const freeTicketType = id(302);
  let freeOrderId = "";

  await asService(async () => {
    await q(
      `UPDATE public.events
          SET status = 'published', approval_status = 'approved',
              approved_at = now(), published_at = now(), cancelled_at = NULL
        WHERE id = $1`,
      [EVENT.publicB],
    );
    await q(
      `INSERT INTO public.ticket_types (
         id, event_id, name, price_amount, currency, quantity_total, max_per_order,
         sales_start_at, sales_end_at
       ) VALUES (
         $1, $2, 'General Admission', 0, 'BDT', 5, 2,
         now() - interval '1 hour', now() + interval '10 days'
       )`,
      [freeTicketType, EVENT.publicB],
    );
    await q(
      `INSERT INTO public.storefront_events (
         slug, title, category, date_label, date_value, organizer_name,
         price_amount, currency, event_group, is_visible, starts_at, ends_at,
         capacity, max_per_order, normalized_event_id
       ) VALUES (
         'free-test-event', 'Free Registration Test Event', 'Concerts & Music',
         'Test date', CURRENT_DATE + 10, 'Free Test Organizer',
         0, 'BDT', 'upcoming', true,
         now() + interval '10 days', now() + interval '11 days', 5, 2, $1
       )`,
      [EVENT.publicB],
    );
    const synced = await q(
      `SELECT showcase.max_per_order AS showcase_limit, ticket_type.max_per_order AS ticket_limit
         FROM public.storefront_events showcase
         JOIN public.ticket_types ticket_type
           ON ticket_type.event_id = showcase.normalized_event_id
          AND ticket_type.name = 'General Admission'
        WHERE showcase.slug = 'free-test-event'`,
    );
    ok(
      "admin booking limit syncs from the showcase to the ticket type",
      Number(synced.rows[0]?.showcase_limit) === 2 &&
        Number(synced.rows[0]?.ticket_limit) === 2,
      JSON.stringify(synced.rows[0]),
    );

    // Simulate an admin entering a stale operational start date: the public
    // display date is still future, so free registration must remain open.
    await q(
      `UPDATE public.ticket_types
          SET sales_start_at = now() - interval '2 days',
              sales_end_at = now() - interval '1 day'
        WHERE id = $1`,
      [freeTicketType],
    );
  });

  await asAuth(USER.customerB, "customer-b@tickshow.test", async () => {
    await expectError(
      "browser clients cannot create free registration orders",
      `SELECT * FROM public.create_free_registration_order(
        'free-test-event', 1, 'Free Buyer', 'customer-b@tickshow.test', '01234567890', $1
      )`,
      [USER.customerB],
    );
  });

  await asServiceAs(USER.customerB, "customer-b@tickshow.test", async () => {
    const created = await q(
      `SELECT * FROM public.create_free_registration_order(
        'free-test-event', 2, 'Free Buyer', 'customer-b@tickshow.test', '01234567890', $1
      )`,
      [USER.customerB],
    );
    freeOrderId = created.rows[0]?.order_id;
    ok(
      "free registration returns an order reference",
      Boolean(freeOrderId) && String(created.rows[0]?.order_number).startsWith("TS-"),
      JSON.stringify(created.rows[0]),
    );

    await expectError(
      "free registration respects the admin booking limit",
      `SELECT * FROM public.create_free_registration_order(
        'free-test-event', 3, 'Free Buyer', 'customer-b@tickshow.test', '01234567890', $1
      )`,
      [USER.customerB],
    );
    await expectError(
      "paid events cannot be registered as free",
      `SELECT * FROM public.create_free_registration_order(
        'stripe-test-event', 1, 'Free Buyer', 'customer-b@tickshow.test', '01234567890', $1
      )`,
      [USER.customerB],
    );
  });

  await asService(async () => {
    const state = await q(
      `SELECT o.status AS order_status, o.total_amount,
              p.status AS payment_status, p.provider, p.verified_at,
              r.status AS reservation_status,
              (SELECT count(*) FROM public.tickets t WHERE t.order_id = o.id)::int AS ticket_count
         FROM public.orders o
         JOIN public.payments p ON p.order_id = o.id
         JOIN public.ticket_inventory_reservations r ON r.order_id = o.id
        WHERE o.id = $1`,
      [freeOrderId],
    );
    const row = state.rows[0];
    ok(
      "free registration creates a verified zero-total order with real tickets",
      row?.order_status === "paid" &&
        Number(row?.total_amount) === 0 &&
        row?.payment_status === "succeeded" &&
        row?.provider === "free" &&
        Boolean(row?.verified_at) &&
        row?.reservation_status === "confirmed" &&
        Number(row?.ticket_count) === 2,
      JSON.stringify(row),
    );

    const verified = await q("SELECT public.is_verified_paid_order($1) AS paid", [freeOrderId]);
    ok("free ticket orders pass the same verified-order guard", verified.rows[0]?.paid === true);

    const inventory = await q(
      "SELECT sold_quantity FROM public.ticket_inventory WHERE ticket_type_id = $1",
      [freeTicketType],
    );
    ok(
      "free registration consumes inventory",
      Number(inventory.rows[0]?.sold_quantity) === 2,
      JSON.stringify(inventory.rows[0]),
    );

    await q("UPDATE public.storefront_events SET max_per_order = 1 WHERE slug = 'stripe-test-event'");
  });

  await asServiceAs(USER.customerB, "customer-b@tickshow.test", async () => {
    await expectError(
      "paid checkout respects the admin booking limit",
      `SELECT * FROM public.create_stripe_checkout_order(
        'stripe-test-event', 2, 'Limited Buyer', 'customer-b@tickshow.test', '01234567890', $1
      )`,
      [USER.customerB],
    );
  });
}

async function testAccountDeletion() {
  console.log("\n[11] Customer account deletion");

  await asAnon(async () => {
    await expectError(
      "anonymous users cannot delete accounts",
      "SELECT public.delete_own_account()",
    );
  });

  await asAuth(USER.customerA, "customer-a@tickshow.test", async () => {
    await q("SELECT public.delete_own_account()");
  });

  await asService(async () => {
    const authUser = await count("SELECT count(*) FROM auth.users WHERE id = $1", [USER.customerA]);
    const profile = await count("SELECT count(*) FROM public.profiles WHERE id = $1", [USER.customerA]);
    const bookings = await count(
      "SELECT count(*) FROM public.storefront_bookings WHERE customer_id = $1",
      [USER.customerA],
    );
    const retainedOrder = await q(
      "SELECT customer_id, buyer_name, buyer_email, buyer_phone FROM public.orders WHERE id = $1",
      [ORDER.a],
    );
    const orderWasAnonymized =
      retainedOrder.rows[0]?.customer_id === null &&
      retainedOrder.rows[0]?.buyer_name === "Deleted account" &&
      retainedOrder.rows[0]?.buyer_email === `deleted+${ORDER.a}@example.invalid` &&
      retainedOrder.rows[0]?.buyer_phone === null;
    ok(
      "deleting an account removes its auth user, profile, and bookings, and anonymizes order contact details",
      authUser === 0 && profile === 0 && bookings === 0 && orderWasAnonymized,
      JSON.stringify({ authUser, profile, bookings, orderWasAnonymized }),
    );
  });
}

async function testAdminAccessGuard() {
  console.log("\n[12] Hidden admin route server-side access guard");

  await asAnon(async () => {
    await expectError(
      "anonymous callers cannot verify admin access",
      "SELECT public.admin_verify_access()",
    );
  });

  await asAuth(USER.customerB, "customer-b@tickshow.test", async () => {
    await expectError(
      "customers cannot verify admin access",
      "SELECT public.admin_verify_access()",
    );
  });

  await asAuth(USER.staff, "staff@tickshow.test", async () => {
    await expectError(
      "staff cannot verify admin access",
      "SELECT public.admin_verify_access()",
    );
  });

  await asAuth(USER.admin, "admin@tickshow.test", async () => {
    const verified = await q("SELECT public.admin_verify_access() AS access");
    const access = verified.rows[0]?.access;
    ok(
      "admins receive server-verified session metadata only",
      Boolean(access) &&
        access.user_id === USER.admin &&
        Array.isArray(access.roles) &&
        access.roles.includes("admin"),
      JSON.stringify(access),
    );
  });
}

async function testAdminUserManagementAndCancellation() {
  console.log("\n[13] Admin user management and cancelled-show propagation");

  const removable = id(120);
  const removableOrder = id(420);
  // handle_new_user() creates the profile automatically.
  await q("INSERT INTO auth.users (id, email) VALUES ($1, $2)", [
    removable,
    "delete-target@tickshow.test",
  ]);
  await q(
    `INSERT INTO public.orders (id, customer_id, event_id, status, currency,
       subtotal_amount, total_amount, buyer_name, buyer_email, paid_at)
     VALUES ($1, $2, $3, 'paid', 'BDT', 500, 500, 'Delete Target', $4, now())`,
    [removableOrder, removable, EVENT.publicA, "delete-target@tickshow.test"],
  );

  for (const [label, userId, email] of [
    ["anonymous callers", null, null],
    ["customers", USER.customerB, "customer-b@tickshow.test"],
    ["staff", USER.staff, "staff@tickshow.test"],
  ]) {
    const context =
      label === "anonymous callers" ? asAnon : (fn) => asAuth(userId, email, fn);
    await context(async () => {
      await expectError(
        `${label} cannot change account status`,
        "SELECT public.admin_set_account_status($1, 'suspended'::public.account_status)",
        [removable],
      );
      await expectError(
        `${label} cannot delete users`,
        "SELECT public.admin_delete_user($1)",
        [removable],
      );
    });
  }

  await asAuth(USER.admin, "admin@tickshow.test", async () => {
    await q("SELECT public.admin_set_account_status($1, 'suspended'::public.account_status)", [
      USER.customerB,
    ]);
    const suspended = await q("SELECT status FROM public.profiles WHERE id = $1", [USER.customerB]);
    ok("admin can suspend a customer", suspended.rows[0]?.status === "suspended");

    await q("SELECT public.admin_set_account_status($1, 'active'::public.account_status)", [
      USER.customerB,
    ]);
    const active = await q("SELECT status FROM public.profiles WHERE id = $1", [USER.customerB]);
    ok("admin can reactivate a customer", active.rows[0]?.status === "active");

    await expectError(
      "admins cannot suspend themselves",
      "SELECT public.admin_set_account_status($1, 'suspended'::public.account_status)",
      [USER.admin],
    );
    await expectError(
      "admins cannot delete themselves",
      "SELECT public.admin_delete_user($1)",
      [USER.admin],
    );
    await q("SELECT public.admin_delete_user($1)", [removable]);
  });

  const removedAuth = await count("SELECT count(*) FROM auth.users WHERE id = $1", [removable]);
  const removedProfile = await count("SELECT count(*) FROM public.profiles WHERE id = $1", [removable]);
  ok(
    "admin deletion removes the auth user and profile",
    removedAuth === 0 && removedProfile === 0,
    JSON.stringify({ removedAuth, removedProfile }),
  );

  const retainedOrder = await q(
    "SELECT customer_id, buyer_name, buyer_email, buyer_phone, total_amount FROM public.orders WHERE id = $1",
    [removableOrder],
  );
  ok(
    "admin deletion preserves and anonymizes the customer's paid order",
    retainedOrder.rows[0]?.customer_id === null &&
      retainedOrder.rows[0]?.buyer_name === "Deleted account" &&
      retainedOrder.rows[0]?.buyer_email === `deleted+${removableOrder}@example.invalid` &&
      retainedOrder.rows[0]?.buyer_phone === null &&
      Number(retainedOrder.rows[0]?.total_amount) === 500,
    JSON.stringify(retainedOrder.rows[0]),
  );

  const showcase = await q(
    `INSERT INTO public.storefront_events (
       slug, title, category, date_label, date_value, organizer_name,
       starts_at, ends_at, capacity, price_amount
     ) VALUES (
       'cancellation-test', 'Cancellation Test Event', 'Concerts & Music',
       'Test date', CURRENT_DATE + 10, 'Test Organizer',
       now() + interval '10 days', now() + interval '11 days', 40, 500
     )
     RETURNING normalized_event_id`,
  );
  const catalogId = showcase.rows[0]?.normalized_event_id;

  await asAuth(USER.admin, "admin@tickshow.test", async () => {
    await q(
      `UPDATE public.events
          SET status = 'cancelled', cancelled_at = now(), cancellation_reason = 'Test cancellation'
        WHERE id = $1`,
      [catalogId],
    );
    const cancelled = await q(
      "SELECT is_cancelled FROM public.storefront_events WHERE normalized_event_id = $1",
      [catalogId],
    );
    ok(
      "cancelling a catalog event marks its storefront show cancelled",
      cancelled.rows[0]?.is_cancelled === true,
    );

    await q(
      `UPDATE public.events
          SET status = 'published', cancelled_at = NULL, cancellation_reason = NULL,
              published_at = coalesce(published_at, now()),
              approval_status = 'approved', approved_at = coalesce(approved_at, now())
        WHERE id = $1`,
      [catalogId],
    );
    const reopened = await q(
      "SELECT is_cancelled FROM public.storefront_events WHERE normalized_event_id = $1",
      [catalogId],
    );
    ok(
      "reopening an event clears the cancelled storefront state",
      reopened.rows[0]?.is_cancelled === false,
    );

    await q(`UPDATE public.events SET status = 'rejected' WHERE id = $1`, [catalogId]);
    const statusRejected = await q(
      "SELECT is_cancelled FROM public.storefront_events WHERE normalized_event_id = $1",
      [catalogId],
    );
    ok(
      "rejected event status marks its storefront show cancelled",
      statusRejected.rows[0]?.is_cancelled === true,
    );

    await q(
      `UPDATE public.events
          SET status = 'published', published_at = coalesce(published_at, now())
        WHERE id = $1`,
      [catalogId],
    );
    await q(
      `UPDATE public.events SET approval_status = 'rejected', approved_at = NULL WHERE id = $1`,
      [catalogId],
    );
    const approvalRejected = await q(
      "SELECT is_cancelled FROM public.storefront_events WHERE normalized_event_id = $1",
      [catalogId],
    );
    ok(
      "rejected event approval marks its storefront show cancelled",
      approvalRejected.rows[0]?.is_cancelled === true,
    );
  });
}

async function testPlatformSettingsInitial() {
  console.log("\n[14] Platform settings administration");

  await asAnon(async () => {
    await expectError(
      "anonymous callers cannot edit platform settings",
      "SELECT public.admin_set_platform_setting('public.announcement', '\"hi\"'::jsonb, NULL)",
    );
  });

}

async function testOrganizerMobileApp() {
    console.log("\n[15] Administrator-provisioned Organizer app access and atomic check-in");

    const mobileTicket = id(910);
    const mobileOrder = id(911);
    const mobileOrderItem = id(912);
    const mobilePayment = id(913);
    const mobileToken = "m".repeat(64);
    await asService(async () => {
      await q(
        `INSERT INTO public.orders (
           id, order_number, event_id, status, currency, subtotal_amount, total_amount,
           buyer_name, buyer_email, paid_at
         ) VALUES ($1, 'TS-MOBILE910', $2, 'paid', 'BDT', 1000, 1000,
                   'Mobile test buyer', 'mobile-test@tickshow.test', now())`,
        [mobileOrder, EVENT.publicA],
      );
      await q(
        `INSERT INTO public.order_items (
           id, order_id, ticket_type_id, quantity, unit_price_amount, line_total_amount, currency
         ) VALUES ($1, $2, $3, 1, 1000, 1000, 'BDT')`,
        [mobileOrderItem, mobileOrder, TICKET_TYPE],
      );
      await q(
        `INSERT INTO public.payments (
           id, order_id, payment_intent_id, amount, currency, status, payment_method, verified_at
         ) VALUES ($1, $2, 'pi_mobile_test', 1000, 'BDT', 'succeeded', 'card', now())`,
        [mobilePayment, mobileOrder],
      );
      await q(
        `INSERT INTO public.tickets (
           id, order_id, order_item_id, event_id, ticket_type_id, qr_token_hash,
           order_item_ticket_number, order_ticket_number
         ) VALUES (
           $1, $2, $3, $4, $5,
           encode(extensions.digest(convert_to($6, 'UTF8'), 'sha256'), 'hex'), 1, 1
         )`,
        [mobileTicket, mobileOrder, mobileOrderItem, EVENT.publicA, TICKET_TYPE, mobileToken],
      );
      await q(
        `UPDATE public.tickets
            SET qr_token_hash = encode(extensions.digest(convert_to($2, 'UTF8'), 'sha256'), 'hex'),
                status = 'refunded'
          WHERE id = $1`,
        [TICKET.b, "b".repeat(64)],
      );
    });
    let staffInvitationId = "";
    let cancellationInvitationId = "";
    await asAuth(USER.admin, "admin@tickshow.test", async () => {
      await q("SELECT public.admin_set_organizer_app_access($1, 'organizer', true)", [USER.userA]);
      await q("SELECT public.admin_set_organizer_app_access($1, 'organizer', true)", [USER.userB]);
      await q(
        "SELECT public.admin_assign_organizer_event($1, $2, true, true, true)",
        [USER.userA, EVENT.publicA],
      );
      await q("SELECT public.admin_set_organizer_app_access($1, 'scanner', true)", [USER.staff]);
      await q(
        `INSERT INTO public.event_staff(event_id, user_id, permission, status, assigned_by)
         VALUES ($1, $2, 'checkin', 'active', $3)
         ON CONFLICT(event_id, user_id) DO UPDATE SET permission = 'checkin', status = 'active'`,
        [EVENT.publicB, USER.staff, USER.admin],
      );
    });

    await asAuth(USER.customerA, "customer-a@tickshow.test", async () => {
      const context = await q("SELECT public.organizer_app_context() AS context");
      ok("ordinary customer cannot enter Organizer app", context.rows[0]?.context?.authorized === false);
      await expectError(
        "ordinary customers cannot grant app access to another account",
        "SELECT public.admin_set_organizer_app_access($1, 'organizer', true)",
        [USER.customerB],
      );
      await expectError(
        "unauthorized customer cannot retrieve assigned event data",
        "SELECT * FROM public.organizer_app_list_events()",
      );
    });

    await asAuth(USER.userB, "user-b@tickshow.test", async () => {
      const context = await q("SELECT public.organizer_app_context() AS context");
      ok("app authorization without an event assignment is denied", context.rows[0]?.context?.authorized === false);
    });

    await asAuth(USER.userA, "user-a@tickshow.test", async () => {
      const context = await q("SELECT public.organizer_app_context() AS context");
      ok("administrator-provisioned organizer is authorized", context.rows[0]?.context?.authorized === true);
      const events = await q("SELECT event_id FROM public.organizer_app_list_events()");
      ok(
        "organizer event list is restricted to explicit assignments",
        events.rows.length === 1 && events.rows[0].event_id === EVENT.publicA,
        JSON.stringify(events.rows),
      );
      await expectError(
        "organizer cannot retrieve another event's attendance",
        "SELECT * FROM public.organizer_app_event_summary($1)",
        [EVENT.publicB],
      );
      await expectError(
        "organizer cannot manage scanners outside their assigned event",
        "SELECT public.organizer_app_set_staff($1, $2, true)",
        [EVENT.publicB, USER.staff],
      );
      await q(
        "SELECT public.organizer_app_set_staff($1, $2, true)",
        [EVENT.publicA, USER.staff],
      );
      const staffList = await q("SELECT user_id FROM public.organizer_app_list_staff($1)", [EVENT.publicA]);
      ok("event manager can assign and review an authorized scanner", staffList.rows.some((row) => row.user_id === USER.staff));
      const summary = await q("SELECT * FROM public.organizer_app_event_summary($1)", [EVENT.publicA]);
      ok(
        "organizer summary exposes ticket counts but no revenue fields",
        summary.rows.length === 1 &&
          Number(summary.rows[0].tickets_sold) >= 1 &&
          !Object.keys(summary.rows[0]).some((key) => /revenue|amount|payment/i.test(key)),
        JSON.stringify(summary.rows[0]),
      );
      const invitation = await q(
        "SELECT * FROM public.organizer_app_create_staff_invitation($1, $2, $3)",
        [EVENT.publicA, " Customer-B@TickShow.Test ", "e".repeat(64)],
      );
      staffInvitationId = invitation.rows[0]?.invitation_id ?? "";
      ok(
        "event manager can create an event-scoped staff invitation",
        Boolean(invitation.rows[0]?.event_title && staffInvitationId),
        JSON.stringify(invitation.rows[0]),
      );
      const cleanupInvitation = await q(
        "SELECT * FROM public.organizer_app_create_staff_invitation($1, $2, $3)",
        [EVENT.publicA, "cancel-me@tickshow.test", "a".repeat(64)],
      );
      cancellationInvitationId = cleanupInvitation.rows[0]?.invitation_id ?? "";
      await expectError(
        "event manager cannot invite staff for an unassigned event",
        "SELECT * FROM public.organizer_app_create_staff_invitation($1, $2, $3)",
        [EVENT.publicB, "other-staff@tickshow.test", "f".repeat(64)],
      );
    });

    await asService(async () => {
      const savedInvitation = await q(
        "SELECT event_id, invited_email FROM public.organizer_app_staff_invitations WHERE id = $1",
        [staffInvitationId],
      );
      ok(
        "staff invitation email is normalized and event scoped",
        savedInvitation.rows[0]?.event_id === EVENT.publicA &&
          savedInvitation.rows[0]?.invited_email === "customer-b@tickshow.test",
        JSON.stringify(savedInvitation.rows[0]),
      );
    });

    await asAuth(USER.customerA, "customer-a@tickshow.test", async () => {
      await expectError(
        "invitation token cannot be accepted by a different email account",
        "SELECT public.organizer_app_accept_staff_invitation($1)",
        ["e".repeat(64)],
      );
      await expectError(
        "ordinary customer cannot create staff invitations",
        "SELECT * FROM public.organizer_app_create_staff_invitation($1, $2, $3)",
        [EVENT.publicA, "other-staff@tickshow.test", "f".repeat(64)],
      );
      await expectError(
        "customer cannot cancel another user's staff invitation",
        "SELECT public.organizer_app_cancel_staff_invitation($1)",
        [cancellationInvitationId],
      );
    });

    await asAuth(USER.userA, "user-a@tickshow.test", async () => {
      await q("SELECT public.organizer_app_cancel_staff_invitation($1)", [cancellationInvitationId]);
    });
    await asService(async () => {
      const cancelled = await q(
        "SELECT status FROM public.organizer_app_staff_invitations WHERE id = $1",
        [cancellationInvitationId],
      );
      ok("event manager can cancel a pending invitation", cancelled.rows[0]?.status === "revoked");
    });

    await asAuth(USER.customerB, "customer-b@tickshow.test", async () => {
      const accepted = await q(
        "SELECT public.organizer_app_accept_staff_invitation($1) AS event_title",
        ["e".repeat(64)],
      );
      const context = await q("SELECT public.organizer_app_context() AS context");
      const staffAssignments = await q(
        "SELECT event_id, status FROM public.event_staff WHERE user_id = $1",
        [USER.customerB],
      );
      ok(
        "invitee acceptance grants scanner access only for the invited event",
        Boolean(accepted.rows[0]?.event_title) &&
          context.rows[0]?.context?.role === "scanner" &&
          staffAssignments.rows.length === 1 &&
          staffAssignments.rows[0]?.event_id === EVENT.publicA &&
          staffAssignments.rows[0]?.status === "active",
        JSON.stringify({
          accepted: accepted.rows[0],
          context: context.rows[0]?.context,
          staffAssignments: staffAssignments.rows,
        }),
      );
      await expectError(
        "accepted invitation cannot be reused",
        "SELECT public.organizer_app_accept_staff_invitation($1)",
        ["e".repeat(64)],
      );
    });

    await asAuth(USER.staff, "staff@tickshow.test", async () => {
      const context = await q("SELECT public.organizer_app_context() AS context");
      ok("assigned scanner staff has limited app access", context.rows[0]?.context?.role === "scanner");
      await expectError(
        "scanner without manager permission cannot manage staff",
        "SELECT public.organizer_app_set_staff($1, $2, true)",
        [EVENT.publicA, USER.customerA],
      );
      const wrongEvent = await q(
        "SELECT outcome FROM public.organizer_app_scan($1, $2, $3)",
        [EVENT.publicB, mobileTicket, mobileToken],
      );
      ok("ticket scanned against a different assigned event is rejected", wrongEvent.rows[0]?.outcome === "wrong_event");

      const success = await q(
        "SELECT outcome, checked_in_at, ticket_number FROM public.organizer_app_scan($1, $2, $3)",
        [EVENT.publicA, mobileTicket, mobileToken],
      );
      ok(
        "eligible paid ticket is checked in only after server confirmation",
        success.rows[0]?.outcome === "success" && Boolean(success.rows[0]?.checked_in_at),
        JSON.stringify(success.rows[0]),
      );
      const duplicate = await q(
        "SELECT outcome, previous_checkin_at FROM public.organizer_app_scan($1, $2, $3)",
        [EVENT.publicA, mobileTicket, mobileToken],
      );
      ok(
        "duplicate scanner callback returns already checked in without another success",
        duplicate.rows[0]?.outcome === "already_checked_in" && Boolean(duplicate.rows[0]?.previous_checkin_at),
        JSON.stringify(duplicate.rows[0]),
      );
      const invalid = await q(
        "SELECT outcome FROM public.organizer_app_scan($1, $2, $3)",
        [EVENT.publicA, mobileTicket, "x".repeat(64)],
      );
      ok("incorrect verification token is rejected", invalid.rows[0]?.outcome === "invalid");

      const refunded = await q(
        "SELECT outcome FROM public.organizer_app_scan($1, $2, $3)",
        [EVENT.publicA, TICKET.b, "b".repeat(64)],
      );
      ok("refunded ticket cannot be checked in", refunded.rows[0]?.outcome === "payment_not_valid", JSON.stringify(refunded.rows[0]));
    });

  await asService(async () => {
    await q("UPDATE public.tickets SET status = 'cancelled' WHERE id = $1", [TICKET.b]);
  });
  await asAuth(USER.staff, "staff@tickshow.test", async () => {
    const revoked = await q(
      "SELECT outcome FROM public.organizer_app_scan($1, $2, $3)",
      [EVENT.publicA, TICKET.b, "b".repeat(64)],
    );
    ok("cancelled/revoked ticket is rejected", revoked.rows[0]?.outcome === "revoked", JSON.stringify(revoked.rows[0]));
    const history = await q("SELECT result FROM public.organizer_app_scan_history($1, 50)", [EVENT.publicA]);
    const outcomes = history.rows.map((row) => row.result);
    ok(
      "event scan history records success, duplicate, invalid, refunded and revoked attempts",
      ["success", "already_checked_in", "invalid", "payment_not_valid", "revoked"].every((result) => outcomes.includes(result)),
      JSON.stringify(outcomes),
    );
  });

    await asAuth(USER.admin, "admin@tickshow.test", async () => {
      await q("SELECT public.admin_set_organizer_app_access($1, 'scanner', false)", [USER.staff]);
      const websiteStaff = await q(
        "SELECT status FROM public.event_staff WHERE user_id = $1 AND event_id = $2",
        [USER.staff, EVENT.publicA],
      );
      ok(
        "mobile access revocation preserves independent website staff assignments",
        websiteStaff.rows[0]?.status === "active",
      );
      await q("SELECT public.admin_assign_organizer_event($1, $2, true, true, false)", [USER.userA, EVENT.publicA]);
      await q("SELECT public.admin_set_organizer_app_access($1, 'organizer', false)", [USER.userA]);
      await q("SELECT public.admin_set_organizer_app_access($1, 'organizer', false)", [USER.userB]);
    });
    await asAuth(USER.staff, "staff@tickshow.test", async () => {
      const context = await q("SELECT public.organizer_app_context() AS context");
      ok("revoked scanner immediately loses app authorization", context.rows[0]?.context?.authorized === false);
      const result = await q(
        "SELECT outcome FROM public.organizer_app_scan($1, $2, $3)",
        [EVENT.publicA, mobileTicket, mobileToken],
      );
      ok("revoked scanner receives access denied on the next scan", result.rows[0]?.outcome === "unauthorized");
    });
    await asAuth(USER.userA, "user-a@tickshow.test", async () => {
      const context = await q("SELECT public.organizer_app_context() AS context");
      ok("revoked organizer immediately loses app authorization", context.rows[0]?.context?.authorized === false);
      await expectError(
        "revoked organizer cannot continue reading assigned events",
        "SELECT * FROM public.organizer_app_list_events()",
      );
    });

    await asService(async () => {
      const auditRows = await q(
        `SELECT count(*)::int AS count FROM public.audit_logs
          WHERE entity_type IN ('organizer_app_access', 'organizer_app_event_assignments', 'event_staff')
            AND action IN ('organizer_app_access_granted', 'organizer_app_event_assigned',
                           'scanner_staff_assigned', 'organizer_app_access_revoked')`,
      );
      const successes = await q(
        "SELECT count(*)::int AS count FROM public.ticket_checkins WHERE ticket_id = $1 AND result = 'success'",
        [mobileTicket],
      );
      ok("app provisioning, event assignment, staff and revocation actions are audited", Number(auditRows.rows[0].count) >= 4);
      ok("at most one successful check-in exists after repeat scans", Number(successes.rows[0].count) === 1);
      await expectError(
        "unique constraint blocks a concurrent duplicate-success invariant",
        `INSERT INTO public.ticket_checkins(ticket_id, event_id, scanned_by, result)
         VALUES ($1, $2, $3, 'success')`,
        [mobileTicket, EVENT.publicA, USER.staff],
      );
    });
}

async function testPlatformSettingsContinuation() {
  await asAuth(USER.customerB, "customer-b@tickshow.test", async () => {
    await expectError(
      "customers cannot edit platform settings",
      "SELECT public.admin_set_platform_setting('public.announcement', '\"hi\"'::jsonb, NULL)",
    );
  });

  await asAuth(USER.staff, "staff@tickshow.test", async () => {
    await expectError(
      "staff cannot edit platform settings",
      "SELECT public.admin_set_platform_setting('public.announcement', '\"hi\"'::jsonb, NULL)",
    );
  });

  await asAuth(USER.admin, "admin@tickshow.test", async () => {
    await expectError(
      "admins cannot bypass the settings RPC with direct updates",
      "UPDATE public.platform_settings SET value = '\"x\"'::jsonb WHERE key = 'public.announcement'",
    );
    await expectError(
      "admins cannot edit unknown platform settings",
      "SELECT public.admin_set_platform_setting('secret.key', '\"x\"'::jsonb, NULL)",
    );
    await expectError(
      "admins cannot store non-text platform values",
      "SELECT public.admin_set_platform_setting('public.announcement', '123'::jsonb, NULL)",
    );

    await q(
      "SELECT public.admin_set_platform_setting('public.announcement', '\"Doors at 7pm\"'::jsonb, 'Test announcement')",
    );
    const saved = await q(
      `SELECT value #>> '{}' AS value, is_public, updated_by
         FROM public.platform_settings WHERE key = 'public.announcement'`,
    );
    ok(
      "admins can save public platform settings through the RPC",
      saved.rows[0]?.value === "Doors at 7pm" &&
        saved.rows[0]?.is_public === true &&
        saved.rows[0]?.updated_by === USER.admin,
      JSON.stringify(saved.rows[0]),
    );

    const audit = await q(
      `SELECT count(*)::int AS count
         FROM public.audit_logs
        WHERE entity_type = 'platform_settings'
          AND entity_id = (SELECT id FROM public.platform_settings WHERE key = 'public.announcement')`,
    );
    ok(
      "platform setting changes are audited",
      Number(audit.rows[0]?.count) >= 1,
      JSON.stringify(audit.rows[0]),
    );
  });

  await asAnon(async () => {
    const value = await q(
      "SELECT value #>> '{}' AS value FROM public.platform_settings WHERE key = 'public.announcement'",
    );
    ok(
      "public setting values are readable anonymously",
      value.rows[0]?.value === "Doors at 7pm",
      JSON.stringify(value.rows[0]),
    );
  });
}

async function run() {
  console.log("TickShow database validation (PGlite in-memory PostgreSQL)");
  await applyShims();
  await applyMigrations();
  await seedTestContext();
  await testSchema();
  await testRls();
  await testSupportMessages();
  await testSharedRateLimits();
  await testAdminInvitations();
  await testAdminManagement();
  await testStorefrontShowcase();
  await testStorefrontBookings();
  await testStripeCheckoutAndWebhooks();
  await testFreeEventRegistration();
  await testAccountDeletion();
  await testAdminAccessGuard();
  await testAdminUserManagementAndCancellation();
  await testPlatformSettingsInitial();
  await testOrganizerMobileApp();
  await testPlatformSettingsContinuation();

  console.log(`\nRESULT: ${passed} passed, ${failed} failed`);
  if (failed > 0) process.exitCode = 1;
}

try {
  await run();
} catch (error) {
  console.error("\nFATAL:", error);
  process.exitCode = 1;
} finally {
  await db.close();
}
