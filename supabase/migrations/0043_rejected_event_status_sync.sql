-- Phase 3 / 0043: include catalog status 'rejected' in showcase cancellation.
--
-- 0042 covered approval_status = 'rejected' and status = 'cancelled', but the
-- admin status dropdown can also set status = 'rejected' while leaving the
-- approval field approved. Those shows must be marked cancelled too. This is
-- additive: it only widens the mirrored cancellation state.

UPDATE public.storefront_events showcase
   SET is_cancelled = true
  FROM public.events catalog
 WHERE showcase.normalized_event_id = catalog.id
   AND (
     catalog.status IN ('cancelled', 'rejected')
     OR catalog.approval_status = 'rejected'
   )
   AND showcase.is_cancelled = false;

CREATE OR REPLACE FUNCTION public.sync_event_cancellation_to_storefront()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  UPDATE public.storefront_events
     SET is_cancelled = (
       NEW.status IN ('cancelled', 'rejected')
       OR NEW.approval_status = 'rejected'
     )
   WHERE normalized_event_id = NEW.id;
  RETURN NEW;
END;
$$;
