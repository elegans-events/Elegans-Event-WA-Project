import { z } from "zod";
import {
  EventStatusSchema,
  EventVendorStatusSchema,
  VendorCategorySchema,
} from "../enums.js";
import {
  OptimisticConcurrencySchema,
  PaginationMetaSchema,
  PaginationQuerySchema,
} from "./common.js";

export const VendorsListQuerySchema = PaginationQuerySchema.extend({
  searchVendor: z.string().trim().max(120).optional(),
  searchContact: z.string().trim().max(120).optional(),
  category: z
    .union([z.literal("all"), VendorCategorySchema])
    .default("all"),
  status: z.enum(["all", "active", "inactive"]).default("all"),
});
export type VendorsListQuery = z.infer<typeof VendorsListQuerySchema>;

export const CreateVendorRequestSchema = z.object({
  businessName: z
    .string()
    .trim()
    .min(2, "Vendor / Business name is required")
    .max(160),
  contactPerson: z
    .string()
    .trim()
    .min(2, "Contact person is required")
    .max(120),
  phone: z.string().trim().min(7).max(32).optional(),
  email: z.string().trim().email("Enter a valid email").max(254).optional(),
  serviceCategory: VendorCategorySchema.default("other"),
  address: z.string().trim().max(300).optional(),
  specialties: z.string().trim().max(500).optional(),
  notes: z.string().trim().max(1000).optional(),
});
export type CreateVendorRequest = z.infer<typeof CreateVendorRequestSchema>;

export const UpdateVendorRequestSchema = OptimisticConcurrencySchema.extend({
  businessName: z.string().trim().min(2).max(160).optional(),
  contactPerson: z.string().trim().min(2).max(120).optional(),
  phone: z.string().trim().min(7).max(32).nullable().optional(),
  email: z.string().trim().email().max(254).nullable().optional(),
  serviceCategory: VendorCategorySchema.optional(),
  address: z.string().trim().max(300).nullable().optional(),
  specialties: z.string().trim().max(500).nullable().optional(),
  notes: z.string().trim().max(1000).nullable().optional(),
  status: z.enum(["active", "inactive"]).optional(),
});
export type UpdateVendorRequest = z.infer<typeof UpdateVendorRequestSchema>;

export const AssociateVendorEventRequestSchema = z.object({
  eventId: z.string().uuid("Valid eventId UUID is required"),
  status: EventVendorStatusSchema.default("pending_quote"),
  notes: z.string().trim().max(500).optional(),
});
export type AssociateVendorEventRequest = z.infer<
  typeof AssociateVendorEventRequestSchema
>;

export const VendorRecordSchema = z.object({
  id: z.string().uuid(),
  vendorCode: z.string(),
  businessName: z.string(),
  contactPerson: z.string(),
  phone: z.string().nullable(),
  email: z.string().nullable(),
  serviceCategory: VendorCategorySchema,
  address: z.string().nullable(),
  specialties: z.string().nullable(),
  notes: z.string().nullable(),
  status: z.enum(["active", "inactive"]),
  createdAt: z.string(),
  updatedAt: z.string(),
});

export const VendorsListResponseSchema = z.object({
  items: z.array(VendorRecordSchema),
  meta: PaginationMetaSchema,
});

export const VendorDetailResponseSchema = z.object({
  vendor: VendorRecordSchema,
  associatedEvents: z.array(
    z.object({
      linkId: z.string().uuid(),
      eventId: z.string().uuid(),
      eventCode: z.string(),
      title: z.string(),
      eventDate: z.string(),
      venue: z.string(),
      eventStatus: EventStatusSchema,
      vendorLinkStatus: EventVendorStatusSchema,
    }),
  ),
});
