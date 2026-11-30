-- 0049: free registration follows the public event date, not stale operational
-- sales windows.
--
-- The showcase sync sets a ticket type's sales_end_at from the operational
-- starts_at field. If an administrator enters a past operational start while
-- the public display date is still upcoming, the 0048 free RPC rejects the
-- event even though it is publicly open. Free registration now rechecks the
-- public showcase status/date and the active zero-price ticket type; the
-- operational sales window remains in place for paid Stripe checkout.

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

  -- Do not use the operational sales window here: it is derived from starts_at,
  -- which can be stale even when the public event date is still upcoming.
  SELECT tt.id, tt.max_per_order
    INTO v_ticket_type_id, v_max_per_order
    FROM public.ticket_types tt
   WHERE tt.event_id = v_event_id
     AND tt.status = 'active'
     AND tt.is_active
     AND tt.price_amount = 0
     AND upper(tt.currency) = v_currency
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
  'Creates a verified zero-total order and tickets for a publicly upcoming free event. Service role only.';

REVOKE ALL ON FUNCTION public.create_free_registration_order(text, integer, text, text, text, uuid)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_free_registration_order(text, integer, text, text, text, uuid)
  TO service_role;
