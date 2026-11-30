-- 0050: remove remaining demo wording from public ticket verification and
-- from saved ticket designs. Forward-only; no ticket, order or payment rows
-- are deleted.

-- Rebuild verification without the legacy is_demo field. The previous return
-- type cannot be changed with CREATE OR REPLACE, so it is dropped first.
DROP FUNCTION IF EXISTS public.verify_ticket_by_id(uuid, text);

CREATE FUNCTION public.verify_ticket_by_id(
  p_ticket_id uuid,
  p_ticket_token text
)
RETURNS TABLE (
  valid boolean,
  event_title text,
  event_date text,
  event_time text,
  event_venue text,
  event_location text,
  booking_reference text,
  ticket_number integer,
  already_checked_in boolean
)
LANGUAGE sql
SECURITY DEFINER
STABLE
SET search_path = public, extensions, pg_temp
AS $$
  SELECT
    coalesce(
      ticket.status = 'valid'
        AND ticket.checkin_status = 'not_checked_in'
        AND public.is_verified_paid_order(ticket.order_id),
      false
    ) AS valid,
    event.title AS event_title,
    to_char(event.starts_at AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS event_date,
    to_char(event.starts_at AT TIME ZONE 'UTC', 'HH12:MI AM') AS event_time,
    event.venue_name AS event_venue,
    concat_ws(', ', event.venue_address, event.venue_city) AS event_location,
    order_row.order_number AS booking_reference,
    ticket.order_item_ticket_number AS ticket_number,
    coalesce(ticket.checkin_status = 'checked_in', false) AS already_checked_in
  FROM public.tickets ticket
  JOIN public.orders order_row ON order_row.id = ticket.order_id
  JOIN public.events event ON event.id = ticket.event_id
  WHERE ticket.id = p_ticket_id
    AND p_ticket_token ~ '^[A-Za-z0-9_-]{32,128}$'
    AND ticket.qr_token_hash = encode(
      extensions.digest(convert_to(p_ticket_token, 'UTF8'), 'sha256'),
      'hex'
    );
$$;

REVOKE ALL ON FUNCTION public.verify_ticket_by_id(uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.verify_ticket_by_id(uuid, text) TO anon, authenticated, service_role;

-- Replace demo wording in saved ticket design text with neutral defaults.
-- Non-text design values stay jsonb values so design normalization still works.
DO $migration$
BEGIN
  IF to_regclass('public.storefront_events') IS NOT NULL THEN
    UPDATE public.storefront_events AS showcase
    SET ticket_design = (
      SELECT jsonb_object_agg(
        item.key,
        CASE
          WHEN item.key IN ('title', 'subtitle', 'footerText')
            AND (item.value #>> '{}') ~* 'demo'
          THEN to_jsonb(
            CASE item.key
              WHEN 'subtitle' THEN 'ADMIT ONE'::text
              WHEN 'footerText' THEN 'Thank you for joining us. Enjoy the event.'::text
              ELSE ''::text
            END
          )
          ELSE item.value
        END
      )
      FROM jsonb_each(showcase.ticket_design) AS item
    )
    WHERE jsonb_typeof(showcase.ticket_design) = 'object'
      AND showcase.ticket_design::text ~* 'demo';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'events'
      AND column_name = 'ticket_design'
  ) THEN
    UPDATE public.events AS event_row
    SET ticket_design = (
      SELECT jsonb_object_agg(
        item.key,
        CASE
          WHEN item.key IN ('title', 'subtitle', 'footerText')
            AND (item.value #>> '{}') ~* 'demo'
          THEN to_jsonb(
            CASE item.key
              WHEN 'subtitle' THEN 'ADMIT ONE'::text
              WHEN 'footerText' THEN 'Thank you for joining us. Enjoy the event.'::text
              ELSE ''::text
            END
          )
          ELSE item.value
        END
      )
      FROM jsonb_each(event_row.ticket_design) AS item
    )
    WHERE jsonb_typeof(event_row.ticket_design) = 'object'
      AND event_row.ticket_design::text ~* 'demo';
  END IF;

  IF to_regclass('public.storefront_bookings') IS NOT NULL
    AND EXISTS (
      SELECT 1
      FROM information_schema.columns
      WHERE table_schema = 'public'
        AND table_name = 'storefront_bookings'
        AND column_name = 'ticket_design'
    ) THEN
    UPDATE public.storefront_bookings AS booking
    SET ticket_design = (
      SELECT jsonb_object_agg(
        item.key,
        CASE
          WHEN item.key IN ('title', 'subtitle', 'footerText')
            AND (item.value #>> '{}') ~* 'demo'
          THEN to_jsonb(
            CASE item.key
              WHEN 'subtitle' THEN 'ADMIT ONE'::text
              WHEN 'footerText' THEN 'Thank you for joining us. Enjoy the event.'::text
              ELSE ''::text
            END
          )
          ELSE item.value
        END
      )
      FROM jsonb_each(booking.ticket_design) AS item
    )
    WHERE jsonb_typeof(booking.ticket_design) = 'object'
      AND booking.ticket_design::text ~* 'demo';
  END IF;
END
$migration$;
