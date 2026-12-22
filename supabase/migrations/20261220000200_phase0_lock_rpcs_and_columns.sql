-- Phase 0: Emergency Containment & Trust-Boundary Lockdown
-- 1. Revoke direct PostgREST EXECUTE on all SECURITY DEFINER business RPCs
--    and code generators from PUBLIC, anon, and authenticated; restrict to service_role.
-- 2. Revoke direct INSERT/UPDATE/DELETE from authenticated on core CRM/Ops tables
--    (clients, enquiries, bookings, events, tasks) so mutations flow through Hono.
-- 3. Tighten staff_profiles_read (deleted_at IS NULL), spaces admin-only writes,
--    and space_booking_requests per-client pending cap.

-- ---------------------------------------------------------------------------
-- 1. Lock down SECURITY DEFINER RPCs to service_role only
-- ---------------------------------------------------------------------------
REVOKE ALL ON FUNCTION public.generate_prefixed_code(regclass, text, boolean, integer)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.generate_prefixed_code(regclass, text, boolean, integer)
  TO service_role;

REVOKE ALL ON FUNCTION public.convert_enquiry_to_booking(
  uuid, uuid, text, text, date, time, time, text, text, integer,
  public.currency_code, numeric, text, date, uuid, text, text
) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.convert_enquiry_to_booking(
  uuid, uuid, text, text, date, time, time, text, text, integer,
  public.currency_code, numeric, text, date, uuid, text, text
) TO service_role;

REVOKE ALL ON FUNCTION public.update_booking_status(
  uuid, public.booking_lifecycle_status, text, uuid
) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.update_booking_status(
  uuid, public.booking_lifecycle_status, text, uuid
) TO service_role;

REVOKE ALL ON FUNCTION public.assign_staff_to_event(
  uuid, uuid, text, public.assignment_access_tier, timestamptz, timestamptz, uuid
) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.assign_staff_to_event(
  uuid, uuid, text, public.assignment_access_tier, timestamptz, timestamptz, uuid
) TO service_role;

REVOKE ALL ON FUNCTION public.create_event_with_links(
  jsonb, jsonb, jsonb, jsonb, uuid
) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_event_with_links(
  jsonb, jsonb, jsonb, jsonb, uuid
) TO service_role;

REVOKE ALL ON FUNCTION public.record_manual_payment(
  uuid, uuid, public.payment_type, public.currency_code, numeric, date,
  public.payment_method, text, text, uuid
) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_manual_payment(
  uuid, uuid, public.payment_type, public.currency_code, numeric, date,
  public.payment_method, text, text, uuid
) TO service_role;

-- ---------------------------------------------------------------------------
-- 2. Force CRM/Ops table mutations through Hono backend (service_role)
-- ---------------------------------------------------------------------------
REVOKE INSERT, UPDATE, DELETE ON
  public.clients,
  public.enquiries,
  public.bookings,
  public.events,
  public.tasks
FROM PUBLIC, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 3. Tighten staff_profiles_read, spaces writes, and space_booking_requests cap
-- ---------------------------------------------------------------------------
DROP POLICY IF EXISTS staff_profiles_read ON public.staff_profiles;
CREATE POLICY staff_profiles_read ON public.staff_profiles
  FOR SELECT TO authenticated
  USING (
    id = auth.uid()
    OR (public.current_staff_active() AND deleted_at IS NULL)
  );

DROP POLICY IF EXISTS spaces_staff_insert ON public.spaces;
CREATE POLICY spaces_staff_insert ON public.spaces
  FOR INSERT TO authenticated
  WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS spaces_staff_update ON public.spaces;
CREATE POLICY spaces_staff_update ON public.spaces
  FOR UPDATE TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS space_requests_client_insert ON public.space_booking_requests;
CREATE POLICY space_requests_client_insert ON public.space_booking_requests
  FOR INSERT TO authenticated
  WITH CHECK (
    client_id = auth.uid()
    AND status = 'new'
    AND requested_date >= CURRENT_DATE
    AND (
      SELECT count(*)
      FROM public.space_booking_requests r
      WHERE r.client_id = auth.uid()
        AND r.status = 'new'
    ) < 5
    AND EXISTS (
      SELECT 1
      FROM public.spaces s
      WHERE s.id = space_id
        AND s.is_active
        AND requested_date BETWEEN s.available_from AND s.available_until
        AND NOT (requested_date = ANY (s.unavailable_dates))
    )
  );
