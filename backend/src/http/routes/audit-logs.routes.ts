import {
  AuditLogsListQuerySchema,
  AuditLogsListResponseSchema,
  ErrorEnvelopeSchema,
} from "@elegans/shared";
import { createRoute, OpenAPIHono } from "@hono/zod-openapi";
import {
  type AuditLogsService,
  createSupabaseAuditLogsService,
} from "../../application/services/platform/audit-logs.service.js";
import type { AppBindings, AppDependencies } from "../../types.js";
import { createAuthMiddleware } from "../middleware/auth.middleware.js";
import { requireAdmin } from "../middleware/rbac.middleware.js";

const listAuditLogsRoute = createRoute({
  method: "get",
  path: "/",
  tags: ["Audit Logs"],
  summary:
    "Query immutable studio audit trail logs with actor metadata and filters (Admin only)",
  request: { query: AuditLogsListQuerySchema },
  responses: {
    200: {
      description: "Paginated audit trail records",
      content: {
        "application/json": { schema: AuditLogsListResponseSchema },
      },
    },
    401: {
      description: "Authentication required",
      content: { "application/json": { schema: ErrorEnvelopeSchema } },
    },
    403: {
      description: "Admin access required",
      content: { "application/json": { schema: ErrorEnvelopeSchema } },
    },
  },
});

export function createAuditLogsRouter(
  deps: AppDependencies,
  service: AuditLogsService = createSupabaseAuditLogsService(deps),
) {
  const router = new OpenAPIHono<AppBindings>();

  router.use("*", createAuthMiddleware(deps));
  router.use("*", requireAdmin());

  router.openapi(listAuditLogsRoute, async (c) => {
    const query = c.req.valid("query");
    const result = await service.listAuditLogs(query);
    return c.json(result, 200);
  });

  return router;
}
