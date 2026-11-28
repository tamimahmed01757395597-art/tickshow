-- Phase 3 / 0040: repair missing security helpers and RLS policies.
--
-- The live database is missing several helper functions from 0010 and most of
-- the table policies from 0011. Later migrations recreated only the policies
-- they touched, so authenticated clients currently see zero rows for orders,
-- payments, tickets, profiles, events, and other core tables. This repair
-- restores the missing helpers and policies using the post-0027 (no organizer
-- subsystem) definitions. It is additive/idempotent and touches no data.

-- ---------------------------------------------------------------------------
-- Missing SECURITY DEFINER helpers from 0010 (0027-compatible definitions).
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.can_access_order(p_order_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT public.is_admin()
    OR public.owns_order(p_order_id)
    OR public.can_access_event((SELECT o.event_id FROM public.orders o WHERE o.id = p_order_id));
$$;

CREATE OR REPLACE FUNCTION public.can_view_ticket(p_ticket_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT public.is_admin()
    OR EXISTS (
      SELECT 1 FROM public.tickets t
      WHERE t.id = p_ticket_id
        AND (
          t.customer_id = auth.uid()
          OR public.owns_order(t.order_id)
          OR public.can_access_event(t.event_id)
        )
    );
$$;

CREATE OR REPLACE FUNCTION public.can_access_reservation(p_reservation_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT public.is_admin()
    OR EXISTS (
      SELECT 1
      FROM public.ticket_inventory_reservations r
      WHERE r.id = p_reservation_id
        AND (
          public.owns_order(r.order_id)
          OR public.can_access_event((SELECT tt.event_id FROM public.ticket_types tt WHERE tt.id = r.ticket_type_id))
        )
    );
$$;

-- ---------------------------------------------------------------------------
-- Missing RLS policies from 0011.
-- Organizer-related policies are intentionally omitted: 0027 removed that
-- subsystem. events_insert/update/delete and event_staff_select already
-- exist with their 0027 definitions and are left untouched.
-- ---------------------------------------------------------------------------

DROP POLICY IF EXISTS profiles_select ON public.profiles;
CREATE POLICY profiles_select ON public.profiles
  FOR SELECT TO authenticated USING (id = auth.uid() OR public.is_admin());
DROP POLICY IF EXISTS profiles_update ON public.profiles;
CREATE POLICY profiles_update ON public.profiles
  FOR UPDATE TO authenticated
  USING (id = auth.uid() OR public.is_admin())
  WITH CHECK (id = auth.uid() OR public.is_admin());

DROP POLICY IF EXISTS roles_select ON public.roles;
CREATE POLICY roles_select ON public.roles FOR SELECT TO authenticated USING (true);

DROP POLICY IF EXISTS user_roles_select ON public.user_roles;
CREATE POLICY user_roles_select ON public.user_roles
  FOR SELECT TO authenticated USING (user_id = auth.uid() OR public.is_admin());

DROP POLICY IF EXISTS event_categories_select ON public.event_categories;
CREATE POLICY event_categories_select ON public.event_categories
  FOR SELECT TO public USING (is_active OR public.is_admin());
DROP POLICY IF EXISTS event_categories_write ON public.event_categories;
CREATE POLICY event_categories_write ON public.event_categories
  FOR ALL TO authenticated USING (public.is_admin()) WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS events_public_select ON public.events;
CREATE POLICY events_public_select ON public.events
  FOR SELECT TO public USING (public.is_event_public(id));
DROP POLICY IF EXISTS events_member_select ON public.events;
CREATE POLICY events_member_select ON public.events
  FOR SELECT TO authenticated USING (public.can_access_event(id));

DROP POLICY IF EXISTS event_lineup_public_select ON public.event_lineup_items;
CREATE POLICY event_lineup_public_select ON public.event_lineup_items
  FOR SELECT TO public USING (public.is_event_public(event_id));
DROP POLICY IF EXISTS event_lineup_member_select ON public.event_lineup_items;
CREATE POLICY event_lineup_member_select ON public.event_lineup_items
  FOR SELECT TO authenticated USING (public.can_access_event(event_id));
DROP POLICY IF EXISTS event_lineup_write ON public.event_lineup_items;
CREATE POLICY event_lineup_write ON public.event_lineup_items
  FOR ALL TO authenticated
  USING (public.can_manage_event(event_id)) WITH CHECK (public.can_manage_event(event_id));

DROP POLICY IF EXISTS event_staff_write ON public.event_staff;
CREATE POLICY event_staff_write ON public.event_staff
  FOR ALL TO authenticated
  USING (public.can_manage_event(event_id)) WITH CHECK (public.can_manage_event(event_id));

DROP POLICY IF EXISTS ticket_types_public_select ON public.ticket_types;
CREATE POLICY ticket_types_public_select ON public.ticket_types
  FOR SELECT TO public USING (
    public.is_event_public(event_id) AND is_active AND status = 'active'
  );
DROP POLICY IF EXISTS ticket_types_member_select ON public.ticket_types;
CREATE POLICY ticket_types_member_select ON public.ticket_types
  FOR SELECT TO authenticated USING (public.can_access_event(event_id));
DROP POLICY IF EXISTS ticket_types_write ON public.ticket_types;
CREATE POLICY ticket_types_write ON public.ticket_types
  FOR ALL TO authenticated
  USING (public.can_manage_event(event_id)) WITH CHECK (public.can_manage_event(event_id));

DROP POLICY IF EXISTS ticket_inventory_public_select ON public.ticket_inventory;
CREATE POLICY ticket_inventory_public_select ON public.ticket_inventory
  FOR SELECT TO public USING (
    EXISTS (
      SELECT 1 FROM public.ticket_types tt
      WHERE tt.id = ticket_inventory.ticket_type_id
        AND tt.is_active
        AND tt.status = 'active'
        AND public.is_event_public(tt.event_id)
    )
  );
DROP POLICY IF EXISTS ticket_inventory_member_select ON public.ticket_inventory;
CREATE POLICY ticket_inventory_member_select ON public.ticket_inventory
  FOR SELECT TO authenticated USING (
    EXISTS (
      SELECT 1 FROM public.ticket_types tt
      WHERE tt.id = ticket_inventory.ticket_type_id
        AND public.can_access_event(tt.event_id)
    )
  );

DROP POLICY IF EXISTS reservations_select ON public.ticket_inventory_reservations;
CREATE POLICY reservations_select ON public.ticket_inventory_reservations
  FOR SELECT TO authenticated USING (public.can_access_reservation(id));
DROP POLICY IF EXISTS reservations_admin_write ON public.ticket_inventory_reservations;
CREATE POLICY reservations_admin_write ON public.ticket_inventory_reservations
  FOR ALL TO authenticated USING (public.is_admin()) WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS orders_select ON public.orders;
CREATE POLICY orders_select ON public.orders
  FOR SELECT TO authenticated USING (public.can_access_order(id));
DROP POLICY IF EXISTS order_items_select ON public.order_items;
CREATE POLICY order_items_select ON public.order_items
  FOR SELECT TO authenticated USING (public.can_access_order(order_id));

DROP POLICY IF EXISTS payments_select ON public.payments;
CREATE POLICY payments_select ON public.payments
  FOR SELECT TO authenticated USING (public.can_access_order(order_id));
DROP POLICY IF EXISTS webhooks_admin_select ON public.payment_webhook_events;
CREATE POLICY webhooks_admin_select ON public.payment_webhook_events
  FOR SELECT TO authenticated USING (public.is_admin());

DROP POLICY IF EXISTS tickets_select ON public.tickets;
CREATE POLICY tickets_select ON public.tickets
  FOR SELECT TO authenticated USING (public.can_view_ticket(id));
DROP POLICY IF EXISTS checkins_select ON public.ticket_checkins;
CREATE POLICY checkins_select ON public.ticket_checkins
  FOR SELECT TO authenticated USING (
    public.can_view_ticket(ticket_id) OR public.can_checkin_event(event_id)
  );
DROP POLICY IF EXISTS checkins_insert ON public.ticket_checkins;
CREATE POLICY checkins_insert ON public.ticket_checkins
  FOR INSERT TO authenticated WITH CHECK (
    scanned_by = auth.uid() AND public.can_checkin_event(event_id)
  );
DROP POLICY IF EXISTS checkins_update ON public.ticket_checkins;
CREATE POLICY checkins_update ON public.ticket_checkins
  FOR UPDATE TO authenticated
  USING (public.can_checkin_event(event_id) AND scanned_by = auth.uid())
  WITH CHECK (public.can_checkin_event(event_id) AND scanned_by = auth.uid());
DROP POLICY IF EXISTS checkins_delete ON public.ticket_checkins;
CREATE POLICY checkins_delete ON public.ticket_checkins
  FOR DELETE TO authenticated USING (public.is_admin());

DROP POLICY IF EXISTS refunds_admin_select ON public.refunds;
CREATE POLICY refunds_admin_select ON public.refunds
  FOR SELECT TO authenticated USING (public.is_admin());

DROP POLICY IF EXISTS notifications_select ON public.notifications;
CREATE POLICY notifications_select ON public.notifications
  FOR SELECT TO authenticated USING (user_id = auth.uid() OR public.is_admin());
DROP POLICY IF EXISTS notifications_update ON public.notifications;
CREATE POLICY notifications_update ON public.notifications
  FOR UPDATE TO authenticated
  USING (user_id = auth.uid() OR public.is_admin())
  WITH CHECK (user_id = auth.uid() OR public.is_admin());
DROP POLICY IF EXISTS notifications_insert ON public.notifications;
CREATE POLICY notifications_insert ON public.notifications
  FOR INSERT TO authenticated WITH CHECK (public.is_admin());
DROP POLICY IF EXISTS notifications_delete ON public.notifications;
CREATE POLICY notifications_delete ON public.notifications
  FOR DELETE TO authenticated USING (public.is_admin());

DROP POLICY IF EXISTS reviews_public_select ON public.reviews;
CREATE POLICY reviews_public_select ON public.reviews
  FOR SELECT TO public USING (status = 'approved');
DROP POLICY IF EXISTS reviews_owner_select ON public.reviews;
CREATE POLICY reviews_owner_select ON public.reviews
  FOR SELECT TO authenticated USING (customer_id = auth.uid() OR public.can_access_event(event_id));
DROP POLICY IF EXISTS reviews_insert ON public.reviews;
CREATE POLICY reviews_insert ON public.reviews
  FOR INSERT TO authenticated WITH CHECK (customer_id = auth.uid() AND status = 'pending');
DROP POLICY IF EXISTS reviews_moderate ON public.reviews;
CREATE POLICY reviews_moderate ON public.reviews
  FOR UPDATE TO authenticated
  USING (public.is_admin() OR public.can_manage_event(event_id))
  WITH CHECK (public.is_admin() OR public.can_manage_event(event_id));
DROP POLICY IF EXISTS reviews_delete ON public.reviews;
CREATE POLICY reviews_delete ON public.reviews
  FOR DELETE TO authenticated USING (
    public.is_admin() OR (customer_id = auth.uid() AND status = 'pending')
  );

DROP POLICY IF EXISTS platform_settings_select ON public.platform_settings;
CREATE POLICY platform_settings_select ON public.platform_settings
  FOR SELECT TO public USING (is_public OR public.is_admin());
DROP POLICY IF EXISTS platform_settings_write ON public.platform_settings;
CREATE POLICY platform_settings_write ON public.platform_settings
  FOR ALL TO authenticated USING (public.is_admin()) WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS audit_logs_admin_select ON public.audit_logs;
CREATE POLICY audit_logs_admin_select ON public.audit_logs
  FOR SELECT TO authenticated USING (public.is_admin());
