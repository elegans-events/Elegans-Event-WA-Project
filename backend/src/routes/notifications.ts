import {
  ERROR_CODES,
  ErrorEnvelopeSchema,
  MarkAllReadResponseSchema,
  NotificationItemSchema,
  NotificationsListQuerySchema,
  type NotificationsListQuery,
  NotificationsListResponseSchema,
  ToggleNotificationReadRequestSchema,
  type ToggleNotificationReadRequest,
  UuidSchema,
} from "@elegans/shared";
import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import { AppError } from "../lib/errors.js";
import { buildPaginationMeta, slicePage } from "../lib/pagination.js";
import type { TypedSupabaseClient } from "../lib/supabase.js";
import { createAuthMiddleware } from "../middleware/auth.js";
import type { AppBindings, AppDependencies, AuthContext } from "../types.js";

export type NotificationItem = z.infer<typeof NotificationItemSchema>;
export type NotificationsListResponse = z.infer<
  typeof NotificationsListResponseSchema
>;

export interface NotificationsService {
  listNotifications(params: {
    query: NotificationsListQuery;
    actor: AuthContext;
    userSupabase: TypedSupabaseClient;
  }): Promise<NotificationsListResponse>;
  toggleNotificationRead(params: {
    id: string;
    input: ToggleNotificationReadRequest;
    actor: AuthContext;
    userSupabase: TypedSupabaseClient;
  }): Promise<NotificationItem>;
  markAllRead(params: {
    actor: AuthContext;
    userSupabase: TypedSupabaseClient;
  }): Promise<{ ok: true; markedCount: number }>;
}

function buildTargetUrl(
  targetType: string | null,
  targetId: string | null,
): string | null {
  if (!targetType || !targetId) return null;
  switch (targetType) {
    case "booking":
      return `/bookings/${targetId}`;
    case "event":
      return `/events/${targetId}`;
    case "enquiry":
      return `/enquiries/${targetId}`;
    case "task":
      return `/tasks/${targetId}`;
    case "client":
      return `/clients/${targetId}`;
    case "payment":
      return `/payments/${targetId}`;
    case "export":
      return `/exports/${targetId}`;
    case "staff":
      return `/staff/${targetId}`;
    default:
      return null;
  }
}

export function createSupabaseNotificationsService(): NotificationsService {
  return {
    async listNotifications({ query, actor, userSupabase }) {
      const offset = (query.page - 1) * query.pageSize;

      const unreadReq = userSupabase
        .from("notifications")
        .select("id", { count: "exact", head: true })
        .eq("recipient_id", actor.userId)
        .eq("is_read", false);

      let listReq = userSupabase
        .from("notifications")
        .select("*", { count: "exact" })
        .eq("recipient_id", actor.userId);

      if (query.filter === "unread") {
        listReq = listReq.eq("is_read", false);
      } else if (query.filter === "read") {
        listReq = listReq.eq("is_read", true);
      }

      const orderedReq = listReq.order("created_at", { ascending: false });
      const supportsRange =
        typeof (orderedReq as { range?: unknown }).range === "function";
      const paginatedReq = supportsRange
        ? orderedReq.range(offset, offset + query.pageSize - 1)
        : orderedReq;

      const [unreadRes, listRes] = await Promise.all([unreadReq, paginatedReq]);

      if (listRes.error || unreadRes.error) {
        throw new AppError({
          code: ERROR_CODES.INTERNAL_ERROR,
          status: 500,
          message: "Failed to load notifications.",
          cause: listRes.error ?? unreadRes.error,
        });
      }

      const unreadCount =
        typeof unreadRes.count === "number"
          ? unreadRes.count
          : ((unreadRes.data ?? []) as Array<{ is_read?: boolean }>).filter(
              (n) => !n.is_read,
            ).length;

      let pageRows = listRes.data ?? [];
      let totalCount = listRes.count;

      if (!supportsRange && typeof totalCount !== "number") {
        const filtered = pageRows.filter((n) => {
          if (query.filter === "unread") return !n.is_read;
          if (query.filter === "read") return n.is_read;
          return true;
        });
        totalCount = filtered.length;
        pageRows = slicePage(filtered, query.page, query.pageSize);
      }

      const total =
        typeof totalCount === "number" ? totalCount : pageRows.length;

      // Batch target access verification through caller RLS to mask archived/unassigned links (P63).
      const idsByType = (type: string): string[] => [
        ...new Set(
          pageRows
            .filter((r) => r.target_type === type && r.target_id !== null)
            .map((r) => r.target_id as string),
        ),
      ];

      const bookingIds = idsByType("booking");
      const eventIds = idsByType("event");
      const enquiryIds = idsByType("enquiry");
      const taskIds = idsByType("task");
      const clientIds = idsByType("client");

      const [
        { data: accessibleBookings },
        { data: accessibleEvents },
        { data: accessibleEnquiries },
        { data: accessibleTasks },
        { data: accessibleClients },
      ] = await Promise.all([
        bookingIds.length > 0
          ? userSupabase
              .from("bookings")
              .select("id")
              .in("id", bookingIds)
              .is("deleted_at", null)
          : Promise.resolve({ data: [] }),
        eventIds.length > 0
          ? userSupabase
              .from("events")
              .select("id")
              .in("id", eventIds)
              .is("deleted_at", null)
          : Promise.resolve({ data: [] }),
        enquiryIds.length > 0
          ? userSupabase
              .from("enquiries")
              .select("id")
              .in("id", enquiryIds)
              .is("deleted_at", null)
          : Promise.resolve({ data: [] }),
        taskIds.length > 0
          ? userSupabase
              .from("tasks")
              .select("id")
              .in("id", taskIds)
              .is("deleted_at", null)
          : Promise.resolve({ data: [] }),
        clientIds.length > 0
          ? userSupabase
              .from("clients")
              .select("id")
              .in("id", clientIds)
              .is("deleted_at", null)
          : Promise.resolve({ data: [] }),
      ]);

      const accessibleMap: Record<string, Set<string>> = {
        booking: new Set((accessibleBookings ?? []).map((r) => r.id)),
        event: new Set((accessibleEvents ?? []).map((r) => r.id)),
        enquiry: new Set((accessibleEnquiries ?? []).map((r) => r.id)),
        task: new Set((accessibleTasks ?? []).map((r) => r.id)),
        client: new Set((accessibleClients ?? []).map((r) => r.id)),
      };

      const items: NotificationItem[] = pageRows.map((row) => {
        const scopedSet = row.target_type
          ? accessibleMap[row.target_type]
          : undefined;
        const isRestrictedArchive = Boolean(
          scopedSet && row.target_id && !scopedSet.has(row.target_id),
        );

        return {
          id: row.id,
          category: row.category,
          title: row.title,
          body: row.body,
          targetType: row.target_type,
          targetId: row.target_id,
          targetCode: row.target_code,
          targetUrl: isRestrictedArchive
            ? null
            : buildTargetUrl(row.target_type, row.target_id),
          isRestrictedArchive,
          isRead: row.is_read,
          readAt: row.read_at,
          createdAt: row.created_at,
        };
      });

      return {
        unreadCount,
        items,
        meta: buildPaginationMeta(total, query.page, query.pageSize),
      };
    },

    async toggleNotificationRead({ id, input, actor, userSupabase }) {
      const { data: existing, error: fetchErr } = await userSupabase
        .from("notifications")
        .select("*")
        .eq("id", id)
        .eq("recipient_id", actor.userId)
        .maybeSingle();

      if (fetchErr) {
        throw new AppError({
          code: ERROR_CODES.INTERNAL_ERROR,
          status: 500,
          message: "Failed to load notification.",
          cause: fetchErr,
        });
      }
      if (!existing) {
        throw new AppError({
          code: ERROR_CODES.RESOURCE_NOT_FOUND,
          status: 404,
          message: "Notification was not found.",
        });
      }

      const nextRead = input.isRead ?? !existing.is_read;
      const { data: updated, error: updErr } = await userSupabase
        .from("notifications")
        .update({
          is_read: nextRead,
          read_at: nextRead ? new Date().toISOString() : null,
        })
        .eq("id", existing.id)
        .select("*")
        .single();

      if (updErr || !updated) {
        throw new AppError({
          code: ERROR_CODES.INTERNAL_ERROR,
          status: 500,
          message: "Failed to update notification read status.",
          cause: updErr,
        });
      }

      return {
        id: updated.id,
        category: updated.category,
        title: updated.title,
        body: updated.body,
        targetType: updated.target_type,
        targetId: updated.target_id,
        targetCode: updated.target_code,
        targetUrl: buildTargetUrl(updated.target_type, updated.target_id),
        isRestrictedArchive: false,
        isRead: updated.is_read,
        readAt: updated.read_at,
        createdAt: updated.created_at,
      };
    },

    async markAllRead({ actor, userSupabase }) {
      const { data: updatedRows, error } = await userSupabase
        .from("notifications")
        .update({
          is_read: true,
          read_at: new Date().toISOString(),
        })
        .eq("recipient_id", actor.userId)
        .eq("is_read", false)
        .select("id");

      if (error) {
        throw new AppError({
          code: ERROR_CODES.INTERNAL_ERROR,
          status: 500,
          message: "Failed to mark notifications as read.",
          cause: error,
        });
      }

      return {
        ok: true,
        markedCount: (updatedRows ?? []).length,
      };
    },
  };
}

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
    let input: ToggleNotificationReadRequest = {};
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
      input = ToggleNotificationReadRequestSchema.parse(parsedJson);
    }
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
