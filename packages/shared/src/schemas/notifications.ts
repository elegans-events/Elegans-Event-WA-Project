import { z } from "zod";
import { NotificationCategorySchema } from "../enums.js";
import { PaginationMetaSchema, PaginationQuerySchema } from "./common.js";

export const NotificationsListQuerySchema = PaginationQuerySchema.extend({
  filter: z.enum(["all", "unread", "read"]).default("all"),
});
export type NotificationsListQuery = z.infer<
  typeof NotificationsListQuerySchema
>;

export const NotificationItemSchema = z.object({
  id: z.string().uuid(),
  category: NotificationCategorySchema,
  title: z.string(),
  body: z.string(),
  targetType: z.string().nullable(),
  targetId: z.string().uuid().nullable(),
  targetCode: z.string().nullable(),
  targetUrl: z.string().nullable(),
  isRestrictedArchive: z.boolean(),
  isRead: z.boolean(),
  readAt: z.string().nullable(),
  createdAt: z.string(),
});

export const NotificationsListResponseSchema = z.object({
  unreadCount: z.number().int().nonnegative(),
  items: z.array(NotificationItemSchema),
  meta: PaginationMetaSchema,
});

export const ToggleNotificationReadRequestSchema = z.object({
  isRead: z.boolean().optional(),
});
export type ToggleNotificationReadRequest = z.infer<
  typeof ToggleNotificationReadRequestSchema
>;

export const MarkAllReadResponseSchema = z.object({
  ok: z.literal(true),
  markedCount: z.number().int().nonnegative(),
});
