-- Client accounts and venue-space requests.

CREATE TABLE public.customer_profiles (
  id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  full_name text NOT NULL,
  email text NOT NULL,
  phone text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.spaces (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL CHECK (length(trim(name)) BETWEEN 2 AND 160),
  price numeric(12, 2) NOT NULL CHECK (price >= 0),
  currency public.currency_code NOT NULL DEFAULT 'USD',
  available_from date NOT NULL,
  available_until date NOT NULL,
  unavailable_dates date[] NOT NULL DEFAULT '{}',
  is_active boolean NOT NULL DEFAULT true,
  created_by uuid REFERENCES public.staff_profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT spaces_valid_availability_range CHECK (available_until >= available_from)
);

CREATE TABLE public.space_booking_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id uuid NOT NULL REFERENCES public.customer_profiles(id) ON DELETE CASCADE,
  space_id uuid NOT NULL REFERENCES public.spaces(id) ON DELETE RESTRICT,
  requested_date date NOT NULL,
  event_notes text NOT NULL DEFAULT '' CHECK (length(event_notes) <= 2000),
  status text NOT NULL DEFAULT 'new'
    CHECK (status IN ('new', 'reviewing', 'approved', 'declined')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_spaces_active ON public.spaces (is_active, name);
CREATE INDEX idx_space_requests_client ON public.space_booking_requests (client_id, created_at DESC);
CREATE INDEX idx_space_requests_staff ON public.space_booking_requests (status, created_at DESC);

CREATE OR REPLACE FUNCTION public.create_customer_profile_for_signup()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.raw_user_meta_data ->> 'account_type' = 'client' THEN
    INSERT INTO public.customer_profiles (id, full_name, email, phone)
    VALUES (
      NEW.id,
      COALESCE(NULLIF(trim(NEW.raw_user_meta_data ->> 'full_name'), ''), 'Client'),
      COALESCE(NEW.email, ''),
      NULLIF(trim(NEW.raw_user_meta_data ->> 'phone'), '')
    )
    ON CONFLICT (id) DO UPDATE
      SET full_name = EXCLUDED.full_name,
          email = EXCLUDED.email,
          phone = EXCLUDED.phone,
          updated_at = now();
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_auth_user_create_customer_profile
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.create_customer_profile_for_signup();

CREATE OR REPLACE FUNCTION public.protect_space_staff_updates()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF NOT public.is_admin() AND (
    NEW.name IS DISTINCT FROM OLD.name
    OR NEW.is_active IS DISTINCT FROM OLD.is_active
    OR NEW.created_by IS DISTINCT FROM OLD.created_by
  ) THEN
    RAISE EXCEPTION 'Only administrators may change a space name or active status'
      USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_spaces_protect_staff_updates
  BEFORE UPDATE ON public.spaces
  FOR EACH ROW EXECUTE FUNCTION public.protect_space_staff_updates();

CREATE TRIGGER trg_customer_profiles_updated_at
  BEFORE UPDATE ON public.customer_profiles
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
CREATE TRIGGER trg_spaces_updated_at
  BEFORE UPDATE ON public.spaces
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
CREATE TRIGGER trg_space_booking_requests_updated_at
  BEFORE UPDATE ON public.space_booking_requests
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.customer_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.spaces ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.space_booking_requests ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.customer_profiles, public.spaces, public.space_booking_requests
  FROM anon, authenticated;

GRANT SELECT, UPDATE (full_name, phone)
  ON public.customer_profiles TO authenticated;
GRANT SELECT ON public.spaces TO anon, authenticated;
GRANT INSERT, UPDATE, DELETE ON public.spaces TO authenticated;
GRANT SELECT, INSERT, UPDATE (status)
  ON public.space_booking_requests TO authenticated;

CREATE POLICY customer_profiles_owner_or_staff_read
  ON public.customer_profiles
  FOR SELECT TO authenticated
  USING (id = auth.uid() OR public.current_staff_active());

CREATE POLICY customer_profiles_owner_update
  ON public.customer_profiles
  FOR UPDATE TO authenticated
  USING (id = auth.uid())
  WITH CHECK (id = auth.uid());

CREATE POLICY spaces_public_read
  ON public.spaces
  FOR SELECT TO anon, authenticated
  USING (is_active OR public.current_staff_active());

CREATE POLICY spaces_staff_insert
  ON public.spaces
  FOR INSERT TO authenticated
  WITH CHECK (public.current_staff_active());

CREATE POLICY spaces_staff_update
  ON public.spaces
  FOR UPDATE TO authenticated
  USING (public.current_staff_active())
  WITH CHECK (public.current_staff_active());

CREATE POLICY spaces_admin_delete
  ON public.spaces
  FOR DELETE TO authenticated
  USING (public.is_admin());

CREATE POLICY space_requests_owner_or_staff_read
  ON public.space_booking_requests
  FOR SELECT TO authenticated
  USING (client_id = auth.uid() OR public.current_staff_active());

CREATE POLICY space_requests_client_insert
  ON public.space_booking_requests
  FOR INSERT TO authenticated
  WITH CHECK (
    client_id = auth.uid()
    AND status = 'new'
    AND requested_date >= CURRENT_DATE
    AND EXISTS (
      SELECT 1
      FROM public.spaces s
      WHERE s.id = space_id
        AND s.is_active
        AND requested_date BETWEEN s.available_from AND s.available_until
        AND NOT (requested_date = ANY (s.unavailable_dates))
    )
  );

CREATE POLICY space_requests_staff_update
  ON public.space_booking_requests
  FOR UPDATE TO authenticated
  USING (public.current_staff_active())
  WITH CHECK (public.current_staff_active());
