-- Phase 3 / 0053: shared rate limits and profile identity guard.
--
-- F-3: profile emails are login identity data. Owners can still edit their
--      display name and avatar, but only an administrator/service-role caller
--      may change the email stored on a profile.
-- F-4: Edge Function rate limits are now stored in PostgreSQL instead of an
--      in-memory Map, so the limit is shared by every isolate and region.
-- F-5: Contact/Booking support inserts consume the same shared limiter, which
--      closes the open anonymous-spam path without changing the public form.

CREATE TABLE IF NOT EXISTS public.api_rate_limits (
  key text PRIMARY KEY,
  count integer NOT NULL DEFAULT 1 CHECK (count > 0),
  reset_at timestamptz NOT NULL
);

CREATE INDEX IF NOT EXISTS api_rate_limits_reset_at_idx
  ON public.api_rate_limits (reset_at);

ALTER TABLE public.api_rate_limits ENABLE ROW LEVEL SECURITY;

-- No client role may read or write limiter state directly. Only the
-- service_role (Edge Functions) and the SECURITY DEFINER trigger below use it.
REVOKE ALL ON TABLE public.api_rate_limits FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.api_rate_limits TO service_role;

CREATE OR REPLACE FUNCTION public.consume_rate_limit(
  p_key text,
  p_limit integer,
  p_window_seconds integer
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_now timestamptz := clock_timestamp();
  v_count integer;
BEGIN
  IF p_key IS NULL OR length(p_key) = 0 OR length(p_key) > 512 THEN
    RAISE EXCEPTION 'A rate-limit key is required.' USING ERRCODE = '22023';
  END IF;
  IF p_limit < 1 OR p_limit > 100000
     OR p_window_seconds < 1 OR p_window_seconds > 86400 THEN
    RAISE EXCEPTION 'The rate-limit window is invalid.' USING ERRCODE = '22023';
  END IF;

  -- Opportunistic cleanup so abandoned keys do not accumulate forever.
  WITH expired AS (
    SELECT key
      FROM public.api_rate_limits
     WHERE reset_at <= v_now - interval '1 day'
     ORDER BY reset_at
     LIMIT 100
  )
  DELETE FROM public.api_rate_limits AS limiter
   USING expired
   WHERE limiter.key = expired.key;

  INSERT INTO public.api_rate_limits (key, count, reset_at)
  VALUES (p_key, 1, v_now + make_interval(secs => p_window_seconds))
  ON CONFLICT (key) DO UPDATE
     SET count = CASE
           WHEN public.api_rate_limits.reset_at <= v_now THEN 1
           ELSE LEAST(public.api_rate_limits.count + 1, p_limit + 1)
         END,
         reset_at = CASE
           WHEN public.api_rate_limits.reset_at <= v_now
             THEN v_now + make_interval(secs => p_window_seconds)
           ELSE public.api_rate_limits.reset_at
         END
  RETURNING count INTO v_count;

  RETURN v_count <= p_limit;
END;
$$;

REVOKE ALL ON FUNCTION public.consume_rate_limit(text, integer, integer)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.consume_rate_limit(text, integer, integer)
  TO service_role;

CREATE OR REPLACE FUNCTION public.enforce_support_message_rate_limit()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NOT public.consume_rate_limit(
    'support:'
      || coalesce(NEW.user_id::text, 'anon:' || lower(btrim(NEW.sender_email)))
      || ':' || NEW.form_type,
    5,
    600
  ) THEN
    RAISE EXCEPTION 'Too many support messages. Please wait before sending another.'
      USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_enforce_support_message_rate_limit
  ON public.support_messages;
CREATE TRIGGER trg_enforce_support_message_rate_limit
  BEFORE INSERT ON public.support_messages
  FOR EACH ROW EXECUTE FUNCTION public.enforce_support_message_rate_limit();

REVOKE ALL ON FUNCTION public.enforce_support_message_rate_limit()
  FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.enforce_profile_update()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NOT public.is_admin()
     AND (
       NEW.status IS DISTINCT FROM OLD.status
       OR NEW.id IS DISTINCT FROM OLD.id
       OR NEW.email IS DISTINCT FROM OLD.email
     ) THEN
    RAISE EXCEPTION 'Profile status, email and identity cannot be changed by the user';
  END IF;
  RETURN NEW;
END;
$$;

-- Forward fix for migration 0052, which had already been applied remotely with
-- the A6 artwork rectangle reset to 148x210 mm. New designs must use the page
-- size the renderer and editor presets expect (105x148 mm).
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

COMMENT ON TABLE public.api_rate_limits IS
  'Shared fixed-window counters for Edge Function and database rate limits.';
COMMENT ON FUNCTION public.consume_rate_limit(text, integer, integer) IS
  'Atomically consumes one unit from a shared fixed-window rate limit. Service-role only.';
