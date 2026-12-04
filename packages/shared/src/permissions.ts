import type { SystemRoleTier } from "./enums.js";

export const PERMISSIONS = {
  ALL: "*",
  CLIENT_READ_SCOPED: "client:read_scoped",
  CLIENT_CREATE: "client:create",
  CLIENT_UPDATE_ALL: "client:update_all",
  CLIENT_UPDATE_NOTES: "client:update_notes",
  CLIENT_DELETE: "client:delete",
  ENQUIRY_READ_SCOPED: "enquiry:read_scoped",
  ENQUIRY_CREATE: "enquiry:create",
  ENQUIRY_CONVERT: "enquiry:convert",
  BOOKING_READ_SCOPED: "booking:read_scoped",
  BOOKING_UPDATE_ALL: "booking:update_all",
  BOOKING_UPDATE_NOTES: "booking:update_notes",
  BOOKING_UPDATE_SETUP_STATUS: "booking:update_setup_status",
  EVENT_READ_SCOPED: "event:read_scoped",
  EVENT_CREATE: "event:create",
  EVENT_UPDATE_PERMITTED: "event:update_permitted",
  EVENT_ASSIGN_STAFF: "event:assign_staff",
  VENDOR_READ_SCOPED: "vendor:read_scoped",
  VENDOR_MANAGE: "vendor:manage",
  PAYMENT_READ_LEDGER: "payment:read_ledger",
  PAYMENT_READ_SUMMARY: "payment:read_summary",
  PAYMENT_RECORD: "payment:record",
  TASK_READ_OWN: "task:read_own",
  TASK_MANAGE_ALL: "task:manage_all",
  TASK_UPDATE_OWN_STATUS: "task:update_own_status",
  STAFF_MANAGE: "staff:manage",
  STUDIO_SETTINGS_MANAGE: "studio:settings_manage",
  EXPORT_CREATE: "export:create",
} as const;

export type PermissionKey = (typeof PERMISSIONS)[keyof typeof PERMISSIONS];

export const DEFAULT_COORDINATOR_PERMISSIONS: readonly PermissionKey[] = [
  PERMISSIONS.CLIENT_READ_SCOPED,
  PERMISSIONS.CLIENT_UPDATE_NOTES,
  PERMISSIONS.ENQUIRY_READ_SCOPED,
  PERMISSIONS.BOOKING_READ_SCOPED,
  PERMISSIONS.BOOKING_UPDATE_NOTES,
  PERMISSIONS.BOOKING_UPDATE_SETUP_STATUS,
  PERMISSIONS.EVENT_READ_SCOPED,
  PERMISSIONS.EVENT_UPDATE_PERMITTED,
  PERMISSIONS.VENDOR_READ_SCOPED,
  PERMISSIONS.TASK_READ_OWN,
  PERMISSIONS.TASK_UPDATE_OWN_STATUS,
];

export const DEFAULT_ADMIN_PERMISSIONS: readonly PermissionKey[] = [PERMISSIONS.ALL];

export function isRoleAdmin(roleTier: SystemRoleTier): boolean {
  return roleTier === "admin";
}

export function hasPermission(
  grantedPermissions: readonly string[],
  required: PermissionKey,
): boolean {
  return (
    grantedPermissions.includes(PERMISSIONS.ALL) ||
    grantedPermissions.includes(required)
  );
}
