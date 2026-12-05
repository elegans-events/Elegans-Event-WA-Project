-- Phase 4: Immutable Manual Payment RPC, Export Jobs Tracking Table & Storage MIME Expansion

SET search_path = public, extensions;

-- ---------------------------------------------------------------------------
-- 1. Sequence & Metadata Table for Async Exports / Printable Summaries
-- ---------------------------------------------------------------------------
CREATE SEQUENCE IF NOT EXISTS public.seq_export_code START WITH 100;

CREATE TABLE IF NOT EXISTS public.export_jobs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  export_code text NOT NULL UNIQUE DEFAULT public.generate_prefixed_code('public.seq_export_code', 'EXP', true, 4),
  requested_by uuid NOT NULL REFERENCES public.staff_profiles(id) ON DELETE RESTRICT,
  module text NOT NULL CHECK (
    module IN (
      'clients',
      'enquiries',
      'bookings',
      'payments',
      'events',
      'tasks',
      'staff_audit',
      'receipt',
      'event_summary'
    )
  ),
  format text NOT NULL CHECK (format IN ('csv', 'html_pdf')),
  filters jsonb NOT NULL DEFAULT '{}'::jsonb,
  status text NOT NULL DEFAULT 'queued' CHECK (
    status IN ('queued', 'processing', 'completed', 'failed')
  ),
  storage_path text,
  row_count integer,
  error_message text,
  expires_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_export_jobs_requester_created
  ON public.export_jobs (requested_by, created_at DESC);

ALTER TABLE public.export_jobs ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'export_jobs'
      AND policyname = 'export_jobs_select_own'
  ) THEN
    CREATE POLICY export_jobs_select_own ON public.export_jobs
      FOR SELECT TO authenticated
      USING (
        public.is_admin()
        OR (public.current_staff_active() AND requested_by = auth.uid())
      );
  END IF;
END;
$$;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_trigger
    WHERE tgname = 'trg_export_jobs_updated_at'
  ) THEN
    CREATE TRIGGER trg_export_jobs_updated_at
      BEFORE UPDATE ON public.export_jobs
      FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
  END IF;
END;
$$;

-- Allow printable HTML export documents alongside CSV and PDF in the private exports bucket.
UPDATE storage.buckets
SET allowed_mime_types = ARRAY['text/csv', 'application/pdf', 'text/html']
WHERE id = 'exports';

-- ---------------------------------------------------------------------------
-- 2. Concurrency-Safe Immutable Manual Payment Recording RPC
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.record_manual_payment(
  p_booking_id uuid,
  p_event_id uuid DEFAULT NULL,
  p_payment_type public.payment_type DEFAULT 'deposit',
  p_currency public.currency_code DEFAULT 'USD',
  p_amount numeric DEFAULT 0,
  p_payment_date date DEFAULT CURRENT_DATE,
  p_payment_method public.payment_method DEFAULT 'bank_transfer',
  p_reference_number text DEFAULT NULL,
  p_notes text DEFAULT NULL,
  p_actor_id uuid DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_actor record;
  v_booking public.bookings%ROWTYPE;
  v_event record;
  v_net_paid numeric(12, 2);
  v_remaining numeric(12, 2);
  v_net_paid_after numeric(12, 2);
  v_balance_after numeric(12, 2);
  v_payment public.payments%ROWTYPE;
  v_admin_recipient record;
BEGIN
  SELECT id, role_tier, status, deleted_at, full_name
  INTO v_actor
  FROM public.staff_profiles
  WHERE id = p_actor_id;

  IF NOT FOUND OR v_actor.deleted_at IS NOT NULL OR v_actor.status <> 'active' OR v_actor.role_tier <> 'admin' THEN
    RAISE EXCEPTION 'ADMIN_AUTHORIZATION_REQUIRED' USING ERRCODE = '42501';
  END IF;

  IF p_amount IS NULL OR p_amount <= 0 THEN
    RAISE EXCEPTION 'INVALID_PAYMENT_AMOUNT' USING ERRCODE = 'P0001';
  END IF;

  SELECT *
  INTO v_booking
  FROM public.bookings
  WHERE id = p_booking_id
    AND deleted_at IS NULL
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'BOOKING_NOT_FOUND' USING ERRCODE = 'P0001';
  END IF;

  IF p_event_id IS NOT NULL THEN
    SELECT id, client_id, booking_id, deleted_at
    INTO v_event
    FROM public.events
    WHERE id = p_event_id
      AND deleted_at IS NULL;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'EVENT_NOT_FOUND' USING ERRCODE = 'P0001';
    END IF;

    IF v_event.client_id <> v_booking.client_id OR (v_event.booking_id IS NOT NULL AND v_event.booking_id <> v_booking.id) THEN
      RAISE EXCEPTION 'EVENT_BOOKING_MISMATCH' USING ERRCODE = 'P0001';
    END IF;
  END IF;

  IF p_currency <> v_booking.currency THEN
    RAISE EXCEPTION 'PAYMENT_CURRENCY_MISMATCH: expected %, got %', v_booking.currency, p_currency
      USING ERRCODE = 'P0001';
  END IF;

  SELECT COALESCE(
    SUM(
      CASE
        WHEN payment_type IN ('deposit', 'additional_payment') THEN amount
        WHEN payment_type = 'refund' THEN -amount
        ELSE 0
      END
    ),
    0
  )::numeric(12, 2)
  INTO v_net_paid
  FROM public.payments
  WHERE booking_id = v_booking.id;

  v_remaining := GREATEST(v_booking.agreed_amount - v_net_paid, 0)::numeric(12, 2);

  IF p_payment_type IN ('deposit', 'additional_payment') AND p_amount > v_remaining THEN
    RAISE EXCEPTION 'PAYMENT_EXCEEDS_BALANCE: remaining % %', v_booking.currency, v_remaining
      USING ERRCODE = 'P0001';
  END IF;

  IF p_payment_type = 'refund' AND p_amount > v_net_paid THEN
    RAISE EXCEPTION 'REFUND_EXCEEDS_PAID: net_paid % %', v_booking.currency, v_net_paid
      USING ERRCODE = 'P0001';
  END IF;

  INSERT INTO public.payments (
    booking_id,
    event_id,
    client_id,
    payment_type,
    currency,
    amount,
    payment_date,
    payment_method,
    reference_number,
    notes,
    recorded_by
  )
  VALUES (
    v_booking.id,
    p_event_id,
    v_booking.client_id,
    p_payment_type,
    p_currency,
    ROUND(p_amount, 2),
    p_payment_date,
    p_payment_method,
    NULLIF(btrim(COALESCE(p_reference_number, '')), ''),
    NULLIF(btrim(COALESCE(p_notes, '')), ''),
    p_actor_id
  )
  RETURNING * INTO v_payment;

  IF p_payment_type = 'refund' THEN
    v_net_paid_after := v_net_paid - v_payment.amount;
  ELSE
    v_net_paid_after := v_net_paid + v_payment.amount;
  END IF;
  v_balance_after := GREATEST(v_booking.agreed_amount - v_net_paid_after, 0)::numeric(12, 2);

  INSERT INTO public.booking_timeline (
    booking_id,
    actor_id,
    event_kind,
    title,
    description
  )
  VALUES (
    v_booking.id,
    p_actor_id,
    'payment_recorded',
    CASE p_payment_type
      WHEN 'deposit' THEN 'Deposit recorded (' || v_payment.payment_code || ')'
      WHEN 'additional_payment' THEN 'Additional payment recorded (' || v_payment.payment_code || ')'
      ELSE 'Refund recorded (' || v_payment.payment_code || ')'
    END,
    v_payment.currency::text || ' ' || v_payment.amount::text || ' via ' || replace(v_payment.payment_method::text, '_', ' ') || ' (Receipt ' || v_payment.receipt_code || ')'
  );

  FOR v_admin_recipient IN
    SELECT id
    FROM public.staff_profiles
    WHERE role_tier = 'admin'
      AND status = 'active'
      AND deleted_at IS NULL
      AND notify_payment_alerts = true
      AND id <> p_actor_id
  LOOP
    INSERT INTO public.notifications (
      recipient_id,
      actor_id,
      category,
      title,
      body,
      target_type,
      target_id,
      target_code
    )
    VALUES (
      v_admin_recipient.id,
      p_actor_id,
      'payment_recorded',
      'Payment Logged: ' || v_payment.payment_code,
      v_payment.currency::text || ' ' || v_payment.amount::text || ' recorded on ' || v_booking.booking_code || '.',
      'payment',
      v_payment.id,
      v_payment.payment_code
    );
  END LOOP;

  INSERT INTO public.audit_logs (
    actor_id,
    action,
    target_type,
    target_id,
    metadata
  )
  VALUES (
    p_actor_id,
    'payment.recorded',
    'payments',
    v_payment.id,
    jsonb_build_object(
      'paymentCode', v_payment.payment_code,
      'receiptCode', v_payment.receipt_code,
      'bookingId', v_booking.id,
      'paymentType', v_payment.payment_type,
      'currency', v_payment.currency,
      'amount', v_payment.amount,
      'balanceBefore', v_remaining,
      'balanceAfter', v_balance_after
    )
  );

  RETURN jsonb_build_object(
    'paymentId', v_payment.id,
    'paymentCode', v_payment.payment_code,
    'receiptCode', v_payment.receipt_code,
    'balanceBefore', v_remaining::text,
    'balanceAfter', v_balance_after::text,
    'netPaidAfter', v_net_paid_after::text
  );
END;
$$;
