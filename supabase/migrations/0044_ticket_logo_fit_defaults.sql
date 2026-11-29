-- Phase 3 / 0044: saved placement defaults for uploaded ticket logos.
--
-- Logos are drawn in a fixed 22 x 14 mm art panel at the top-left of the A6
-- ticket. Add fit/zoom/offset defaults so existing designs get the same
-- automatic placement as new ones. Historical bookings are intentionally left
-- untouched: their PDFs are already saved/cached records.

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
     'logoFit', 'contain',
     'logoScale', 1,
     'logoOffsetX', 0,
     'logoOffsetY', 0
   )
 WHERE NOT (ticket_design ? 'logoFit');

UPDATE public.events
   SET ticket_design = ticket_design || jsonb_build_object(
     'logoFit', 'contain',
     'logoScale', 1,
     'logoOffsetX', 0,
     'logoOffsetY', 0
   )
 WHERE NOT (ticket_design ? 'logoFit');
