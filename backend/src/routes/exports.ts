import {
  CreateExportRequestSchema,
  type CreateExportRequest,
  ERROR_CODES,
  ErrorEnvelopeSchema,
  type ExportFormat,
  ExportJobSchema,
  type ExportModule,
  ExportModuleSchema,
  ExportsListQuerySchema,
  type ExportsListQuery,
  ExportsListResponseSchema,
  isRoleAdmin,
  PERMISSIONS,
  UuidSchema,
} from "@elegans/shared";
import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import { tasks as triggerTasks } from "@trigger.dev/sdk/v3";
import {
  type CoordinatorExportScope,
  resolveCoordinatorExportScope,
  runAsyncExportJob,
} from "../jobs/async-export-job.js";
import { writeAuditLog } from "../lib/audit.js";
import { AppError } from "../lib/errors.js";
import { buildPaginationMeta, slicePage } from "../lib/pagination.js";
import {
  createRateLimitMiddleware,
  extractClientIp,
  InMemoryRateLimiter,
  RATE_LIMIT_POLICIES,
} from "../lib/rate-limit.js";
import { createAuthMiddleware } from "../middleware/auth.js";
import {
  createIdempotencyMiddleware,
  InMemoryIdempotencyStore,
} from "../middleware/idempotency.js";
import { forMethods, requirePermission } from "../middleware/rbac.js";
import type { AppBindings, AppDependencies, AuthContext } from "../types.js";
import type { RequestMeta } from "./staff.js";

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

const ADMIN_ONLY_MODULES = new Set<ExportModule>([
  "payments",
  "staff_audit",
  "receipt",
]);

export function createSupabaseExportsService(
  deps: AppDependencies,
): ExportsService {
  function requireAdminClient() {
    if (!deps.adminSupabase) {
      throw new AppError({
        code: ERROR_CODES.SERVICE_UNAVAILABLE,
        status: 503,
        message: "Supabase admin client is not configured.",
      });
    }
    return deps.adminSupabase;
  }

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
      if (!isRoleAdmin(actor.roleTier) && ADMIN_ONLY_MODULES.has(module)) {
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

      const admin = requireAdminClient();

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

      await writeAuditLog(admin, deps.logger, {
        actorId: actor.userId,
        action: "export.requested",
        targetType: "export_jobs",
        targetId: created.id,
        metadata: {
          exportCode: created.export_code,
          module,
          format: resolvedFormat,
        },
        ipAddress: requestMeta.ip,
        userAgent: requestMeta.userAgent,
        requestId: requestMeta.requestId,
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
      const admin = requireAdminClient();

      let req = admin
        .from("export_jobs")
        .select("*")
        .order("created_at", { ascending: false });

      if (!isRoleAdmin(actor.roleTier)) {
        req = req.eq("requested_by", actor.userId);
      }

      const { data, error } = await req;
      if (error) {
        throw new AppError({
          code: ERROR_CODES.INTERNAL_ERROR,
          status: 500,
          message: "Failed to load export jobs.",
          cause: error,
        });
      }

      const rows = data ?? [];
      const pageRows = slicePage(rows, query.page, query.pageSize);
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
        meta: buildPaginationMeta(rows.length, query.page, query.pageSize),
      };
    },

    async getExportJob({ id, actor }) {
      const admin = requireAdminClient();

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

const requestExportRoute = createRoute({
  method: "post",
  path: "/{module}",
  tags: ["Exports"],
  summary:
    "Create an async CSV or printable HTML export with role-based module gating",
  request: {
    params: z.object({ module: ExportModuleSchema }),
    body: {
      required: false,
      content: { "application/json": { schema: CreateExportRequestSchema } },
    },
  },
  responses: {
    201: {
      description: "Export completed with signed 15-minute URL",
      content: { "application/json": { schema: ExportJobSchema } },
    },
    202: {
      description: "Export queued for async background worker",
      content: { "application/json": { schema: ExportJobSchema } },
    },
    403: {
      description: "Insufficient role or module export permission",
      content: { "application/json": { schema: ErrorEnvelopeSchema } },
    },
  },
});

const listExportsRoute = createRoute({
  method: "get",
  path: "/",
  tags: ["Exports"],
  summary: "List export jobs requested by the caller (or all for Admin)",
  request: { query: ExportsListQuerySchema },
  responses: {
    200: {
      description: "Export jobs history",
      content: { "application/json": { schema: ExportsListResponseSchema } },
    },
  },
});

const getExportRoute = createRoute({
  method: "get",
  path: "/{id}",
  tags: ["Exports"],
  summary: "Poll an export job status and mint a fresh 15-minute signed URL",
  request: { params: z.object({ id: UuidSchema }) },
  responses: {
    200: {
      description: "Export job record",
      content: { "application/json": { schema: ExportJobSchema } },
    },
    404: {
      description: "Export job not found",
      content: { "application/json": { schema: ErrorEnvelopeSchema } },
    },
  },
});

export function createExportsRouter(
  deps: AppDependencies,
  service: ExportsService = createSupabaseExportsService(deps),
) {
  const router = new OpenAPIHono<AppBindings>();
  const rateLimiter = deps.rateLimiter ?? new InMemoryRateLimiter();
  const idempotencyStore =
    deps.idempotencyStore ?? new InMemoryIdempotencyStore();

  router.use("*", createAuthMiddleware(deps));
  router.use("*", requirePermission(PERMISSIONS.EXPORT_CREATE));

  router.openapi(listExportsRoute, async (c) => {
    const auth = c.get("auth")!;
    const query = c.req.valid("query");
    const result = await service.listExports({ query, actor: auth });
    return c.json(result, 200);
  });

  router.openapi(getExportRoute, async (c) => {
    const auth = c.get("auth")!;
    const { id } = c.req.valid("param");
    const job = await service.getExportJob({ id, actor: auth });
    if (!job) {
      throw new AppError({
        code: ERROR_CODES.RESOURCE_NOT_FOUND,
        status: 404,
        message: "Export job was not found.",
      });
    }
    return c.json(job, 200);
  });

  router.use(
    "/:module",
    forMethods(
      ["POST"],
      createRateLimitMiddleware(rateLimiter, RATE_LIMIT_POLICIES.EXPORTS),
    ),
  );
  router.use(
    "/:module",
    forMethods(["POST"], createIdempotencyMiddleware(idempotencyStore)),
  );
  router.openapi(requestExportRoute, async (c) => {
    const auth = c.get("auth")!;
    const { module } = c.req.valid("param");
    let input: CreateExportRequest = { format: "csv" };
    const raw = await c.req.text();
    if (raw.trim().length > 0) {
      let parsedJson: unknown;
      try {
        parsedJson = JSON.parse(raw);
      } catch {
        throw new AppError({
          code: ERROR_CODES.INVALID_JSON,
          status: 400,
          message: "Request body is not valid JSON.",
        });
      }
      input = CreateExportRequestSchema.parse(parsedJson);
    }

    const job = await service.requestExport({
      module,
      input,
      actor: auth,
      requestMeta: {
        ip: extractClientIp(c),
        userAgent: c.req.header("user-agent") ?? null,
        requestId: c.get("requestId"),
      },
    });

    if (job.status === "queued" || job.status === "processing") {
      return c.json(job, 202);
    }
    return c.json(job, 201);
  });

  return router;
}
