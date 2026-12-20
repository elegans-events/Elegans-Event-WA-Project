import {
  ERROR_CODES,
  type NotificationItemSchema,
  type NotificationsListQuery,
  type NotificationsListResponseSchema,
  type ToggleNotificationReadRequest,
} from "@elegans/shared";
import type { z } from "zod";
import { AppError } from "../../../application/common/errors.js";
import type { AuthContext } from "../../../application/ports/auth.port.js";
import { buildNotificationTargetUrl } from "../../../domain/notifications/target-url.js";
import { buildPaginationMeta, slicePage } from "../../../domain/shared/pagination.js";
import type { TypedSupabaseClient } from "../../../infrastructure/db/supabase.js";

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
            : buildNotificationTargetUrl(row.target_type, row.target_id),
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
        targetUrl: buildNotificationTargetUrl(
          updated.target_type,
          updated.target_id,
        ),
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
