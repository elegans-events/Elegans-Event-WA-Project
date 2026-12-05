import { z } from "zod";
import {
  BookingLifecycleStatusSchema,
  CurrencyCodeSchema,
} from "../enums.js";
import {
  IsoDateSchema,
  OptimisticConcurrencySchema,
  PaginationMetaSchema,
  PaginationQuerySchema,
} from "./common.js";

export const EnquiriesListQuerySchema = PaginationQuerySchema.extend({
  status: z
    .union([z.literal("all"), BookingLifecycleStatusSchema])
    .default("all"),
  source: z
    .enum(["all", "public_web", "internal_portal"])
    .default("all"),
});
export type EnquiriesListQuery = z.infer<typeof EnquiriesListQuerySchema>;

export const CreateEnquiryRequestSchema = z.object({
  clientId: z.string().uuid("Select an existing client"),
  eventType: z.string().trim().min(2, "Event type is required").max(80),
  preferredEventDate: IsoDateSchema.optional(),
  isDateTbd: z.boolean().default(false),
  eventInformation: z
    .string()
    .trim()
    .min(5, "Event information is required")
    .max(2000),
  relevantNotes: z.string().trim().max(400).optional(),
  assignedCoordinatorId: z.string().uuid().optional(),
  initialStatus: BookingLifecycleStatusSchema.default("new_enquiry"),
});
export type CreateEnquiryRequest = z.infer<typeof CreateEnquiryRequestSchema>;

export const UpdateEnquiryRequestSchema = OptimisticConcurrencySchema.extend({
  eventType: z.string().trim().min(2).max(80).optional(),
  preferredEventDate: IsoDateSchema.nullable().optional(),
  isDateTbd: z.boolean().optional(),
  eventInformation: z.string().trim().min(5).max(2000).optional(),
  relevantNotes: z.string().trim().max(400).nullable().optional(),
  assignedCoordinatorId: z.string().uuid().nullable().optional(),
  status: BookingLifecycleStatusSchema.optional(),
});
export type UpdateEnquiryRequest = z.infer<typeof UpdateEnquiryRequestSchema>;

export const ConvertEnquiryToBookingRequestSchema = z.object({
  title: z.string().trim().min(2, "Booking title is required").max(160),
  bookingPackage: z.string().trim().max(120).optional(),
  eventDate: IsoDateSchema.optional(),
  startTime: z.string().trim().max(20).optional(),
  endTime: z.string().trim().max(20).optional(),
  venue: z.string().trim().max(240).optional(),
  area: z.string().trim().max(100).optional(),
  estimatedGuests: z.number().int().min(0).max(50000).optional(),
  currency: CurrencyCodeSchema.default("USD"),
  agreedAmount: z.number().min(0).max(100_000_000).default(0),
  paymentTerm: z.string().trim().max(160).optional(),
  balanceDueDate: IsoDateSchema.optional(),
  assignedCoordinatorId: z.string().uuid().optional(),
  setupDetails: z.string().trim().max(2000).optional(),
  notes: z.string().trim().max(1000).optional(),
});
export type ConvertEnquiryToBookingRequest = z.infer<
  typeof ConvertEnquiryToBookingRequestSchema
>;

export const EnquiryRecordSchema = z.object({
  id: z.string().uuid(),
  enquiryCode: z.string(),
  source: z.enum(["public_web", "internal_portal"]),
  clientId: z.string().uuid().nullable(),
  contactName: z.string(),
  contactEmail: z.string(),
  contactPhone: z.string(),
  eventType: z.string(),
  preferredEventDate: z.string().nullable(),
  isDateTbd: z.boolean(),
  eventInformation: z.string(),
  relevantNotes: z.string().nullable(),
  status: BookingLifecycleStatusSchema,
  assignedCoordinatorId: z.string().uuid().nullable(),
  convertedBookingId: z.string().uuid().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

export const EnquiriesListResponseSchema = z.object({
  items: z.array(EnquiryRecordSchema),
  meta: PaginationMetaSchema,
  statusCounts: z.record(z.string(), z.number().int().nonnegative()),
});
