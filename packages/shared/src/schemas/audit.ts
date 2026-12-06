import { z } from "zod";
import {
  IsoDateSchema,
  PaginationMetaSchema,
  PaginationQuerySchema,
  UuidSchema,
} from "./common.js";

export const AuditLogsListQuerySchema = PaginationQuerySchema.extend({
  actorId: UuidSchema.optional(),
  action: z.string().trim().max(120).optional(),
  targetType: z.string().trim().max(80).optional(),
  targetId: UuidSchema.optional(),
  dateFrom: IsoDateSchema.optional(),
  dateTo: IsoDateSchema.optional(),
});
export type AuditLogsListQuery = z.infer<typeof AuditLogsListQuerySchema>;

export const AuditLogItemSchema = z.object({
  id: z.string().uuid(),
  actorId: z.string().uuid().nullable(),
  actorName: z.string().nullable(),
  actorEmail: z.string().nullable(),
  actorStaffCode: z.string().nullable(),
  action: z.string(),
  targetType: z.string(),
  targetId: z.string().uuid().nullable(),
  metadata: z.record(z.string(), z.unknown()),
  ipAddress: z.string().nullable(),
  userAgent: z.string().nullable(),
  requestId: z.string().nullable(),
  createdAt: z.string(),
});
export type AuditLogItem = z.infer<typeof AuditLogItemSchema>;

export const AuditLogsListResponseSchema = z.object({
  items: z.array(AuditLogItemSchema),
  meta: PaginationMetaSchema,
});
export type AuditLogsListResponse = z.infer<
  typeof AuditLogsListResponseSchema
>;
