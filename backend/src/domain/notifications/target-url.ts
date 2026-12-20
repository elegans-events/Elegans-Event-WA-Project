/** Maps a notification target entity to its frontend deep-link path. */
export function buildNotificationTargetUrl(
  targetType: string | null,
  targetId: string | null,
): string | null {
  if (!targetType || !targetId) return null;
  switch (targetType) {
    case "booking":
      return `/bookings/${targetId}`;
    case "event":
      return `/events/${targetId}`;
    case "enquiry":
      return `/enquiries/${targetId}`;
    case "task":
      return `/tasks/${targetId}`;
    case "client":
      return `/clients/${targetId}`;
    case "payment":
      return `/payments/${targetId}`;
    case "staff":
      return `/staff`;
    default:
      return null;
  }
}
