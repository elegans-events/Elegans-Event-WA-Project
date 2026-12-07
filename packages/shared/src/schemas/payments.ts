import { z } from "zod";
import {
  CurrencyCodeSchema,
  PaymentMethodSchema,
  PaymentTypeSchema,
} from "../enums.js";
import {
  IsoDateSchema,
  OptimisticConcurrencySchema,
  PaginationMetaSchema,
  PaginationQuerySchema,
} from "./common.js";

export const PaymentsListQuerySchema = PaginationQuerySchema.extend({
  clientSearch: z.string().trim().max(120).optional(),
  eventSearch: z.string().trim().max(120).optional(),
  paymentDate: IsoDateSchema.optional(),
  paymentMethod: z
    .union([z.literal("all"), PaymentMethodSchema])
    .default("all"),
  paymentType: z.union([z.literal("all"), PaymentTypeSchema]).default("all"),
  bookingId: z.string().uuid().optional(),
  clientId: z.string().uuid().optional(),
});
export type PaymentsListQuery = z.infer<typeof PaymentsListQuerySchema>;

export const RecordManualPaymentRequestSchema = z.object({
  bookingId: z.string().uuid("Select a booking"),
  eventId: z.string().uuid().optional(),
  paymentType: PaymentTypeSchema,
  currency: CurrencyCodeSchema,
  amount: z
    .number()
    .finite()
    .positive("Payment amount must be greater than zero")
    .max(100_000_000)
    .refine(
      (n) => Math.round(n * 100) === n * 100,
      "Payment amount supports at most 2 decimal places",
    ),
  paymentDate: IsoDateSchema,
  paymentMethod: PaymentMethodSchema,
  referenceNumber: z.string().trim().max(120).optional(),
  notes: z.string().trim().max(1000).optional(),
  sendReceipt: z.boolean().optional(),
});
export type RecordManualPaymentRequest = z.infer<
  typeof RecordManualPaymentRequestSchema
>;

export const UpdatePaymentNotesRequestSchema =
  OptimisticConcurrencySchema.extend({
    notes: z.string().trim().max(1000).nullable().optional(),
    referenceNumber: z.string().trim().max(120).nullable().optional(),
  }).strict();
export type UpdatePaymentNotesRequest = z.infer<
  typeof UpdatePaymentNotesRequestSchema
>;

export const PaymentRecordSchema = z.object({
  id: z.string().uuid(),
  paymentCode: z.string(),
  receiptCode: z.string(),
  bookingId: z.string().uuid(),
  bookingCode: z.string(),
  bookingTitle: z.string(),
  eventId: z.string().uuid().nullable(),
  eventCode: z.string().nullable(),
  eventTitle: z.string().nullable(),
  clientId: z.string().uuid(),
  clientName: z.string(),
  paymentType: PaymentTypeSchema,
  currency: CurrencyCodeSchema,
  amount: z.string(),
  paymentDate: z.string(),
  paymentMethod: PaymentMethodSchema,
  referenceNumber: z.string().nullable(),
  notes: z.string().nullable(),
  recordedBy: z.string().uuid(),
  recordedByName: z.string(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

export const CurrencyTotalSchema = z.object({
  currency: CurrencyCodeSchema,
  totalAgreedAmount: z.string(),
  totalAmountPaid: z.string(),
  outstandingBalance: z.string(),
  depositsReceived: z.string(),
  additionalPaymentsReceived: z.string(),
  refundsIssued: z.string(),
  collectedPercentage: z.number(),
});

export const PaymentsSummaryResponseSchema = z.object({
  primaryCurrency: CurrencyCodeSchema,
  totalAgreedAmount: z.string(),
  totalAmountPaid: z.string(),
  outstandingBalance: z.string(),
  depositsReceived: z.string(),
  additionalPaymentsReceived: z.string(),
  pendingBalances: z.string(),
  collectedPercentage: z.number(),
  clientsWithBalanceCount: z.number().int().nonnegative(),
  paymentsDueCount: z.number().int().nonnegative(),
  byCurrency: z.array(CurrencyTotalSchema),
});

export const PaymentsListResponseSchema = z.object({
  items: z.array(PaymentRecordSchema),
  meta: PaginationMetaSchema,
  filteredTotal: z.string(),
  filteredTotalsByCurrency: z.record(z.string(), z.string()),
});

export const PaymentDetailResponseSchema = z.object({
  payment: PaymentRecordSchema,
  bookingBalance: z.object({
    currency: CurrencyCodeSchema,
    agreedAmount: z.string(),
    netPaid: z.string(),
    remainingBalance: z.string(),
    paidPercentage: z.number(),
  }),
});

export const PaymentReceiptResponseSchema = z.object({
  receiptCode: z.string(),
  paymentCode: z.string(),
  issuedAt: z.string(),
  paymentDate: z.string(),
  studio: z.object({
    studioName: z.string(),
    officeLabel: z.string(),
    supportEmail: z.string(),
  }),
  client: z.object({
    id: z.string().uuid(),
    clientCode: z.string(),
    fullName: z.string(),
    email: z.string(),
    phone: z.string(),
  }),
  booking: z.object({
    id: z.string().uuid(),
    bookingCode: z.string(),
    referenceId: z.string(),
    title: z.string(),
  }),
  paymentType: PaymentTypeSchema,
  paymentMethod: PaymentMethodSchema,
  referenceNumber: z.string().nullable(),
  currency: CurrencyCodeSchema,
  amount: z.string(),
  balanceBefore: z.string(),
  balanceAfter: z.string(),
  notes: z.string().nullable(),
  recordedByName: z.string(),
});
