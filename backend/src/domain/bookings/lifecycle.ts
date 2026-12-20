import {
  ADMIN_BOOKING_TRANSITIONS,
  type BookingLifecycleStatus,
  COORDINATOR_PERMITTED_BOOKING_TRANSITIONS,
  isRoleAdmin,
  type SystemRoleTier,
} from "@elegans/shared";

export const ACTIVE_BALANCE_DUE_STATUSES: ReadonlySet<BookingLifecycleStatus> =
  new Set<BookingLifecycleStatus>([
    "awaiting_deposit",
    "confirmed",
    "ready_for_setup",
    "in_progress",
  ]);

export const INACTIVE_BOOKING_STATUSES: ReadonlySet<BookingLifecycleStatus> =
  new Set<BookingLifecycleStatus>([
    "completed",
    "cancelled",
    "refunded",
    "archived",
  ]);

export const CONFIRMED_BOOKING_STATUSES: ReadonlySet<BookingLifecycleStatus> =
  new Set<BookingLifecycleStatus>([
    "confirmed",
    "ready_for_setup",
    "in_progress",
  ]);

/** Returns permitted next booking statuses for the given role tier. */
export function getAllowedBookingTransitions(
  roleTier: SystemRoleTier,
  currentStatus: BookingLifecycleStatus,
): readonly BookingLifecycleStatus[] {
  if (isRoleAdmin(roleTier)) {
    return ADMIN_BOOKING_TRANSITIONS[currentStatus] ?? [];
  }
  return COORDINATOR_PERMITTED_BOOKING_TRANSITIONS[currentStatus] ?? [];
}
