import {
  AdminDashboardResponseSchema,
  CoordinatorDashboardQuerySchema,
  CoordinatorDashboardResponseSchema,
  ErrorEnvelopeSchema,
} from "@elegans/shared";
import { createRoute, OpenAPIHono } from "@hono/zod-openapi";
import {
  createSupabaseDashboardService,
  type DashboardService,
} from "../../application/services/finance/dashboard.service.js";
import type { AppBindings, AppDependencies } from "../../types.js";
import { createAuthMiddleware } from "../middleware/auth.middleware.js";
import { forMethods, requireAdmin } from "../middleware/rbac.middleware.js";

const adminDashboardRoute = createRoute({
  method: "get",
  path: "/admin",
  tags: ["Dashboard"],
  summary:
    "Fetch Admin executive dashboard KPIs, upcoming events, activity, and attention tasks",
  responses: {
    200: {
      description: "Executive dashboard overview",
      content: {
        "application/json": { schema: AdminDashboardResponseSchema },
      },
    },
    403: {
      description: "Admin access required",
      content: { "application/json": { schema: ErrorEnvelopeSchema } },
    },
  },
});

const coordinatorDashboardRoute = createRoute({
  method: "get",
  path: "/coordinator",
  tags: ["Dashboard"],
  summary: "Fetch Coordinator scoped operational dashboard overview",
  request: { query: CoordinatorDashboardQuerySchema },
  responses: {
    200: {
      description: "Coordinator dashboard overview",
      content: {
        "application/json": { schema: CoordinatorDashboardResponseSchema },
      },
    },
  },
});

export function createDashboardRouter(
  deps: AppDependencies,
  service: DashboardService = createSupabaseDashboardService(deps),
) {
  const router = new OpenAPIHono<AppBindings>();

  router.use("*", createAuthMiddleware(deps));

  router.use("/admin", forMethods(["GET"], requireAdmin()));
  router.openapi(adminDashboardRoute, async (c) => {
    const auth = c.get("auth")!;
    const result = await service.getAdminDashboard(auth);
    return c.json(result, 200);
  });

  router.openapi(coordinatorDashboardRoute, async (c) => {
    const auth = c.get("auth")!;
    const userSupabase = c.get("userSupabase")!;
    const query = c.req.valid("query");
    const result = await service.getCoordinatorDashboard({
      query,
      actor: auth,
      userSupabase,
    });
    return c.json(result, 200);
  });

  return router;
}
