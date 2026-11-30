-- Phase 6 / 0048: free event registration and admin-controlled booking limits.
--
-- Forward-only and additive. No existing orders, payments, tickets or event
-- records are deleted. Stripe paid checkout is unchanged except that its
-- per-order limit now comes from the admin-managed ticket type instead of a
-- hard-coded value of eight. Free registrations are a separate zero-total,
-- service-role-only path and never touch Stripe.

-- ---------------------------------------------------------------------------
-- Showcase-controlled booking limit.
-- ---------------------------------------------------------------------------

ALTER TABLE public.storefront_events
  ADD COLUMN IF NOT EXISTS max_per_order integer;

-- Backfill only; existing catalog events and ticket types stay as they are.
-- PGlite does not support DISABLE TRIGGER IF EXISTS, so drop and recreate below.
DROP TRIGGER IF EXISTS trg_sync_storefront_event_to_catalog ON public.storefront_events;

UPDATE public.storefront_events showcase
   SET max_per_order = least(
         coalesce(ticket_type.max_per_order, 8),
         greatest(coalesce(showcase.capacity, 1), 1)
       )
  FROM public.ticket_types ticket_type
 WHERE showcase.max_per_order IS NULL
   AND ticket_type.event_id = showcase.normalized_event_id
   AND ticket_type.name = 'General Admission';

UPDATE public.storefront_events
   SET max_per_order = least(8, greatest(coalesce(capacity, 8), 1))
 WHERE max_per_order IS NULL;

ALTER TABLE public.storefront_events
  ALTER COLUMN max_per_order SET DEFAULT 8,
  ALTER COLUMN max_per_order SET NOT NULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'storefront_events_max_per_order_positive'
  ) THEN
    ALTER TABLE public.storefront_events
      ADD CONSTRAINT storefront_events_max_per_order_positive CHECK (max_per_order > 0);
  END IF;
END $$;

COMMENT ON COLUMN public.storefront_events.max_per_order IS
  'Maximum tickets one customer may register or buy in a single order. Synced to the linked General Admission ticket type.';

-- The free provider is a zero-total, server-verified registration record. It is
-- not a Stripe payment and cannot be created by a browser role.
ALTER TABLE public.payments DROP CONSTRAINT IF EXISTS payments_provider_check;
ALTER TABLE public.payments
  ADD CONSTRAINT payments_provider_check CHECK (provider IN ('stripe', 'free'));

-- ---------------------------------------------------------------------------
-- Keep the admin booking limit in sync with the operational catalog. Based on
-- 0030, with max_per_order included in change detection and synchronization.
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.sync_storefront_event_to_catalog()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_category_id uuid;
  v_event_id uuid;
  v_rows_updated integer;
  v_operational_fields_present boolean;
BEGIN
  IF TG_OP = 'UPDATE'
    AND (
      NEW.normalized_event_id IS NOT NULL
      OR OLD.normalized_event_id IS NOT NULL
    )
    AND ROW(
      NEW.title, NEW.slug, NEW.category, NEW.about, NEW.image_url, NEW.venue,
      NEW.location, NEW.city, NEW.price_amount, NEW.currency, NEW.organizer_name,
      NEW.starts_at, NEW.ends_at, NEW.capacity, NEW.max_per_order
    ) IS NOT DISTINCT FROM ROW(
      OLD.title, OLD.slug, OLD.category, OLD.about, OLD.image_url, OLD.venue,
      OLD.location, OLD.city, OLD.price_amount, OLD.currency, OLD.organizer_name,
      OLD.starts_at, OLD.ends_at, OLD.capacity, OLD.max_per_order
    )
  THEN
    RETURN NEW;
  END IF;

  v_operational_fields_present :=
    NEW.starts_at IS NOT NULL
    OR NEW.ends_at IS NOT NULL
    OR NEW.capacity IS NOT NULL;

  IF NOT v_operational_fields_present AND NEW.normalized_event_id IS NULL THEN
    RETURN NEW;
  END IF;

  IF nullif(btrim(coalesce(NEW.organizer_name, '')), '') IS NULL
     OR NEW.starts_at IS NULL
     OR NEW.ends_at IS NULL
     OR NEW.capacity IS NULL
     OR NEW.ends_at <= NEW.starts_at
     OR NEW.capacity <= 0
  THEN
    RAISE EXCEPTION
      'Enter an organizer name, valid event start/end times, and a positive ticket capacity.';
  END IF;

  IF NEW.max_per_order IS NULL OR NEW.max_per_order < 1 THEN
    RAISE EXCEPTION 'The per-order ticket limit must be at least one.';
  END IF;

  -- An admin may enter a larger number; never allow more than the event holds.
  NEW.max_per_order := least(NEW.max_per_order, NEW.capacity);

  SELECT id
  INTO v_category_id
  FROM public.event_categories
  WHERE lower(name) = lower(NEW.category)
  LIMIT 1;
  IF v_category_id IS NULL THEN
    RAISE EXCEPTION 'No event catalog category matches showcase category "%".', NEW.category;
  END IF;

  IF NEW.normalized_event_id IS NULL THEN
    INSERT INTO public.events (
      organizer_name, category_id, created_by, title, slug, description,
      cover_image_url, venue_name, venue_address, venue_city, starts_at,
      ends_at, status, approval_status, capacity
    )
    VALUES (
      btrim(NEW.organizer_name), v_category_id, auth.uid(), NEW.title, NEW.slug,
      NEW.about, NEW.image_url, NEW.venue, NEW.location, NEW.city,
      NEW.starts_at, NEW.ends_at, 'draft', 'pending', NEW.capacity
    )
    RETURNING id INTO v_event_id;

    INSERT INTO public.ticket_types (
      event_id, name, price_amount, currency, quantity_total, max_per_order,
      sales_start_at, sales_end_at
    )
    VALUES (
      v_event_id, 'General Admission', NEW.price_amount, NEW.currency,
      NEW.capacity, NEW.max_per_order,
      least(now(), NEW.starts_at - interval '1 minute'), NEW.starts_at
    );

    NEW.normalized_event_id := v_event_id;
    RETURN NEW;
  END IF;

  UPDATE public.events
  SET organizer_name = btrim(NEW.organizer_name),
      category_id = v_category_id,
      title = NEW.title,
      slug = NEW.slug,
      description = NEW.about,
      cover_image_url = NEW.image_url,
      venue_name = NEW.venue,
      venue_address = NEW.location,
      venue_city = NEW.city,
      starts_at = NEW.starts_at,
      ends_at = NEW.ends_at,
      capacity = NEW.capacity
  WHERE id = NEW.normalized_event_id;
  GET DIAGNOSTICS v_rows_updated = ROW_COUNT;
  IF v_rows_updated = 0 THEN
    RAISE EXCEPTION 'The linked catalog event no longer exists.';
  END IF;

  UPDATE public.ticket_types
  SET price_amount = NEW.price_amount,
      currency = NEW.currency,
      quantity_total = NEW.capacity,
      max_per_order = NEW.max_per_order,
      sales_start_at = least(now(), NEW.starts_at - interval '1 minute'),
      sales_end_at = NEW.starts_at
  WHERE event_id = NEW.normalized_event_id
    AND name = 'General Admission';
  GET DIAGNOSTICS v_rows_updated = ROW_COUNT;
  IF v_rows_updated = 0 THEN
    RAISE EXCEPTION 'The linked General Admission ticket type no longer exists.';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_sync_storefront_event_to_catalog ON public.storefront_events;
CREATE TRIGGER trg_sync_storefront_event_to_catalog
  BEFORE INSERT OR UPDATE ON public.storefront_events
  FOR EACH ROW EXECUTE FUNCTION public.sync_storefront_event_to_catalog();

-- ---------------------------------------------------------------------------
-- Paid checkout: use the admin-configured per-order limit.
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.create_stripe_checkout_order(
  p_event_slug text,
  p_quantity integer,
  p_buyer_name text,
  p_buyer_email text,
  p_buyer_phone text,
  p_customer_id uuid
)
RETURNS TABLE (
  order_id uuid,
  order_number text,
  amount_minor bigint,
  currency text,
  event_title text
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_event_id uuid;
  v_event_title text;
  v_unit_price numeric(14,2);
  v_currency text;
  v_ticket_type_id uuid;
  v_max_per_order integer;
  v_available integer;
  v_total numeric(14,2);
  v_order_id uuid;
  v_order_number text;
  v_name text := btrim(coalesce(p_buyer_name, ''));
  v_email text := lower(btrim(coalesce(p_buyer_email, '')));
  v_phone text := btrim(coalesce(p_buyer_phone, ''));
BEGIN
  IF NOT public.is_service_role() THEN
    RAISE EXCEPTION 'Checkout orders can only be created by the payment service.'
      USING ERRCODE = '42501';
  END IF;
  IF p_quantity IS NULL OR p_quantity < 1 THEN
    RAISE EXCEPTION 'Choose at least one ticket.' USING ERRCODE = '22023';
  END IF;
  IF length(v_name) NOT BETWEEN 1 AND 160 THEN
    RAISE EXCEPTION 'Enter a valid name.' USING ERRCODE = '22023';
  END IF;
  IF v_email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' THEN
    RAISE EXCEPTION 'Enter a valid email address.' USING ERRCODE = '22023';
  END IF;
  IF length(v_phone) NOT BETWEEN 7 AND 32 THEN
    RAISE EXCEPTION 'Enter a valid phone number.' USING ERRCODE = '22023';
  END IF;
  IF p_customer_id IS NULL THEN
    RAISE EXCEPTION 'Sign in before checkout.' USING ERRCODE = '28000';
  END IF;

  SELECT se.normalized_event_id, se.title, se.price_amount, upper(se.currency)
    INTO v_event_id, v_event_title, v_unit_price, v_currency
    FROM public.storefront_events se
   WHERE se.slug = p_event_slug
     AND se.is_visible
     AND se.event_group <> 'past'
     AND (se.event_group = 'ongoing' OR se.date_value >= current_date)
   FOR SHARE;
  IF NOT FOUND OR v_event_id IS NULL OR NOT public.is_event_public(v_event_id) THEN
    RAISE EXCEPTION 'This event is not available for paid checkout.'
      USING ERRCODE = '22023';
  END IF;

  SELECT tt.id, tt.max_per_order
    INTO v_ticket_type_id, v_max_per_order
    FROM public.ticket_types tt
   WHERE tt.event_id = v_event_id
     AND tt.status = 'active'
     AND tt.is_active
     AND now() BETWEEN tt.sales_start_at AND tt.sales_end_at
   ORDER BY tt.price_amount ASC, tt.created_at ASC
   LIMIT 1;
  IF v_ticket_type_id IS NULL THEN
    RAISE EXCEPTION 'Tickets for this event are not on sale.'
      USING ERRCODE = '22023';
  END IF;
  IF v_max_per_order IS NULL OR p_quantity > v_max_per_order THEN
    RAISE EXCEPTION 'This event allows up to % tickets per order.', v_max_per_order
      USING ERRCODE = '22023';
  END IF;

  SELECT ti.total_quantity - ti.reserved_quantity - ti.sold_quantity
    INTO v_available
    FROM public.ticket_inventory ti
   WHERE ti.ticket_type_id = v_ticket_type_id
   FOR UPDATE;
  IF coalesce(v_available, 0) < p_quantity THEN
    RAISE EXCEPTION 'There are not enough tickets available for this order.'
      USING ERRCODE = '22023';
  END IF;

  v_total := v_unit_price * p_quantity;
  IF v_total <= 0 THEN
    RAISE EXCEPTION 'This event has no payable ticket price configured.'
      USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.orders AS newly_created (
    customer_id, event_id, status, currency, subtotal_amount, total_amount,
    buyer_name, buyer_email, buyer_phone, expires_at
  )
  VALUES (
    p_customer_id, v_event_id, 'pending', v_currency, v_total, v_total,
    v_name, v_email, v_phone, now() + interval '30 minutes'
  )
  RETURNING newly_created.id, newly_created.order_number
    INTO v_order_id, v_order_number;

  INSERT INTO public.order_items (
    order_id, ticket_type_id, quantity, unit_price_amount, line_total_amount, currency
  )
  VALUES (v_order_id, v_ticket_type_id, p_quantity, v_unit_price, v_total, v_currency);

  INSERT INTO public.ticket_inventory_reservations (
    ticket_type_id, order_id, quantity, status, idempotency_key, expires_at
  )
  VALUES (
    v_ticket_type_id, v_order_id, p_quantity, 'pending', v_order_number,
    now() + interval '30 minutes'
  );

  INSERT INTO public.payments (
    order_id, transaction_reference, amount, currency, status, payment_method, provider
  )
  VALUES (
    v_order_id, 'pending_' || v_order_number, v_total, v_currency, 'pending', 'card', 'stripe'
  );

  RETURN QUERY SELECT v_order_id, v_order_number, round(v_total * 100)::bigint, v_currency, v_event_title;
END;
$$;

-- ---------------------------------------------------------------------------
-- Free registration. The browser supplies only contact details and quantity;
-- price, eligibility and inventory are rechecked by the service-role RPC.
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.create_free_registration_order(
  p_event_slug text,
  p_quantity integer,
  p_buyer_name text,
  p_buyer_email text,
  p_buyer_phone text,
  p_customer_id uuid
)
RETURNS TABLE (
  order_id uuid,
  order_number text,
  event_title text
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_event_id uuid;
  v_event_title text;
  v_unit_price numeric(14,2);
  v_currency text;
  v_is_cancelled boolean;
  v_ticket_type_id uuid;
  v_max_per_order integer;
  v_available integer;
  v_order_id uuid;
  v_order_number text;
  v_item record;
  v_ticket_number integer := 1;
  v_item_number integer;
  v_name text := btrim(coalesce(p_buyer_name, ''));
  v_email text := lower(btrim(coalesce(p_buyer_email, '')));
  v_phone text := btrim(coalesce(p_buyer_phone, ''));
BEGIN
  IF NOT public.is_service_role() THEN
    RAISE EXCEPTION 'Free registrations can only be created by the ticket service.'
      USING ERRCODE = '42501';
  END IF;
  IF p_quantity IS NULL OR p_quantity < 1 THEN
    RAISE EXCEPTION 'Choose at least one ticket.' USING ERRCODE = '22023';
  END IF;
  IF length(v_name) NOT BETWEEN 1 AND 160 THEN
    RAISE EXCEPTION 'Enter a valid name.' USING ERRCODE = '22023';
  END IF;
  IF v_email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' THEN
    RAISE EXCEPTION 'Enter a valid email address.' USING ERRCODE = '22023';
  END IF;
  IF length(v_phone) NOT BETWEEN 7 AND 32 THEN
    RAISE EXCEPTION 'Enter a valid phone number.' USING ERRCODE = '22023';
  END IF;
  IF p_customer_id IS NULL THEN
    RAISE EXCEPTION 'Sign in before registering.' USING ERRCODE = '28000';
  END IF;

  SELECT se.normalized_event_id, se.title, se.price_amount, upper(se.currency),
         coalesce(se.is_cancelled, false)
    INTO v_event_id, v_event_title, v_unit_price, v_currency, v_is_cancelled
    FROM public.storefront_events se
   WHERE se.slug = p_event_slug
     AND se.is_visible
     AND se.event_group <> 'past'
     AND (se.event_group = 'ongoing' OR se.date_value >= current_date)
   FOR SHARE;
  IF NOT FOUND OR v_event_id IS NULL OR v_is_cancelled
     OR NOT public.is_event_public(v_event_id) THEN
    RAISE EXCEPTION 'This event is not open for registration.'
      USING ERRCODE = '22023';
  END IF;
  IF v_unit_price <> 0 THEN
    RAISE EXCEPTION 'This event requires paid checkout.'
      USING ERRCODE = '22023';
  END IF;

  SELECT tt.id, tt.max_per_order
    INTO v_ticket_type_id, v_max_per_order
    FROM public.ticket_types tt
   WHERE tt.event_id = v_event_id
     AND tt.status = 'active'
     AND tt.is_active
     AND tt.price_amount = 0
     AND upper(tt.currency) = v_currency
     AND now() BETWEEN tt.sales_start_at AND tt.sales_end_at
   ORDER BY tt.created_at ASC
   LIMIT 1;
  IF v_ticket_type_id IS NULL THEN
    RAISE EXCEPTION 'Free registration for this event is not open.'
      USING ERRCODE = '22023';
  END IF;
  IF v_max_per_order IS NULL OR p_quantity > v_max_per_order THEN
    RAISE EXCEPTION 'This event allows up to % tickets per registration.', v_max_per_order
      USING ERRCODE = '22023';
  END IF;

  SELECT ti.total_quantity - ti.reserved_quantity - ti.sold_quantity
    INTO v_available
    FROM public.ticket_inventory ti
   WHERE ti.ticket_type_id = v_ticket_type_id
   FOR UPDATE;
  IF coalesce(v_available, 0) < p_quantity THEN
    RAISE EXCEPTION 'There are not enough free places available for this registration.'
      USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.orders AS newly_created (
    customer_id, event_id, status, currency, subtotal_amount, total_amount,
    buyer_name, buyer_email, buyer_phone, paid_at
  )
  VALUES (
    p_customer_id, v_event_id, 'paid', v_currency, 0, 0,
    v_name, v_email, v_phone, now()
  )
  RETURNING newly_created.id, newly_created.order_number
    INTO v_order_id, v_order_number;

  INSERT INTO public.order_items (
    order_id, ticket_type_id, quantity, unit_price_amount, line_total_amount, currency
  )
  VALUES (v_order_id, v_ticket_type_id, p_quantity, 0, 0, v_currency);

  INSERT INTO public.ticket_inventory_reservations (
    ticket_type_id, order_id, quantity, status, idempotency_key,
    expires_at, confirmed_at
  )
  VALUES (
    v_ticket_type_id, v_order_id, p_quantity, 'confirmed', 'free_' || v_order_number,
    now() + interval '30 minutes', now()
  );

  INSERT INTO public.payments (
    order_id, transaction_reference, amount, currency, status,
    payment_method, provider, verified_at
  )
  VALUES (
    v_order_id, 'free_' || v_order_number, 0, v_currency, 'succeeded',
    'other', 'free', now()
  );

  FOR v_item IN
    SELECT oi.id, oi.ticket_type_id, oi.quantity
      FROM public.order_items oi
     WHERE oi.order_id = v_order_id
     ORDER BY oi.created_at, oi.id
  LOOP
    FOR v_item_number IN 1..v_item.quantity LOOP
      INSERT INTO public.tickets (
        order_id, order_item_id, customer_id, event_id, ticket_type_id,
        qr_token_hash, order_item_ticket_number, order_ticket_number
      )
      VALUES (
        v_order_id, v_item.id, p_customer_id, v_event_id, v_item.ticket_type_id,
        encode(extensions.digest(extensions.gen_random_bytes(32), 'sha256'), 'hex'),
        v_item_number, v_ticket_number
      );
      v_ticket_number := v_ticket_number + 1;
    END LOOP;
  END LOOP;

  RETURN QUERY SELECT v_order_id, v_order_number, v_event_title;
END;
$$;

COMMENT ON FUNCTION public.create_free_registration_order(text, integer, text, text, text, uuid) IS
  'Creates a verified zero-total order and tickets for a free public event. Service role only.';

REVOKE ALL ON FUNCTION public.create_free_registration_order(text, integer, text, text, text, uuid)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_free_registration_order(text, integer, text, text, text, uuid)
  TO service_role;
