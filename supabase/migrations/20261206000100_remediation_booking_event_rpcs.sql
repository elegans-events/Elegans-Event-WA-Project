-- Remediation Migration: Booking & Event RPC Integrity
-- Task 3: Prevent marking unpaid bookings as refunded & emit status change notifications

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
  v_net_paid numeric := 0;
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

  IF p_next_status = 'refunded' THEN
    SELECT COALESCE(SUM(
      CASE WHEN payment_type = 'refund' THEN -amount ELSE amount END
    ), 0)
    INTO v_net_paid
    FROM public.payments
    WHERE booking_id = v_booking.id;

    IF v_net_paid <= 0 THEN
      RAISE EXCEPTION 'INVALID_STATUS_TRANSITION: Cannot mark a booking with zero net paid as refunded'
        USING ERRCODE = 'P0001';
    END IF;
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
  SELECT
    sp.id,
    p_actor_id,
    'booking_status_changed',
    'Booking ' || v_booking.booking_code || ' -> ' || replace(p_next_status::text, '_', ' '),
    COALESCE(NULLIF(btrim(p_note), ''), 'Lifecycle updated by ' || v_actor.full_name || '.'),
    'booking',
    v_booking.id,
    v_booking.booking_code
  FROM public.staff_profiles sp
  WHERE sp.deleted_at IS NULL
    AND sp.status = 'active'
    AND sp.id <> p_actor_id
    AND (sp.role_tier = 'admin' OR sp.id = v_booking.assigned_coordinator_id);

  RETURN jsonb_build_object(
    'bookingId', v_booking.id,
    'fromStatus', v_booking.status,
    'toStatus', p_next_status
  );
END;
$$;

-- Task 4: Validate client-booking ownership in create_event_with_links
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
  v_booking_client_id uuid;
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

  IF NULLIF(p_event->>'bookingId', '') IS NOT NULL THEN
    SELECT client_id
    INTO v_booking_client_id
    FROM public.bookings
    WHERE id = (p_event->>'bookingId')::uuid
      AND deleted_at IS NULL;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'BOOKING_NOT_FOUND' USING ERRCODE = 'P0001';
    END IF;

    IF v_booking_client_id <> (p_event->>'clientId')::uuid THEN
      RAISE EXCEPTION 'EVENT_BOOKING_MISMATCH' USING ERRCODE = 'P0001';
    END IF;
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
