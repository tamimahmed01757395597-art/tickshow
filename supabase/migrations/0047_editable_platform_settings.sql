-- Phase 3 / 0047: make Platform settings an editable, audited admin feature.
--
-- Only two known public keys are editable. Values are JSON strings so the
-- public site can read them directly under the existing is_public RLS policy.
-- Writes must go through this role-checked SECURITY DEFINER RPC; an UPDATE
-- trigger appends the change to audit_logs.

INSERT INTO public.platform_settings (key, value, description, is_public)
VALUES
  (
    'public.announcement',
    '""'::jsonb,
    'Short site-wide banner shown at the top of the storefront. Empty hides it.',
    true
  ),
  (
    'public.support_email',
    '"support@tickshow.com"'::jsonb,
    'Support email shown on the support and FAQ pages.',
    true
  )
ON CONFLICT (key) DO NOTHING;

CREATE OR REPLACE FUNCTION public.admin_set_platform_setting(
  p_key text,
  p_value jsonb,
  p_description text DEFAULT NULL
)
RETURNS public.platform_settings
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_row public.platform_settings;
  v_text text;
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_admin() OR public.is_service_role() THEN
    RAISE EXCEPTION 'Only administrators can change platform settings.'
      USING ERRCODE = '42501';
  END IF;

  IF p_key NOT IN ('public.announcement', 'public.support_email') THEN
    RAISE EXCEPTION 'This platform setting is not editable.'
      USING ERRCODE = '42501';
  END IF;

  IF p_value IS NULL OR jsonb_typeof(p_value) <> 'string' THEN
    RAISE EXCEPTION 'Platform setting values must be text.'
      USING ERRCODE = '22023';
  END IF;

  v_text := p_value #>> '{}';
  IF length(v_text) > 240 THEN
    RAISE EXCEPTION 'Platform setting values cannot exceed 240 characters.'
      USING ERRCODE = '22023';
  END IF;

  IF p_description IS NOT NULL AND length(p_description) > 240 THEN
    RAISE EXCEPTION 'Platform setting descriptions cannot exceed 240 characters.'
      USING ERRCODE = '22023';
  END IF;

  IF p_key = 'public.support_email'
     AND v_text <> ''
     AND v_text !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' THEN
    RAISE EXCEPTION 'Support email must be a valid email address or empty.'
      USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.platform_settings (key, value, description, is_public, updated_by)
  VALUES (p_key, p_value, p_description, true, auth.uid())
  ON CONFLICT (key) DO UPDATE
     SET value = EXCLUDED.value,
         description = EXCLUDED.description,
         is_public = true,
         updated_by = auth.uid()
  RETURNING * INTO v_row;

  RETURN v_row;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_set_platform_setting(text, jsonb, text)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_set_platform_setting(text, jsonb, text)
  TO authenticated;

-- Direct client updates are no longer needed; the RPC validates and audits.
REVOKE UPDATE ON public.platform_settings FROM authenticated;

DROP TRIGGER IF EXISTS trg_audit_platform_settings ON public.platform_settings;
CREATE TRIGGER trg_audit_platform_settings
  AFTER UPDATE ON public.platform_settings
  FOR EACH ROW EXECUTE FUNCTION public.log_admin_mutation();
