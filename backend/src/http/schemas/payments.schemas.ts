import { PaymentRecordSchema } from "@elegans/shared";
import { z } from "zod";

export const RecordManualPaymentResponseSchema = z.object({
  ok: z.literal(true),
  payment: PaymentRecordSchema,
  receiptCode: z.string(),
  balanceBefore: z.string(),
  balanceAfter: z.string(),
});
export type RecordManualPaymentResponse = z.infer<
  typeof RecordManualPaymentResponseSchema
>;
