import { z } from "zod";
import {
  AssignmentAccessTierSchema,
  CurrencyCodeSchema,
  EventStatusSchema,
  EventVendorStatusSchema,
  TaskPrioritySchema,
  TaskStatusSchema,
  VendorCategorySchema,
} from "../enums.js";
import {
  IsoDateSchema,
  IsoDateTimeSchema,
  OptimisticConcurrencySchema,
  PaginationMetaSchema,
  PaginationQuerySchema,
} from "./common.js";

export const EventsListQuerySchema = PaginationQuerySchema.extend({
  searchEvent: z.string().trim().max(120).optional(),
  searchClient: z.string().trim().max(120).optional(),
  eventType: z.string().trim().max(80).optional(),
  eventDate: IsoDateSchema.optional(),
  status: z.union([z.literal("all"), EventStatusSchema]).default("all"),
  accessScope: z
    .enum(["all_authorized", "directly_assigned", "co_lead"])
    .default("all_authorized"),
});
export type EventsListQuery = z.infer<typeof EventsListQuerySchema>;

export const EventStaffInputSchema = z.object({
  staffId: z.string().uuid(),
  assignmentRole: z.string().trim().min(2).max(120).default("Event Coordinator"),
  accessTier: AssignmentAccessTierSchema.default("assigned_lead"),
  shiftStart: IsoDateTimeSchema.optional(),
  shiftEnd: IsoDateTimeSchema.optional(),
});
export type EventStaffInput = z.infer<typeof EventStaffInputSchema>;

export const EventVendorInputSchema = z.object({
  vendorId: z.string().uuid(),
  status: EventVendorStatusSchema.default("pending_quote"),
  notes: z.string().trim().max(500).optional(),
});

export const LinkEventVendorRequestSchema = EventVendorInputSchema;
export type LinkEventVendorRequest = z.infer<typeof LinkEventVendorRequestSchema>;

export const EventTaskInputSchema = z.object({
  title: z.string().trim().min(2).max(200),
  description: z.string().trim().max(1000).optional(),
  assignedTo: z.string().uuid(),
  dueAt: IsoDateTimeSchema,
  priority: TaskPrioritySchema.default("medium"),
});

export const CreateEventWizardRequestSchema = z
  .object({
    title: z.string().trim().min(2, "Event name is required").max(160),
    eventType: z.string().trim().min(2, "Event type is required").max(80),
    clientId: z.string().uuid("Client is required"),
    bookingId: z.string().uuid().optional(),
    eventDate: IsoDateSchema,
    startTime: IsoDateTimeSchema,
    endTime: IsoDateTimeSchema,
    teardownTime: IsoDateTimeSchema.optional(),
    venue: z.string().trim().min(2, "Venue is required").max(240),
    area: z.string().trim().max(100).optional(),
    guestCount: z.number().int().min(0).max(50000).optional(),
    vipCount: z.number().int().min(0).max(10000).optional(),
    description: z.string().trim().max(2500).optional(),
    status: EventStatusSchema.default("in_planning"),
    staffAssignments: z.array(EventStaffInputSchema).max(30).default([]),
    vendorLinks: z.array(EventVendorInputSchema).max(50).default([]),
    tasks: z.array(EventTaskInputSchema).max(50).default([]),
  })
  .refine((d) => Date.parse(d.endTime) > Date.parse(d.startTime), {
    message: "End time must be after start time",
    path: ["endTime"],
  });
export type CreateEventWizardRequest = z.infer<
  typeof CreateEventWizardRequestSchema
>;

export const UpdateEventRequestSchema = OptimisticConcurrencySchema.extend({
  title: z.string().trim().min(2).max(160).optional(),
  eventType: z.string().trim().min(2).max(80).optional(),
  bookingId: z.string().uuid().nullable().optional(),
  clientId: z.string().uuid().optional(),
  eventDate: IsoDateSchema.optional(),
  startTime: IsoDateTimeSchema.optional(),
  endTime: IsoDateTimeSchema.optional(),
  teardownTime: IsoDateTimeSchema.nullable().optional(),
  venue: z.string().trim().min(2).max(240).optional(),
  area: z.string().trim().max(100).nullable().optional(),
  guestCount: z.number().int().min(0).max(50000).nullable().optional(),
  vipCount: z.number().int().min(0).max(10000).nullable().optional(),
  description: z.string().trim().max(2500).nullable().optional(),
  status: EventStatusSchema.optional(),
});
export type UpdateEventRequest = z.infer<typeof UpdateEventRequestSchema>;

export const AssignStaffRequestSchema = EventStaffInputSchema.refine(
  (d) =>
    !d.shiftStart ||
    !d.shiftEnd ||
    Date.parse(d.shiftEnd) > Date.parse(d.shiftStart),
  { message: "Shift end must be after shift start", path: ["shiftEnd"] },
);
export type AssignStaffRequest = z.infer<typeof AssignStaffRequestSchema>;

export const EventListItemSchema = z.object({
  id: z.string().uuid(),
  eventCode: z.string(),
  title: z.string(),
  eventType: z.string(),
  clientId: z.string().uuid(),
  clientName: z.string(),
  bookingId: z.string().uuid().nullable(),
  eventDate: z.string(),
  startTime: z.string(),
  endTime: z.string(),
  venue: z.string(),
  guestCount: z.number().int().nullable(),
  status: EventStatusSchema,
  myAccessTier: AssignmentAccessTierSchema.nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

export const EventsListResponseSchema = z.object({
  items: z.array(EventListItemSchema),
  meta: PaginationMetaSchema,
  kpis: z.object({
    totalEvents: z.number().int().nonnegative(),
    confirmed: z.number().int().nonnegative(),
    inPlanning: z.number().int().nonnegative(),
    completed: z.number().int().nonnegative(),
    upcomingThisMonth: z.number().int().nonnegative(),
  }),
});

export const EventWorkspaceResponseSchema = z.object({
  event: EventListItemSchema.extend({
    teardownTime: z.string().nullable(),
    area: z.string().nullable(),
    vipCount: z.number().int().nullable(),
    description: z.string().nullable(),
  }),
  client: z.object({
    id: z.string().uuid(),
    clientCode: z.string(),
    fullName: z.string(),
    email: z.string(),
    phone: z.string(),
  }),
  booking: z
    .object({
      id: z.string().uuid(),
      bookingCode: z.string(),
      status: z.string(),
    })
    .nullable(),
  assignedStaff: z.array(
    z.object({
      assignmentId: z.string().uuid(),
      staffId: z.string().uuid(),
      fullName: z.string(),
      specialtyTitle: z.string(),
      assignmentRole: z.string(),
      accessTier: AssignmentAccessTierSchema,
      shiftStart: z.string(),
      shiftEnd: z.string(),
      checkInStatus: z.string(),
    }),
  ),
  relatedVendors: z.array(
    z.object({
      linkId: z.string().uuid(),
      vendorId: z.string().uuid(),
      businessName: z.string(),
      contactPerson: z.string(),
      phone: z.string().nullable(),
      email: z.string().nullable(),
      serviceCategory: VendorCategorySchema,
      status: EventVendorStatusSchema,
    }),
  ),
  relatedTasks: z.array(
    z.object({
      id: z.string().uuid(),
      taskCode: z.string(),
      title: z.string(),
      assignedTo: z.string().uuid(),
      assignedToName: z.string(),
      dueAt: z.string(),
      priority: TaskPrioritySchema,
      status: TaskStatusSchema,
      isOverdue: z.boolean(),
    }),
  ),
  financialVisibility: z.enum(["full_ledger", "status_summary", "hidden"]),
  financialOverview: z
    .object({
      currency: CurrencyCodeSchema,
      agreedAmount: z.string(),
      totalPaid: z.string(),
      outstandingBalance: z.string(),
      paidPercentage: z.number(),
    })
    .nullable(),
  paymentSummary: z
    .object({
      depositStatus: z.enum(["not_paid", "deposit_received", "settled"]),
      paidPercentage: z.number(),
      balanceDueDate: z.string().nullable(),
    })
    .nullable(),
});
