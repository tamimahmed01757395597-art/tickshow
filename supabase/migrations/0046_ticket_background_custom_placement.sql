-- Phase 3 / 0046: free-form background image placement.
--
-- Backgrounds can now either auto-fit the A6 page (existing behaviour) or use
-- an explicit millimetre rectangle, e.g. a 105 x 45 mm banner across the top.
-- Existing designs keep auto-fit. Historical bookings are intentionally left
-- untouched because their PDFs are already saved records.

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
    'backgroundMode', 'fit',
    'backgroundWidth', 105,
    'backgroundHeight', 148,
    'backgroundX', 0,
    'backgroundY', 0,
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
     'backgroundMode', 'fit',
     'backgroundWidth', 105,
     'backgroundHeight', 148,
     'backgroundX', 0,
     'backgroundY', 0
   )
 WHERE NOT (ticket_design ? 'backgroundMode');

UPDATE public.events
   SET ticket_design = ticket_design || jsonb_build_object(
     'backgroundMode', 'fit',
     'backgroundWidth', 105,
     'backgroundHeight', 148,
     'backgroundX', 0,
     'backgroundY', 0
   )
 WHERE NOT (ticket_design ? 'backgroundMode');
