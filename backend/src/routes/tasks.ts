import {
  ActionSuccessResponseSchema,
  CreateTaskRequestSchema,
  type CreateTaskRequest,
  type Database,
  ERROR_CODES,
  ErrorEnvelopeSchema,
  isRoleAdmin,
  PERMISSIONS,
  TaskChecklistItemSchema,
  TaskDetailResponseSchema,
  TaskItemSchema,
  TasksListQuerySchema,
  type TasksListQuery,
  TasksListResponseSchema,
  UpdateTaskRequestSchema,
  type UpdateTaskRequest,
  UpdateTaskStatusRequestSchema,
  type UpdateTaskStatusRequest,
  UuidSchema,
} from "@elegans/shared";
import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import { writeAuditLog } from "../lib/audit.js";
import { AppError, translateDatabaseError } from "../lib/errors.js";
import { buildPaginationMeta, slicePage } from "../lib/pagination.js";
import { extractClientIp } from "../lib/rate-limit.js";
import type { TypedSupabaseClient } from "../lib/supabase.js";
import { createAuthMiddleware } from "../middleware/auth.js";
import {
  createIdempotencyMiddleware,
  InMemoryIdempotencyStore,
} from "../middleware/idempotency.js";
import { forMethods, requireAdmin, requirePermission } from "../middleware/rbac.js";
import type { AppBindings, AppDependencies, AuthContext } from "../types.js";
import type { RequestMeta } from "./staff.js";

export type TaskItem = z.infer<typeof TaskItemSchema>;
export type TasksListResponse = z.infer<typeof TasksListResponseSchema>;
export type TaskDetailResponse = z.infer<typeof TaskDetailResponseSchema>;

export interface TasksService {
  listTasks(params: {
    query: TasksListQuery;
    actor: AuthContext;
    userSupabase: TypedSupabaseClient;
  }): Promise<TasksListResponse>;
  createTask(params: {
    input: CreateTaskRequest;
    actor: AuthContext;
    requestMeta: RequestMeta;
  }): Promise<TaskItem>;
  getTaskDetail(params: {
    id: string;
    userSupabase: TypedSupabaseClient;
  }): Promise<TaskDetailResponse | null>;
  updateTask(params: {
    id: string;
    input: UpdateTaskRequest;
    actor: AuthContext;
    requestMeta: RequestMeta;
  }): Promise<TaskItem>;
  updateTaskStatus(params: {
    id: string;
    input: UpdateTaskStatusRequest;
    actor: AuthContext;
    userSupabase: TypedSupabaseClient;
    requestMeta: RequestMeta;
  }): Promise<TaskItem>;
  softDeleteTask(params: {
    id: string;
    actor: AuthContext;
    requestMeta: RequestMeta;
  }): Promise<void>;
}

const DUE_SOON_WINDOW_MS = 48 * 60 * 60 * 1000;

function parseTaskChecklist(
  raw: unknown,
): Array<z.infer<typeof TaskChecklistItemSchema>> {
  const parsed = z.array(TaskChecklistItemSchema).safeParse(raw);
  return parsed.success ? parsed.data : [];
}

function buildTaskItem(params: {
  row: Database["public"]["Tables"]["tasks"]["Row"];
  eventCode: string;
  eventTitle: string;
  assignedToName: string;
  nowMs: number;
}): TaskItem {
  const dueMs = Date.parse(params.row.due_at);
  const notCompleted = params.row.status !== "completed";
  const isOverdue = notCompleted && dueMs < params.nowMs;
  const isDueSoon =
    notCompleted && !isOverdue && dueMs <= params.nowMs + DUE_SOON_WINDOW_MS;

  return {
    id: params.row.id,
    taskCode: params.row.task_code,
    eventId: params.row.event_id,
    eventCode: params.eventCode,
    eventTitle: params.eventTitle,
    assignedTo: params.row.assigned_to,
    assignedToName: params.assignedToName,
    title: params.row.title,
    description: params.row.description,
    checklist: parseTaskChecklist(params.row.checklist),
    dueAt: params.row.due_at,
    priority: params.row.priority,
    status: params.row.status,
    isOverdue,
    isDueSoon,
    completedAt: params.row.completed_at,
    createdAt: params.row.created_at,
    updatedAt: params.row.updated_at,
  };
}

export function createSupabaseTasksService(
  deps: AppDependencies,
): TasksService {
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

  return {
    async listTasks({ query, actor, userSupabase }) {
      const admin = requireAdminClient();

      const [{ data: tasks, error: tErr }, { data: events }, { data: staffRows }] =
        await Promise.all([
          userSupabase
            .from("tasks")
            .select("*")
            .is("deleted_at", null)
            .order("due_at", { ascending: true }),
          userSupabase
            .from("events")
            .select("id, event_code, title")
            .is("deleted_at", null),
          admin.from("staff_profiles").select("id, full_name"),
        ]);

      if (tErr) {
        throw new AppError({
          code: ERROR_CODES.INTERNAL_ERROR,
          status: 500,
          message: "Failed to load tasks.",
          cause: tErr,
        });
      }

      const eventMap = new Map(
        (events ?? []).map((e) => [
          e.id,
          { code: e.event_code, title: e.title },
        ]),
      );
      const staffNames = new Map(
        (staffRows ?? []).map((s) => [s.id, s.full_name]),
      );

      const nowMs = Date.now();
      const baseMapped = (tasks ?? [])
        .filter((row) =>
          query.view === "my_tasks" ? row.assigned_to === actor.userId : true,
        )
        .map((row) => {
          const ev = eventMap.get(row.event_id);
          return buildTaskItem({
            row,
            eventCode: ev?.code ?? "",
            eventTitle: ev?.title ?? "Event",
            assignedToName: staffNames.get(row.assigned_to) ?? "Staff",
            nowMs,
          });
        });

      let pendingTasks = 0;
      let inProgressTasks = 0;
      let completedTasks = 0;
      let overdueTasks = 0;
      let dueSoonTasks = 0;

      for (const item of baseMapped) {
        if (item.status === "pending") pendingTasks += 1;
        else if (item.status === "in_progress") inProgressTasks += 1;
        else completedTasks += 1;
        if (item.isOverdue) overdueTasks += 1;
        if (item.isDueSoon) dueSoonTasks += 1;
      }

      const searchLower = query.search?.trim().toLowerCase() ?? "";

      const filtered = baseMapped.filter((item) => {
        if (query.status !== "all" && item.status !== query.status) {
          return false;
        }
        if (query.priority !== "all" && item.priority !== query.priority) {
          return false;
        }
        if (query.assignedTo && item.assignedTo !== query.assignedTo) {
          return false;
        }
        if (query.eventId && item.eventId !== query.eventId) {
          return false;
        }
        if (query.dueDate && !item.dueAt.startsWith(query.dueDate)) {
          return false;
        }
        if (query.urgency === "overdue" && !item.isOverdue) return false;
        if (query.urgency === "due_soon" && !item.isDueSoon) return false;
        if (query.urgency === "completed" && item.status !== "completed") {
          return false;
        }
        if (searchLower) {
          const matched =
            item.taskCode.toLowerCase().includes(searchLower) ||
            item.title.toLowerCase().includes(searchLower) ||
            item.eventTitle.toLowerCase().includes(searchLower) ||
            item.assignedToName.toLowerCase().includes(searchLower);
          if (!matched) return false;
        }
        return true;
      });

      const items = slicePage(filtered, query.page, query.pageSize);

      return {
        items,
        meta: buildPaginationMeta(filtered.length, query.page, query.pageSize),
        kpis: {
          totalTasks: baseMapped.length,
          pendingTasks,
          inProgressTasks,
          completedTasks,
          overdueTasks,
          dueSoonTasks,
        },
        ...(query.view === "overview"
          ? {
              overviewBuckets: {
                overdue: filtered.filter((t) => t.isOverdue),
                dueSoon: filtered.filter((t) => t.isDueSoon),
                upcoming: filtered.filter(
                  (t) =>
                    t.status !== "completed" && !t.isOverdue && !t.isDueSoon,
                ),
              },
            }
          : {}),
      };
    },

    async createTask({ input, actor, requestMeta }) {
      const admin = requireAdminClient();

      const [{ data: ev }, { data: assignee }] = await Promise.all([
        admin
          .from("events")
          .select("id, event_code, title, deleted_at")
          .eq("id", input.eventId)
          .is("deleted_at", null)
          .maybeSingle(),
        admin
          .from("staff_profiles")
          .select("id, full_name, status, deleted_at")
          .eq("id", input.assignedTo)
          .maybeSingle(),
      ]);

      if (!ev) {
        throw new AppError({
          code: ERROR_CODES.RESOURCE_NOT_FOUND,
          status: 404,
          message: "Related event was not found.",
        });
      }
      if (!assignee || assignee.deleted_at !== null || assignee.status !== "active") {
        throw new AppError({
          code: ERROR_CODES.VALIDATION_ERROR,
          status: 422,
          message: "Task assignee must be an active staff member.",
        });
      }

      const nowIso = new Date().toISOString();
      const { data: created, error } = await admin
        .from("tasks")
        .insert({
          event_id: ev.id,
          assigned_to: assignee.id,
          assigned_by: actor.userId,
          title: input.title,
          description: input.description ?? null,
          checklist: input.checklist,
          due_at: input.dueAt,
          priority: input.priority,
          status: input.status,
          completed_at: input.status === "completed" ? nowIso : null,
        })
        .select("*")
        .single();

      if (error || !created) {
        throw new AppError({
          code: ERROR_CODES.INTERNAL_ERROR,
          status: 500,
          message: "Failed to create task.",
          cause: error,
        });
      }

      await admin.from("task_logs").insert({
        task_id: created.id,
        actor_id: actor.userId,
        from_status: null,
        to_status: created.status,
        note: `Task created under "${ev.title}"`,
      });

      if (assignee.id !== actor.userId) {
        await admin.from("notifications").insert({
          recipient_id: assignee.id,
          actor_id: actor.userId,
          category: "task_assigned",
          title: `New Task Assigned: ${created.task_code}`,
          body: `"${created.title}" under event "${ev.title}".`,
          target_type: "task",
          target_id: created.id,
          target_code: created.task_code,
        });
      }

      await writeAuditLog(admin, deps.logger, {
        actorId: actor.userId,
        action: "task.created",
        targetType: "tasks",
        targetId: created.id,
        metadata: { eventId: ev.id, assignedTo: assignee.id },
        ipAddress: requestMeta.ip,
        userAgent: requestMeta.userAgent,
        requestId: requestMeta.requestId,
      });

      return buildTaskItem({
        row: created,
        eventCode: ev.event_code,
        eventTitle: ev.title,
        assignedToName: assignee.full_name,
        nowMs: Date.now(),
      });
    },

    async getTaskDetail({ id, userSupabase }) {
      const admin = requireAdminClient();

      const { data: task, error: tErr } = await userSupabase
        .from("tasks")
        .select("*")
        .eq("id", id)
        .is("deleted_at", null)
        .maybeSingle();

      if (tErr) {
        throw new AppError({
          code: ERROR_CODES.INTERNAL_ERROR,
          status: 500,
          message: "Failed to load task detail.",
          cause: tErr,
        });
      }
      if (!task) return null;

      const [
        { data: ev },
        { data: staffList },
        { data: logs },
        { count: activeTasksCount },
      ] = await Promise.all([
        userSupabase
          .from("events")
          .select("id, event_code, title, event_date, venue, guest_count, status")
          .eq("id", task.event_id)
          .maybeSingle(),
        admin
          .from("staff_profiles")
          .select("id, full_name, specialty_title, email"),
        userSupabase
          .from("task_logs")
          .select("*")
          .eq("task_id", task.id)
          .order("created_at", { ascending: false }),
        admin
          .from("tasks")
          .select("id", { count: "exact", head: true })
          .eq("assigned_to", task.assigned_to)
          .neq("status", "completed")
          .is("deleted_at", null),
      ]);

      const staffMap = new Map((staffList ?? []).map((s) => [s.id, s]));
      const assignee = staffMap.get(task.assigned_to);

      return {
        task: buildTaskItem({
          row: task,
          eventCode: ev?.event_code ?? "",
          eventTitle: ev?.title ?? "Event",
          assignedToName: assignee?.full_name ?? "Assignee",
          nowMs: Date.now(),
        }),
        event: {
          id: ev?.id ?? task.event_id,
          eventCode: ev?.event_code ?? "",
          title: ev?.title ?? "Event",
          eventDate: ev?.event_date ?? "",
          venue: ev?.venue ?? "",
          guestCount: ev?.guest_count ?? null,
          status: ev?.status ?? "in_planning",
        },
        assignee: {
          id: task.assigned_to,
          fullName: assignee?.full_name ?? "Staff Member",
          specialtyTitle: assignee?.specialty_title ?? "Coordinator",
          email: assignee?.email ?? "",
          activeTasksCount: activeTasksCount ?? 0,
        },
        logs: (logs ?? []).map((l) => ({
          id: l.id,
          actorId: l.actor_id,
          actorName: l.actor_id ? (staffMap.get(l.actor_id)?.full_name ?? null) : null,
          fromStatus: l.from_status,
          toStatus: l.to_status,
          note: l.note,
          createdAt: l.created_at,
        })),
      };
    },

    async updateTask({ id, input, actor, requestMeta }) {
      const admin = requireAdminClient();

      const { data: existing } = await admin
        .from("tasks")
        .select("*")
        .eq("id", id)
        .is("deleted_at", null)
        .maybeSingle();

      if (!existing) {
        throw new AppError({
          code: ERROR_CODES.RESOURCE_NOT_FOUND,
          status: 404,
          message: "Task was not found.",
        });
      }

      if (
        input.expected_updated_at &&
        new Date(input.expected_updated_at).getTime() !==
          new Date(existing.updated_at).getTime()
      ) {
        throw new AppError({
          code: ERROR_CODES.STALE_RECORD,
          status: 409,
          message:
            "This task was updated by another user. Refresh before saving.",
        });
      }

      if (input.assignedTo) {
        const { data: staff } = await admin
          .from("staff_profiles")
          .select("id, status, deleted_at")
          .eq("id", input.assignedTo)
          .maybeSingle();

        if (!staff || staff.deleted_at !== null || staff.status !== "active") {
          throw new AppError({
            code: ERROR_CODES.VALIDATION_ERROR,
            status: 422,
            message: "Assigned staff member must be active.",
          });
        }
      }

      const updatePayload: Database["public"]["Tables"]["tasks"]["Update"] =
        {};
      if (input.title !== undefined) updatePayload.title = input.title;
      if (input.description !== undefined) {
        updatePayload.description = input.description;
      }
      if (input.eventId !== undefined) updatePayload.event_id = input.eventId;
      if (input.assignedTo !== undefined) {
        updatePayload.assigned_to = input.assignedTo;
      }
      if (input.dueAt !== undefined) updatePayload.due_at = input.dueAt;
      if (input.priority !== undefined) updatePayload.priority = input.priority;
      if (input.checklist !== undefined) {
        updatePayload.checklist = input.checklist;
      }
      if (input.status !== undefined) {
        updatePayload.status = input.status;
        updatePayload.completed_at =
          input.status === "completed" ? new Date().toISOString() : null;
      }

      const { data: updated, error: updErr } = await admin
        .from("tasks")
        .update(updatePayload)
        .eq("id", existing.id)
        .select("*")
        .single();

      if (updErr || !updated) {
        throw new AppError({
          code: ERROR_CODES.INTERNAL_ERROR,
          status: 500,
          message: "Failed to update task.",
          cause: updErr,
        });
      }

      if (input.status && input.status !== existing.status) {
        await admin.from("task_logs").insert({
          task_id: updated.id,
          actor_id: actor.userId,
          from_status: existing.status,
          to_status: updated.status,
          note: "Status updated by administrator",
        });
      }

      if (
        input.assignedTo &&
        input.assignedTo !== existing.assigned_to &&
        input.assignedTo !== actor.userId
      ) {
        await admin.from("notifications").insert({
          recipient_id: input.assignedTo,
          actor_id: actor.userId,
          category: "task_assigned",
          title: `Task Assigned: ${updated.task_code}`,
          body: `"${updated.title}" was assigned to you.`,
          target_type: "task",
          target_id: updated.id,
          target_code: updated.task_code,
        });
      }

      const [{ data: ev }, { data: assignee }] = await Promise.all([
        admin
          .from("events")
          .select("event_code, title")
          .eq("id", updated.event_id)
          .maybeSingle(),
        admin
          .from("staff_profiles")
          .select("full_name")
          .eq("id", updated.assigned_to)
          .maybeSingle(),
      ]);

      await writeAuditLog(admin, deps.logger, {
        actorId: actor.userId,
        action: "task.updated",
        targetType: "tasks",
        targetId: updated.id,
        ipAddress: requestMeta.ip,
        userAgent: requestMeta.userAgent,
        requestId: requestMeta.requestId,
      });

      return buildTaskItem({
        row: updated,
        eventCode: ev?.event_code ?? "",
        eventTitle: ev?.title ?? "Event",
        assignedToName: assignee?.full_name ?? "Assignee",
        nowMs: Date.now(),
      });
    },

    async updateTaskStatus({ id, input, actor, userSupabase, requestMeta }) {
      const admin = requireAdminClient();

      const { data: existing, error: fetchErr } = await userSupabase
        .from("tasks")
        .select("*")
        .eq("id", id)
        .is("deleted_at", null)
        .maybeSingle();

      if (fetchErr) {
        throw new AppError({
          code: ERROR_CODES.INTERNAL_ERROR,
          status: 500,
          message: "Failed to load task.",
          cause: fetchErr,
        });
      }
      if (!existing) {
        throw new AppError({
          code: ERROR_CODES.RESOURCE_NOT_FOUND,
          status: 404,
          message: "Task was not found.",
        });
      }

      if (
        !isRoleAdmin(actor.roleTier) &&
        existing.assigned_to !== actor.userId
      ) {
        throw new AppError({
          code: ERROR_CODES.FORBIDDEN_SCOPE,
          status: 403,
          message: "You can only update status on tasks assigned to you.",
        });
      }

      const updatePayload: Database["public"]["Tables"]["tasks"]["Update"] = {
        status: input.status,
        completed_at:
          input.status === "completed" ? new Date().toISOString() : null,
      };
      if (input.checklist !== undefined) {
        updatePayload.checklist = input.checklist;
      }

      const { data: updated, error: updErr } = await userSupabase
        .from("tasks")
        .update(updatePayload)
        .eq("id", existing.id)
        .select("*")
        .single();

      if (updErr || !updated) {
        throw (
          translateDatabaseError(updErr) ??
          new AppError({
            code: ERROR_CODES.INTERNAL_ERROR,
            status: 500,
            message: "Failed to update task status.",
            cause: updErr,
          })
        );
      }

      await userSupabase.from("task_logs").insert({
        task_id: updated.id,
        actor_id: actor.userId,
        from_status: existing.status,
        to_status: updated.status,
        note: input.note ?? null,
      });

      if (
        updated.assigned_by &&
        updated.assigned_by !== actor.userId
      ) {
        await admin.from("notifications").insert({
          recipient_id: updated.assigned_by,
          actor_id: actor.userId,
          category: "task_updated",
          title: `Task Updated: ${updated.task_code}`,
          body: `${actor.fullName} set "${updated.title}" to ${updated.status}.`,
          target_type: "task",
          target_id: updated.id,
          target_code: updated.task_code,
        });
      }

      const [{ data: ev }, { data: assignee }] = await Promise.all([
        admin
          .from("events")
          .select("event_code, title")
          .eq("id", updated.event_id)
          .maybeSingle(),
        admin
          .from("staff_profiles")
          .select("full_name")
          .eq("id", updated.assigned_to)
          .maybeSingle(),
      ]);

      await writeAuditLog(admin, deps.logger, {
        actorId: actor.userId,
        action: "task.status_updated",
        targetType: "tasks",
        targetId: updated.id,
        metadata: {
          fromStatus: existing.status,
          toStatus: updated.status,
        },
        ipAddress: requestMeta.ip,
        userAgent: requestMeta.userAgent,
        requestId: requestMeta.requestId,
      });

      return buildTaskItem({
        row: updated,
        eventCode: ev?.event_code ?? "",
        eventTitle: ev?.title ?? "Event",
        assignedToName: assignee?.full_name ?? "Assignee",
        nowMs: Date.now(),
      });
    },

    async softDeleteTask({ id, actor, requestMeta }) {
      const admin = requireAdminClient();

      const { data: existing, error: fetchErr } = await admin
        .from("tasks")
        .select("id, task_code, status, event_id")
        .eq("id", id)
        .is("deleted_at", null)
        .maybeSingle();

      if (fetchErr) {
        throw new AppError({
          code: ERROR_CODES.INTERNAL_ERROR,
          status: 500,
          message: "Failed to verify task before archiving.",
          cause: fetchErr,
        });
      }

      if (!existing) {
        throw new AppError({
          code: ERROR_CODES.RESOURCE_NOT_FOUND,
          status: 404,
          message: "Task was not found.",
        });
      }

      const { error: delErr } = await admin
        .from("tasks")
        .update({ deleted_at: new Date().toISOString() })
        .eq("id", id)
        .is("deleted_at", null);

      if (delErr) {
        throw new AppError({
          code: ERROR_CODES.INTERNAL_ERROR,
          status: 500,
          message: "Failed to archive task.",
          cause: delErr,
        });
      }

      await admin.from("task_logs").insert({
        task_id: id,
        actor_id: actor.userId,
        from_status: existing.status,
        to_status: existing.status,
        note: "Task archived (soft-deleted) by administrator",
      });

      await writeAuditLog(admin, deps.logger, {
        actorId: actor.userId,
        action: "task.soft_deleted",
        targetType: "tasks",
        targetId: id,
        metadata: {
          taskCode: existing.task_code,
          eventId: existing.event_id,
          status: existing.status,
        },
        ipAddress: requestMeta.ip,
        userAgent: requestMeta.userAgent,
        requestId: requestMeta.requestId,
      });
    },
  };
}

const listTasksRoute = createRoute({
  method: "get",
  path: "/",
  tags: ["Tasks"],
  summary:
    "List tasks across Overview buckets, List view, or My Tasks with dynamic urgency flags",
  request: { query: TasksListQuerySchema },
  responses: {
    200: {
      description: "Tasks list, KPI counters, and optional overview buckets",
      content: { "application/json": { schema: TasksListResponseSchema } },
    },
  },
});

const createTaskRoute = createRoute({
  method: "post",
  path: "/",
  tags: ["Tasks"],
  summary: "Create a task under an event and notify its assignee (Admin)",
  request: {
    body: {
      required: true,
      content: { "application/json": { schema: CreateTaskRequestSchema } },
    },
  },
  responses: {
    201: {
      description: "Created task",
      content: { "application/json": { schema: TaskItemSchema } },
    },
  },
});

const getTaskRoute = createRoute({
  method: "get",
  path: "/{id}",
  tags: ["Tasks"],
  summary: "Fetch task drawer detail with event context and activity log",
  request: { params: z.object({ id: UuidSchema }) },
  responses: {
    200: {
      description: "Task detail",
      content: { "application/json": { schema: TaskDetailResponseSchema } },
    },
    404: {
      description: "Task not found",
      content: { "application/json": { schema: ErrorEnvelopeSchema } },
    },
  },
});

const updateTaskRoute = createRoute({
  method: "patch",
  path: "/{id}",
  tags: ["Tasks"],
  summary: "Edit task assignment, priority, due date, or details (Admin)",
  request: {
    params: z.object({ id: UuidSchema }),
    body: {
      required: true,
      content: { "application/json": { schema: UpdateTaskRequestSchema } },
    },
  },
  responses: {
    200: {
      description: "Updated task",
      content: { "application/json": { schema: TaskItemSchema } },
    },
    409: {
      description: "Optimistic concurrency conflict",
      content: { "application/json": { schema: ErrorEnvelopeSchema } },
    },
  },
});

const updateTaskStatusRoute = createRoute({
  method: "patch",
  path: "/{id}/status",
  tags: ["Tasks"],
  summary: "Update status, checklist, and optional progress note on an assigned task",
  request: {
    params: z.object({ id: UuidSchema }),
    body: {
      required: true,
      content: {
        "application/json": { schema: UpdateTaskStatusRequestSchema },
      },
    },
  },
  responses: {
    200: {
      description: "Updated task",
      content: { "application/json": { schema: TaskItemSchema } },
    },
    403: {
      description: "Task is not assigned to caller",
      content: { "application/json": { schema: ErrorEnvelopeSchema } },
    },
  },
});

const deleteTaskRoute = createRoute({
  method: "delete",
  path: "/{id}",
  tags: ["Tasks"],
  summary: "Soft-delete a task (Administrator only)",
  request: {
    params: z.object({ id: UuidSchema }),
  },
  responses: {
    200: {
      description: "Task archived",
      content: { "application/json": { schema: ActionSuccessResponseSchema } },
    },
    403: {
      description: "Admin access required",
      content: { "application/json": { schema: ErrorEnvelopeSchema } },
    },
    404: {
      description: "Task not found",
      content: { "application/json": { schema: ErrorEnvelopeSchema } },
    },
  },
});

export function createTasksRouter(
  deps: AppDependencies,
  service: TasksService = createSupabaseTasksService(deps),
) {
  const router = new OpenAPIHono<AppBindings>();
  const idempotencyStore =
    deps.idempotencyStore ?? new InMemoryIdempotencyStore();

  router.use("*", createAuthMiddleware(deps));
  router.use("*", requirePermission(PERMISSIONS.TASK_READ_OWN));

  router.openapi(listTasksRoute, async (c) => {
    const auth = c.get("auth")!;
    const userSupabase = c.get("userSupabase")!;
    const query = c.req.valid("query");
    const result = await service.listTasks({
      query,
      actor: auth,
      userSupabase,
    });
    return c.json(result, 200);
  });

  router.use(
    "/",
    forMethods(["POST"], requirePermission(PERMISSIONS.TASK_MANAGE_ALL)),
  );
  router.use(
    "/",
    forMethods(["POST"], createIdempotencyMiddleware(idempotencyStore)),
  );
  router.openapi(createTaskRoute, async (c) => {
    const auth = c.get("auth")!;
    const input = c.req.valid("json");
    const created = await service.createTask({
      input,
      actor: auth,
      requestMeta: {
        ip: extractClientIp(c),
        userAgent: c.req.header("user-agent") ?? null,
        requestId: c.get("requestId"),
      },
    });
    return c.json(created, 201);
  });

  router.openapi(getTaskRoute, async (c) => {
    const userSupabase = c.get("userSupabase")!;
    const { id } = c.req.valid("param");
    const detail = await service.getTaskDetail({ id, userSupabase });
    if (!detail) {
      throw new AppError({
        code: ERROR_CODES.RESOURCE_NOT_FOUND,
        status: 404,
        message: "Task was not found.",
      });
    }
    return c.json(detail, 200);
  });

  router.use(
    "/:id",
    forMethods(["PATCH"], requirePermission(PERMISSIONS.TASK_MANAGE_ALL)),
  );
  router.openapi(updateTaskRoute, async (c) => {
    const auth = c.get("auth")!;
    const { id } = c.req.valid("param");
    const input = c.req.valid("json");
    const updated = await service.updateTask({
      id,
      input,
      actor: auth,
      requestMeta: {
        ip: extractClientIp(c),
        userAgent: c.req.header("user-agent") ?? null,
        requestId: c.get("requestId"),
      },
    });
    return c.json(updated, 200);
  });

  router.use(
    "/:id/status",
    forMethods(
      ["PATCH"],
      requirePermission(PERMISSIONS.TASK_UPDATE_OWN_STATUS),
    ),
  );
  router.openapi(updateTaskStatusRoute, async (c) => {
    const auth = c.get("auth")!;
    const userSupabase = c.get("userSupabase")!;
    const { id } = c.req.valid("param");
    const input = c.req.valid("json");
    const updated = await service.updateTaskStatus({
      id,
      input,
      actor: auth,
      userSupabase,
      requestMeta: {
        ip: extractClientIp(c),
        userAgent: c.req.header("user-agent") ?? null,
        requestId: c.get("requestId"),
      },
    });
    return c.json(updated, 200);
  });

  router.use("/:id", forMethods(["DELETE"], requireAdmin()));
  router.openapi(deleteTaskRoute, async (c) => {
    const auth = c.get("auth")!;
    const { id } = c.req.valid("param");
    await service.softDeleteTask({
      id,
      actor: auth,
      requestMeta: {
        ip: extractClientIp(c),
        userAgent: c.req.header("user-agent") ?? null,
        requestId: c.get("requestId"),
      },
    });
    return c.json(
      { ok: true as const, message: "Task archived successfully." },
      200,
    );
  });

  return router;
}
