import {
  CalendarQuerySchema,
  CalendarResponseSchema,
  ErrorEnvelopeSchema,
} from "@elegans/shared";
import { createRoute, OpenAPIHono } from "@hono/zod-openapi";
import {
  type CalendarService,
  createSupabaseCalendarService,
} from "../../application/services/operations/calendar.service.js";
import type { AppBindings, AppDependencies } from "../../types.js";
import { createAuthMiddleware } from "../middleware/auth.middleware.js";

const getCalendarRoute = createRoute({
  method: "get",
  path: "/",
  tags: ["Calendar"],
  summary:
    "Unified timezone-aware Day/Week/Month calendar returning role-scoped events and tasks",
  request: { query: CalendarQuerySchema },
  responses: {
    200: {
      description: "Calendar items and monthly/weekly summary metrics",
      content: { "application/json": { schema: CalendarResponseSchema } },
    },
    401: {
      description: "Authentication required",
      content: { "application/json": { schema: ErrorEnvelopeSchema } },
    },
  },
});

export function createCalendarRouter(
  deps: AppDependencies,
  service: CalendarService = createSupabaseCalendarService(deps),
) {
  const router = new OpenAPIHono<AppBindings>();

  router.use("*", createAuthMiddleware(deps));

  router.openapi(getCalendarRoute, async (c) => {
    const auth = c.get("auth")!;
    const userSupabase = c.get("userSupabase")!;
    const query = c.req.valid("query");
    const result = await service.getCalendar({
      query,
      actor: auth,
      userSupabase,
    });
    return c.json(result, 200);
  });

  return router;
}
