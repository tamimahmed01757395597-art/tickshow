-- Event-scoped, administrator-provisioned access for the native operations app.
-- This does not restore the retired organizer marketplace, payout or commission
-- subsystem. Existing event_staff remains the scanner assignment authority.

CREATE TABLE IF NOT EXISTS public.organizer_app_access (
  user_id uuid PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
  access_role text NOT NULL CHECK (access_role IN ('organizer', 'scanner')),
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'revoked')),
  granted_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  revoked_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  granted_at timestamptz NOT NULL DEFAULT now(),
  revoked_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT organizer_app_access_revocation_consistency CHECK (
    (status = 'active' AND revoked_at IS NULL) OR
    (status = 'revoked' AND revoked_at IS NOT NULL)
  )
);

CREATE TABLE IF NOT EXISTS public.organizer_app_event_assignments (
  event_id uuid NOT NULL REFERENCES public.events(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  can_scan boolean NOT NULL DEFAULT true,
  can_manage_staff boolean NOT NULL DEFAULT false,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'revoked')),
  assigned_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  revoked_at timestamptz,
  PRIMARY KEY (event_id, user_id),
  CONSTRAINT organizer_app_event_revocation_consistency CHECK (
    (status = 'active' AND revoked_at IS NULL) OR
    (status = 'revoked' AND revoked_at IS NOT NULL)
  )
);

CREATE INDEX IF NOT EXISTS organizer_app_event_user_idx
  ON public.organizer_app_event_assignments(user_id, event_id)
  WHERE status = 'active';

CREATE TABLE IF NOT EXISTS public.organizer_app_scan_activity (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id uuid NOT NULL REFERENCES public.events(id) ON DELETE CASCADE,
  ticket_id uuid REFERENCES public.tickets(id) ON DELETE SET NULL,
  scanned_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  outcome text NOT NULL CHECK (outcome IN (
    'success', 'already_checked_in', 'invalid', 'wrong_event',
    'payment_not_valid', 'revoked'
  )),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS organizer_app_scan_activity_event_time_idx
  ON public.organizer_app_scan_activity(event_id, created_at DESC);

ALTER TABLE public.organizer_app_access ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.organizer_app_event_assignments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.organizer_app_scan_activity ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS organizer_app_access_admin_select ON public.organizer_app_access;
CREATE POLICY organizer_app_access_admin_select ON public.organizer_app_access
  FOR SELECT TO authenticated USING (public.is_admin());
DROP POLICY IF EXISTS organizer_app_event_admin_select ON public.organizer_app_event_assignments;
CREATE POLICY organizer_app_event_admin_select ON public.organizer_app_event_assignments
  FOR SELECT TO authenticated USING (public.is_admin());
DROP POLICY IF EXISTS organizer_app_scan_admin_select ON public.organizer_app_scan_activity;
CREATE POLICY organizer_app_scan_admin_select ON public.organizer_app_scan_activity
  FOR SELECT TO authenticated USING (public.is_admin());

GRANT SELECT ON public.organizer_app_access, public.organizer_app_event_assignments TO authenticated;
GRANT SELECT ON public.organizer_app_scan_activity TO authenticated;
REVOKE INSERT, UPDATE, DELETE ON public.organizer_app_access,
  public.organizer_app_event_assignments, public.organizer_app_scan_activity FROM anon, authenticated;
GRANT ALL ON public.organizer_app_access, public.organizer_app_event_assignments TO service_role;
GRANT ALL ON public.organizer_app_scan_activity TO service_role;

CREATE OR REPLACE FUNCTION public.organizer_app_audit(
  p_action text,
  p_entity_type text,
  p_entity_id uuid,
  p_changes jsonb DEFAULT '{}'::jsonb
)
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  INSERT INTO public.audit_logs (actor_id, actor_role, action, entity_type, entity_id, changes)
  VALUES (
    auth.uid(),
    CASE WHEN public.is_admin() THEN 'admin'::public.app_role ELSE 'staff'::public.app_role END,
    p_action, p_entity_type, p_entity_id, coalesce(p_changes, '{}'::jsonb)
  );
$$;

CREATE OR REPLACE FUNCTION public.admin_set_organizer_app_access(
  p_user_id uuid,
  p_access_role text,
  p_enabled boolean
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_old_role text;
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_admin() OR public.is_service_role() THEN
    RAISE EXCEPTION 'Only administrators can change Organizer app access.'
      USING ERRCODE = '42501';
  END IF;
  IF p_access_role NOT IN ('organizer', 'scanner') THEN
    RAISE EXCEPTION 'Choose an organizer or scanner access role.' USING ERRCODE = '22023';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.profiles WHERE id = p_user_id AND status = 'active'
  ) THEN
    RAISE EXCEPTION 'An active existing user account is required.' USING ERRCODE = 'P0002';
  END IF;

  SELECT access_role INTO v_old_role
  FROM public.organizer_app_access WHERE user_id = p_user_id FOR UPDATE;

  IF p_enabled THEN
    INSERT INTO public.organizer_app_access (
      user_id, access_role, status, granted_by, revoked_by, granted_at, revoked_at, updated_at
    ) VALUES (p_user_id, p_access_role, 'active', auth.uid(), NULL, now(), NULL, now())
    ON CONFLICT (user_id) DO UPDATE SET
      access_role = EXCLUDED.access_role,
      status = 'active',
      granted_by = auth.uid(),
      revoked_by = NULL,
      granted_at = now(),
      revoked_at = NULL,
      updated_at = now();

    IF p_access_role <> 'organizer' OR v_old_role IS DISTINCT FROM p_access_role THEN
      UPDATE public.organizer_app_event_assignments
         SET status = 'revoked', revoked_at = now(), updated_at = now()
       WHERE user_id = p_user_id AND status = 'active';
    END IF;
    PERFORM public.organizer_app_audit(
      'organizer_app_access_granted', 'organizer_app_access', p_user_id,
      jsonb_build_object('access_role', p_access_role)
    );
  ELSE
    UPDATE public.organizer_app_access
       SET status = 'revoked', revoked_by = auth.uid(), revoked_at = now(), updated_at = now()
     WHERE user_id = p_user_id;
    UPDATE public.organizer_app_event_assignments
       SET status = 'revoked', revoked_at = now(), updated_at = now()
     WHERE user_id = p_user_id AND status = 'active';
    PERFORM public.organizer_app_audit(
      'organizer_app_access_revoked', 'organizer_app_access', p_user_id,
      jsonb_build_object('previous_role', v_old_role)
    );
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_assign_organizer_event(
  p_user_id uuid,
  p_event_id uuid,
  p_can_scan boolean DEFAULT true,
  p_can_manage_staff boolean DEFAULT false,
  p_enabled boolean DEFAULT true
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_admin() OR public.is_service_role() THEN
    RAISE EXCEPTION 'Only administrators can assign organizers to events.'
      USING ERRCODE = '42501';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.organizer_app_access
    WHERE user_id = p_user_id AND access_role = 'organizer' AND status = 'active'
  ) OR NOT EXISTS (SELECT 1 FROM public.profiles WHERE id = p_user_id AND status = 'active') THEN
    RAISE EXCEPTION 'Grant active organizer app access before assigning an event.'
      USING ERRCODE = '42501';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.events WHERE id = p_event_id) THEN
    RAISE EXCEPTION 'Event not found.' USING ERRCODE = 'P0002';
  END IF;

  INSERT INTO public.organizer_app_event_assignments (
    event_id, user_id, can_scan, can_manage_staff, status, assigned_by, revoked_at, updated_at
  ) VALUES (
    p_event_id, p_user_id, p_can_scan, p_can_manage_staff, 'active', auth.uid(), NULL, now()
  )
  ON CONFLICT (event_id, user_id) DO UPDATE SET
    can_scan = EXCLUDED.can_scan,
    can_manage_staff = EXCLUDED.can_manage_staff,
    status = CASE WHEN p_enabled THEN 'active' ELSE 'revoked' END,
    assigned_by = auth.uid(),
    revoked_at = CASE WHEN p_enabled THEN NULL ELSE now() END,
    updated_at = now();

  IF NOT p_enabled THEN
    UPDATE public.organizer_app_event_assignments
       SET status = 'revoked', revoked_at = now(), updated_at = now()
     WHERE event_id = p_event_id AND user_id = p_user_id;
  END IF;
  PERFORM public.organizer_app_audit(
    CASE WHEN p_enabled THEN 'organizer_event_assigned' ELSE 'organizer_event_unassigned' END,
    'organizer_app_event_assignments', p_user_id,
    jsonb_build_object('event_id', p_event_id, 'can_scan', p_can_scan,
                       'can_manage_staff', p_can_manage_staff)
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.organizer_app_context()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
STABLE
SET search_path = public, pg_temp
AS $$
DECLARE
  v_access public.organizer_app_access%ROWTYPE;
BEGIN
  SELECT * INTO v_access FROM public.organizer_app_access
   WHERE user_id = auth.uid() AND status = 'active';
  IF auth.uid() IS NULL OR public.is_service_role()
     OR NOT FOUND
     OR NOT EXISTS (SELECT 1 FROM public.profiles WHERE id = auth.uid() AND status = 'active') THEN
    RETURN jsonb_build_object('authorized', false);
  END IF;
  IF v_access.access_role = 'organizer' AND NOT EXISTS (
    SELECT 1 FROM public.organizer_app_event_assignments
     WHERE user_id = auth.uid() AND status = 'active'
  ) THEN
    RETURN jsonb_build_object('authorized', false);
  END IF;
  IF v_access.access_role = 'scanner' AND NOT EXISTS (
    SELECT 1 FROM public.event_staff
     WHERE user_id = auth.uid() AND status = 'active'
  ) THEN
    RETURN jsonb_build_object('authorized', false);
  END IF;
  RETURN jsonb_build_object(
    'authorized', true,
    'role', v_access.access_role,
    'display_name', (SELECT full_name FROM public.profiles WHERE id = auth.uid()),
    'user_id', auth.uid()
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.organizer_app_list_events()
RETURNS TABLE (
  event_id uuid, title text, cover_image_url text, starts_at timestamptz, ends_at timestamptz,
  venue_name text, venue_address text, status public.event_status,
  tickets_sold bigint, tickets_checked_in bigint, can_scan boolean, can_manage_staff boolean
)
LANGUAGE plpgsql
SECURITY DEFINER
STABLE
SET search_path = public, pg_temp
AS $$
DECLARE
  v_context jsonb;
BEGIN
  v_context := public.organizer_app_context();
  IF coalesce((v_context ->> 'authorized')::boolean, false) IS NOT TRUE THEN
    RAISE EXCEPTION 'Organizer app access is not active.' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY
  WITH allowed_events AS (
    SELECT a.event_id, a.can_scan, a.can_manage_staff
      FROM public.organizer_app_event_assignments a
     WHERE a.user_id = auth.uid() AND a.status = 'active'
       AND v_context ->> 'role' = 'organizer'
    UNION ALL
    SELECT s.event_id, s.permission IN ('checkin', 'manage_orders'), false
      FROM public.event_staff s
     WHERE s.user_id = auth.uid() AND s.status = 'active'
       AND s.permission IN ('view', 'checkin', 'manage_orders')
       AND v_context ->> 'role' = 'scanner'
  )
  SELECT e.id, e.title, e.cover_image_url, e.starts_at, e.ends_at, e.venue_name,
         e.venue_address, e.status,
         (SELECT count(*) FROM public.tickets t
           WHERE t.event_id = e.id AND t.status IN ('valid', 'used')
             AND public.is_verified_paid_order(t.order_id)),
         (SELECT count(DISTINCT c.ticket_id) FROM public.ticket_checkins c
           JOIN public.tickets t ON t.id = c.ticket_id
          WHERE c.event_id = e.id AND c.result = 'success'
            AND t.status = 'used' AND public.is_verified_paid_order(t.order_id)),
         a.can_scan, a.can_manage_staff
    FROM allowed_events a JOIN public.events e ON e.id = a.event_id
   ORDER BY e.starts_at;
END;
$$;

CREATE OR REPLACE FUNCTION public.organizer_app_event_summary(p_event_id uuid)
RETURNS TABLE (
  event_id uuid, title text, starts_at timestamptz, ends_at timestamptz,
  venue_name text, venue_address text, status public.event_status,
  tickets_sold bigint, tickets_valid bigint, tickets_checked_in bigint,
  can_scan boolean, can_manage_staff boolean
)
LANGUAGE plpgsql
SECURITY DEFINER
STABLE
SET search_path = public, pg_temp
AS $$
DECLARE
  v_context jsonb;
BEGIN
  v_context := public.organizer_app_context();
  IF coalesce((v_context ->> 'authorized')::boolean, false) IS NOT TRUE THEN
    RAISE EXCEPTION 'Organizer app access is not active.' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY
  SELECT e.id, e.title, e.starts_at, e.ends_at, e.venue_name, e.venue_address, e.status,
    (SELECT count(*) FROM public.tickets t WHERE t.event_id = e.id AND t.status IN ('valid', 'used')
       AND public.is_verified_paid_order(t.order_id)),
    (SELECT count(*) FROM public.tickets t WHERE t.event_id = e.id AND t.status = 'valid'
       AND public.is_verified_paid_order(t.order_id)),
    (SELECT count(DISTINCT c.ticket_id) FROM public.ticket_checkins c
       JOIN public.tickets t ON t.id = c.ticket_id
      WHERE c.event_id = e.id AND c.result = 'success' AND t.status = 'used'
        AND public.is_verified_paid_order(t.order_id)),
    coalesce(a.can_scan, s.permission IN ('checkin', 'manage_orders')),
    coalesce(a.can_manage_staff, false)
  FROM public.events e
  LEFT JOIN public.organizer_app_event_assignments a
    ON a.event_id = e.id AND a.user_id = auth.uid() AND a.status = 'active'
  LEFT JOIN public.event_staff s
    ON s.event_id = e.id AND s.user_id = auth.uid() AND s.status = 'active'
  WHERE e.id = p_event_id
    AND (
      (v_context ->> 'role' = 'organizer' AND a.user_id IS NOT NULL)
      OR (v_context ->> 'role' = 'scanner' AND s.user_id IS NOT NULL)
    );
  IF NOT FOUND THEN
    RAISE EXCEPTION 'This event is not assigned to your account.' USING ERRCODE = '42501';
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.organizer_app_scan(
  p_event_id uuid,
  p_ticket_id uuid,
  p_ticket_token text
)
RETURNS TABLE (
  outcome text, event_title text, ticket_number text, booking_reference text,
  checked_in_at timestamptz, previous_checkin_at timestamptz
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
DECLARE
  v_context jsonb;
  v_ticket public.tickets%ROWTYPE;
  v_event_title text;
BEGIN
  v_context := public.organizer_app_context();
  IF coalesce((v_context ->> 'authorized')::boolean, false) IS NOT TRUE THEN
    RETURN QUERY SELECT 'unauthorized', NULL::text, NULL::text, NULL::text, NULL::timestamptz, NULL::timestamptz;
    RETURN;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.events e
    WHERE e.id = p_event_id AND (
      ((v_context ->> 'role') = 'organizer' AND EXISTS (
        SELECT 1 FROM public.organizer_app_event_assignments a
         WHERE a.event_id = e.id AND a.user_id = auth.uid() AND a.status = 'active'
           AND a.can_scan
      ))
      OR ((v_context ->> 'role') = 'scanner' AND EXISTS (
        SELECT 1 FROM public.event_staff s
         WHERE s.event_id = e.id AND s.user_id = auth.uid() AND s.status = 'active'
           AND s.permission IN ('checkin', 'manage_orders')
      ))
    )
  ) THEN
    RETURN QUERY SELECT 'unauthorized', NULL::text, NULL::text, NULL::text, NULL::timestamptz, NULL::timestamptz;
    RETURN;
  END IF;
  SELECT e.title INTO v_event_title FROM public.events e WHERE e.id = p_event_id;

  IF p_ticket_id IS NULL OR p_ticket_token IS NULL
     OR p_ticket_token !~ '^[A-Za-z0-9_-]{32,128}$' THEN
    INSERT INTO public.organizer_app_scan_activity(event_id, scanned_by, outcome)
    VALUES (p_event_id, auth.uid(), 'invalid');
    RETURN QUERY SELECT 'invalid', v_event_title, NULL::text, NULL::text, NULL::timestamptz, NULL::timestamptz;
    RETURN;
  END IF;

  SELECT * INTO v_ticket FROM public.tickets t
   WHERE t.id = p_ticket_id FOR UPDATE;
  IF NOT FOUND OR v_ticket.qr_token_hash <> encode(
    extensions.digest(convert_to(p_ticket_token, 'UTF8'), 'sha256'), 'hex'
  ) THEN
    INSERT INTO public.organizer_app_scan_activity(event_id, scanned_by, outcome)
    VALUES (p_event_id, auth.uid(), 'invalid');
    RETURN QUERY SELECT 'invalid', v_event_title, NULL::text, NULL::text, NULL::timestamptz, NULL::timestamptz;
    RETURN;
  END IF;
  IF v_ticket.event_id <> p_event_id THEN
    INSERT INTO public.organizer_app_scan_activity(event_id, scanned_by, outcome)
    VALUES (p_event_id, auth.uid(), 'wrong_event');
    RETURN QUERY SELECT 'wrong_event', v_event_title, NULL::text, NULL::text, NULL::timestamptz, NULL::timestamptz;
    RETURN;
  END IF;
  IF v_ticket.status = 'refunded' OR EXISTS (
    SELECT 1 FROM public.orders o JOIN public.payments p ON p.order_id = o.id
     WHERE o.id = v_ticket.order_id
       AND (o.status = 'refunded' OR p.status IN ('refunded', 'partially_refunded')
            OR p.refunded_amount > 0)
  ) THEN
    INSERT INTO public.organizer_app_scan_activity(event_id, ticket_id, scanned_by, outcome)
    VALUES (p_event_id, v_ticket.id, auth.uid(), 'payment_not_valid');
    RETURN QUERY SELECT 'payment_not_valid', v_event_title, v_ticket.ticket_number,
      (SELECT order_number FROM public.orders WHERE id = v_ticket.order_id),
      NULL::timestamptz, v_ticket.checked_in_at;
    RETURN;
  END IF;
  IF v_ticket.status = 'cancelled' OR v_ticket.status = 'expired'
     OR v_ticket.checkin_status = 'void' THEN
    INSERT INTO public.organizer_app_scan_activity(event_id, ticket_id, scanned_by, outcome)
    VALUES (p_event_id, v_ticket.id, auth.uid(), 'revoked');
    RETURN QUERY SELECT 'revoked', v_event_title, v_ticket.ticket_number,
      (SELECT order_number FROM public.orders WHERE id = v_ticket.order_id),
      NULL::timestamptz, v_ticket.checked_in_at;
    RETURN;
  END IF;
  IF v_ticket.checkin_status = 'checked_in' THEN
    INSERT INTO public.organizer_app_scan_activity(event_id, ticket_id, scanned_by, outcome)
    VALUES (p_event_id, v_ticket.id, auth.uid(), 'already_checked_in');
    RETURN QUERY SELECT 'already_checked_in', v_event_title, v_ticket.ticket_number,
      (SELECT order_number FROM public.orders WHERE id = v_ticket.order_id),
      NULL::timestamptz, v_ticket.checked_in_at;
    RETURN;
  END IF;
  IF v_ticket.status <> 'valid' OR NOT public.is_verified_paid_order(v_ticket.order_id) THEN
    INSERT INTO public.organizer_app_scan_activity(event_id, ticket_id, scanned_by, outcome)
    VALUES (p_event_id, v_ticket.id, auth.uid(), 'payment_not_valid');
    RETURN QUERY SELECT 'payment_not_valid', v_event_title, v_ticket.ticket_number,
      (SELECT order_number FROM public.orders WHERE id = v_ticket.order_id),
      NULL::timestamptz, NULL::timestamptz;
    RETURN;
  END IF;

  UPDATE public.tickets
     SET status = 'used', checkin_status = 'checked_in', checked_in_at = now(), updated_at = now()
   WHERE id = v_ticket.id;
  INSERT INTO public.ticket_checkins (ticket_id, event_id, scanned_by, result)
  VALUES (v_ticket.id, p_event_id, auth.uid(), 'success');
  INSERT INTO public.organizer_app_scan_activity(event_id, ticket_id, scanned_by, outcome)
  VALUES (p_event_id, v_ticket.id, auth.uid(), 'success');

  RETURN QUERY SELECT 'success', v_event_title, v_ticket.ticket_number,
    (SELECT order_number FROM public.orders WHERE id = v_ticket.order_id),
    (SELECT t.checked_in_at FROM public.tickets t WHERE t.id = v_ticket.id), NULL::timestamptz;
END;
$$;

CREATE OR REPLACE FUNCTION public.organizer_app_scan_history(p_event_id uuid, p_limit integer DEFAULT 50)
RETURNS TABLE (
  ticket_number text, scanner_name text, result text, scanned_at timestamptz
)
LANGUAGE plpgsql
SECURITY DEFINER
STABLE
SET search_path = public, pg_temp
AS $$
BEGIN
  PERFORM * FROM public.organizer_app_event_summary(p_event_id);
  RETURN QUERY
  SELECT t.ticket_number, coalesce(p.full_name, 'Scanner'), c.outcome, c.created_at
    FROM public.organizer_app_scan_activity c
    LEFT JOIN public.tickets t ON t.id = c.ticket_id AND t.event_id = c.event_id
    LEFT JOIN public.profiles p ON p.id = c.scanned_by
   WHERE c.event_id = p_event_id
   ORDER BY c.created_at DESC
   LIMIT least(greatest(coalesce(p_limit, 50), 1), 100);
END;
$$;

CREATE OR REPLACE FUNCTION public.organizer_app_list_staff(p_event_id uuid)
RETURNS TABLE (user_id uuid, full_name text, permission text, status text, assigned_at timestamptz)
LANGUAGE plpgsql
SECURITY DEFINER
STABLE
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.organizer_app_event_assignments a
     WHERE a.event_id = p_event_id AND a.user_id = auth.uid()
       AND a.status = 'active' AND a.can_manage_staff
       AND EXISTS (SELECT 1 FROM public.organizer_app_access x
                    WHERE x.user_id = auth.uid() AND x.access_role = 'organizer' AND x.status = 'active')
  ) THEN
    RAISE EXCEPTION 'Staff management is not enabled for this event.' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY
  SELECT s.user_id, coalesce(p.full_name, 'Unnamed staff'), s.permission::text,
         s.status::text, s.created_at
    FROM public.event_staff s JOIN public.profiles p ON p.id = s.user_id
    JOIN public.organizer_app_access a ON a.user_id = s.user_id
   WHERE s.event_id = p_event_id AND a.access_role = 'scanner' AND a.status = 'active'
   ORDER BY s.created_at DESC;
END;
$$;

CREATE OR REPLACE FUNCTION public.organizer_app_search_staff(p_event_id uuid, p_query text)
RETURNS TABLE (user_id uuid, full_name text)
LANGUAGE plpgsql
SECURITY DEFINER
STABLE
SET search_path = public, pg_temp
AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT EXISTS (
    SELECT 1 FROM public.organizer_app_event_assignments a
    JOIN public.organizer_app_access x ON x.user_id = a.user_id
     WHERE a.event_id = p_event_id AND a.user_id = auth.uid()
       AND a.status = 'active' AND a.can_manage_staff
       AND x.status = 'active' AND x.access_role = 'organizer'
  ) THEN
    RAISE EXCEPTION 'Staff management is not enabled for your account.' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY
  SELECT p.id, coalesce(p.full_name, 'Unnamed')
    FROM public.profiles p JOIN public.organizer_app_access a ON a.user_id = p.id
   WHERE p.status = 'active' AND a.access_role = 'scanner' AND a.status = 'active'
     AND (p.full_name ILIKE '%' || left(btrim(p_query), 80) || '%'
          OR p.email ILIKE '%' || left(btrim(p_query), 80) || '%')
   ORDER BY p.full_name LIMIT 20;
END;
$$;

CREATE OR REPLACE FUNCTION public.organizer_app_set_staff(
  p_event_id uuid,
  p_staff_user_id uuid,
  p_enabled boolean
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT EXISTS (
    SELECT 1 FROM public.organizer_app_event_assignments a
    JOIN public.organizer_app_access x ON x.user_id = a.user_id
     WHERE a.event_id = p_event_id AND a.user_id = auth.uid() AND a.status = 'active'
       AND a.can_manage_staff AND x.access_role = 'organizer' AND x.status = 'active'
  ) THEN
    RAISE EXCEPTION 'You cannot manage staff for this event.' USING ERRCODE = '42501';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.organizer_app_access a JOIN public.profiles p ON p.id = a.user_id
     WHERE a.user_id = p_staff_user_id AND a.access_role = 'scanner'
       AND a.status = 'active' AND p.status = 'active'
  ) THEN
    RAISE EXCEPTION 'Choose an active, administrator-authorized scanner account.'
      USING ERRCODE = '42501';
  END IF;
  IF p_enabled THEN
    INSERT INTO public.event_staff(event_id, user_id, permission, status, assigned_by)
    VALUES (p_event_id, p_staff_user_id, 'checkin', 'active', auth.uid())
    ON CONFLICT (event_id, user_id) DO UPDATE
      SET permission = 'checkin', status = 'active', assigned_by = auth.uid(), updated_at = now();
  ELSE
    UPDATE public.event_staff SET status = 'suspended', updated_at = now()
     WHERE event_id = p_event_id AND user_id = p_staff_user_id;
  END IF;
  PERFORM public.organizer_app_audit(
    CASE WHEN p_enabled THEN 'scanner_staff_assigned' ELSE 'scanner_staff_removed' END,
    'event_staff', p_staff_user_id, jsonb_build_object('event_id', p_event_id)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.organizer_app_audit(text, text, uuid, jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.admin_set_organizer_app_access(uuid, text, boolean) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.admin_assign_organizer_event(uuid, uuid, boolean, boolean, boolean) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.organizer_app_context() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.organizer_app_list_events() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.organizer_app_event_summary(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.organizer_app_scan(uuid, uuid, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.organizer_app_scan_history(uuid, integer) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.organizer_app_list_staff(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.organizer_app_search_staff(uuid, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.organizer_app_set_staff(uuid, uuid, boolean) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.admin_set_organizer_app_access(uuid, text, boolean) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_assign_organizer_event(uuid, uuid, boolean, boolean, boolean) TO authenticated;
GRANT EXECUTE ON FUNCTION public.organizer_app_context() TO authenticated;
GRANT EXECUTE ON FUNCTION public.organizer_app_list_events() TO authenticated;
GRANT EXECUTE ON FUNCTION public.organizer_app_event_summary(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.organizer_app_scan(uuid, uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.organizer_app_scan_history(uuid, integer) TO authenticated;
GRANT EXECUTE ON FUNCTION public.organizer_app_list_staff(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.organizer_app_search_staff(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.organizer_app_set_staff(uuid, uuid, boolean) TO authenticated;

COMMENT ON TABLE public.organizer_app_access IS
  'Administrator-provisioned native app access; active status is checked by every app RPC.';
COMMENT ON TABLE public.organizer_app_event_assignments IS
  'Event-scoped organizer permissions for the native operations app; no financial fields are exposed.';
