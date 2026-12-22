-- Phase 1 / Milestone 1.1: Extensions, Custom Enums, Sequences, Core Tables, Views & Indexes
-- Target: Supabase PostgreSQL 17 (Cloud & CLI compatible)

SET search_path = public, extensions;

-- ---------------------------------------------------------------------------
-- 1. Required Extensions (installed into Supabase `extensions` schema)
-- ---------------------------------------------------------------------------
CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA extensions;
CREATE EXTENSION IF NOT EXISTS pg_trgm WITH SCHEMA extensions;
CREATE EXTENSION IF NOT EXISTS btree_gist WITH SCHEMA extensions;

-- ---------------------------------------------------------------------------
-- 2. Canonical Custom PostgreSQL Enums
-- ---------------------------------------------------------------------------
CREATE TYPE public.system_role_tier AS ENUM ('admin', 'coordinator');

CREATE TYPE public.staff_account_status AS ENUM (
  'pending_invite',
  'active',
  'suspended',
  'archived'
);

CREATE TYPE public.currency_code AS ENUM ('USD', 'EUR', 'GBP');

CREATE TYPE public.booking_lifecycle_status AS ENUM (
  'new_enquiry',
  'awaiting_response',
  'proposal_sent',
  'awaiting_deposit',
  'confirmed',
  'ready_for_setup',
  'in_progress',
  'completed',
  'cancelled',
  'refunded',
  'archived'
);

CREATE TYPE public.event_status AS ENUM (
  'in_planning',
  'confirmed',
  'in_progress',
  'completed',
  'cancelled'
);

CREATE TYPE public.vendor_category AS ENUM (
  'catering_food',
  'floral_decor',
  'lighting_sound',
  'photography_video',
  'venue_marquee',
  'other'
);

CREATE TYPE public.event_vendor_status AS ENUM (
  'pending_quote',
  'confirmed',
  'cancelled'
);

CREATE TYPE public.payment_type AS ENUM (
  'deposit',
  'additional_payment',
  'refund'
);

CREATE TYPE public.payment_method AS ENUM (
  'bank_transfer',
  'online_deposit',
  'cheque',
  'cash'
);

CREATE TYPE public.task_priority AS ENUM ('low', 'medium', 'high');

CREATE TYPE public.task_status AS ENUM ('pending', 'in_progress', 'completed');

CREATE TYPE public.assignment_access_tier AS ENUM (
  'assigned_lead',
  'co_lead',
  'support'
);

CREATE TYPE public.notification_category AS ENUM (
  'new_enquiry',
  'client_created',
  'booking_updated',
  'booking_status_changed',
  'event_updated',
  'task_assigned',
  'task_updated',
  'payment_recorded',
  'staff_invited'
);

CREATE TYPE public.gallery_category AS ENUM (
  'weddings',
  'corporate',
  'occasions',
  'birthdays',
  'anniversaries',
  'fundraisers',
  'galas',
  'themed_parties'
);

-- ---------------------------------------------------------------------------
-- 3. Sequences & Human-Readable Code Generators
-- ---------------------------------------------------------------------------
CREATE SEQUENCE public.seq_staff_code START WITH 100;
CREATE SEQUENCE public.seq_client_code START WITH 1001;
CREATE SEQUENCE public.seq_enquiry_code START WITH 500;
CREATE SEQUENCE public.seq_booking_code START WITH 100;
CREATE SEQUENCE public.seq_event_code START WITH 100;
CREATE SEQUENCE public.seq_vendor_code START WITH 100;
CREATE SEQUENCE public.seq_payment_code START WITH 2100;
CREATE SEQUENCE public.seq_receipt_code START WITH 900;
CREATE SEQUENCE public.seq_task_code START WITH 1100;

CREATE OR REPLACE FUNCTION public.generate_prefixed_code(
  p_seq_name regclass,
  p_prefix text,
  p_include_year boolean DEFAULT false,
  p_pad_width integer DEFAULT 3
)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_next bigint;
  v_year text;
BEGIN
  v_next := nextval(p_seq_name);
  IF p_include_year THEN
    v_year := to_char(timezone('UTC', now()), 'YYYY');
    RETURN p_prefix || '-' || v_year || '-' || lpad(v_next::text, p_pad_width, '0');
  END IF;
  RETURN p_prefix || '-' || lpad(v_next::text, p_pad_width, '0');
END;
$$;

CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

-- ---------------------------------------------------------------------------
-- 4. Core Tables
-- ---------------------------------------------------------------------------

-- 4.1 Studio Settings (Canonical singleton configuration)
CREATE TABLE public.studio_settings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  singleton_key boolean NOT NULL DEFAULT true UNIQUE CHECK (singleton_key = true),
  studio_name text NOT NULL DEFAULT 'Élégans Events',
  studio_version text NOT NULL DEFAULT 'v2.4',
  office_label text NOT NULL DEFAULT 'United States · Luxury Events',
  default_currency public.currency_code NOT NULL DEFAULT 'USD',
  timezone text NOT NULL DEFAULT 'America/New_York',
  support_email text NOT NULL DEFAULT 'support@elegansevents.com',
  concierge_email text NOT NULL DEFAULT 'concierge@elegansevents.com',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- 4.2 Staff Profiles (1:1 with auth.users)
CREATE TABLE public.staff_profiles (
  id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  staff_code text NOT NULL UNIQUE DEFAULT public.generate_prefixed_code('public.seq_staff_code', 'STF', false, 3),
  email text NOT NULL UNIQUE,
  full_name text NOT NULL,
  specialty_title text NOT NULL DEFAULT 'Event Coordinator',
  phone text,
  avatar_url text,
  role_tier public.system_role_tier NOT NULL DEFAULT 'coordinator',
  status public.staff_account_status NOT NULL DEFAULT 'active',
  must_change_password boolean NOT NULL DEFAULT false,
  notify_booking_updates boolean NOT NULL DEFAULT true,
  notify_payment_alerts boolean NOT NULL DEFAULT false,
  notify_task_reminders boolean NOT NULL DEFAULT true,
  last_password_change_at timestamptz NOT NULL DEFAULT now(),
  last_active_at timestamptz,
  joined_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- 4.3 RBAC Matrix
CREATE TABLE public.roles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug text NOT NULL UNIQUE,
  name text NOT NULL UNIQUE,
  role_tier public.system_role_tier NOT NULL,
  description text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.permissions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  key text NOT NULL UNIQUE,
  description text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.role_permissions (
  role_id uuid NOT NULL REFERENCES public.roles(id) ON DELETE CASCADE,
  permission_id uuid NOT NULL REFERENCES public.permissions(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (role_id, permission_id)
);

CREATE TABLE public.staff_roles (
  staff_id uuid NOT NULL REFERENCES public.staff_profiles(id) ON DELETE CASCADE,
  role_id uuid NOT NULL REFERENCES public.roles(id) ON DELETE CASCADE,
  assigned_by uuid REFERENCES public.staff_profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (staff_id, role_id)
);

-- 4.4 Staff Invitations
CREATE TABLE public.staff_invitations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email text NOT NULL,
  full_name text NOT NULL,
  specialty_title text NOT NULL DEFAULT 'Event Coordinator',
  role_tier public.system_role_tier NOT NULL DEFAULT 'coordinator',
  token_hash text NOT NULL UNIQUE,
  invited_by uuid NOT NULL REFERENCES public.staff_profiles(id) ON DELETE RESTRICT,
  staff_profile_id uuid REFERENCES public.staff_profiles(id) ON DELETE SET NULL,
  expires_at timestamptz NOT NULL,
  accepted_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- 4.5 Clients
CREATE TABLE public.clients (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  client_code text NOT NULL UNIQUE DEFAULT public.generate_prefixed_code('public.seq_client_code', 'CL', false, 4),
  full_name text NOT NULL,
  email text NOT NULL,
  phone text NOT NULL,
  address text,
  area text,
  notes varchar(400),
  is_vip boolean NOT NULL DEFAULT false,
  created_by uuid REFERENCES public.staff_profiles(id) ON DELETE SET NULL,
  deleted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- 4.6 Enquiries
CREATE TABLE public.enquiries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  enquiry_code text NOT NULL UNIQUE DEFAULT public.generate_prefixed_code('public.seq_enquiry_code', 'ENQ', true, 3),
  source text NOT NULL CHECK (source IN ('public_web', 'internal_portal')),
  client_id uuid REFERENCES public.clients(id) ON DELETE SET NULL,
  contact_name text NOT NULL,
  contact_email text NOT NULL,
  contact_phone text NOT NULL,
  event_type text NOT NULL,
  preferred_event_date date,
  is_date_tbd boolean NOT NULL DEFAULT false,
  event_information text NOT NULL,
  relevant_notes varchar(400),
  status public.booking_lifecycle_status NOT NULL DEFAULT 'new_enquiry',
  assigned_coordinator_id uuid REFERENCES public.staff_profiles(id) ON DELETE SET NULL,
  converted_booking_id uuid,
  created_by uuid REFERENCES public.staff_profiles(id) ON DELETE SET NULL,
  deleted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- 4.7 Bookings
CREATE TABLE public.bookings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_code text NOT NULL UNIQUE DEFAULT public.generate_prefixed_code('public.seq_booking_code', 'BK', true, 3),
  reference_id text NOT NULL UNIQUE DEFAULT '',
  contract_code text,
  enquiry_id uuid REFERENCES public.enquiries(id) ON DELETE SET NULL,
  client_id uuid NOT NULL REFERENCES public.clients(id) ON DELETE RESTRICT,
  assigned_coordinator_id uuid REFERENCES public.staff_profiles(id) ON DELETE SET NULL,
  title text NOT NULL,
  event_type text NOT NULL,
  booking_package text,
  event_date date,
  start_time time,
  end_time time,
  setup_window text,
  venue text,
  area text,
  estimated_guests integer CHECK (estimated_guests IS NULL OR estimated_guests >= 0),
  catering_partner text,
  floor_lead_summary text,
  setup_details text,
  notes text,
  readiness_checklist jsonb NOT NULL DEFAULT '[]'::jsonb,
  status public.booking_lifecycle_status NOT NULL DEFAULT 'awaiting_deposit',
  currency public.currency_code NOT NULL DEFAULT 'USD',
  agreed_amount numeric(12, 2) NOT NULL DEFAULT 0 CHECK (agreed_amount >= 0),
  payment_term text,
  balance_due_date date,
  created_by uuid REFERENCES public.staff_profiles(id) ON DELETE SET NULL,
  deleted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.enquiries
  ADD CONSTRAINT enquiries_converted_booking_fk
  FOREIGN KEY (converted_booking_id)
  REFERENCES public.bookings(id)
  ON DELETE SET NULL;

CREATE OR REPLACE FUNCTION public.populate_booking_reference_id()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF NEW.reference_id IS NULL OR NEW.reference_id = '' THEN
    IF NEW.booking_code ~ '^BK-\d{4}-\d+$' THEN
      NEW.reference_id := 'ELG-' || split_part(NEW.booking_code, '-', 3) || '-' || split_part(NEW.booking_code, '-', 2);
    ELSE
      NEW.reference_id := 'ELG-' || NEW.booking_code;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_bookings_populate_reference_id
  BEFORE INSERT ON public.bookings
  FOR EACH ROW EXECUTE FUNCTION public.populate_booking_reference_id();

-- 4.8 Booking Notes & Timeline
CREATE TABLE public.booking_notes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id uuid NOT NULL REFERENCES public.bookings(id) ON DELETE CASCADE,
  author_id uuid REFERENCES public.staff_profiles(id) ON DELETE SET NULL,
  title text NOT NULL DEFAULT 'Coordination Note',
  body text NOT NULL,
  is_staff_note boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.booking_timeline (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id uuid NOT NULL REFERENCES public.bookings(id) ON DELETE CASCADE,
  actor_id uuid REFERENCES public.staff_profiles(id) ON DELETE SET NULL,
  event_kind text NOT NULL,
  title text NOT NULL,
  description text,
  from_status public.booking_lifecycle_status,
  to_status public.booking_lifecycle_status,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- 4.9 Events (1 Booking -> Many Events)
CREATE TABLE public.events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_code text NOT NULL UNIQUE DEFAULT public.generate_prefixed_code('public.seq_event_code', 'EVT', true, 3),
  booking_id uuid REFERENCES public.bookings(id) ON DELETE SET NULL,
  client_id uuid NOT NULL REFERENCES public.clients(id) ON DELETE RESTRICT,
  title text NOT NULL,
  event_type text NOT NULL,
  event_date date NOT NULL,
  start_time timestamptz NOT NULL,
  end_time timestamptz NOT NULL,
  teardown_time timestamptz,
  venue text NOT NULL,
  area text,
  guest_count integer CHECK (guest_count IS NULL OR guest_count >= 0),
  vip_count integer CHECK (vip_count IS NULL OR vip_count >= 0),
  description text,
  status public.event_status NOT NULL DEFAULT 'in_planning',
  created_by uuid REFERENCES public.staff_profiles(id) ON DELETE SET NULL,
  deleted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT events_time_window_valid CHECK (end_time > start_time)
);

-- 4.10 Staff Assignments (Strict GiST anti-double-booking exclusion constraint)
CREATE TABLE public.staff_assignments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id uuid NOT NULL REFERENCES public.events(id) ON DELETE CASCADE,
  staff_id uuid NOT NULL REFERENCES public.staff_profiles(id) ON DELETE CASCADE,
  assignment_role text NOT NULL DEFAULT 'Event Coordinator',
  access_tier public.assignment_access_tier NOT NULL DEFAULT 'assigned_lead',
  shift_start timestamptz NOT NULL,
  shift_end timestamptz NOT NULL,
  check_in_status text NOT NULL DEFAULT 'scheduled' CHECK (check_in_status IN ('scheduled', 'checked_in', 'completed')),
  checked_in_at timestamptz,
  reminder_24h_sent_at timestamptz,
  assigned_by uuid REFERENCES public.staff_profiles(id) ON DELETE SET NULL,
  deleted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT staff_assignments_window_valid CHECK (shift_end > shift_start),
  CONSTRAINT staff_assignments_unique_active UNIQUE (event_id, staff_id),
  CONSTRAINT staff_assignments_no_overlap
    EXCLUDE USING gist (
      staff_id WITH =,
      tstzrange(shift_start, shift_end, '[)') WITH &&
    )
    WHERE (deleted_at IS NULL)
);

-- 4.11 Vendors & Event Vendors
CREATE TABLE public.vendors (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  vendor_code text NOT NULL UNIQUE DEFAULT public.generate_prefixed_code('public.seq_vendor_code', 'VND', true, 3),
  business_name text NOT NULL,
  contact_person text NOT NULL,
  phone text,
  email text,
  service_category public.vendor_category NOT NULL DEFAULT 'other',
  address text,
  specialties text,
  notes text,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive')),
  created_by uuid REFERENCES public.staff_profiles(id) ON DELETE SET NULL,
  deleted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.event_vendors (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id uuid NOT NULL REFERENCES public.events(id) ON DELETE CASCADE,
  vendor_id uuid NOT NULL REFERENCES public.vendors(id) ON DELETE RESTRICT,
  status public.event_vendor_status NOT NULL DEFAULT 'pending_quote',
  notes text,
  linked_by uuid REFERENCES public.staff_profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (event_id, vendor_id)
);

-- 4.12 Payments (Immutable Append-Only Manual Ledger)
CREATE TABLE public.payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  payment_code text NOT NULL UNIQUE DEFAULT public.generate_prefixed_code('public.seq_payment_code', 'PAY', false, 4),
  receipt_code text NOT NULL UNIQUE DEFAULT public.generate_prefixed_code('public.seq_receipt_code', 'RCP', false, 3),
  booking_id uuid NOT NULL REFERENCES public.bookings(id) ON DELETE RESTRICT,
  event_id uuid REFERENCES public.events(id) ON DELETE SET NULL,
  client_id uuid NOT NULL REFERENCES public.clients(id) ON DELETE RESTRICT,
  payment_type public.payment_type NOT NULL,
  currency public.currency_code NOT NULL DEFAULT 'USD',
  amount numeric(12, 2) NOT NULL CHECK (amount > 0),
  payment_date date NOT NULL,
  payment_method public.payment_method NOT NULL,
  reference_number text,
  notes text,
  recorded_by uuid NOT NULL REFERENCES public.staff_profiles(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- 4.13 Tasks & Task Logs
CREATE TABLE public.tasks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  task_code text NOT NULL UNIQUE DEFAULT public.generate_prefixed_code('public.seq_task_code', 'TSK', false, 4),
  event_id uuid NOT NULL REFERENCES public.events(id) ON DELETE CASCADE,
  assigned_to uuid NOT NULL REFERENCES public.staff_profiles(id) ON DELETE RESTRICT,
  assigned_by uuid REFERENCES public.staff_profiles(id) ON DELETE SET NULL,
  title text NOT NULL,
  description text,
  checklist jsonb NOT NULL DEFAULT '[]'::jsonb,
  due_at timestamptz NOT NULL,
  priority public.task_priority NOT NULL DEFAULT 'medium',
  status public.task_status NOT NULL DEFAULT 'pending',
  completed_at timestamptz,
  deleted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.task_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  task_id uuid NOT NULL REFERENCES public.tasks(id) ON DELETE CASCADE,
  actor_id uuid REFERENCES public.staff_profiles(id) ON DELETE SET NULL,
  from_status public.task_status,
  to_status public.task_status,
  note text,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- 4.14 Notifications
CREATE TABLE public.notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  recipient_id uuid NOT NULL REFERENCES public.staff_profiles(id) ON DELETE CASCADE,
  actor_id uuid REFERENCES public.staff_profiles(id) ON DELETE SET NULL,
  category public.notification_category NOT NULL,
  title text NOT NULL,
  body text NOT NULL,
  target_type text,
  target_id uuid,
  target_code text,
  is_read boolean NOT NULL DEFAULT false,
  read_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- 4.15 Audit Logs (Immutable Accountability Trail)
CREATE TABLE public.audit_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_id uuid REFERENCES public.staff_profiles(id) ON DELETE SET NULL,
  action text NOT NULL,
  target_type text NOT NULL,
  target_id uuid,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  ip_address text,
  user_agent text,
  request_id text,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- 4.16 Public Gallery Items
CREATE TABLE public.gallery_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title text NOT NULL,
  location_label text NOT NULL,
  category public.gallery_category NOT NULL,
  sub_tag text,
  storage_path text NOT NULL,
  is_featured boolean NOT NULL DEFAULT false,
  is_published boolean NOT NULL DEFAULT true,
  display_order integer NOT NULL DEFAULT 0,
  created_by uuid REFERENCES public.staff_profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- 4.17 API Idempotency Store
CREATE TABLE public.idempotency_keys (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  key text NOT NULL,
  actor_scope text NOT NULL,
  route text NOT NULL,
  request_hash text NOT NULL,
  status text NOT NULL DEFAULT 'in_progress' CHECK (status IN ('in_progress', 'completed')),
  response_status integer,
  response_body jsonb,
  expires_at timestamptz NOT NULL DEFAULT (now() + interval '24 hours'),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (key, actor_scope, route)
);

-- ---------------------------------------------------------------------------
-- 5. Computed Financial View (Security Invoker enforced)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE VIEW public.booking_financial_summary
WITH (security_invoker = true)
AS
SELECT
  b.id AS booking_id,
  b.client_id,
  b.currency,
  b.agreed_amount,
  COALESCE(SUM(CASE WHEN p.payment_type = 'deposit' THEN p.amount ELSE 0 END), 0)::numeric(12, 2) AS total_deposits,
  COALESCE(SUM(CASE WHEN p.payment_type = 'additional_payment' THEN p.amount ELSE 0 END), 0)::numeric(12, 2) AS total_additional,
  COALESCE(SUM(CASE WHEN p.payment_type = 'refund' THEN p.amount ELSE 0 END), 0)::numeric(12, 2) AS total_refunded,
  COALESCE(
    SUM(
      CASE
        WHEN p.payment_type IN ('deposit', 'additional_payment') THEN p.amount
        WHEN p.payment_type = 'refund' THEN -p.amount
        ELSE 0
      END
    ),
    0
  )::numeric(12, 2) AS net_paid,
  GREATEST(
    b.agreed_amount - COALESCE(
      SUM(
        CASE
          WHEN p.payment_type IN ('deposit', 'additional_payment') THEN p.amount
          WHEN p.payment_type = 'refund' THEN -p.amount
          ELSE 0
        END
      ),
      0
    ),
    0
  )::numeric(12, 2) AS remaining_balance,
  CASE
    WHEN b.agreed_amount <= 0 THEN 0
    ELSE ROUND(
      LEAST(
        GREATEST(
          COALESCE(
            SUM(
              CASE
                WHEN p.payment_type IN ('deposit', 'additional_payment') THEN p.amount
                WHEN p.payment_type = 'refund' THEN -p.amount
                ELSE 0
              END
            ),
            0
          ) / b.agreed_amount * 100,
          0
        ),
        100
      ),
      1
    )
  END AS paid_percentage,
  b.balance_due_date
FROM public.bookings b
LEFT JOIN public.payments p ON p.booking_id = b.id
WHERE b.deleted_at IS NULL
GROUP BY b.id, b.client_id, b.currency, b.agreed_amount, b.balance_due_date;

-- ---------------------------------------------------------------------------
-- 6. Automatic updated_at Triggers
-- ---------------------------------------------------------------------------
CREATE TRIGGER trg_studio_settings_updated_at BEFORE UPDATE ON public.studio_settings FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
CREATE TRIGGER trg_staff_profiles_updated_at BEFORE UPDATE ON public.staff_profiles FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
CREATE TRIGGER trg_clients_updated_at BEFORE UPDATE ON public.clients FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
CREATE TRIGGER trg_enquiries_updated_at BEFORE UPDATE ON public.enquiries FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
CREATE TRIGGER trg_bookings_updated_at BEFORE UPDATE ON public.bookings FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
CREATE TRIGGER trg_booking_notes_updated_at BEFORE UPDATE ON public.booking_notes FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
CREATE TRIGGER trg_events_updated_at BEFORE UPDATE ON public.events FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
CREATE TRIGGER trg_staff_assignments_updated_at BEFORE UPDATE ON public.staff_assignments FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
CREATE TRIGGER trg_vendors_updated_at BEFORE UPDATE ON public.vendors FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
CREATE TRIGGER trg_event_vendors_updated_at BEFORE UPDATE ON public.event_vendors FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
CREATE TRIGGER trg_payments_updated_at BEFORE UPDATE ON public.payments FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
CREATE TRIGGER trg_tasks_updated_at BEFORE UPDATE ON public.tasks FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
CREATE TRIGGER trg_gallery_items_updated_at BEFORE UPDATE ON public.gallery_items FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ---------------------------------------------------------------------------
-- 7. Performance & Search Indexes (B-tree + GIN Trigram)
-- ---------------------------------------------------------------------------
CREATE INDEX idx_staff_profiles_role_status ON public.staff_profiles (role_tier, status) WHERE deleted_at IS NULL;
CREATE INDEX idx_staff_invitations_email ON public.staff_invitations (lower(email));
CREATE INDEX idx_clients_active_created ON public.clients (created_at DESC) WHERE deleted_at IS NULL;
CREATE INDEX idx_clients_search_trgm ON public.clients USING gin ((full_name || ' ' || email || ' ' || phone) gin_trgm_ops) WHERE deleted_at IS NULL;

CREATE INDEX idx_enquiries_status_created ON public.enquiries (status, created_at DESC) WHERE deleted_at IS NULL;
CREATE INDEX idx_enquiries_coord ON public.enquiries (assigned_coordinator_id) WHERE deleted_at IS NULL;

CREATE INDEX idx_bookings_status_event_date ON public.bookings (status, event_date) WHERE deleted_at IS NULL;
CREATE INDEX idx_bookings_client ON public.bookings (client_id) WHERE deleted_at IS NULL;
CREATE INDEX idx_bookings_coord ON public.bookings (assigned_coordinator_id) WHERE deleted_at IS NULL;
CREATE INDEX idx_bookings_search_trgm ON public.bookings USING gin ((booking_code || ' ' || title || ' ' || event_type) gin_trgm_ops) WHERE deleted_at IS NULL;

CREATE INDEX idx_events_date_status ON public.events (event_date, status) WHERE deleted_at IS NULL;
CREATE INDEX idx_events_booking ON public.events (booking_id) WHERE deleted_at IS NULL;
CREATE INDEX idx_events_client ON public.events (client_id) WHERE deleted_at IS NULL;
CREATE INDEX idx_events_search_trgm ON public.events USING gin ((event_code || ' ' || title || ' ' || venue) gin_trgm_ops) WHERE deleted_at IS NULL;

CREATE INDEX idx_staff_assignments_staff ON public.staff_assignments (staff_id, shift_start) WHERE deleted_at IS NULL;
CREATE INDEX idx_staff_assignments_event ON public.staff_assignments (event_id) WHERE deleted_at IS NULL;

CREATE INDEX idx_vendors_category_active ON public.vendors (service_category, status) WHERE deleted_at IS NULL;
CREATE INDEX idx_vendors_search_trgm ON public.vendors USING gin ((business_name || ' ' || contact_person) gin_trgm_ops) WHERE deleted_at IS NULL;

CREATE INDEX idx_payments_booking_date ON public.payments (booking_id, payment_date DESC);
CREATE INDEX idx_payments_client_date ON public.payments (client_id, payment_date DESC);
CREATE INDEX idx_payments_method_type ON public.payments (payment_method, payment_type, payment_date DESC);

CREATE INDEX idx_tasks_assigned_status_due ON public.tasks (assigned_to, status, due_at) WHERE deleted_at IS NULL;
CREATE INDEX idx_tasks_event ON public.tasks (event_id) WHERE deleted_at IS NULL;
CREATE INDEX idx_tasks_due ON public.tasks (due_at) WHERE deleted_at IS NULL AND status <> 'completed';

CREATE INDEX idx_notifications_recipient_unread ON public.notifications (recipient_id, is_read, created_at DESC);
CREATE INDEX idx_audit_logs_actor_created ON public.audit_logs (actor_id, created_at DESC);
CREATE INDEX idx_audit_logs_target ON public.audit_logs (target_type, target_id, created_at DESC);
CREATE INDEX idx_idempotency_expires ON public.idempotency_keys (expires_at);
CREATE INDEX idx_gallery_published_order ON public.gallery_items (category, display_order) WHERE is_published = true;
