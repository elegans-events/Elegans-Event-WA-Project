import {
  CreateExportRequestSchema,
  ERROR_CODES,
  ErrorEnvelopeSchema,
  ExportJobSchema,
  ExportModuleSchema,
  ExportsListQuerySchema,
  ExportsListResponseSchema,
  PERMISSIONS,
  UuidSchema,
} from "@elegans/shared";
import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import { AppError } from "../../application/common/errors.js";
import {
  createSupabaseExportsService,
  type ExportsService,
} from "../../application/services/platform/exports.service.js";
import { InMemoryRateLimiter } from "../../infrastructure/security/rate-limiter.js";
import type { AppBindings, AppDependencies } from "../../types.js";
import { createAuthMiddleware } from "../middleware/auth.middleware.js";
import { resolveIdempotencyMiddleware } from "../middleware/idempotency.middleware.js";
import {
  createRateLimitMiddleware,
  RATE_LIMIT_POLICIES,
} from "../middleware/rate-limit.middleware.js";
import { forMethods, requirePermission } from "../middleware/rbac.middleware.js";
import {
  extractRequestMeta,
  parseOptionalJsonBody,
} from "../middleware/request-meta.js";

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
    forMethods(["POST"], resolveIdempotencyMiddleware(deps)),
  );
  router.openapi(requestExportRoute, async (c) => {
    const auth = c.get("auth")!;
    const { module } = c.req.valid("param");
    const input = await parseOptionalJsonBody(c, CreateExportRequestSchema, {
      format: "csv",
    });

    const job = await service.requestExport({
      module,
      input,
      actor: auth,
      requestMeta: extractRequestMeta(c),
    });

    if (job.status === "queued" || job.status === "processing") {
      return c.json(job, 202);
    }
    return c.json(job, 201);
  });

  return router;
}
