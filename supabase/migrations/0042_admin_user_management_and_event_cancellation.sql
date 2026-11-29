-- Phase 3 / 0042: reliable administrator user management and storefront
-- cancellation state.
--
-- The previous customer status dropdown wrote directly to public.profiles.
-- An RLS no-op returned no error, so suspension could silently fail, and no
-- admin delete path existed at all. These role-checked SECURITY DEFINER RPCs
-- make both actions authoritative and auditable while preserving financial
-- records. This migration also propagates catalog cancellation/rejection to
-- the public showcase so the storefront can show a clear cancelled notice.

-- ---------------------------------------------------------------------------
-- 1. Allow the order anonymization performed by admin_delete_user().
--    The existing trigger only permits the self-service deletion path, where
--    auth.uid() is the account owner. Add a parallel, explicitly named branch.
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.enforce_admin_order_update()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF current_setting('app.account_deletion', true) = auth.uid()::text
     AND OLD.customer_id = auth.uid()
     AND NEW.customer_id IS NULL
     AND NEW.buyer_name = 'Deleted account'
     AND NEW.buyer_email = 'deleted+' || OLD.id::text || '@example.invalid'
     AND NEW.buyer_phone IS NULL
     AND (to_jsonb(NEW) - 'customer_id' - 'buyer_name' - 'buyer_email' - 'buyer_phone') =
         (to_jsonb(OLD) - 'customer_id' - 'buyer_name' - 'buyer_email' - 'buyer_phone') THEN
    RETURN NEW;
  END IF;

  IF current_setting('app.admin_account_deletion', true) = OLD.customer_id::text
     AND OLD.customer_id IS NOT NULL
     AND NEW.customer_id IS NULL
     AND NEW.buyer_name = 'Deleted account'
     AND NEW.buyer_email = 'deleted+' || OLD.id::text || '@example.invalid'
     AND NEW.buyer_phone IS NULL
     AND (to_jsonb(NEW) - 'customer_id' - 'buyer_name' - 'buyer_email' - 'buyer_phone') =
         (to_jsonb(OLD) - 'customer_id' - 'buyer_name' - 'buyer_email' - 'buyer_phone') THEN
    RETURN NEW;
  END IF;

  IF current_setting('app.ticket_delivery_update', true) = OLD.id::text
     AND (
       public.is_service_role()
       OR public.is_admin()
       OR public.owns_order(OLD.id)
     )
     AND (
       to_jsonb(NEW) - 'ticket_assets_status' - 'ticket_pdf_path'
         - 'ticket_email_status' - 'ticket_email_claimed_at'
         - 'ticket_emailed_at' - 'ticket_email_error' - 'updated_at'
     ) = (
       to_jsonb(OLD) - 'ticket_assets_status' - 'ticket_pdf_path'
         - 'ticket_email_status' - 'ticket_email_claimed_at'
         - 'ticket_emailed_at' - 'ticket_email_error' - 'updated_at'
     ) THEN
    RETURN NEW;
  END IF;

  IF current_setting('app.payment_webhook_update', true) = OLD.id::text
     AND (public.is_service_role() OR public.is_admin())
     AND (
       to_jsonb(NEW) - 'status' - 'paid_at' - 'cancelled_at' - 'updated_at'
     ) = (
       to_jsonb(OLD) - 'status' - 'paid_at' - 'cancelled_at' - 'updated_at'
     ) THEN
    RETURN NEW;
  END IF;

  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Only administrators can update order status';
  END IF;
  IF NEW.id IS DISTINCT FROM OLD.id
     OR NEW.order_number IS DISTINCT FROM OLD.order_number
     OR NEW.customer_id IS DISTINCT FROM OLD.customer_id
     OR NEW.event_id IS DISTINCT FROM OLD.event_id
     OR NEW.currency IS DISTINCT FROM OLD.currency
     OR NEW.subtotal_amount IS DISTINCT FROM OLD.subtotal_amount
     OR NEW.discount_amount IS DISTINCT FROM OLD.discount_amount
     OR NEW.fee_amount IS DISTINCT FROM OLD.fee_amount
     OR NEW.total_amount IS DISTINCT FROM OLD.total_amount
     OR NEW.buyer_name IS DISTINCT FROM OLD.buyer_name
     OR NEW.buyer_email IS DISTINCT FROM OLD.buyer_email
     OR NEW.buyer_phone IS DISTINCT FROM OLD.buyer_phone
     OR NEW.expires_at IS DISTINCT FROM OLD.expires_at
     OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'Order amounts, identity and currency are immutable';
  END IF;
  RETURN NEW;
END;
$$;

-- ---------------------------------------------------------------------------
-- 2. Administrator account status changes.
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.admin_set_account_status(
  p_user_id uuid,
  p_status public.account_status
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_admin() OR public.is_service_role() THEN
    RAISE EXCEPTION 'Only administrators can change account status.'
      USING ERRCODE = '42501';
  END IF;
  IF p_user_id = auth.uid() THEN
    RAISE EXCEPTION 'You cannot change your own account status.'
      USING ERRCODE = '42501';
  END IF;
  IF p_status = 'suspended' AND EXISTS (
    SELECT 1
    FROM public.user_roles ur
    JOIN public.roles r ON r.id = ur.role_id
    WHERE ur.user_id = p_user_id AND r.name::text = 'admin'
  ) THEN
    RAISE EXCEPTION 'Administrator accounts cannot be suspended. Remove the admin role first.'
      USING ERRCODE = '42501';
  END IF;

  UPDATE public.profiles SET status = p_status WHERE id = p_user_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'User not found.' USING ERRCODE = 'P0002';
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_set_account_status(uuid, public.account_status)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_set_account_status(uuid, public.account_status)
  TO authenticated;

-- ---------------------------------------------------------------------------
-- 3. Administrator user deletion.
--    Financial records are retained but anonymized before the auth user is
--    removed; dependent profiles, roles and bookings cascade automatically.
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.admin_delete_user(p_user_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
DECLARE
  v_deleted integer;
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_admin() OR public.is_service_role() THEN
    RAISE EXCEPTION 'Only administrators can delete accounts.'
      USING ERRCODE = '42501';
  END IF;
  IF p_user_id = auth.uid() THEN
    RAISE EXCEPTION 'You cannot delete your own account. Use account deletion instead.'
      USING ERRCODE = '42501';
  END IF;
  IF EXISTS (
    SELECT 1
    FROM public.user_roles ur
    JOIN public.roles r ON r.id = ur.role_id
    WHERE ur.user_id = p_user_id AND r.name::text = 'admin'
  ) THEN
    RAISE EXCEPTION 'Administrator accounts cannot be deleted. Remove the admin role first.'
      USING ERRCODE = '42501';
  END IF;

  BEGIN
    PERFORM set_config('app.admin_account_deletion', p_user_id::text, true);
    UPDATE public.orders
       SET customer_id = NULL,
           buyer_name = 'Deleted account',
           buyer_email = 'deleted+' || id::text || '@example.invalid',
           buyer_phone = NULL
     WHERE customer_id = p_user_id;
    DELETE FROM auth.users WHERE id = p_user_id;
    GET DIAGNOSTICS v_deleted = ROW_COUNT;
    PERFORM set_config('app.admin_account_deletion', '', true);
  EXCEPTION WHEN OTHERS THEN
    PERFORM set_config('app.admin_account_deletion', '', true);
    RAISE;
  END;

  IF v_deleted = 0 THEN
    RAISE EXCEPTION 'The account no longer exists.' USING ERRCODE = 'P0002';
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_delete_user(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_delete_user(uuid) TO authenticated;

-- ---------------------------------------------------------------------------
-- 4. Storefront cancellation state.
--    The public site reads storefront_events, not events, so catalog
--    cancellation/rejection must be mirrored for storefront display.
-- ---------------------------------------------------------------------------

ALTER TABLE public.storefront_events
  ADD COLUMN IF NOT EXISTS is_cancelled boolean NOT NULL DEFAULT false;

COMMENT ON COLUMN public.storefront_events.is_cancelled IS
  'Mirrored from the linked catalog event cancellation or rejection; the show stays listed but is marked cancelled.';

-- Backfill existing cancelled/rejected catalog links. Additive only.
UPDATE public.storefront_events showcase
   SET is_cancelled = true
  FROM public.events catalog
 WHERE showcase.normalized_event_id = catalog.id
   AND (catalog.status = 'cancelled' OR catalog.approval_status = 'rejected')
   AND showcase.is_cancelled = false;

CREATE OR REPLACE FUNCTION public.sync_event_cancellation_to_storefront()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  UPDATE public.storefront_events
     SET is_cancelled = (NEW.status = 'cancelled' OR NEW.approval_status = 'rejected')
   WHERE normalized_event_id = NEW.id;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_sync_event_cancellation_to_storefront ON public.events;
CREATE TRIGGER trg_sync_event_cancellation_to_storefront
  AFTER UPDATE OF status, approval_status ON public.events
  FOR EACH ROW EXECUTE FUNCTION public.sync_event_cancellation_to_storefront();
