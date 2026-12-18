import { EventVendorStatusSchema } from "@elegans/shared";
import { z } from "zod";

export const CreateEventWizardResponseSchema = z.object({
  ok: z.literal(true),
  eventId: z.string().uuid(),
  eventCode: z.string(),
});

export const AssignStaffResponseSchema = z.object({
  ok: z.literal(true),
  assignmentId: z.string().uuid(),
  eventId: z.string().uuid(),
  staffId: z.string().uuid(),
  shiftStart: z.string(),
  shiftEnd: z.string(),
});

export const UpdateEventVendorRequestSchema = z.object({
  status: EventVendorStatusSchema.optional(),
  notes: z.string().trim().max(500).nullable().optional(),
});

export const EventVendorLinkResponseSchema = z.object({
  linkId: z.string().uuid(),
  eventId: z.string().uuid(),
  vendorId: z.string().uuid(),
  status: EventVendorStatusSchema,
  notes: z.string().nullable(),
});
