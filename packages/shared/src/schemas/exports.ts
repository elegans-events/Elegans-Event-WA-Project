import { z } from "zod";
import { PaginationMetaSchema, PaginationQuerySchema } from "./common.js";

export const EXPORT_MODULES = [
  "clients",
  "enquiries",
  "bookings",
  "payments",
  "events",
  "tasks",
  "staff_audit",
  "receipt",
  "event_summary",
] as const;
export type ExportModule = (typeof EXPORT_MODULES)[number];
export const ExportModuleSchema = z.enum(EXPORT_MODULES);

export const EXPORT_FORMATS = ["csv", "html_pdf"] as const;
export type ExportFormat = (typeof EXPORT_FORMATS)[number];
export const ExportFormatSchema = z.enum(EXPORT_FORMATS);

export const EXPORT_JOB_STATUSES = [
  "queued",
  "processing",
  "completed",
  "failed",
] as const;
export type ExportJobStatus = (typeof EXPORT_JOB_STATUSES)[number];
export const ExportJobStatusSchema = z.enum(EXPORT_JOB_STATUSES);

export const CreateExportRequestSchema = z.object({
  format: ExportFormatSchema.default("csv"),
  recordId: z.string().uuid().optional(),
  dateFrom: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
  dateTo: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
  statusFilter: z.string().trim().max(64).optional(),
});
export type CreateExportRequest = z.infer<typeof CreateExportRequestSchema>;

export const ExportJobSchema = z.object({
  id: z.string().uuid(),
  exportCode: z.string(),
  requestedBy: z.string().uuid(),
  module: ExportModuleSchema,
  format: ExportFormatSchema,
  status: ExportJobStatusSchema,
  storagePath: z.string().nullable(),
  rowCount: z.number().int().nullable(),
  errorMessage: z.string().nullable(),
  downloadUrl: z.string().nullable(),
  expiresAt: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

export const ExportsListQuerySchema = PaginationQuerySchema;
export type ExportsListQuery = z.infer<typeof ExportsListQuerySchema>;

export const ExportsListResponseSchema = z.object({
  items: z.array(ExportJobSchema),
  meta: PaginationMetaSchema,
});
