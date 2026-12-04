-- Phase 1 / Milestone 1.2: Row Level Security (RLS), Helper Functions, Immutability Triggers, Storage Buckets & Realtime

SET search_path = public, extensions;

-- ---------------------------------------------------------------------------
-- 1. Default-Deny & Enable RLS on Every Table
-- ---------------------------------------------------------------------------
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM anon, authenticated;

ALTER TABLE public.studio_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.staff_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.roles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.permissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.role_permissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.staff_roles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.staff_invitations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.clients ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.enquiries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bookings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.booking_notes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.booking_timeline ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.staff_assignments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.vendors ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.event_vendors ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.task_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.gallery_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.idempotency_keys ENABLE ROW LEVEL SECURITY;

-- Explicit minimal table privileges (RLS policies still govern every row)
GRANT SELECT ON public.gallery_items TO anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON
  public.studio_settings,
  public.staff_profiles,
  public.clients,
  public.enquiries,
  public.bookings,
  public.booking_notes,
  public.booking_timeline,
  public.events,
  public.staff_assignments,
  public.vendors,
  public.event_vendors,
  public.tasks,
  public.task_logs,
  public.notifications,
  public.gallery_items
TO authenticated;

GRANT SELECT ON
  public.roles,
  public.permissions,
  public.role_permissions,
  public.staff_roles,
  public.staff_invitations,
  public.payments,
  public.audit_logs,
  public.booking_financial_summary
TO authenticated;

-- ---------------------------------------------------------------------------
-- 2. Security-Definer RLS Scope Helper Functions
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.current_staff_active()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.staff_profiles sp
    WHERE sp.id = auth.uid()
      AND sp.status = 'active'
      AND sp.deleted_at IS NULL
  );
$$;

CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.staff_profiles sp
    WHERE sp.id = auth.uid()
      AND sp.role_tier = 'admin'
      AND sp.status = 'active'
      AND sp.deleted_at IS NULL
  );
$$;

CREATE OR REPLACE FUNCTION public.has_permission(p_perm_key text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT public.is_admin() OR (
    public.current_staff_active() AND EXISTS (
      SELECT 1
      FROM public.staff_roles sr
      JOIN public.role_permissions rp ON rp.role_id = sr.role_id
      JOIN public.permissions p ON p.id = rp.permission_id
      WHERE sr.staff_id = auth.uid()
        AND (p.key = '*' OR p.key = p_perm_key)
    )
  );
$$;

CREATE OR REPLACE FUNCTION public.has_event_access(p_event_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT public.is_admin() OR (
    public.current_staff_active() AND EXISTS (
      SELECT 1
      FROM public.staff_assignments sa
      JOIN public.events e ON e.id = sa.event_id
      WHERE sa.event_id = p_event_id
        AND sa.staff_id = auth.uid()
        AND sa.deleted_at IS NULL
        AND e.deleted_at IS NULL
    )
  );
$$;

CREATE OR REPLACE FUNCTION public.has_booking_access(p_booking_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT public.is_admin() OR (
    public.current_staff_active() AND EXISTS (
      SELECT 1
      FROM public.bookings b
      WHERE b.id = p_booking_id
        AND b.deleted_at IS NULL
        AND b.status <> 'archived'
        AND (
          b.assigned_coordinator_id = auth.uid()
          OR EXISTS (
            SELECT 1
            FROM public.events e
            JOIN public.staff_assignments sa ON sa.event_id = e.id
            WHERE e.booking_id = b.id
              AND e.deleted_at IS NULL
              AND sa.staff_id = auth.uid()
              AND sa.deleted_at IS NULL
          )
        )
    )
  );
$$;

CREATE OR REPLACE FUNCTION public.has_enquiry_access(p_enquiry_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT public.is_admin() OR (
    public.current_staff_active() AND EXISTS (
      SELECT 1
      FROM public.enquiries enq
      WHERE enq.id = p_enquiry_id
        AND enq.deleted_at IS NULL
        AND (
          enq.assigned_coordinator_id = auth.uid()
          OR (
            enq.converted_booking_id IS NOT NULL
            AND public.has_booking_access(enq.converted_booking_id)
          )
        )
    )
  );
$$;

CREATE OR REPLACE FUNCTION public.has_client_access(p_client_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT public.is_admin() OR (
    public.current_staff_active() AND (
      EXISTS (
        SELECT 1 FROM public.bookings b
        WHERE b.client_id = p_client_id
          AND public.has_booking_access(b.id)
      )
      OR EXISTS (
        SELECT 1 FROM public.enquiries enq
        WHERE enq.client_id = p_client_id
          AND public.has_enquiry_access(enq.id)
      )
      OR EXISTS (
        SELECT 1 FROM public.events e
        WHERE e.client_id = p_client_id
          AND public.has_event_access(e.id)
      )
    )
  );
$$;

-- ---------------------------------------------------------------------------
-- 3. Immutability & Privilege-Escalation Prevention Triggers
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.prevent_audit_mutation()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  RAISE EXCEPTION 'audit_logs is immutable and cannot be updated or deleted'
    USING ERRCODE = '42501';
END;
$$;

CREATE TRIGGER trg_audit_logs_immutable
  BEFORE UPDATE OR DELETE ON public.audit_logs
  FOR EACH ROW EXECUTE FUNCTION public.prevent_audit_mutation();

CREATE OR REPLACE FUNCTION public.protect_payment_ledger()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'payments ledger rows cannot be deleted; record a refund entry instead'
      USING ERRCODE = '42501';
  END IF;

  IF NEW.payment_code IS DISTINCT FROM OLD.payment_code
    OR NEW.receipt_code IS DISTINCT FROM OLD.receipt_code
    OR NEW.booking_id IS DISTINCT FROM OLD.booking_id
    OR NEW.event_id IS DISTINCT FROM OLD.event_id
    OR NEW.client_id IS DISTINCT FROM OLD.client_id
    OR NEW.payment_type IS DISTINCT FROM OLD.payment_type
    OR NEW.currency IS DISTINCT FROM OLD.currency
    OR NEW.amount IS DISTINCT FROM OLD.amount
    OR NEW.payment_date IS DISTINCT FROM OLD.payment_date
    OR NEW.payment_method IS DISTINCT FROM OLD.payment_method
    OR NEW.recorded_by IS DISTINCT FROM OLD.recorded_by
  THEN
    RAISE EXCEPTION 'immutable financial fields on payments cannot be modified'
      USING ERRCODE = '42501';
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_payments_protect_ledger
  BEFORE UPDATE OR DELETE ON public.payments
  FOR EACH ROW EXECUTE FUNCTION public.protect_payment_ledger();

CREATE OR REPLACE FUNCTION public.protect_staff_profile_privileged_columns()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  v_jwt_role text;
BEGIN
  v_jwt_role := COALESCE(current_setting('request.jwt.claim.role', true), '');
  IF v_jwt_role = 'service_role' OR current_user IN ('postgres', 'supabase_admin') THEN
    RETURN NEW;
  END IF;

  IF NOT public.is_admin() THEN
    IF NEW.role_tier IS DISTINCT FROM OLD.role_tier
      OR NEW.status IS DISTINCT FROM OLD.status
      OR NEW.staff_code IS DISTINCT FROM OLD.staff_code
      OR NEW.must_change_password IS DISTINCT FROM OLD.must_change_password
      OR NEW.joined_at IS DISTINCT FROM OLD.joined_at
      OR NEW.deleted_at IS DISTINCT FROM OLD.deleted_at
      OR NEW.email IS DISTINCT FROM OLD.email
    THEN
      RAISE EXCEPTION 'staff members cannot modify protected role, status, or identity columns'
        USING ERRCODE = '42501';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_staff_profiles_protect_columns
  BEFORE UPDATE ON public.staff_profiles
  FOR EACH ROW EXECUTE FUNCTION public.protect_staff_profile_privileged_columns();

-- ---------------------------------------------------------------------------
-- 4. Table RLS Policies
-- ---------------------------------------------------------------------------

-- studio_settings
CREATE POLICY studio_settings_read ON public.studio_settings
  FOR SELECT TO authenticated USING (public.current_staff_active());
CREATE POLICY studio_settings_admin_write ON public.studio_settings
  FOR ALL TO authenticated USING (public.is_admin()) WITH CHECK (public.is_admin());

-- staff_profiles
CREATE POLICY staff_profiles_read ON public.staff_profiles
  FOR SELECT TO authenticated
  USING (public.is_admin() OR (id = auth.uid() AND deleted_at IS NULL) OR public.current_staff_active());
CREATE POLICY staff_profiles_self_update ON public.staff_profiles
  FOR UPDATE TO authenticated
  USING (public.is_admin() OR (id = auth.uid() AND public.current_staff_active()))
  WITH CHECK (public.is_admin() OR (id = auth.uid() AND public.current_staff_active()));
CREATE POLICY staff_profiles_admin_insert_delete ON public.staff_profiles
  FOR INSERT TO authenticated WITH CHECK (public.is_admin());

-- roles, permissions, role_permissions, staff_roles (read-only via PostgREST for active staff)
CREATE POLICY roles_read ON public.roles FOR SELECT TO authenticated USING (public.current_staff_active());
CREATE POLICY permissions_read ON public.permissions FOR SELECT TO authenticated USING (public.current_staff_active());
CREATE POLICY role_permissions_read ON public.role_permissions FOR SELECT TO authenticated USING (public.current_staff_active());
CREATE POLICY staff_roles_read ON public.staff_roles FOR SELECT TO authenticated USING (public.is_admin() OR staff_id = auth.uid());

-- staff_invitations (Admin read only; writes via backend service_role)
CREATE POLICY staff_invitations_admin_read ON public.staff_invitations
  FOR SELECT TO authenticated USING (public.is_admin());

-- clients
CREATE POLICY clients_select ON public.clients
  FOR SELECT TO authenticated
  USING (deleted_at IS NULL AND public.has_client_access(id));
CREATE POLICY clients_admin_insert ON public.clients
  FOR INSERT TO authenticated
  WITH CHECK (public.is_admin() OR public.has_permission('client:create'));
CREATE POLICY clients_update ON public.clients
  FOR UPDATE TO authenticated
  USING (deleted_at IS NULL AND (public.is_admin() OR (public.has_client_access(id) AND public.has_permission('client:update_notes'))))
  WITH CHECK (public.is_admin() OR (public.has_client_access(id) AND public.has_permission('client:update_notes')));
CREATE POLICY clients_admin_delete ON public.clients
  FOR DELETE TO authenticated USING (public.is_admin());

-- enquiries
CREATE POLICY enquiries_select ON public.enquiries
  FOR SELECT TO authenticated
  USING (deleted_at IS NULL AND public.has_enquiry_access(id));
CREATE POLICY enquiries_admin_insert ON public.enquiries
  FOR INSERT TO authenticated
  WITH CHECK (public.is_admin() OR public.has_permission('enquiry:create'));
CREATE POLICY enquiries_update ON public.enquiries
  FOR UPDATE TO authenticated
  USING (deleted_at IS NULL AND public.has_enquiry_access(id))
  WITH CHECK (public.is_admin() OR public.has_enquiry_access(id));

-- bookings
CREATE POLICY bookings_select ON public.bookings
  FOR SELECT TO authenticated
  USING (deleted_at IS NULL AND public.has_booking_access(id));
CREATE POLICY bookings_admin_insert ON public.bookings
  FOR INSERT TO authenticated WITH CHECK (public.is_admin());
CREATE POLICY bookings_update ON public.bookings
  FOR UPDATE TO authenticated
  USING (deleted_at IS NULL AND public.has_booking_access(id))
  WITH CHECK (public.is_admin() OR public.has_booking_access(id));

-- booking_notes & booking_timeline
CREATE POLICY booking_notes_select ON public.booking_notes
  FOR SELECT TO authenticated USING (public.has_booking_access(booking_id));
CREATE POLICY booking_notes_insert ON public.booking_notes
  FOR INSERT TO authenticated WITH CHECK (public.has_booking_access(booking_id));
CREATE POLICY booking_notes_update ON public.booking_notes
  FOR UPDATE TO authenticated USING (public.is_admin() OR (author_id = auth.uid() AND public.has_booking_access(booking_id)));

CREATE POLICY booking_timeline_select ON public.booking_timeline
  FOR SELECT TO authenticated USING (public.has_booking_access(booking_id));
CREATE POLICY booking_timeline_admin_insert ON public.booking_timeline
  FOR INSERT TO authenticated WITH CHECK (public.is_admin() OR public.has_booking_access(booking_id));

-- events
CREATE POLICY events_select ON public.events
  FOR SELECT TO authenticated
  USING (deleted_at IS NULL AND public.has_event_access(id));
CREATE POLICY events_admin_insert ON public.events
  FOR INSERT TO authenticated WITH CHECK (public.is_admin());
CREATE POLICY events_update ON public.events
  FOR UPDATE TO authenticated
  USING (deleted_at IS NULL AND public.has_event_access(id))
  WITH CHECK (public.is_admin() OR public.has_event_access(id));

-- staff_assignments
CREATE POLICY staff_assignments_select ON public.staff_assignments
  FOR SELECT TO authenticated
  USING (deleted_at IS NULL AND (public.is_admin() OR staff_id = auth.uid() OR public.has_event_access(event_id)));
CREATE POLICY staff_assignments_admin_write ON public.staff_assignments
  FOR ALL TO authenticated USING (public.is_admin()) WITH CHECK (public.is_admin());

-- vendors & event_vendors
CREATE POLICY vendors_select ON public.vendors
  FOR SELECT TO authenticated
  USING (
    deleted_at IS NULL AND (
      public.is_admin()
      OR (
        public.current_staff_active() AND EXISTS (
          SELECT 1 FROM public.event_vendors ev
          WHERE ev.vendor_id = vendors.id
            AND public.has_event_access(ev.event_id)
        )
      )
    )
  );
CREATE POLICY vendors_admin_write ON public.vendors
  FOR ALL TO authenticated USING (public.is_admin()) WITH CHECK (public.is_admin());

CREATE POLICY event_vendors_select ON public.event_vendors
  FOR SELECT TO authenticated USING (public.has_event_access(event_id));
CREATE POLICY event_vendors_admin_write ON public.event_vendors
  FOR ALL TO authenticated USING (public.is_admin()) WITH CHECK (public.is_admin());

-- payments (Strictly Admin read via RLS; all writes via RPC/service_role)
CREATE POLICY payments_admin_select ON public.payments
  FOR SELECT TO authenticated USING (public.is_admin());

-- tasks & task_logs
CREATE POLICY tasks_select ON public.tasks
  FOR SELECT TO authenticated
  USING (
    deleted_at IS NULL AND (
      public.is_admin()
      OR (public.current_staff_active() AND (assigned_to = auth.uid() OR public.has_event_access(event_id)))
    )
  );
CREATE POLICY tasks_admin_insert ON public.tasks
  FOR INSERT TO authenticated WITH CHECK (public.is_admin());
CREATE POLICY tasks_update ON public.tasks
  FOR UPDATE TO authenticated
  USING (
    deleted_at IS NULL AND (
      public.is_admin()
      OR (public.current_staff_active() AND assigned_to = auth.uid())
    )
  )
  WITH CHECK (
    public.is_admin()
    OR (public.current_staff_active() AND assigned_to = auth.uid())
  );

CREATE POLICY task_logs_select ON public.task_logs
  FOR SELECT TO authenticated
  USING (
    public.is_admin() OR EXISTS (
      SELECT 1 FROM public.tasks t
      WHERE t.id = task_logs.task_id
        AND t.deleted_at IS NULL
        AND (t.assigned_to = auth.uid() OR public.has_event_access(t.event_id))
    )
  );
CREATE POLICY task_logs_insert ON public.task_logs
  FOR INSERT TO authenticated
  WITH CHECK (
    public.is_admin() OR EXISTS (
      SELECT 1 FROM public.tasks t
      WHERE t.id = task_logs.task_id
        AND t.deleted_at IS NULL
        AND t.assigned_to = auth.uid()
    )
  );

-- notifications
CREATE POLICY notifications_select_own ON public.notifications
  FOR SELECT TO authenticated
  USING (public.current_staff_active() AND recipient_id = auth.uid());
CREATE POLICY notifications_update_own ON public.notifications
  FOR UPDATE TO authenticated
  USING (public.current_staff_active() AND recipient_id = auth.uid())
  WITH CHECK (public.current_staff_active() AND recipient_id = auth.uid());

-- audit_logs (Admin read only)
CREATE POLICY audit_logs_admin_select ON public.audit_logs
  FOR SELECT TO authenticated USING (public.is_admin());

-- gallery_items
CREATE POLICY gallery_items_public_read ON public.gallery_items
  FOR SELECT TO anon, authenticated
  USING (is_published = true OR public.is_admin());
CREATE POLICY gallery_items_admin_write ON public.gallery_items
  FOR ALL TO authenticated USING (public.is_admin()) WITH CHECK (public.is_admin());

-- ---------------------------------------------------------------------------
-- 5. Storage Buckets & Storage Object RLS
-- ---------------------------------------------------------------------------
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES
  ('avatars', 'avatars', false, 2097152, ARRAY['image/jpeg', 'image/png', 'image/webp']),
  ('public-gallery', 'public-gallery', true, 8388608, ARRAY['image/jpeg', 'image/png', 'image/webp']),
  ('exports', 'exports', false, 26214400, ARRAY['text/csv', 'application/pdf'])
ON CONFLICT (id) DO NOTHING;

CREATE POLICY storage_avatars_select ON storage.objects
  FOR SELECT TO authenticated
  USING (bucket_id = 'avatars' AND public.current_staff_active());

CREATE POLICY storage_avatars_owner_write ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'avatars'
    AND public.current_staff_active()
    AND (storage.foldername(name))[1] = auth.uid()::text
  );

CREATE POLICY storage_avatars_owner_update ON storage.objects
  FOR UPDATE TO authenticated
  USING (
    bucket_id = 'avatars'
    AND public.current_staff_active()
    AND (storage.foldername(name))[1] = auth.uid()::text
  );

CREATE POLICY storage_avatars_owner_delete ON storage.objects
  FOR DELETE TO authenticated
  USING (
    bucket_id = 'avatars'
    AND public.current_staff_active()
    AND (storage.foldername(name))[1] = auth.uid()::text
  );

CREATE POLICY storage_public_gallery_read ON storage.objects
  FOR SELECT TO anon, authenticated
  USING (bucket_id = 'public-gallery');

CREATE POLICY storage_public_gallery_admin_write ON storage.objects
  FOR ALL TO authenticated
  USING (bucket_id = 'public-gallery' AND public.is_admin())
  WITH CHECK (bucket_id = 'public-gallery' AND public.is_admin());

CREATE POLICY storage_exports_owner_read ON storage.objects
  FOR SELECT TO authenticated
  USING (
    bucket_id = 'exports'
    AND (
      public.is_admin()
      OR ((storage.foldername(name))[1] = auth.uid()::text AND public.current_staff_active())
    )
  );

-- ---------------------------------------------------------------------------
-- 6. Supabase Realtime Publication for Notifications
-- ---------------------------------------------------------------------------
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    BEGIN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.notifications;
    EXCEPTION
      WHEN duplicate_object THEN NULL;
    END;
  END IF;
END;
$$;
