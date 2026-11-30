CREATE TABLE IF NOT EXISTS public.organizer_app_staff_invitations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id uuid NOT NULL REFERENCES public.events(id) ON DELETE CASCADE,
  invited_email text NOT NULL,
  token_hash text NOT NULL UNIQUE CHECK (token_hash ~ '^[a-f0-9]{64}$'),
  invited_by uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'accepted', 'revoked')),
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  accepted_user_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  accepted_at timestamptz,
  CONSTRAINT organizer_app_staff_invite_email_format CHECK (
    invited_email = lower(btrim(invited_email)) AND
    invited_email ~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'
  ),
  CONSTRAINT organizer_app_staff_invite_acceptance_consistency CHECK (
    (status = 'accepted' AND accepted_user_id IS NOT NULL AND accepted_at IS NOT NULL) OR
    (status <> 'accepted' AND accepted_user_id IS NULL AND accepted_at IS NULL)
  ),
  CONSTRAINT organizer_app_staff_invite_expiry CHECK (expires_at > created_at)
);

CREATE UNIQUE INDEX IF NOT EXISTS organizer_app_staff_invite_pending_email_idx
  ON public.organizer_app_staff_invitations(event_id, invited_email)
  WHERE status = 'pending';

CREATE INDEX IF NOT EXISTS organizer_app_staff_invite_inviter_idx
  ON public.organizer_app_staff_invitations(invited_by, created_at DESC);

ALTER TABLE public.organizer_app_staff_invitations ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.organizer_app_staff_invitations FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.organizer_app_staff_invitations TO service_role;

CREATE OR REPLACE FUNCTION public.organizer_app_create_staff_invitation(
  p_event_id uuid,
  p_email text,
  p_token_hash text
)
RETURNS TABLE (invitation_id uuid, event_title text)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_email text := lower(btrim(coalesce(p_email, '')));
  v_title text;
  v_invitation_id uuid;
  v_replaced_invitation_id uuid;
BEGIN
  IF auth.uid() IS NULL OR public.is_service_role() THEN
    RAISE EXCEPTION 'Sign in as an event organizer to invite staff.'
      USING ERRCODE = '42501';
  END IF;
  IF v_email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' THEN
    RAISE EXCEPTION 'Enter a valid staff email address.' USING ERRCODE = '22023';
  END IF;
  IF p_token_hash !~ '^[a-f0-9]{64}$' THEN
    RAISE EXCEPTION 'The invitation token is invalid.' USING ERRCODE = '22023';
  END IF;
  IF NOT EXISTS (
    SELECT 1
      FROM public.organizer_app_access x
      JOIN public.organizer_app_event_assignments a ON a.user_id = x.user_id
     WHERE x.user_id = auth.uid()
       AND x.access_role = 'organizer'
       AND x.status = 'active'
       AND a.event_id = p_event_id
       AND a.status = 'active'
       AND a.can_manage_staff
  ) THEN
    RAISE EXCEPTION 'Staff invitations are not enabled for this event.'
      USING ERRCODE = '42501';
  END IF;
  SELECT e.title INTO v_title FROM public.events e WHERE e.id = p_event_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Event not found.' USING ERRCODE = 'P0002';
  END IF;
  IF EXISTS (
    SELECT 1
      FROM public.profiles p
      JOIN public.event_staff s ON s.user_id = p.id AND s.event_id = p_event_id
      JOIN public.organizer_app_access x ON x.user_id = p.id
     WHERE lower(p.email) = v_email
       AND p.status = 'active'
       AND s.status = 'active'
       AND x.access_role = 'scanner'
       AND x.status = 'active'
  ) THEN
    RAISE EXCEPTION 'This email is already assigned as scanner staff for the event.'
      USING ERRCODE = '23505';
  END IF;
  IF EXISTS (
    SELECT 1
      FROM public.profiles p
      JOIN public.organizer_app_access x ON x.user_id = p.id
     WHERE lower(p.email) = v_email
       AND p.status = 'active'
       AND (x.access_role = 'organizer' OR x.status = 'revoked')
  ) THEN
    RAISE EXCEPTION 'This account cannot accept a scanner invitation. Contact a TickShow administrator.'
      USING ERRCODE = '42501';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.profiles p
     WHERE lower(p.email) = v_email AND p.status <> 'active'
  ) THEN
    RAISE EXCEPTION 'This account is not active. Contact a TickShow administrator.'
      USING ERRCODE = '42501';
  END IF;

  UPDATE public.organizer_app_staff_invitations
     SET status = 'revoked'
   WHERE event_id = p_event_id
     AND invited_email = v_email
     AND status = 'pending'
  RETURNING id INTO v_replaced_invitation_id;
  IF v_replaced_invitation_id IS NOT NULL THEN
    PERFORM public.organizer_app_audit(
      'scanner_staff_invitation_replaced',
      'organizer_app_staff_invitations',
      v_replaced_invitation_id,
      jsonb_build_object('event_id', p_event_id, 'email', v_email)
    );
  END IF;

  INSERT INTO public.organizer_app_staff_invitations (
    event_id, invited_email, token_hash, invited_by, expires_at
  ) VALUES (
    p_event_id, v_email, p_token_hash, auth.uid(), now() + interval '7 days'
  )
  RETURNING id INTO v_invitation_id;

  PERFORM public.organizer_app_audit(
    'scanner_staff_invitation_created',
    'organizer_app_staff_invitations',
    v_invitation_id,
    jsonb_build_object('event_id', p_event_id, 'email', v_email)
  );
  RETURN QUERY SELECT v_invitation_id, v_title;
END;
$$;

CREATE OR REPLACE FUNCTION public.organizer_app_cancel_staff_invitation(p_invitation_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_event_id uuid;
BEGIN
  IF auth.uid() IS NULL OR public.is_service_role() THEN
    RAISE EXCEPTION 'Sign in to cancel this invitation.' USING ERRCODE = '42501';
  END IF;
  UPDATE public.organizer_app_staff_invitations
     SET status = 'revoked'
   WHERE id = p_invitation_id
     AND invited_by = auth.uid()
     AND status = 'pending'
  RETURNING event_id INTO v_event_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'This invitation is no longer pending.' USING ERRCODE = 'P0002';
  END IF;
  PERFORM public.organizer_app_audit(
    'scanner_staff_invitation_cancelled',
    'organizer_app_staff_invitations',
    p_invitation_id,
    jsonb_build_object('event_id', v_event_id)
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.organizer_app_accept_staff_invitation(p_token_hash text)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_invitation public.organizer_app_staff_invitations%ROWTYPE;
  v_email text;
  v_profile_status text;
  v_access_role text;
  v_access_status text;
  v_event_title text;
BEGIN
  IF auth.uid() IS NULL OR public.is_service_role() THEN
    RAISE EXCEPTION 'Sign in with the invited email address to accept this invitation.'
      USING ERRCODE = '42501';
  END IF;
  IF p_token_hash !~ '^[a-f0-9]{64}$' THEN
    RAISE EXCEPTION 'This invitation link is invalid or expired.' USING ERRCODE = '22023';
  END IF;
  SELECT lower(btrim(u.email)) INTO v_email
    FROM auth.users u
   WHERE u.id = auth.uid();
  IF v_email IS NULL THEN
    RAISE EXCEPTION 'Your account needs an email address to accept this invitation.'
      USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_invitation
    FROM public.organizer_app_staff_invitations i
   WHERE i.token_hash = p_token_hash
   FOR UPDATE;
  IF NOT FOUND OR v_invitation.status <> 'pending' OR v_invitation.expires_at <= now() THEN
    RAISE EXCEPTION 'This invitation link is invalid, expired, or already used.'
      USING ERRCODE = 'P0002';
  END IF;
  IF v_invitation.invited_email <> v_email THEN
    RAISE EXCEPTION 'Sign in with the email address this invitation was sent to.'
      USING ERRCODE = '42501';
  END IF;
  IF NOT EXISTS (
    SELECT 1
      FROM public.organizer_app_access x
      JOIN public.organizer_app_event_assignments a ON a.user_id = x.user_id
     WHERE x.user_id = v_invitation.invited_by
       AND x.access_role = 'organizer'
       AND x.status = 'active'
       AND a.event_id = v_invitation.event_id
       AND a.status = 'active'
       AND a.can_manage_staff
  ) THEN
    RAISE EXCEPTION 'The organizer can no longer manage staff for this event.'
      USING ERRCODE = '42501';
  END IF;

  SELECT p.status INTO v_profile_status
    FROM public.profiles p
   WHERE p.id = auth.uid();
  IF v_profile_status IS DISTINCT FROM 'active' THEN
    RAISE EXCEPTION 'This account is not active. Contact a TickShow administrator.'
      USING ERRCODE = '42501';
  END IF;

  SELECT x.access_role, x.status INTO v_access_role, v_access_status
    FROM public.organizer_app_access x
   WHERE x.user_id = auth.uid()
   FOR UPDATE;
  IF FOUND THEN
    IF v_access_role <> 'scanner' OR v_access_status <> 'active' THEN
      RAISE EXCEPTION 'This account cannot accept a scanner invitation. Contact a TickShow administrator.'
        USING ERRCODE = '42501';
    END IF;
  ELSE
    INSERT INTO public.organizer_app_access (
      user_id, access_role, status, granted_by, granted_at, updated_at
    ) VALUES (
      auth.uid(), 'scanner', 'active', v_invitation.invited_by, now(), now()
    );
  END IF;

  SELECT e.title INTO v_event_title
    FROM public.events e
   WHERE e.id = v_invitation.event_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'This event is no longer available.' USING ERRCODE = 'P0002';
  END IF;

  INSERT INTO public.event_staff (event_id, user_id, permission, status, assigned_by)
  VALUES (v_invitation.event_id, auth.uid(), 'checkin', 'active', v_invitation.invited_by)
  ON CONFLICT (event_id, user_id) DO UPDATE
    SET permission = 'checkin',
        status = 'active',
        assigned_by = EXCLUDED.assigned_by,
        updated_at = now();

  UPDATE public.organizer_app_staff_invitations
     SET status = 'accepted',
         accepted_user_id = auth.uid(),
         accepted_at = now()
   WHERE id = v_invitation.id;

  PERFORM public.organizer_app_audit(
    'scanner_staff_invitation_accepted',
    'organizer_app_staff_invitations',
    v_invitation.id,
    jsonb_build_object('event_id', v_invitation.event_id, 'user_id', auth.uid())
  );
  RETURN v_event_title;
END;
$$;

REVOKE ALL ON FUNCTION public.organizer_app_create_staff_invitation(uuid, text, text)
  FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.organizer_app_cancel_staff_invitation(uuid)
  FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.organizer_app_accept_staff_invitation(text)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.organizer_app_create_staff_invitation(uuid, text, text)
  TO authenticated;
GRANT EXECUTE ON FUNCTION public.organizer_app_cancel_staff_invitation(uuid)
  TO authenticated;
GRANT EXECUTE ON FUNCTION public.organizer_app_accept_staff_invitation(text)
  TO authenticated;

COMMENT ON TABLE public.organizer_app_staff_invitations IS
  'Hashed, expiring, event-scoped invitations issued by authorized event managers to add scanner staff.';
