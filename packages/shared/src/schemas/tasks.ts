import { z } from "zod";
import { TaskPrioritySchema, TaskStatusSchema } from "../enums.js";
import {
  IsoDateSchema,
  IsoDateTimeSchema,
  OptimisticConcurrencySchema,
  PaginationMetaSchema,
  PaginationQuerySchema,
} from "./common.js";

export const TasksListQuerySchema = PaginationQuerySchema.extend({
  view: z.enum(["overview", "list", "my_tasks"]).default("list"),
  urgency: z.enum(["all", "overdue", "due_soon", "completed"]).default("all"),
  status: z.union([z.literal("all"), TaskStatusSchema]).default("all"),
  priority: z.union([z.literal("all"), TaskPrioritySchema]).default("all"),
  assignedTo: z.string().uuid().optional(),
  eventId: z.string().uuid().optional(),
  dueDate: IsoDateSchema.optional(),
});
export type TasksListQuery = z.infer<typeof TasksListQuerySchema>;

export const TaskChecklistItemSchema = z.object({
  id: z.string().min(1).max(64),
  label: z.string().min(1).max(240),
  done: z.boolean(),
});

export const CreateTaskRequestSchema = z.object({
  title: z.string().trim().min(2, "Task title is required").max(200),
  description: z.string().trim().max(1000).optional(),
  eventId: z.string().uuid("Related event is required"),
  assignedTo: z.string().uuid("Assigned staff member is required"),
  dueAt: IsoDateTimeSchema,
  priority: TaskPrioritySchema.default("medium"),
  status: TaskStatusSchema.default("pending"),
  checklist: z.array(TaskChecklistItemSchema).max(20).default([]),
});
export type CreateTaskRequest = z.infer<typeof CreateTaskRequestSchema>;

export const UpdateTaskRequestSchema = OptimisticConcurrencySchema.extend({
  title: z.string().trim().min(2).max(200).optional(),
  description: z.string().trim().max(1000).nullable().optional(),
  eventId: z.string().uuid().optional(),
  assignedTo: z.string().uuid().optional(),
  dueAt: IsoDateTimeSchema.optional(),
  priority: TaskPrioritySchema.optional(),
  status: TaskStatusSchema.optional(),
  checklist: z.array(TaskChecklistItemSchema).max(20).optional(),
});
export type UpdateTaskRequest = z.infer<typeof UpdateTaskRequestSchema>;

export const UpdateTaskStatusRequestSchema = z.object({
  status: TaskStatusSchema,
  note: z.string().trim().max(500).optional(),
  checklist: z.array(TaskChecklistItemSchema).max(20).optional(),
});
export type UpdateTaskStatusRequest = z.infer<
  typeof UpdateTaskStatusRequestSchema
>;

export const TaskQueryRequestSchema = z.object({
  message: z
    .string()
    .trim()
    .min(2, "Enter a query message")
    .max(500, "Query message must be 500 characters or fewer"),
});
export type TaskQueryRequest = z.infer<typeof TaskQueryRequestSchema>;

export const TaskItemSchema = z.object({
  id: z.string().uuid(),
  taskCode: z.string(),
  eventId: z.string().uuid(),
  eventCode: z.string(),
  eventTitle: z.string(),
  assignedTo: z.string().uuid(),
  assignedToName: z.string(),
  title: z.string(),
  description: z.string().nullable(),
  checklist: z.array(TaskChecklistItemSchema),
  dueAt: z.string(),
  priority: TaskPrioritySchema,
  status: TaskStatusSchema,
  isOverdue: z.boolean(),
  isDueSoon: z.boolean(),
  completedAt: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

export const TasksListResponseSchema = z.object({
  items: z.array(TaskItemSchema),
  meta: PaginationMetaSchema,
  kpis: z.object({
    totalTasks: z.number().int().nonnegative(),
    pendingTasks: z.number().int().nonnegative(),
    inProgressTasks: z.number().int().nonnegative(),
    completedTasks: z.number().int().nonnegative(),
    overdueTasks: z.number().int().nonnegative(),
    dueSoonTasks: z.number().int().nonnegative(),
  }),
  overviewBuckets: z
    .object({
      overdue: z.array(TaskItemSchema),
      dueSoon: z.array(TaskItemSchema),
      upcoming: z.array(TaskItemSchema),
    })
    .optional(),
});

export const TaskDetailResponseSchema = z.object({
  task: TaskItemSchema,
  event: z.object({
    id: z.string().uuid(),
    eventCode: z.string(),
    title: z.string(),
    eventDate: z.string(),
    venue: z.string(),
    guestCount: z.number().int().nullable(),
    status: z.string(),
  }),
  assignee: z.object({
    id: z.string().uuid(),
    fullName: z.string(),
    specialtyTitle: z.string(),
    email: z.string(),
    activeTasksCount: z.number().int().nonnegative(),
  }),
  logs: z.array(
    z.object({
      id: z.string().uuid(),
      actorId: z.string().uuid().nullable(),
      actorName: z.string().nullable(),
      fromStatus: TaskStatusSchema.nullable(),
      toStatus: TaskStatusSchema.nullable(),
      note: z.string().nullable(),
      createdAt: z.string(),
    }),
  ),
});
