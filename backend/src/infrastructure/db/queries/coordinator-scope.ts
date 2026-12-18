import type { CoordinatorExportScope } from "../../../domain/exports/scope.js";
import type { TypedSupabaseClient } from "../supabase.js";

export function assertQuerySucceeded<T>(
  result: { data: T; error: { message: string } | null },
  context: string,
): T {
  if (result.error) {
    throw new Error(`${context}: ${result.error.message}`, {
      cause: result.error,
    });
  }
  return result.data;
}

export async function executeScopedQuery<T>(
  label: string,
  scopedIds: string[] | null,
  run: (
    ids: string[] | null,
  ) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>,
): Promise<T[]> {
  if (scopedIds !== null && scopedIds.length === 0) {
    return [];
  }
  const result = await run(scopedIds);
  return assertQuerySucceeded(result, `Failed to query ${label} export rows`) ?? [];
}

/** Resolves all event, booking, enquiry, and client IDs visible to a coordinator. */
export async function resolveCoordinatorExportScope(
  adminSupabase: TypedSupabaseClient,
  coordinatorId: string,
): Promise<CoordinatorExportScope> {
  const [assignRes, directBookingsRes, directEnquiriesRes] = await Promise.all([
    adminSupabase
      .from("staff_assignments")
      .select("event_id")
      .eq("staff_id", coordinatorId)
      .is("deleted_at", null),
    adminSupabase
      .from("bookings")
      .select("id, client_id")
      .eq("assigned_coordinator_id", coordinatorId)
      .is("deleted_at", null)
      .neq("status", "archived"),
    adminSupabase
      .from("enquiries")
      .select("id, client_id")
      .eq("assigned_coordinator_id", coordinatorId)
      .is("deleted_at", null),
  ]);

  const assignRows =
    assertQuerySucceeded(
      assignRes,
      "Failed to query coordinator staff assignments",
    ) ?? [];
  const directBookings =
    assertQuerySucceeded(
      directBookingsRes,
      "Failed to query coordinator direct bookings",
    ) ?? [];
  const directEnquiries =
    assertQuerySucceeded(
      directEnquiriesRes,
      "Failed to query coordinator direct enquiries",
    ) ?? [];

  const assignedEventCandidateIds = [
    ...new Set(assignRows.map((r) => r.event_id)),
  ];

  const assignedEvents =
    assignedEventCandidateIds.length > 0
      ? (assertQuerySucceeded(
          await adminSupabase
            .from("events")
            .select("id, booking_id, client_id")
            .in("id", assignedEventCandidateIds)
            .is("deleted_at", null),
          "Failed to query coordinator assigned events",
        ) ?? [])
      : [];

  const eventIdSet = new Set<string>();
  const bookingIdSet = new Set<string>();
  const clientIdSet = new Set<string>();
  const enquiryIdSet = new Set<string>();

  for (const b of directBookings) {
    bookingIdSet.add(b.id);
    if (b.client_id) {
      clientIdSet.add(b.client_id);
    }
  }

  const eventBookingIdSet = new Set<string>();
  for (const ev of assignedEvents) {
    eventIdSet.add(ev.id);
    if (ev.client_id) {
      clientIdSet.add(ev.client_id);
    }
    if (ev.booking_id !== null && !bookingIdSet.has(ev.booking_id)) {
      eventBookingIdSet.add(ev.booking_id);
    }
  }

  const eventBookingIds = [...eventBookingIdSet];
  const eventBookings =
    eventBookingIds.length > 0
      ? (assertQuerySucceeded(
          await adminSupabase
            .from("bookings")
            .select("id, client_id")
            .in("id", eventBookingIds)
            .is("deleted_at", null)
            .neq("status", "archived"),
          "Failed to query coordinator event-linked bookings",
        ) ?? [])
      : [];

  for (const b of eventBookings) {
    bookingIdSet.add(b.id);
    if (b.client_id) {
      clientIdSet.add(b.client_id);
    }
  }

  const bookingIds = [...bookingIdSet];
  const convertedEnquiries =
    bookingIds.length > 0
      ? (assertQuerySucceeded(
          await adminSupabase
            .from("enquiries")
            .select("id, client_id")
            .in("converted_booking_id", bookingIds)
            .is("deleted_at", null),
          "Failed to query coordinator converted enquiries",
        ) ?? [])
      : [];

  for (const enq of [...directEnquiries, ...convertedEnquiries]) {
    enquiryIdSet.add(enq.id);
    if (enq.client_id) {
      clientIdSet.add(enq.client_id);
    }
  }

  return {
    eventIds: [...eventIdSet],
    bookingIds,
    enquiryIds: [...enquiryIdSet],
    clientIds: [...clientIdSet],
  };
}
