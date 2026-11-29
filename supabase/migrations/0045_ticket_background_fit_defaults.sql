-- Phase 3 / 0045: saved placement defaults for uploaded ticket backgrounds.
--
-- Backgrounds are fitted to the full A6 page (105 x 148 mm). 'cover' fills the
-- ticket edge to edge by default; 'contain' letterboxes it inside the page.
-- Existing showcase/catalog designs are backfilled. Historical bookings are
-- intentionally untouched because their PDFs are already saved records.

CREATE OR REPLACE FUNCTION public.default_ticket_design()
RETURNS jsonb
LANGUAGE sql
IMMUTABLE
SET search_path = public, pg_temp
AS $$
  SELECT jsonb_build_object(
    'version', 1,
    'backgroundColor', '#fffdf6',
    'primaryColor', '#f2c744',
    'secondaryColor', '#111111',
    'logoPath', NULL,
    'logoFit', 'contain',
    'logoScale', 1,
    'logoOffsetX', 0,
    'logoOffsetY', 0,
    'backgroundFit', 'cover',
    'backgroundScale', 1,
    'backgroundOffsetX', 0,
    'backgroundOffsetY', 0,
    'backgroundImagePath', NULL,
    'title', '',
    'subtitle', 'ADMIT ONE',
    'fontSize', 18,
    'textAlign', 'left',
    'showEventDate', true,
    'showEventTime', true,
    'showVenue', true,
    'showGuestName', true,
    'showBookingReference', true,
    'qrPosition', 'right',
    'qrSize', 32,
    'footerText', 'Thank you for joining us. Enjoy the event.'
  );
$$;

UPDATE public.storefront_events
   SET ticket_design = ticket_design || jsonb_build_object(
     'backgroundFit', 'cover',
     'backgroundScale', 1,
     'backgroundOffsetX', 0,
     'backgroundOffsetY', 0
   )
 WHERE NOT (ticket_design ? 'backgroundFit');

UPDATE public.events
   SET ticket_design = ticket_design || jsonb_build_object(
     'backgroundFit', 'cover',
     'backgroundScale', 1,
     'backgroundOffsetX', 0,
     'backgroundOffsetY', 0
   )
 WHERE NOT (ticket_design ? 'backgroundFit');
