import { z } from "zod";
import {
  BookingLifecycleStatusSchema,
  CurrencyCodeSchema,
  EventStatusSchema,
  PaymentMethodSchema,
} from "../enums.js";
import {
  OptimisticConcurrencySchema,
  PaginationMetaSchema,
  PaginationQuerySchema,
} from "./common.js";

export const ClientsListQuerySchema = PaginationQuerySchema.extend({
  searchField: z.enum(["all", "name", "email", "phone"]).default("all"),
  bookingFilter: z
    .enum(["all", "with_bookings", "no_bookings", "vip"])
    .default("all"),
  area: z.string().trim().max(100).optional(),
  sort: z.enum(["recent", "name_asc", "name_desc"]).default("recent"),
});
export type ClientsListQuery = z.infer<typeof ClientsListQuerySchema>;

export const CreateClientRequestSchema = z.object({
  fullName: z.string().trim().min(2, "Full name is required").max(160),
  email: z.string().trim().email("Enter a valid email address").max(254),
  phone: z.string().trim().min(7, "Phone number is required").max(32),
  address: z.string().trim().max(300).optional(),
  area: z.string().trim().max(100).optional(),
  notes: z
    .string()
    .trim()
    .max(400, "Notes cannot exceed 400 characters")
    .optional(),
  isVip: z.boolean().default(false),
});
export type CreateClientRequest = z.infer<typeof CreateClientRequestSchema>;

export const UpdateClientRequestSchema = OptimisticConcurrencySchema.extend({
  fullName: z.string().trim().min(2).max(160).optional(),
  email: z.string().trim().email().max(254).optional(),
  phone: z.string().trim().min(7).max(32).optional(),
  address: z.string().trim().max(300).nullable().optional(),
  area: z.string().trim().max(100).nullable().optional(),
  notes: z.string().trim().max(400).nullable().optional(),
  isVip: z.boolean().optional(),
});
export type UpdateClientRequest = z.infer<typeof UpdateClientRequestSchema>;

export const UpdateClientNotesRequestSchema =
  OptimisticConcurrencySchema.extend({
    notes: z.string().trim().max(400).nullable(),
  }).strict();
export type UpdateClientNotesRequest = z.infer<
  typeof UpdateClientNotesRequestSchema
>;

export const ClientListItemSchema = z.object({
  id: z.string().uuid(),
  clientCode: z.string(),
  fullName: z.string(),
  email: z.string(),
  phone: z.string(),
  address: z.string().nullable(),
  area: z.string().nullable(),
  isVip: z.boolean(),
  relatedBookingsCount: z.number().int().nonnegative(),
  latestBookingTitle: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

export const ClientsListResponseSchema = z.object({
  items: z.array(ClientListItemSchema),
  meta: PaginationMetaSchema,
  kpis: z.object({
    totalClients: z.number().int().nonnegative(),
    activeBookingClients: z.number().int().nonnegative(),
    repeatVipClients: z.number().int().nonnegative(),
  }),
});

export const ClientCurrencyFinancialOverviewSchema = z.object({
  currency: CurrencyCodeSchema,
  agreedAmount: z.string(),
  totalPaid: z.string(),
  outstandingBalance: z.string(),
  paidPercentage: z.number(),
});

export const ClientDetailResponseSchema = z.object({
  client: ClientListItemSchema.extend({
    notes: z.string().nullable(),
  }),
  financialVisibility: z.enum(["full_ledger", "status_summary", "hidden"]),
  financialOverview: ClientCurrencyFinancialOverviewSchema.nullable(),
  financialOverviewByCurrency: z.array(ClientCurrencyFinancialOverviewSchema),
  paymentSummary: z
    .object({
      depositStatus: z.enum(["not_paid", "deposit_received", "settled"]),
      paidPercentage: z.number(),
      balanceDueDate: z.string().nullable(),
    })
    .nullable(),
  paymentHistory: z.array(
    z.object({
      id: z.string().uuid(),
      receiptCode: z.string(),
      bookingCode: z.string(),
      bookingTitle: z.string(),
      paymentDate: z.string(),
      method: PaymentMethodSchema,
      currency: CurrencyCodeSchema,
      amount: z.string(),
    }),
  ),
  relatedEnquiries: z.array(
    z.object({
      id: z.string().uuid(),
      enquiryCode: z.string(),
      eventType: z.string(),
      status: BookingLifecycleStatusSchema,
      createdAt: z.string(),
    }),
  ),
  relatedBookings: z.array(
    z.object({
      id: z.string().uuid(),
      bookingCode: z.string(),
      title: z.string(),
      eventType: z.string(),
      eventDate: z.string().nullable(),
      status: BookingLifecycleStatusSchema,
    }),
  ),
  relatedEvents: z.array(
    z.object({
      id: z.string().uuid(),
      eventCode: z.string(),
      title: z.string(),
      eventDate: z.string(),
      venue: z.string(),
      guestCount: z.number().int().nullable(),
      status: EventStatusSchema,
    }),
  ),
});
