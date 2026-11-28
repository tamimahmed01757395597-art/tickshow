-- Phase 3 / 0036: repair ticket inventory for paid checkout.
--
-- Some existing projects have ticket types but no matching ticket_inventory
-- rows because the inventory-sync trigger was not present when those ticket
-- types were created. The Stripe checkout RPC reserves stock from
-- ticket_inventory, so every checkout fails until those rows exist.
--
-- This migration is additive: it creates only missing inventory rows and
-- restores the two inventory-sync triggers. Existing orders, payments,
-- reservations and tickets are untouched.

CREATE OR REPLACE FUNCTION public.sync_ticket_inventory_on_ticket_type()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  INSERT INTO public.ticket_inventory (ticket_type_id, total_quantity)
  VALUES (NEW.id, NEW.quantity_total)
  ON CONFLICT (ticket_type_id) DO UPDATE
    SET total_quantity = EXCLUDED.total_quantity,
        updated_at = now();
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.sync_ticket_inventory_on_reservation()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_old_reserved integer;
  v_old_sold integer;
  v_new_reserved integer;
  v_new_sold integer;
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.ticket_type_id IS DISTINCT FROM OLD.ticket_type_id THEN
    RAISE EXCEPTION 'A reservation cannot be moved to a different ticket type';
  END IF;

  v_old_reserved := CASE
    WHEN TG_OP IN ('UPDATE', 'DELETE') AND OLD.status = 'pending' THEN OLD.quantity ELSE 0 END;
  v_old_sold := CASE
    WHEN TG_OP IN ('UPDATE', 'DELETE') AND OLD.status = 'confirmed' THEN OLD.quantity ELSE 0 END;
  v_new_reserved := CASE
    WHEN TG_OP IN ('INSERT', 'UPDATE') AND NEW.status = 'pending' THEN NEW.quantity ELSE 0 END;
  v_new_sold := CASE
    WHEN TG_OP IN ('INSERT', 'UPDATE') AND NEW.status = 'confirmed' THEN NEW.quantity ELSE 0 END;

  UPDATE public.ticket_inventory ti
     SET reserved_quantity = ti.reserved_quantity - v_old_reserved + v_new_reserved,
         sold_quantity = ti.sold_quantity - v_old_sold + v_new_sold,
         updated_at = now()
   WHERE ti.ticket_type_id = coalesce(NEW.ticket_type_id, OLD.ticket_type_id);

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Inventory row missing for reserved ticket type';
  END IF;

  RETURN coalesce(NEW, OLD);
END;
$$;

-- Backfill only rows that do not exist. Existing inventory counters are not
-- modified, so legitimate sales/reservations remain intact.
INSERT INTO public.ticket_inventory (
  ticket_type_id,
  total_quantity,
  reserved_quantity,
  sold_quantity
)
SELECT
  tt.id,
  tt.quantity_total,
  coalesce(sum(r.quantity) FILTER (WHERE r.status = 'pending'), 0),
  coalesce(sum(r.quantity) FILTER (WHERE r.status = 'confirmed'), 0)
FROM public.ticket_types tt
LEFT JOIN public.ticket_inventory_reservations r ON r.ticket_type_id = tt.id
WHERE NOT EXISTS (
  SELECT 1 FROM public.ticket_inventory ti WHERE ti.ticket_type_id = tt.id
)
GROUP BY tt.id, tt.quantity_total;

DROP TRIGGER IF EXISTS trg_sync_inventory_on_ticket_type ON public.ticket_types;
CREATE TRIGGER trg_sync_inventory_on_ticket_type
  AFTER INSERT OR UPDATE OF quantity_total ON public.ticket_types
  FOR EACH ROW EXECUTE FUNCTION public.sync_ticket_inventory_on_ticket_type();

DROP TRIGGER IF EXISTS trg_sync_inventory_on_reservation ON public.ticket_inventory_reservations;
CREATE TRIGGER trg_sync_inventory_on_reservation
  AFTER INSERT OR UPDATE OR DELETE ON public.ticket_inventory_reservations
  FOR EACH ROW EXECUTE FUNCTION public.sync_ticket_inventory_on_reservation();
