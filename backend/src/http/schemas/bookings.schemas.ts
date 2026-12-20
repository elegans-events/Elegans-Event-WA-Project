import { ReadinessItemSchema } from "@elegans/shared";
import { z } from "zod";

export const BookingStatusTransitionResponseSchema = z.object({
  ok: z.literal(true),
  bookingId: z.string().uuid(),
  fromStatus: z.string(),
  toStatus: z.string(),
});

export const BookingNoteRecordSchema = z.object({
  id: z.string().uuid(),
  bookingId: z.string().uuid(),
  authorId: z.string().uuid().nullable(),
  title: z.string(),
  body: z.string(),
  isStaffNote: z.boolean(),
  createdAt: z.string(),
});

export const BookingReadinessResponseSchema = z.object({
  ok: z.literal(true),
  bookingId: z.string().uuid(),
  readinessChecklist: z.array(ReadinessItemSchema),
  updatedAt: z.string(),
});
