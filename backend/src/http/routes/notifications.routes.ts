import {
  ErrorEnvelopeSchema,
  MarkAllReadResponseSchema,
  NotificationItemSchema,
  NotificationsListQuerySchema,
  NotificationsListResponseSchema,
  ToggleNotificationReadRequestSchema,
  UuidSchema,
} from "@elegans/shared";
import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import {
  createSupabaseNotificationsService,
  type NotificationsService,
} from "../../application/services/platform/notifications.service.js";
import type { AppBindings, AppDependencies } from "../../types.js";
import { createAuthMiddleware } from "../middleware/auth.middleware.js";
import { parseOptionalJsonBody } from "../middleware/request-meta.js";

const listNotificationsRoute = createRoute({
  method: "get",
  path: "/",
  tags: ["Notifications"],
  summary:
    "Fetch caller's live notifications feed with unread count and restricted-archive masking",
  request: { query: NotificationsListQuerySchema },
  responses: {
    200: {
      description: "Notifications list and unread counter",
      content: {
        "application/json": { schema: NotificationsListResponseSchema },
      },
    },
  },
});

const toggleNotificationReadRoute = createRoute({
  method: "patch",
  path: "/{id}/read",
  tags: ["Notifications"],
  summary: "Mark a single notification read or unread",
  request: {
    params: z.object({ id: UuidSchema }),
    body: {
      required: false,
      content: {
        "application/json": { schema: ToggleNotificationReadRequestSchema },
      },
    },
  },
  responses: {
    200: {
      description: "Updated notification item",
      content: { "application/json": { schema: NotificationItemSchema } },
    },
    404: {
      description: "Notification not found",
      content: { "application/json": { schema: ErrorEnvelopeSchema } },
    },
  },
});

const markAllReadRoute = createRoute({
  method: "post",
  path: "/read-all",
  tags: ["Notifications"],
  summary: "Mark all unread notifications for the authenticated user as read",
  responses: {
    200: {
      description: "Marked count",
      content: { "application/json": { schema: MarkAllReadResponseSchema } },
    },
  },
});

export function createNotificationsRouter(
  deps: AppDependencies,
  service: NotificationsService = createSupabaseNotificationsService(),
) {
  const router = new OpenAPIHono<AppBindings>();

  router.use("*", createAuthMiddleware(deps));

  router.openapi(listNotificationsRoute, async (c) => {
    const auth = c.get("auth")!;
    const userSupabase = c.get("userSupabase")!;
    const query = c.req.valid("query");
    const result = await service.listNotifications({
      query,
      actor: auth,
      userSupabase,
    });
    return c.json(result, 200);
  });

  router.openapi(toggleNotificationReadRoute, async (c) => {
    const auth = c.get("auth")!;
    const userSupabase = c.get("userSupabase")!;
    const { id } = c.req.valid("param");
    const input = await parseOptionalJsonBody(
      c,
      ToggleNotificationReadRequestSchema,
      {},
    );
    const updated = await service.toggleNotificationRead({
      id,
      input,
      actor: auth,
      userSupabase,
    });
    return c.json(updated, 200);
  });

  router.openapi(markAllReadRoute, async (c) => {
    const auth = c.get("auth")!;
    const userSupabase = c.get("userSupabase")!;
    const result = await service.markAllRead({ actor: auth, userSupabase });
    return c.json(result, 200);
  });

  return router;
}
