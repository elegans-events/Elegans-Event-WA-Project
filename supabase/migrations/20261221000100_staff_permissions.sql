ALTER TABLE public.permissions ENABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS public.staff_permissions (
  staff_id uuid NOT NULL REFERENCES public.staff_profiles(id) ON DELETE CASCADE,
  permission_id uuid NOT NULL REFERENCES public.permissions(id) ON DELETE CASCADE,
  assigned_by uuid REFERENCES public.staff_profiles(id) ON DELETE SET NULL,
  assigned_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (staff_id, permission_id)
);

ALTER TABLE public.staff_permissions ENABLE ROW LEVEL SECURITY;

INSERT INTO public.permissions (key, description)
VALUES
  ('calendar:read', 'View the staff calendar'),
  ('notification:read', 'View staff notifications')
ON CONFLICT (key) DO NOTHING;

DROP POLICY IF EXISTS staff_permissions_admin_manage ON public.staff_permissions;
CREATE POLICY staff_permissions_admin_manage ON public.staff_permissions
  FOR ALL TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());
