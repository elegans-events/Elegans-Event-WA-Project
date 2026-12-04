import { z } from "zod";

export const SYSTEM_ROLE_TIERS = ["admin", "coordinator"] as const;
export type SystemRoleTier = (typeof SYSTEM_ROLE_TIERS)[number];
export const SystemRoleTierSchema = z.enum(SYSTEM_ROLE_TIERS);

export const STAFF_ACCOUNT_STATUSES = [
  "pending_invite",
  "active",
  "suspended",
  "archived",
] as const;
export type StaffAccountStatus = (typeof STAFF_ACCOUNT_STATUSES)[number];
export const StaffAccountStatusSchema = z.enum(STAFF_ACCOUNT_STATUSES);

export const CURRENCY_CODES = ["USD", "PKR", "GBP"] as const;
export type CurrencyCode = (typeof CURRENCY_CODES)[number];
export const CurrencyCodeSchema = z.enum(CURRENCY_CODES);

export const BOOKING_LIFECYCLE_STATUSES = [
  "new_enquiry",
  "awaiting_response",
  "proposal_sent",
  "awaiting_deposit",
  "confirmed",
  "ready_for_setup",
  "in_progress",
  "completed",
  "cancelled",
  "refunded",
  "archived",
] as const;
export type BookingLifecycleStatus = (typeof BOOKING_LIFECYCLE_STATUSES)[number];
export const BookingLifecycleStatusSchema = z.enum(BOOKING_LIFECYCLE_STATUSES);

export const COORDINATOR_PERMITTED_BOOKING_TRANSITIONS: Readonly<
  Partial<Record<BookingLifecycleStatus, readonly BookingLifecycleStatus[]>>
> = {
  new_enquiry: ["awaiting_response", "proposal_sent"],
  awaiting_response: ["proposal_sent"],
  confirmed: ["ready_for_setup", "in_progress"],
  ready_for_setup: ["in_progress"],
};

export const ADMIN_BOOKING_TRANSITIONS: Readonly<
  Record<BookingLifecycleStatus, readonly BookingLifecycleStatus[]>
> = {
  new_enquiry: ["awaiting_response", "proposal_sent", "cancelled", "archived"],
  awaiting_response: ["proposal_sent", "awaiting_deposit", "cancelled", "archived"],
  proposal_sent: ["awaiting_deposit", "confirmed", "cancelled", "archived"],
  awaiting_deposit: ["confirmed", "cancelled", "archived"],
  confirmed: ["ready_for_setup", "in_progress", "cancelled", "refunded", "archived"],
  ready_for_setup: ["in_progress", "completed", "cancelled", "refunded"],
  in_progress: ["completed", "cancelled", "refunded"],
  completed: ["refunded", "archived"],
  cancelled: ["refunded", "archived"],
  refunded: ["archived"],
  archived: [],
};

export const EVENT_STATUSES = [
  "in_planning",
  "confirmed",
  "in_progress",
  "completed",
  "cancelled",
] as const;
export type EventStatus = (typeof EVENT_STATUSES)[number];
export const EventStatusSchema = z.enum(EVENT_STATUSES);

export const VENDOR_CATEGORIES = [
  "catering_food",
  "floral_decor",
  "lighting_sound",
  "photography_video",
  "venue_marquee",
  "other",
] as const;
export type VendorCategory = (typeof VENDOR_CATEGORIES)[number];
export const VendorCategorySchema = z.enum(VENDOR_CATEGORIES);

export const EVENT_VENDOR_STATUSES = [
  "pending_quote",
  "confirmed",
  "cancelled",
] as const;
export type EventVendorStatus = (typeof EVENT_VENDOR_STATUSES)[number];
export const EventVendorStatusSchema = z.enum(EVENT_VENDOR_STATUSES);

export const PAYMENT_TYPES = [
  "deposit",
  "additional_payment",
  "refund",
] as const;
export type PaymentType = (typeof PAYMENT_TYPES)[number];
export const PaymentTypeSchema = z.enum(PAYMENT_TYPES);

export const PAYMENT_METHODS = [
  "bank_transfer",
  "online_deposit",
  "cheque",
  "cash",
] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];
export const PaymentMethodSchema = z.enum(PAYMENT_METHODS);

export const TASK_PRIORITIES = ["low", "medium", "high"] as const;
export type TaskPriority = (typeof TASK_PRIORITIES)[number];
export const TaskPrioritySchema = z.enum(TASK_PRIORITIES);

export const TASK_STATUSES = ["pending", "in_progress", "completed"] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];
export const TaskStatusSchema = z.enum(TASK_STATUSES);

export const ASSIGNMENT_ACCESS_TIERS = [
  "assigned_lead",
  "co_lead",
  "support",
] as const;
export type AssignmentAccessTier = (typeof ASSIGNMENT_ACCESS_TIERS)[number];
export const AssignmentAccessTierSchema = z.enum(ASSIGNMENT_ACCESS_TIERS);

export const NOTIFICATION_CATEGORIES = [
  "new_enquiry",
  "client_created",
  "booking_updated",
  "booking_status_changed",
  "event_updated",
  "task_assigned",
  "task_updated",
  "payment_recorded",
  "staff_invited",
] as const;
export type NotificationCategory = (typeof NOTIFICATION_CATEGORIES)[number];
export const NotificationCategorySchema = z.enum(NOTIFICATION_CATEGORIES);

export const GALLERY_CATEGORIES = [
  "weddings",
  "corporate",
  "occasions",
  "birthdays",
  "anniversaries",
  "fundraisers",
  "galas",
  "themed_parties",
] as const;
export type GalleryCategory = (typeof GALLERY_CATEGORIES)[number];
export const GalleryCategorySchema = z.enum(GALLERY_CATEGORIES);
