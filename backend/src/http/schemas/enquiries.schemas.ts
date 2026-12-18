import { z } from "zod";

export const ConvertEnquiryResponseSchema = z.object({
  ok: z.literal(true),
  bookingId: z.string().uuid(),
  bookingCode: z.string(),
  clientId: z.string().uuid(),
});
export type ConvertEnquiryResponse = z.infer<
  typeof ConvertEnquiryResponseSchema
>;
