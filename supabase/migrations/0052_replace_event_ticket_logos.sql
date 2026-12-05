-- Replace every event-specific ticket logo with the new TickShow brand asset.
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
    'logoPath', 'tickshow-default-logo',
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

UPDATE public.events
SET ticket_design = jsonb_set(
  COALESCE(ticket_design, '{}'::jsonb),
  '{logoPath}',
  '"tickshow-default-logo"'::jsonb
);

UPDATE public.storefront_events
SET ticket_design = jsonb_set(
  COALESCE(ticket_design, '{}'::jsonb),
  '{logoPath}',
  '"tickshow-default-logo"'::jsonb
);

UPDATE public.storefront_bookings
SET ticket_design = jsonb_set(
  COALESCE(ticket_design, '{}'::jsonb),
  '{logoPath}',
  '"tickshow-default-logo"'::jsonb
);
