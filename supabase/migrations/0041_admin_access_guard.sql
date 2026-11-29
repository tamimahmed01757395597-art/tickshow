-- Phase 3 / 0041: server-side administrator access verification.
--
-- The hidden admin URL is only obscurity. This RPC is the authoritative gate:
-- it requires a valid authenticated session, checks the admin role with the
-- SECURITY DEFINER helper, and returns only non-sensitive session metadata.
-- It is granted to authenticated users only; anon and PUBLIC have no access.

CREATE OR REPLACE FUNCTION public.admin_verify_access()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_roles text[];
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Administrator access required.' USING ERRCODE = '42501';
  END IF;

  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Administrator access required.' USING ERRCODE = '42501';
  END IF;

  SELECT coalesce(array_agg(r.name::text ORDER BY r.name::text), '{}'::text[])
    INTO v_roles
  FROM public.user_roles ur
  JOIN public.roles r ON r.id = ur.role_id
  WHERE ur.user_id = auth.uid();

  RETURN jsonb_build_object(
    'user_id', auth.uid(),
    'email', (SELECT u.email FROM auth.users u WHERE u.id = auth.uid()),
    'roles', to_jsonb(v_roles)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.admin_verify_access() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_verify_access() TO authenticated;
