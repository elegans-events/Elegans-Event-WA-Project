-- Phase 3: Atomic Transactional RPCs for Enquiry Conversion, Booking Lifecycle, Event Creation Wizard & Shift-Overlap Guard

SET search_path = public, extensions;

-- ---------------------------------------------------------------------------
-- 1. Convert Enquiry to Client (if public) + Booking
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.convert_enquiry_to_booking(
  p_enquiry_id uuid,
  p_actor_id uuid,
  p_title text,
  p_booking_package text DEFAULT NULL,
  p_event_date date DEFAULT NULL,
  p_start_time time DEFAULT NULL,
  p_end_time time DEFAULT NULL,
  p_venue text DEFAULT NULL,
  p_area text DEFAULT NULL,
  p_estimated_guests integer DEFAULT NULL,
  p_currency public.currency_code DEFAULT 'USD',
  p_agreed_amount numeric DEFAULT 0,
  p_payment_term text DEFAULT NULL,
  p_balance_due_date date DEFAULT NULL,
  p_assigned_coordinator_id uuid DEFAULT NULL,
  p_setup_details text DEFAULT NULL,
  p_notes text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_actor record;
  v_enq public.enquiries%ROWTYPE;
  v_client_id uuid;
  v_booking public.bookings%ROWTYPE;
BEGIN
  SELECT id, role_tier, status, deleted_at
  INTO v_actor
  FROM public.staff_profiles
  WHERE id = p_actor_id;

  IF NOT FOUND OR v_actor.deleted_at IS NOT NULL OR v_actor.status <> 'active' OR v_actor.role_tier <> 'admin' THEN
    RAISE EXCEPTION 'ADMIN_AUTHORIZATION_REQUIRED' USING ERRCODE = '42501';
  END IF;

  SELECT *
  INTO v_enq
  FROM public.enquiries
  WHERE id = p_enquiry_id
    AND deleted_at IS NULL
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'ENQUIRY_NOT_FOUND' USING ERRCODE = 'P0001';
  END IF;

  IF v_enq.converted_booking_id IS NOT NULL THEN
    RAISE EXCEPTION 'ENQUIRY_ALREADY_CONVERTED' USING ERRCODE = 'P0001';
  END IF;

  v_client_id := v_enq.client_id;

  IF v_client_id IS NULL THEN
    SELECT c.id INTO v_client_id
    FROM public.clients c
    WHERE lower(c.email) = lower(v_enq.contact_email)
      AND c.deleted_at IS NULL
    LIMIT 1;

    IF v_client_id IS NULL THEN
      INSERT INTO public.clients (
        full_name,
        email,
        phone,
        notes,
        created_by
      )
      VALUES (
        v_enq.contact_name,
        lower(v_enq.contact_email),
        v_enq.contact_phone,
        v_enq.relevant_notes,
        p_actor_id
      )
      RETURNING id INTO v_client_id;
    END IF;
  END IF;

  INSERT INTO public.bookings (
    enquiry_id,
    client_id,
    assigned_coordinator_id,
    title,
    event_type,
    booking_package,
    event_date,
    start_time,
    end_time,
    venue,
    area,
    estimated_guests,
    setup_details,
    notes,
    status,
    currency,
    agreed_amount,
    payment_term,
    balance_due_date,
    created_by
  )
  VALUES (
    v_enq.id,
    v_client_id,
    COALESCE(p_assigned_coordinator_id, v_enq.assigned_coordinator_id),
    p_title,
    v_enq.event_type,
    p_booking_package,
    COALESCE(p_event_date, v_enq.preferred_event_date),
    p_start_time,
    p_end_time,
    p_venue,
    p_area,
    p_estimated_guests,
    p_setup_details,
    COALESCE(p_notes, v_enq.relevant_notes),
    'awaiting_deposit',
    p_currency,
    COALESCE(p_agreed_amount, 0),
    p_payment_term,
    p_balance_due_date,
    p_actor_id
  )
  RETURNING * INTO v_booking;

  UPDATE public.enquiries
  SET client_id = v_client_id,
      converted_booking_id = v_booking.id,
      status = 'awaiting_deposit'
  WHERE id = v_enq.id;

  INSERT INTO public.booking_timeline (
    booking_id,
    actor_id,
    event_kind,
    title,
    description,
    from_status,
    to_status
  )
  VALUES (
    v_booking.id,
    p_actor_id,
    'booking_created',
    'Booking created from enquiry ' || v_enq.enquiry_code,
    'Initial booking record generated from client enquiry.',
    v_enq.status,
    'awaiting_deposit'
  );

  IF v_booking.assigned_coordinator_id IS NOT NULL THEN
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
      v_booking.assigned_coordinator_id,
      p_actor_id,
      'booking_updated',
      'Booking Assigned: ' || v_booking.booking_code,
      'You have been assigned to coordinate booking "' || v_booking.title || '".',
      'booking',
      v_booking.id,
      v_booking.booking_code
    );
  END IF;

  INSERT INTO public.audit_logs (
    actor_id,
    action,
    target_type,
    target_id,
    metadata
  )
  VALUES (
    p_actor_id,
    'enquiry.converted_to_booking',
    'bookings',
    v_booking.id,
    jsonb_build_object(
      'enquiryId', v_enq.id,
      'enquiryCode', v_enq.enquiry_code,
      'bookingCode', v_booking.booking_code,
      'clientId', v_client_id
    )
  );

  RETURN jsonb_build_object(
    'bookingId', v_booking.id,
    'bookingCode', v_booking.booking_code,
    'clientId', v_client_id
  );
END;
$$;

-- ---------------------------------------------------------------------------
-- 2. Role-Gated Booking Status Transition RPC
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.update_booking_status(
  p_booking_id uuid,
  p_next_status public.booking_lifecycle_status,
  p_note text DEFAULT NULL,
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
  v_has_access boolean := false;
  v_allowed boolean := false;
BEGIN
  SELECT id, role_tier, status, deleted_at, full_name
  INTO v_actor
  FROM public.staff_profiles
  WHERE id = p_actor_id;

  IF NOT FOUND OR v_actor.deleted_at IS NOT NULL OR v_actor.status <> 'active' THEN
    RAISE EXCEPTION 'ACCOUNT_INACTIVE' USING ERRCODE = '42501';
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

  IF v_actor.role_tier = 'admin' THEN
    v_has_access := true;
    v_allowed := CASE v_booking.status
      WHEN 'new_enquiry' THEN p_next_status IN ('awaiting_response', 'proposal_sent', 'cancelled', 'archived')
      WHEN 'awaiting_response' THEN p_next_status IN ('proposal_sent', 'awaiting_deposit', 'cancelled', 'archived')
      WHEN 'proposal_sent' THEN p_next_status IN ('awaiting_deposit', 'confirmed', 'cancelled', 'archived')
      WHEN 'awaiting_deposit' THEN p_next_status IN ('confirmed', 'cancelled', 'archived')
      WHEN 'confirmed' THEN p_next_status IN ('ready_for_setup', 'in_progress', 'cancelled', 'refunded', 'archived')
      WHEN 'ready_for_setup' THEN p_next_status IN ('in_progress', 'completed', 'cancelled', 'refunded')
      WHEN 'in_progress' THEN p_next_status IN ('completed', 'cancelled', 'refunded')
      WHEN 'completed' THEN p_next_status IN ('refunded', 'archived')
      WHEN 'cancelled' THEN p_next_status IN ('refunded', 'archived')
      WHEN 'refunded' THEN p_next_status IN ('archived')
      ELSE false
    END;
  ELSE
    SELECT (
      v_booking.status <> 'archived'
      AND (
        v_booking.assigned_coordinator_id = p_actor_id
        OR EXISTS (
          SELECT 1
          FROM public.events e
          JOIN public.staff_assignments sa ON sa.event_id = e.id
          WHERE e.booking_id = v_booking.id
            AND e.deleted_at IS NULL
            AND sa.staff_id = p_actor_id
            AND sa.deleted_at IS NULL
        )
      )
    ) INTO v_has_access;

    IF NOT v_has_access THEN
      RAISE EXCEPTION 'FORBIDDEN_SCOPE' USING ERRCODE = '42501';
    END IF;

    IF p_next_status IN ('cancelled', 'refunded', 'archived', 'confirmed', 'awaiting_deposit', 'completed') THEN
      RAISE EXCEPTION 'ADMIN_AUTHORIZATION_REQUIRED' USING ERRCODE = '42501';
    END IF;

    v_allowed := CASE v_booking.status
      WHEN 'new_enquiry' THEN p_next_status IN ('awaiting_response', 'proposal_sent')
      WHEN 'awaiting_response' THEN p_next_status IN ('proposal_sent')
      WHEN 'confirmed' THEN p_next_status IN ('ready_for_setup', 'in_progress')
      WHEN 'ready_for_setup' THEN p_next_status IN ('in_progress')
      ELSE false
    END;
  END IF;

  IF NOT v_allowed THEN
    RAISE EXCEPTION 'INVALID_STATUS_TRANSITION: % -> %', v_booking.status, p_next_status
      USING ERRCODE = 'P0001';
  END IF;

  UPDATE public.bookings
  SET status = p_next_status
  WHERE id = v_booking.id;

  INSERT INTO public.booking_timeline (
    booking_id,
    actor_id,
    event_kind,
    title,
    description,
    from_status,
    to_status
  )
  VALUES (
    v_booking.id,
    p_actor_id,
    'status_change',
    'Status changed to ' || replace(p_next_status::text, '_', ' '),
    p_note,
    v_booking.status,
    p_next_status
  );

  INSERT INTO public.audit_logs (
    actor_id,
    action,
    target_type,
    target_id,
    metadata
  )
  VALUES (
    p_actor_id,
    'booking.status_updated',
    'bookings',
    v_booking.id,
    jsonb_build_object(
      'fromStatus', v_booking.status,
      'toStatus', p_next_status,
      'note', p_note
    )
  );

  RETURN jsonb_build_object(
    'bookingId', v_booking.id,
    'fromStatus', v_booking.status,
    'toStatus', p_next_status
  );
END;
$$;

-- ---------------------------------------------------------------------------
-- 3. Atomic Staff Shift Assignment with Strict Hard-Reject Overlap Check
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.assign_staff_to_event(
  p_event_id uuid,
  p_staff_id uuid,
  p_assignment_role text DEFAULT 'Event Coordinator',
  p_access_tier public.assignment_access_tier DEFAULT 'assigned_lead',
  p_shift_start timestamptz DEFAULT NULL,
  p_shift_end timestamptz DEFAULT NULL,
  p_actor_id uuid DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_actor record;
  v_staff record;
  v_event record;
  v_shift_start timestamptz;
  v_shift_end timestamptz;
  v_conflict record;
  v_assignment_id uuid;
BEGIN
  SELECT id, role_tier, status, deleted_at
  INTO v_actor
  FROM public.staff_profiles
  WHERE id = p_actor_id;

  IF NOT FOUND OR v_actor.deleted_at IS NOT NULL OR v_actor.status <> 'active' OR v_actor.role_tier <> 'admin' THEN
    RAISE EXCEPTION 'ADMIN_AUTHORIZATION_REQUIRED' USING ERRCODE = '42501';
  END IF;

  SELECT id, event_code, title, start_time, end_time, deleted_at
  INTO v_event
  FROM public.events
  WHERE id = p_event_id
    AND deleted_at IS NULL;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'EVENT_NOT_FOUND' USING ERRCODE = 'P0001';
  END IF;

  SELECT id, full_name, email, status, deleted_at
  INTO v_staff
  FROM public.staff_profiles
  WHERE id = p_staff_id
  FOR UPDATE;

  IF NOT FOUND OR v_staff.deleted_at IS NOT NULL OR v_staff.status <> 'active' THEN
    RAISE EXCEPTION 'STAFF_INACTIVE_OR_NOT_FOUND' USING ERRCODE = 'P0001';
  END IF;

  v_shift_start := COALESCE(p_shift_start, v_event.start_time);
  v_shift_end := COALESCE(p_shift_end, v_event.end_time);

  IF v_shift_end <= v_shift_start THEN
    RAISE EXCEPTION 'INVALID_SHIFT_WINDOW' USING ERRCODE = 'P0001';
  END IF;

  SELECT e.event_code, e.title, sa.shift_start, sa.shift_end
  INTO v_conflict
  FROM public.staff_assignments sa
  JOIN public.events e ON e.id = sa.event_id
  WHERE sa.staff_id = p_staff_id
    AND sa.deleted_at IS NULL
    AND e.deleted_at IS NULL
    AND tstzrange(sa.shift_start, sa.shift_end, '[)') && tstzrange(v_shift_start, v_shift_end, '[)')
  LIMIT 1;

  IF FOUND THEN
    RAISE EXCEPTION 'STAFF_SHIFT_OVERLAP: % (% - %)', v_conflict.event_code, v_conflict.shift_start, v_conflict.shift_end
      USING ERRCODE = 'P0001';
  END IF;

  -- Clean up any previously soft-deleted assignment row for this (event, staff) pair so re-assignment succeeds.
  DELETE FROM public.staff_assignments
  WHERE event_id = p_event_id
    AND staff_id = p_staff_id
    AND deleted_at IS NOT NULL;

  INSERT INTO public.staff_assignments (
    event_id,
    staff_id,
    assignment_role,
    access_tier,
    shift_start,
    shift_end,
    assigned_by
  )
  VALUES (
    p_event_id,
    p_staff_id,
    p_assignment_role,
    p_access_tier,
    v_shift_start,
    v_shift_end,
    p_actor_id
  )
  RETURNING id INTO v_assignment_id;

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
    p_staff_id,
    p_actor_id,
    'event_updated',
    'Assigned to Event: ' || v_event.title,
    'You were assigned as ' || p_assignment_role || ' on ' || v_event.event_code || '.',
    'event',
    p_event_id,
    v_event.event_code
  );

  INSERT INTO public.audit_logs (
    actor_id,
    action,
    target_type,
    target_id,
    metadata
  )
  VALUES (
    p_actor_id,
    'event.staff_assigned',
    'staff_assignments',
    v_assignment_id,
    jsonb_build_object(
      'eventId', p_event_id,
      'staffId', p_staff_id,
      'assignmentRole', p_assignment_role,
      'accessTier', p_access_tier,
      'shiftStart', v_shift_start,
      'shiftEnd', v_shift_end
    )
  );

  RETURN jsonb_build_object(
    'assignmentId', v_assignment_id,
    'eventId', p_event_id,
    'staffId', p_staff_id,
    'shiftStart', v_shift_start,
    'shiftEnd', v_shift_end
  );
END;
$$;

-- ---------------------------------------------------------------------------
-- 4. Atomic Event Creation Wizard RPC (Event + Staff + Vendors + Tasks)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.create_event_with_links(
  p_event jsonb,
  p_staff jsonb DEFAULT '[]'::jsonb,
  p_vendors jsonb DEFAULT '[]'::jsonb,
  p_tasks jsonb DEFAULT '[]'::jsonb,
  p_actor_id uuid DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_actor record;
  v_event public.events%ROWTYPE;
  v_staff_item jsonb;
  v_vendor_item jsonb;
  v_task_item jsonb;
  v_task_id uuid;
  v_task_code text;
BEGIN
  SELECT id, role_tier, status, deleted_at
  INTO v_actor
  FROM public.staff_profiles
  WHERE id = p_actor_id;

  IF NOT FOUND OR v_actor.deleted_at IS NOT NULL OR v_actor.status <> 'active' OR v_actor.role_tier <> 'admin' THEN
    RAISE EXCEPTION 'ADMIN_AUTHORIZATION_REQUIRED' USING ERRCODE = '42501';
  END IF;

  INSERT INTO public.events (
    booking_id,
    client_id,
    title,
    event_type,
    event_date,
    start_time,
    end_time,
    teardown_time,
    venue,
    area,
    guest_count,
    vip_count,
    description,
    status,
    created_by
  )
  VALUES (
    NULLIF(p_event->>'bookingId', '')::uuid,
    (p_event->>'clientId')::uuid,
    p_event->>'title',
    p_event->>'eventType',
    (p_event->>'eventDate')::date,
    (p_event->>'startTime')::timestamptz,
    (p_event->>'endTime')::timestamptz,
    NULLIF(p_event->>'teardownTime', '')::timestamptz,
    p_event->>'venue',
    NULLIF(p_event->>'area', ''),
    NULLIF(p_event->>'guestCount', '')::integer,
    NULLIF(p_event->>'vipCount', '')::integer,
    NULLIF(p_event->>'description', ''),
    COALESCE(NULLIF(p_event->>'status', '')::public.event_status, 'in_planning'),
    p_actor_id
  )
  RETURNING * INTO v_event;

  FOR v_staff_item IN SELECT * FROM jsonb_array_elements(COALESCE(p_staff, '[]'::jsonb))
  LOOP
    PERFORM public.assign_staff_to_event(
      v_event.id,
      (v_staff_item->>'staffId')::uuid,
      COALESCE(NULLIF(v_staff_item->>'assignmentRole', ''), 'Event Coordinator'),
      COALESCE(NULLIF(v_staff_item->>'accessTier', '')::public.assignment_access_tier, 'assigned_lead'),
      COALESCE(NULLIF(v_staff_item->>'shiftStart', '')::timestamptz, v_event.start_time),
      COALESCE(NULLIF(v_staff_item->>'shiftEnd', '')::timestamptz, v_event.end_time),
      p_actor_id
    );
  END LOOP;

  FOR v_vendor_item IN SELECT * FROM jsonb_array_elements(COALESCE(p_vendors, '[]'::jsonb))
  LOOP
    INSERT INTO public.event_vendors (
      event_id,
      vendor_id,
      status,
      notes,
      linked_by
    )
    VALUES (
      v_event.id,
      (v_vendor_item->>'vendorId')::uuid,
      COALESCE(NULLIF(v_vendor_item->>'status', '')::public.event_vendor_status, 'pending_quote'),
      NULLIF(v_vendor_item->>'notes', ''),
      p_actor_id
    )
    ON CONFLICT (event_id, vendor_id) DO NOTHING;
  END LOOP;

  FOR v_task_item IN SELECT * FROM jsonb_array_elements(COALESCE(p_tasks, '[]'::jsonb))
  LOOP
    INSERT INTO public.tasks (
      event_id,
      assigned_to,
      assigned_by,
      title,
      description,
      due_at,
      priority,
      status
    )
    VALUES (
      v_event.id,
      (v_task_item->>'assignedTo')::uuid,
      p_actor_id,
      v_task_item->>'title',
      NULLIF(v_task_item->>'description', ''),
      (v_task_item->>'dueAt')::timestamptz,
      COALESCE(NULLIF(v_task_item->>'priority', '')::public.task_priority, 'medium'),
      'pending'
    )
    RETURNING id, task_code INTO v_task_id, v_task_code;

    INSERT INTO public.task_logs (task_id, actor_id, from_status, to_status, note)
    VALUES (v_task_id, p_actor_id, NULL, 'pending', 'Task created under ' || v_event.title);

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
      (v_task_item->>'assignedTo')::uuid,
      p_actor_id,
      'task_assigned',
      'New Task Assigned: ' || (v_task_item->>'title'),
      'Assigned under event "' || v_event.title || '".',
      'task',
      v_task_id,
      v_task_code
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
    'event.created_with_links',
    'events',
    v_event.id,
    jsonb_build_object(
      'eventCode', v_event.event_code,
      'staffCount', jsonb_array_length(COALESCE(p_staff, '[]'::jsonb)),
      'vendorCount', jsonb_array_length(COALESCE(p_vendors, '[]'::jsonb)),
      'taskCount', jsonb_array_length(COALESCE(p_tasks, '[]'::jsonb))
    )
  );

  RETURN jsonb_build_object(
    'eventId', v_event.id,
    'eventCode', v_event.event_code
  );
END;
$$;
