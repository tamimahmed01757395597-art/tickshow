-- Phase 3 / 0039: raise the BDT 21.00 event above Stripe's minimum charge.
-- Stripe rejected the session because BDT 21.00 converts to about $0.17 and the
-- minimum is about $0.50. The storefront price is the database-authoritative
-- price used by create_stripe_checkout_order, and ticket_types carries the
-- operational ticket price, so both are updated together.
--
-- Only the named event's current BDT 21.00 price is changed. Orders, payments,
-- reservations and tickets are untouched.

UPDATE public.storefront_events
   SET price_amount = 100.00,
       updated_at = now()
 WHERE slug = 'robiul-er-niye'
   AND upper(currency) = 'BDT'
   AND price_amount = 21.00;

UPDATE public.ticket_types
   SET price_amount = 100.00,
       updated_at = now()
 WHERE event_id IN (
   SELECT normalized_event_id
   FROM public.storefront_events
   WHERE slug = 'robiul-er-niye'
 )
   AND upper(currency) = 'BDT'
   AND status = 'active'
   AND is_active
   AND price_amount = 21.00;
