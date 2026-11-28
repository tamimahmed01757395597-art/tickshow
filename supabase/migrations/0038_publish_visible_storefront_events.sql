-- Phase 3 / 0038: publish the storefront events that are already visible and
-- on sale. Their linked catalog rows were created as draft/pending by the
-- showcase sync trigger, so paid checkout rejected them as non-public.
--
-- Only the two linked catalog rows are updated. No tickets, orders, payments
-- or other event records are changed.

UPDATE public.events
   SET status = 'published',
       approval_status = 'approved',
       published_at = coalesce(published_at, now()),
       approved_at = coalesce(approved_at, now()),
       updated_at = now()
 WHERE id IN (
   '9bf313fe-23d8-421c-aaef-494dd3e366ea'::uuid,
   'abc58cb1-0f9f-4b6e-9769-2e6b84ea5613'::uuid
 )
   AND status = 'draft'
   AND approval_status = 'pending';
