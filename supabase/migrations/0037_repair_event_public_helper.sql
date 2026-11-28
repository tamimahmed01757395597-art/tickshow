-- Phase 3 / 0037: restore the public-event helper required by paid checkout.
--
-- `create_stripe_checkout_order` calls public.is_event_public(uuid) to confirm
-- that the storefront event is linked to a published, approved catalog event.
-- That helper was missing on an existing project, so every checkout failed
-- with "function public.is_event_public(uuid) does not exist".
--
-- This migration only creates the missing helper. No existing data is changed.

CREATE OR REPLACE FUNCTION public.is_event_public(p_event_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.events e
    WHERE e.id = p_event_id
      AND e.status = 'published'
      AND e.approval_status = 'approved'
      AND e.cancelled_at IS NULL
  );
$$;
