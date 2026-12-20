import {
  type CreateExportRequest,
  ERROR_CODES,
  type ExportFormat,
  type ExportJobSchema,
  type ExportModule,
  type ExportsListQuery,
  type ExportsListResponseSchema,
  isRoleAdmin,
} from "@elegans/shared";
import { tasks as triggerTasks } from "@trigger.dev/sdk/v3";
import type { z } from "zod";
import { recordAudit } from "../../../application/common/audit-recorder.js";
import { AppError } from "../../../application/common/errors.js";
import type { RequestMeta } from "../../../application/common/request-meta.js";
import { requireAdminSupabase } from "../../../application/common/supabase-context.js";
import type { AuthContext } from "../../../application/ports/auth.port.js";
import {
  ADMIN_ONLY_EXPORT_MODULES,
  type CoordinatorExportScope,
} from "../../../domain/exports/scope.js";
import { buildPaginationMeta } from "../../../domain/shared/pagination.js";
import { resolveCoordinatorExportScope } from "../../../infrastructure/db/queries/coordinator-scope.js";
import { runAsyncExportJob } from "../../../jobs/async-export-job.js";
import type { AppDependencies } from "../../../types.js";

export type ExportJobRecord = z.infer<typeof ExportJobSchema>;
export type ExportsListResponse = z.infer<typeof ExportsListResponseSchema>;

export interface ExportsService {
  requestExport(params: {
    module: ExportModule;
    input: CreateExportRequest;
    actor: AuthContext;
    requestMeta: RequestMeta;
  }): Promise<ExportJobRecord>;
  listExports(params: {
    query: ExportsListQuery;
    actor: AuthContext;
  }): Promise<ExportsListResponse>;
  getExportJob(params: {
    id: string;
    actor: AuthContext;
  }): Promise<ExportJobRecord | null>;
}

export function createSupabaseExportsService(
  deps: AppDependencies,
): ExportsService {
  async function signDownloadUrl(
    storagePath: string | null,
  ): Promise<string | null> {
    if (!storagePath || !deps.adminSupabase) return null;
    const { data } = await deps.adminSupabase.storage
      .from("exports")
      .createSignedUrl(storagePath, 900);
    return data?.signedUrl ?? null;
  }

  return {
    async requestExport({ module, input, actor, requestMeta }) {
      if (!isRoleAdmin(actor.roleTier) && ADMIN_ONLY_EXPORT_MODULES.has(module)) {
        throw new AppError({
          code: ERROR_CODES.ADMIN_AUTHORIZATION_REQUIRED,
          status: 403,
          message: `Administrator privileges are required to export the "${module}" module.`,
        });
      }

      if (
        (module === "receipt" || module === "event_summary") &&
        !input.recordId
      ) {
        throw new AppError({
          code: ERROR_CODES.VALIDATION_ERROR,
          status: 422,
          message: `Export module "${module}" requires a target recordId.`,
        });
      }

      const resolvedFormat: ExportFormat =
        module === "receipt" || module === "event_summary"
          ? "html_pdf"
          : input.format;

      const admin = requireAdminSupabase(deps);

      if (
        module === "event_summary" &&
        !isRoleAdmin(actor.roleTier) &&
        input.recordId
      ) {
        let scope: CoordinatorExportScope;
        try {
          scope = await resolveCoordinatorExportScope(admin, actor.userId);
        } catch (err) {
          if (err instanceof AppError) {
            throw err;
          }
          throw new AppError({
            code: ERROR_CODES.INTERNAL_ERROR,
            status: 500,
            message: "Failed to verify coordinator export access scope.",
            cause: err,
          });
        }
        if (!scope.eventIds.includes(input.recordId)) {
          throw new AppError({
            code: ERROR_CODES.FORBIDDEN_SCOPE,
            status: 403,
            message: "You do not have access to export this event.",
          });
        }
      }

      const { data: created, error } = await admin
        .from("export_jobs")
        .insert({
          requested_by: actor.userId,
          module,
          format: resolvedFormat,
          filters: {
            ...(input.recordId ? { recordId: input.recordId } : {}),
            ...(input.dateFrom ? { dateFrom: input.dateFrom } : {}),
            ...(input.dateTo ? { dateTo: input.dateTo } : {}),
            ...(input.statusFilter ? { statusFilter: input.statusFilter } : {}),
          },
          status: "queued",
        })
        .select("*")
        .single();

      if (error || !created) {
        throw new AppError({
          code: ERROR_CODES.INTERNAL_ERROR,
          status: 500,
          message: "Failed to initialize export job.",
          cause: error,
        });
      }

      await recordAudit(admin, deps.logger, {
        actorId: actor.userId,
        requestMeta,
        action: "export.requested",
        targetType: "export_jobs",
        targetId: created.id,
        metadata: {
          exportCode: created.export_code,
          module,
          format: resolvedFormat,
        },
      });

      if (deps.env.TRIGGER_SECRET_KEY) {
        try {
          await triggerTasks.trigger("async-export-job", {
            exportJobId: created.id,
          });
          return {
            id: created.id,
            exportCode: created.export_code,
            requestedBy: created.requested_by,
            module: created.module,
            format: created.format,
            status: created.status,
            storagePath: created.storage_path,
            rowCount: created.row_count,
            errorMessage: created.error_message,
            downloadUrl: null,
            expiresAt: created.expires_at,
            createdAt: created.created_at,
            updatedAt: created.updated_at,
          };
        } catch (trigErr) {
          deps.logger.warn(
            { err: trigErr, exportJobId: created.id },
            "Trigger.dev dispatch failed; falling back to inline export execution",
          );
        }
      }

      const result = await runAsyncExportJob({
        exportJobId: created.id,
        deps: { adminSupabase: admin, logger: deps.logger },
      });

      const { data: refreshed } = await admin
        .from("export_jobs")
        .select("*")
        .eq("id", created.id)
        .single();

      const finalRow = refreshed ?? created;

      return {
        id: finalRow.id,
        exportCode: finalRow.export_code,
        requestedBy: finalRow.requested_by,
        module: finalRow.module,
        format: finalRow.format,
        status: finalRow.status,
        storagePath: finalRow.storage_path,
        rowCount: finalRow.row_count,
        errorMessage: finalRow.error_message,
        downloadUrl: result.downloadUrl,
        expiresAt: finalRow.expires_at,
        createdAt: finalRow.created_at,
        updatedAt: finalRow.updated_at,
      };
    },

    async listExports({ query, actor }) {
      const admin = requireAdminSupabase(deps);
      const offset = (query.page - 1) * query.pageSize;

      let req = admin
        .from("export_jobs")
        .select("*", { count: "exact" })
        .order("created_at", { ascending: false });

      if (!isRoleAdmin(actor.roleTier)) {
        req = req.eq("requested_by", actor.userId);
      }

      const { data, count, error } = await req.range(
        offset,
        offset + query.pageSize - 1,
      );
      if (error) {
        throw new AppError({
          code: ERROR_CODES.INTERNAL_ERROR,
          status: 500,
          message: "Failed to load export jobs.",
          cause: error,
        });
      }

      const pageRows = data ?? [];
      const items: ExportJobRecord[] = await Promise.all(
        pageRows.map(async (row) => ({
          id: row.id,
          exportCode: row.export_code,
          requestedBy: row.requested_by,
          module: row.module,
          format: row.format,
          status: row.status,
          storagePath: row.storage_path,
          rowCount: row.row_count,
          errorMessage: row.error_message,
          downloadUrl:
            row.status === "completed"
              ? await signDownloadUrl(row.storage_path)
              : null,
          expiresAt: row.expires_at,
          createdAt: row.created_at,
          updatedAt: row.updated_at,
        })),
      );

      return {
        items,
        meta: buildPaginationMeta(
          count ?? pageRows.length,
          query.page,
          query.pageSize,
        ),
      };
    },

    async getExportJob({ id, actor }) {
      const admin = requireAdminSupabase(deps);

      const { data: row, error } = await admin
        .from("export_jobs")
        .select("*")
        .eq("id", id)
        .maybeSingle();

      if (error) {
        throw new AppError({
          code: ERROR_CODES.INTERNAL_ERROR,
          status: 500,
          message: "Failed to load export job.",
          cause: error,
        });
      }
      if (!row) return null;

      if (!isRoleAdmin(actor.roleTier) && row.requested_by !== actor.userId) {
        throw new AppError({
          code: ERROR_CODES.FORBIDDEN_SCOPE,
          status: 403,
          message: "You do not have permission to access this export job.",
        });
      }

      return {
        id: row.id,
        exportCode: row.export_code,
        requestedBy: row.requested_by,
        module: row.module,
        format: row.format,
        status: row.status,
        storagePath: row.storage_path,
        rowCount: row.row_count,
        errorMessage: row.error_message,
        downloadUrl:
          row.status === "completed"
            ? await signDownloadUrl(row.storage_path)
            : null,
        expiresAt: row.expires_at,
        createdAt: row.created_at,
        updatedAt: row.updated_at,
      };
    },
  };
}
