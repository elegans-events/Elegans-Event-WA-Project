import {
  boolean,
  date,
  integer,
  jsonb,
  numeric,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  time,
  timestamp,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";

export const systemRoleTierEnum = pgEnum("system_role_tier", [
  "admin",
  "coordinator",
]);

export const staffAccountStatusEnum = pgEnum("staff_account_status", [
  "pending_invite",
  "active",
  "suspended",
  "archived",
]);

export const currencyCodeEnum = pgEnum("currency_code", ["USD", "EUR", "GBP"]);

export const bookingLifecycleStatusEnum = pgEnum("booking_lifecycle_status", [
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
]);

export const eventStatusEnum = pgEnum("event_status", [
  "in_planning",
  "confirmed",
  "in_progress",
  "completed",
  "cancelled",
]);

export const vendorCategoryEnum = pgEnum("vendor_category", [
  "catering_food",
  "floral_decor",
  "lighting_sound",
  "photography_video",
  "venue_marquee",
  "other",
]);

export const eventVendorStatusEnum = pgEnum("event_vendor_status", [
  "pending_quote",
  "confirmed",
  "cancelled",
]);

export const paymentTypeEnum = pgEnum("payment_type", [
  "deposit",
  "additional_payment",
  "refund",
]);

export const paymentMethodEnum = pgEnum("payment_method", [
  "bank_transfer",
  "online_deposit",
  "cheque",
  "cash",
]);

export const taskPriorityEnum = pgEnum("task_priority", [
  "low",
  "medium",
  "high",
]);

export const taskStatusEnum = pgEnum("task_status", [
  "pending",
  "in_progress",
  "completed",
]);

export const assignmentAccessTierEnum = pgEnum("assignment_access_tier", [
  "assigned_lead",
  "co_lead",
  "support",
]);

export const notificationCategoryEnum = pgEnum("notification_category", [
  "new_enquiry",
  "client_created",
  "booking_updated",
  "booking_status_changed",
  "event_updated",
  "task_assigned",
  "task_updated",
  "payment_recorded",
  "staff_invited",
]);

export const galleryCategoryEnum = pgEnum("gallery_category", [
  "weddings",
  "corporate",
  "occasions",
  "birthdays",
  "anniversaries",
  "fundraisers",
  "galas",
  "themed_parties",
]);

export const studioSettings = pgTable("studio_settings", {
  id: uuid("id").primaryKey().defaultRandom(),
  singletonKey: boolean("singleton_key").notNull().default(true).unique(),
  studioName: text("studio_name").notNull().default("Élégans Events"),
  studioVersion: text("studio_version").notNull().default("v2.4"),
  officeLabel: text("office_label")
    .notNull()
    .default("United States · Luxury Events"),
  defaultCurrency: currencyCodeEnum("default_currency").notNull().default("USD"),
  timezone: text("timezone").notNull().default("America/New_York"),
  supportEmail: text("support_email")
    .notNull()
    .default("support@elegansevents.com"),
  conciergeEmail: text("concierge_email")
    .notNull()
    .default("concierge@elegansevents.com"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const staffProfiles = pgTable("staff_profiles", {
  id: uuid("id").primaryKey(),
  staffCode: text("staff_code").notNull().unique(),
  email: text("email").notNull().unique(),
  fullName: text("full_name").notNull(),
  specialtyTitle: text("specialty_title")
    .notNull()
    .default("Event Coordinator"),
  phone: text("phone"),
  avatarUrl: text("avatar_url"),
  roleTier: systemRoleTierEnum("role_tier").notNull().default("coordinator"),
  status: staffAccountStatusEnum("status").notNull().default("active"),
  mustChangePassword: boolean("must_change_password").notNull().default(false),
  notifyBookingUpdates: boolean("notify_booking_updates").notNull().default(true),
  notifyPaymentAlerts: boolean("notify_payment_alerts").notNull().default(false),
  notifyTaskReminders: boolean("notify_task_reminders").notNull().default(true),
  lastPasswordChangeAt: timestamp("last_password_change_at", {
    withTimezone: true,
  })
    .notNull()
    .defaultNow(),
  lastActiveAt: timestamp("last_active_at", { withTimezone: true }),
  joinedAt: timestamp("joined_at", { withTimezone: true }).notNull().defaultNow(),
  deletedAt: timestamp("deleted_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const roles = pgTable("roles", {
  id: uuid("id").primaryKey().defaultRandom(),
  slug: text("slug").notNull().unique(),
  name: text("name").notNull().unique(),
  roleTier: systemRoleTierEnum("role_tier").notNull(),
  description: text("description"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const permissions = pgTable("permissions", {
  id: uuid("id").primaryKey().defaultRandom(),
  key: text("key").notNull().unique(),
  description: text("description").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const rolePermissions = pgTable(
  "role_permissions",
  {
    roleId: uuid("role_id")
      .notNull()
      .references(() => roles.id, { onDelete: "cascade" }),
    permissionId: uuid("permission_id")
      .notNull()
      .references(() => permissions.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.roleId, t.permissionId] })],
);

export const staffRoles = pgTable(
  "staff_roles",
  {
    staffId: uuid("staff_id")
      .notNull()
      .references(() => staffProfiles.id, { onDelete: "cascade" }),
    roleId: uuid("role_id")
      .notNull()
      .references(() => roles.id, { onDelete: "cascade" }),
    assignedBy: uuid("assigned_by").references(() => staffProfiles.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.staffId, t.roleId] })],
);

export const staffInvitations = pgTable("staff_invitations", {
  id: uuid("id").primaryKey().defaultRandom(),
  email: text("email").notNull(),
  fullName: text("full_name").notNull(),
  specialtyTitle: text("specialty_title")
    .notNull()
    .default("Event Coordinator"),
  roleTier: systemRoleTierEnum("role_tier").notNull().default("coordinator"),
  tokenHash: text("token_hash").notNull().unique(),
  invitedBy: uuid("invited_by")
    .notNull()
    .references(() => staffProfiles.id, { onDelete: "restrict" }),
  staffProfileId: uuid("staff_profile_id").references(() => staffProfiles.id, {
    onDelete: "set null",
  }),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  acceptedAt: timestamp("accepted_at", { withTimezone: true }),
  revokedAt: timestamp("revoked_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const clients = pgTable("clients", {
  id: uuid("id").primaryKey().defaultRandom(),
  clientCode: text("client_code").notNull().unique(),
  fullName: text("full_name").notNull(),
  email: text("email").notNull(),
  phone: text("phone").notNull(),
  address: text("address"),
  area: text("area"),
  notes: varchar("notes", { length: 400 }),
  isVip: boolean("is_vip").notNull().default(false),
  createdBy: uuid("created_by").references(() => staffProfiles.id, {
    onDelete: "set null",
  }),
  deletedAt: timestamp("deleted_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const enquiries = pgTable("enquiries", {
  id: uuid("id").primaryKey().defaultRandom(),
  enquiryCode: text("enquiry_code").notNull().unique(),
  source: text("source").notNull(),
  clientId: uuid("client_id").references(() => clients.id, {
    onDelete: "set null",
  }),
  contactName: text("contact_name").notNull(),
  contactEmail: text("contact_email").notNull(),
  contactPhone: text("contact_phone").notNull(),
  eventType: text("event_type").notNull(),
  preferredEventDate: date("preferred_event_date"),
  isDateTbd: boolean("is_date_tbd").notNull().default(false),
  eventInformation: text("event_information").notNull(),
  relevantNotes: varchar("relevant_notes", { length: 400 }),
  status: bookingLifecycleStatusEnum("status").notNull().default("new_enquiry"),
  assignedCoordinatorId: uuid("assigned_coordinator_id").references(
    () => staffProfiles.id,
    { onDelete: "set null" },
  ),
  convertedBookingId: uuid("converted_booking_id"),
  createdBy: uuid("created_by").references(() => staffProfiles.id, {
    onDelete: "set null",
  }),
  deletedAt: timestamp("deleted_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const bookings = pgTable("bookings", {
  id: uuid("id").primaryKey().defaultRandom(),
  bookingCode: text("booking_code").notNull().unique(),
  referenceId: text("reference_id").notNull().unique(),
  contractCode: text("contract_code"),
  enquiryId: uuid("enquiry_id").references(() => enquiries.id, {
    onDelete: "set null",
  }),
  clientId: uuid("client_id")
    .notNull()
    .references(() => clients.id, { onDelete: "restrict" }),
  assignedCoordinatorId: uuid("assigned_coordinator_id").references(
    () => staffProfiles.id,
    { onDelete: "set null" },
  ),
  title: text("title").notNull(),
  eventType: text("event_type").notNull(),
  bookingPackage: text("booking_package"),
  eventDate: date("event_date"),
  startTime: time("start_time"),
  endTime: time("end_time"),
  setupWindow: text("setup_window"),
  venue: text("venue"),
  area: text("area"),
  estimatedGuests: integer("estimated_guests"),
  cateringPartner: text("catering_partner"),
  floorLeadSummary: text("floor_lead_summary"),
  setupDetails: text("setup_details"),
  notes: text("notes"),
  readinessChecklist: jsonb("readiness_checklist").notNull().default([]),
  status: bookingLifecycleStatusEnum("status")
    .notNull()
    .default("awaiting_deposit"),
  currency: currencyCodeEnum("currency").notNull().default("USD"),
  agreedAmount: numeric("agreed_amount", { precision: 12, scale: 2 })
    .notNull()
    .default("0"),
  paymentTerm: text("payment_term"),
  balanceDueDate: date("balance_due_date"),
  createdBy: uuid("created_by").references(() => staffProfiles.id, {
    onDelete: "set null",
  }),
  deletedAt: timestamp("deleted_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const events = pgTable("events", {
  id: uuid("id").primaryKey().defaultRandom(),
  eventCode: text("event_code").notNull().unique(),
  bookingId: uuid("booking_id").references(() => bookings.id, {
    onDelete: "set null",
  }),
  clientId: uuid("client_id")
    .notNull()
    .references(() => clients.id, { onDelete: "restrict" }),
  title: text("title").notNull(),
  eventType: text("event_type").notNull(),
  eventDate: date("event_date").notNull(),
  startTime: timestamp("start_time", { withTimezone: true }).notNull(),
  endTime: timestamp("end_time", { withTimezone: true }).notNull(),
  teardownTime: timestamp("teardown_time", { withTimezone: true }),
  venue: text("venue").notNull(),
  area: text("area"),
  guestCount: integer("guest_count"),
  vipCount: integer("vip_count"),
  description: text("description"),
  status: eventStatusEnum("status").notNull().default("in_planning"),
  createdBy: uuid("created_by").references(() => staffProfiles.id, {
    onDelete: "set null",
  }),
  deletedAt: timestamp("deleted_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const staffAssignments = pgTable("staff_assignments", {
  id: uuid("id").primaryKey().defaultRandom(),
  eventId: uuid("event_id")
    .notNull()
    .references(() => events.id, { onDelete: "cascade" }),
  staffId: uuid("staff_id")
    .notNull()
    .references(() => staffProfiles.id, { onDelete: "cascade" }),
  assignmentRole: text("assignment_role")
    .notNull()
    .default("Event Coordinator"),
  accessTier: assignmentAccessTierEnum("access_tier")
    .notNull()
    .default("assigned_lead"),
  shiftStart: timestamp("shift_start", { withTimezone: true }).notNull(),
  shiftEnd: timestamp("shift_end", { withTimezone: true }).notNull(),
  checkInStatus: text("check_in_status").notNull().default("scheduled"),
  checkedInAt: timestamp("checked_in_at", { withTimezone: true }),
  reminder24hSentAt: timestamp("reminder_24h_sent_at", { withTimezone: true }),
  assignedBy: uuid("assigned_by").references(() => staffProfiles.id, {
    onDelete: "set null",
  }),
  deletedAt: timestamp("deleted_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const vendors = pgTable("vendors", {
  id: uuid("id").primaryKey().defaultRandom(),
  vendorCode: text("vendor_code").notNull().unique(),
  businessName: text("business_name").notNull(),
  contactPerson: text("contact_person").notNull(),
  phone: text("phone"),
  email: text("email"),
  serviceCategory: vendorCategoryEnum("service_category")
    .notNull()
    .default("other"),
  address: text("address"),
  specialties: text("specialties"),
  notes: text("notes"),
  status: text("status").notNull().default("active"),
  createdBy: uuid("created_by").references(() => staffProfiles.id, {
    onDelete: "set null",
  }),
  deletedAt: timestamp("deleted_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const payments = pgTable("payments", {
  id: uuid("id").primaryKey().defaultRandom(),
  paymentCode: text("payment_code").notNull().unique(),
  receiptCode: text("receipt_code").notNull().unique(),
  bookingId: uuid("booking_id")
    .notNull()
    .references(() => bookings.id, { onDelete: "restrict" }),
  eventId: uuid("event_id").references(() => events.id, {
    onDelete: "set null",
  }),
  clientId: uuid("client_id")
    .notNull()
    .references(() => clients.id, { onDelete: "restrict" }),
  paymentType: paymentTypeEnum("payment_type").notNull(),
  currency: currencyCodeEnum("currency").notNull().default("USD"),
  amount: numeric("amount", { precision: 12, scale: 2 }).notNull(),
  paymentDate: date("payment_date").notNull(),
  paymentMethod: paymentMethodEnum("payment_method").notNull(),
  referenceNumber: text("reference_number"),
  notes: text("notes"),
  recordedBy: uuid("recorded_by")
    .notNull()
    .references(() => staffProfiles.id, { onDelete: "restrict" }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const tasks = pgTable("tasks", {
  id: uuid("id").primaryKey().defaultRandom(),
  taskCode: text("task_code").notNull().unique(),
  eventId: uuid("event_id")
    .notNull()
    .references(() => events.id, { onDelete: "cascade" }),
  assignedTo: uuid("assigned_to")
    .notNull()
    .references(() => staffProfiles.id, { onDelete: "restrict" }),
  assignedBy: uuid("assigned_by").references(() => staffProfiles.id, {
    onDelete: "set null",
  }),
  title: text("title").notNull(),
  description: text("description"),
  checklist: jsonb("checklist").notNull().default([]),
  dueAt: timestamp("due_at", { withTimezone: true }).notNull(),
  priority: taskPriorityEnum("priority").notNull().default("medium"),
  status: taskStatusEnum("status").notNull().default("pending"),
  completedAt: timestamp("completed_at", { withTimezone: true }),
  deletedAt: timestamp("deleted_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const notifications = pgTable("notifications", {
  id: uuid("id").primaryKey().defaultRandom(),
  recipientId: uuid("recipient_id")
    .notNull()
    .references(() => staffProfiles.id, { onDelete: "cascade" }),
  actorId: uuid("actor_id").references(() => staffProfiles.id, {
    onDelete: "set null",
  }),
  category: notificationCategoryEnum("category").notNull(),
  title: text("title").notNull(),
  body: text("body").notNull(),
  targetType: text("target_type"),
  targetId: uuid("target_id"),
  targetCode: text("target_code"),
  isRead: boolean("is_read").notNull().default(false),
  readAt: timestamp("read_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const auditLogs = pgTable("audit_logs", {
  id: uuid("id").primaryKey().defaultRandom(),
  actorId: uuid("actor_id").references(() => staffProfiles.id, {
    onDelete: "set null",
  }),
  action: text("action").notNull(),
  targetType: text("target_type").notNull(),
  targetId: uuid("target_id"),
  metadata: jsonb("metadata").notNull().default({}),
  ipAddress: text("ip_address"),
  userAgent: text("user_agent"),
  requestId: text("request_id"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const galleryItems = pgTable("gallery_items", {
  id: uuid("id").primaryKey().defaultRandom(),
  title: text("title").notNull(),
  locationLabel: text("location_label").notNull(),
  category: galleryCategoryEnum("category").notNull(),
  subTag: text("sub_tag"),
  storagePath: text("storage_path").notNull(),
  isFeatured: boolean("is_featured").notNull().default(false),
  isPublished: boolean("is_published").notNull().default(true),
  displayOrder: integer("display_order").notNull().default(0),
  createdBy: uuid("created_by").references(() => staffProfiles.id, {
    onDelete: "set null",
  }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const idempotencyKeys = pgTable("idempotency_keys", {
  id: uuid("id").primaryKey().defaultRandom(),
  key: text("key").notNull(),
  actorScope: text("actor_scope").notNull(),
  route: text("route").notNull(),
  requestHash: text("request_hash").notNull(),
  status: text("status").notNull().default("in_progress"),
  responseStatus: integer("response_status"),
  responseBody: jsonb("response_body"),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const exportJobs = pgTable("export_jobs", {
  id: uuid("id").primaryKey().defaultRandom(),
  exportCode: text("export_code").notNull().unique(),
  requestedBy: uuid("requested_by")
    .notNull()
    .references(() => staffProfiles.id, { onDelete: "restrict" }),
  module: text("module").notNull(),
  format: text("format").notNull(),
  filters: jsonb("filters").notNull().default({}),
  status: text("status").notNull().default("queued"),
  storagePath: text("storage_path"),
  rowCount: integer("row_count"),
  errorMessage: text("error_message"),
  expiresAt: timestamp("expires_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});
