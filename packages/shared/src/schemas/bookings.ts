import { z } from "zod";
import {
  BookingLifecycleStatusSchema,
  CurrencyCodeSchema,
  EventStatusSchema,
} from "../enums.js";
import {
  IsoDateSchema,
  OptimisticConcurrencySchema,
  PaginationMetaSchema,
  PaginationQuerySchema,
} from "./common.js";

export const BookingsListQuerySchema = PaginationQuerySchema.extend({
  status: z
    .union([z.literal("all"), BookingLifecycleStatusSchema])
    .default("all"),
  area: z.string().trim().max(100).optional(),
  clientId: z.string().uuid().optional(),
});
export type BookingsListQuery = z.infer<typeof BookingsListQuerySchema>;

export const UpdateBookingRequestSchema = OptimisticConcurrencySchema.extend({
  clientId: z.string().uuid().optional(),
  title: z.string().trim().min(2).max(160).optional(),
  eventType: z.string().trim().min(2).max(80).optional(),
  bookingPackage: z.string().trim().max(120).nullable().optional(),
  eventDate: IsoDateSchema.nullable().optional(),
  startTime: z.string().trim().max(20).nullable().optional(),
  endTime: z.string().trim().max(20).nullable().optional(),
  setupWindow: z.string().trim().max(120).nullable().optional(),
  venue: z.string().trim().max(240).nullable().optional(),
  area: z.string().trim().max(100).nullable().optional(),
  estimatedGuests: z.number().int().min(0).max(50000).nullable().optional(),
  cateringPartner: z.string().trim().max(160).nullable().optional(),
  floorLeadSummary: z.string().trim().max(160).nullable().optional(),
  setupDetails: z.string().trim().max(2000).nullable().optional(),
  notes: z.string().trim().max(2000).nullable().optional(),
  agreedAmount: z.number().min(0).max(100_000_000).optional(),
  currency: CurrencyCodeSchema.optional(),
  paymentTerm: z.string().trim().max(160).nullable().optional(),
  balanceDueDate: IsoDateSchema.nullable().optional(),
  assignedCoordinatorId: z.string().uuid().nullable().optional(),
});
export type UpdateBookingRequest = z.infer<typeof UpdateBookingRequestSchema>;

export const UpdateBookingStatusRequestSchema = z.object({
  status: BookingLifecycleStatusSchema,
  note: z.string().trim().max(500).optional(),
});
export type UpdateBookingStatusRequest = z.infer<
  typeof UpdateBookingStatusRequestSchema
>;

export const CreateBookingNoteRequestSchema = z.object({
  title: z.string().trim().min(2).max(120).default("Coordination Note"),
  body: z.string().trim().min(2).max(1000),
});
export type CreateBookingNoteRequest = z.infer<
  typeof CreateBookingNoteRequestSchema
>;

export const ReadinessItemSchema = z.object({
  id: z.string().min(1).max(64),
  label: z.string().min(1).max(160),
  done: z.boolean(),
  dueLabel: z.string().max(64).optional(),
});

export const UpdateBookingReadinessRequestSchema = z.object({
  items: z.array(ReadinessItemSchema).max(30),
});
export type UpdateBookingReadinessRequest = z.infer<
  typeof UpdateBookingReadinessRequestSchema
>;

export const BookingListItemSchema = z.object({
  id: z.string().uuid(),
  bookingCode: z.string(),
  referenceId: z.string(),
  clientId: z.string().uuid(),
  clientName: z.string(),
  assignedCoordinatorId: z.string().uuid().nullable(),
  title: z.string(),
  eventType: z.string(),
  eventDate: z.string().nullable(),
  venue: z.string().nullable(),
  area: z.string().nullable(),
  status: BookingLifecycleStatusSchema,
  createdAt: z.string(),
  updatedAt: z.string(),
});

export const BookingsListResponseSchema = z.object({
  items: z.array(BookingListItemSchema),
  meta: PaginationMetaSchema,
  kpis: z.object({
    totalBookings: z.number().int().nonnegative(),
    openEnquiriesAndProposals: z.number().int().nonnegative(),
    confirmedAndActive: z.number().int().nonnegative(),
    awaitingDeposit: z.number().int().nonnegative(),
  }),
  statusCounts: z.record(z.string(), z.number().int().nonnegative()),
});

export const BookingDetailResponseSchema = z.object({
  booking: BookingListItemSchema.extend({
    contractCode: z.string().nullable(),
    enquiryId: z.string().uuid().nullable(),
    bookingPackage: z.string().nullable(),
    startTime: z.string().nullable(),
    endTime: z.string().nullable(),
    setupWindow: z.string().nullable(),
    estimatedGuests: z.number().int().nullable(),
    cateringPartner: z.string().nullable(),
    floorLeadSummary: z.string().nullable(),
    setupDetails: z.string().nullable(),
    notes: z.string().nullable(),
    readinessChecklist: z.array(ReadinessItemSchema),
    paymentTerm: z.string().nullable(),
    balanceDueDate: z.string().nullable(),
  }),
  client: z.object({
    id: z.string().uuid(),
    clientCode: z.string(),
    fullName: z.string(),
    email: z.string(),
    phone: z.string(),
  }),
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
  notesLog: z.array(
    z.object({
      id: z.string().uuid(),
      authorId: z.string().uuid().nullable(),
      authorName: z.string().nullable(),
      title: z.string(),
      body: z.string(),
      isStaffNote: z.boolean(),
      createdAt: z.string(),
    }),
  ),
  timeline: z.array(
    z.object({
      id: z.string().uuid(),
      actorId: z.string().uuid().nullable(),
      actorName: z.string().nullable(),
      eventKind: z.string(),
      title: z.string(),
      description: z.string().nullable(),
      fromStatus: BookingLifecycleStatusSchema.nullable(),
      toStatus: BookingLifecycleStatusSchema.nullable(),
      createdAt: z.string(),
    }),
  ),
  linkedEvents: z.array(
    z.object({
      id: z.string().uuid(),
      eventCode: z.string(),
      title: z.string(),
      eventDate: z.string(),
      venue: z.string(),
      status: EventStatusSchema,
    }),
  ),
});
