import {
  type CreateTaskRequest,
  type Database,
  ERROR_CODES,
  isRoleAdmin,
  TaskChecklistItemSchema,
  type TaskDetailResponseSchema,
  type TaskItemSchema,
  type TasksListQuery,
  type TasksListResponseSchema,
  type TaskQueryRequest,
  type UpdateTaskRequest,
  type UpdateTaskStatusRequest,
} from "@elegans/shared";
import { z } from "zod";
import { recordAudit } from "../../../application/common/audit-recorder.js";
import { AppError } from "../../../application/common/errors.js";
import type { RequestMeta } from "../../../application/common/request-meta.js";
import { requireAdminSupabase } from "../../../application/common/supabase-context.js";
import type { AuthContext } from "../../../application/ports/auth.port.js";
import { buildPaginationMeta, slicePage } from "../../../domain/shared/pagination.js";
import { translateDatabaseError } from "../../../infrastructure/db/errors.js";
import {
  escapeIlikePattern,
  toIsoString,
  withActorRls,
} from "../../../infrastructure/db/rls-query.js";
import type { TypedSupabaseClient } from "../../../infrastructure/db/supabase.js";
import type { AppDependencies } from "../../../types.js";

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
  queryTask(params: {
    id: string;
    input: TaskQueryRequest;
    actor: AuthContext;
    requestMeta: RequestMeta;
  }): Promise<void>;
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
  return {
    async listTasks({ query, actor, userSupabase }) {
      if (deps.dbConnection) {
        const offset = (query.page - 1) * query.pageSize;
        const nowMs = Date.now();
        const nowIso = new Date(nowMs).toISOString();
        const dueSoonIso = new Date(nowMs + DUE_SOON_WINDOW_MS).toISOString();
        const searchTrim = query.search?.trim() ?? "";

        return withActorRls(deps.dbConnection.sql, actor.userId, async (tx) => {
          const baseConditions = [tx`t.deleted_at IS NULL`];
          if (query.view === "my_tasks") {
            baseConditions.push(tx`t.assigned_to = ${actor.userId}::uuid`);
          }
          const baseWhere = baseConditions.reduce(
            (acc, cond) => tx`${acc} AND ${cond}`,
          );

          const [kpiRow] = await tx<
            Array<{
              total_tasks: number;
              pending_tasks: number;
              in_progress_tasks: number;
              completed_tasks: number;
              overdue_tasks: number;
              due_soon_tasks: number;
            }>
          >`
            SELECT
              COUNT(*)::int AS total_tasks,
              COUNT(*) FILTER (WHERE t.status = 'pending'::public.task_status)::int AS pending_tasks,
              COUNT(*) FILTER (WHERE t.status = 'in_progress'::public.task_status)::int AS in_progress_tasks,
              COUNT(*) FILTER (WHERE t.status = 'completed'::public.task_status)::int AS completed_tasks,
              COUNT(*) FILTER (
                WHERE t.status <> 'completed'::public.task_status
                  AND t.due_at < ${nowIso}::timestamptz
              )::int AS overdue_tasks,
              COUNT(*) FILTER (
                WHERE t.status <> 'completed'::public.task_status
                  AND t.due_at >= ${nowIso}::timestamptz
                  AND t.due_at <= ${dueSoonIso}::timestamptz
              )::int AS due_soon_tasks
            FROM public.tasks t
            WHERE ${baseWhere}
          `;

          const filterConditions = [...baseConditions];
          if (query.status !== "all") {
            filterConditions.push(
              tx`t.status = ${query.status}::public.task_status`,
            );
          }
          if (query.priority !== "all") {
            filterConditions.push(
              tx`t.priority = ${query.priority}::public.task_priority`,
            );
          }
          if (query.assignedTo) {
            filterConditions.push(tx`t.assigned_to = ${query.assignedTo}::uuid`);
          }
          if (query.eventId) {
            filterConditions.push(tx`t.event_id = ${query.eventId}::uuid`);
          }
          if (query.dueDate) {
            filterConditions.push(
              tx`to_char(t.due_at AT TIME ZONE 'UTC', 'YYYY-MM-DD') = ${query.dueDate}`,
            );
          }
          if (query.urgency === "overdue") {
            filterConditions.push(
              tx`t.status <> 'completed'::public.task_status AND t.due_at < ${nowIso}::timestamptz`,
            );
          } else if (query.urgency === "due_soon") {
            filterConditions.push(
              tx`t.status <> 'completed'::public.task_status AND t.due_at >= ${nowIso}::timestamptz AND t.due_at <= ${dueSoonIso}::timestamptz`,
            );
          } else if (query.urgency === "completed") {
            filterConditions.push(
              tx`t.status = 'completed'::public.task_status`,
            );
          }
          if (searchTrim.length > 0) {
            const p = escapeIlikePattern(searchTrim);
            filterConditions.push(tx`(
              t.task_code ILIKE ${p} ESCAPE '\\'
              OR t.title ILIKE ${p} ESCAPE '\\'
              OR COALESCE(e.title, '') ILIKE ${p} ESCAPE '\\'
              OR COALESCE(sp.full_name, '') ILIKE ${p} ESCAPE '\\'
            )`);
          }

          const whereClause = filterConditions.reduce(
            (acc, cond) => tx`${acc} AND ${cond}`,
          );

          const [countRow] = await tx<Array<{ total: number }>>`
            SELECT COUNT(*)::int AS total
            FROM public.tasks t
            LEFT JOIN public.events e ON e.id = t.event_id AND e.deleted_at IS NULL
            LEFT JOIN public.staff_profiles sp ON sp.id = t.assigned_to
            WHERE ${whereClause}
          `;

          type TaskSqlRow = {
            id: string;
            task_code: string;
            event_id: string;
            event_code: string | null;
            event_title: string | null;
            assigned_to: string;
            assigned_to_name: string | null;
            title: string;
            description: string | null;
            checklist: unknown;
            due_at: Date | string;
            priority: TaskItem["priority"];
            status: TaskItem["status"];
            completed_at: Date | string | null;
            created_at: Date | string;
            updated_at: Date | string;
          };

          const mapSqlRow = (row: TaskSqlRow): TaskItem => {
            const dueIso = toIsoString(row.due_at);
            const dueMs = Date.parse(dueIso);
            const notCompleted = row.status !== "completed";
            const isOverdue = notCompleted && dueMs < nowMs;
            const isDueSoon =
              notCompleted &&
              !isOverdue &&
              dueMs <= nowMs + DUE_SOON_WINDOW_MS;
            return {
              id: row.id,
              taskCode: row.task_code,
              eventId: row.event_id,
              eventCode: row.event_code ?? "",
              eventTitle: row.event_title ?? "Event",
              assignedTo: row.assigned_to,
              assignedToName: row.assigned_to_name ?? "Staff",
              title: row.title,
              description: row.description,
              checklist: parseTaskChecklist(row.checklist),
              dueAt: dueIso,
              priority: row.priority,
              status: row.status,
              isOverdue,
              isDueSoon,
              completedAt: row.completed_at
                ? toIsoString(row.completed_at)
                : null,
              createdAt: toIsoString(row.created_at),
              updatedAt: toIsoString(row.updated_at),
            };
          };

          const rows = await tx<TaskSqlRow[]>`
            SELECT
              t.id,
              t.task_code,
              t.event_id,
              e.event_code,
              e.title AS event_title,
              t.assigned_to,
              sp.full_name AS assigned_to_name,
              t.title,
              t.description,
              t.checklist,
              t.due_at,
              t.priority,
              t.status,
              t.completed_at,
              t.created_at,
              t.updated_at
            FROM public.tasks t
            LEFT JOIN public.events e ON e.id = t.event_id AND e.deleted_at IS NULL
            LEFT JOIN public.staff_profiles sp ON sp.id = t.assigned_to
            WHERE ${whereClause}
            ORDER BY t.due_at ASC
            LIMIT ${query.pageSize}
            OFFSET ${offset}
          `;

          const items = rows.map(mapSqlRow);

          let overviewBuckets:
            | { overdue: TaskItem[]; dueSoon: TaskItem[]; upcoming: TaskItem[] }
            | undefined;

          if (query.view === "overview") {
            const openRows = await tx<TaskSqlRow[]>`
              SELECT
                t.id,
                t.task_code,
                t.event_id,
                e.event_code,
                e.title AS event_title,
                t.assigned_to,
                sp.full_name AS assigned_to_name,
                t.title,
                t.description,
                t.checklist,
                t.due_at,
                t.priority,
                t.status,
                t.completed_at,
                t.created_at,
                t.updated_at
              FROM public.tasks t
              LEFT JOIN public.events e ON e.id = t.event_id AND e.deleted_at IS NULL
              LEFT JOIN public.staff_profiles sp ON sp.id = t.assigned_to
              WHERE ${whereClause}
                AND t.status <> 'completed'::public.task_status
              ORDER BY t.due_at ASC
              LIMIT 150
            `;
            const openItems = openRows.map(mapSqlRow);
            overviewBuckets = {
              overdue: openItems.filter((t) => t.isOverdue),
              dueSoon: openItems.filter((t) => t.isDueSoon),
              upcoming: openItems.filter((t) => !t.isOverdue && !t.isDueSoon),
            };
          }

          return {
            items,
            meta: buildPaginationMeta(
              countRow?.total ?? 0,
              query.page,
              query.pageSize,
            ),
            kpis: {
              totalTasks: kpiRow?.total_tasks ?? 0,
              pendingTasks: kpiRow?.pending_tasks ?? 0,
              inProgressTasks: kpiRow?.in_progress_tasks ?? 0,
              completedTasks: kpiRow?.completed_tasks ?? 0,
              overdueTasks: kpiRow?.overdue_tasks ?? 0,
              dueSoonTasks: kpiRow?.due_soon_tasks ?? 0,
            },
            ...(overviewBuckets ? { overviewBuckets } : {}),
          };
        });
      }

      const admin = requireAdminSupabase(deps);

      const [
        { data: tasks, error: tErr },
        { data: events },
        { data: staffRows },
      ] = await Promise.all([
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
      const admin = requireAdminSupabase(deps);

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
      if (
        !assignee ||
        assignee.deleted_at !== null ||
        assignee.status !== "active"
      ) {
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

      await recordAudit(admin, deps.logger, {
        actorId: actor.userId,
        requestMeta,
        action: "task.created",
        targetType: "tasks",
        targetId: created.id,
        metadata: { eventId: ev.id, assignedTo: assignee.id },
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
      const admin = requireAdminSupabase(deps);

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
          actorName: l.actor_id
            ? (staffMap.get(l.actor_id)?.full_name ?? null)
            : null,
          fromStatus: l.from_status,
          toStatus: l.to_status,
          note: l.note,
          createdAt: l.created_at,
        })),
      };
    },

    async updateTask({ id, input, actor, requestMeta }) {
      const admin = requireAdminSupabase(deps);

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

      await recordAudit(admin, deps.logger, {
        actorId: actor.userId,
        requestMeta,
        action: "task.updated",
        targetType: "tasks",
        targetId: updated.id,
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
      const admin = requireAdminSupabase(deps);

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

      if (updated.assigned_by && updated.assigned_by !== actor.userId) {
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

      await recordAudit(admin, deps.logger, {
        actorId: actor.userId,
        requestMeta,
        action: "task.status_updated",
        targetType: "tasks",
        targetId: updated.id,
        metadata: {
          fromStatus: existing.status,
          toStatus: updated.status,
        },
      });

      return buildTaskItem({
        row: updated,
        eventCode: ev?.event_code ?? "",
        eventTitle: ev?.title ?? "Event",
        assignedToName: assignee?.full_name ?? "Assignee",
        nowMs: Date.now(),
      });
    },

    async queryTask({ id, input, actor, requestMeta }) {
      const admin = requireAdminSupabase(deps);
      const { data: task, error: taskError } = await admin
        .from("tasks")
        .select("id, task_code, title, assigned_to, event_id, status")
        .eq("id", id)
        .is("deleted_at", null)
        .maybeSingle();

      if (taskError) {
        throw new AppError({
          code: ERROR_CODES.INTERNAL_ERROR,
          status: 500,
          message: "Failed to verify task before sending the query.",
          cause: taskError,
        });
      }
      if (!task) {
        throw new AppError({
          code: ERROR_CODES.RESOURCE_NOT_FOUND,
          status: 404,
          message: "Task was not found.",
        });
      }

      const { error: notificationError } = await admin
        .from("notifications")
        .insert({
          recipient_id: task.assigned_to,
          actor_id: actor.userId,
          category: "task_updated",
          title: `Query on Task: ${task.task_code}`,
          body: input.message,
          target_type: "task",
          target_id: task.id,
          target_code: task.task_code,
        });
      if (notificationError) {
        throw new AppError({
          code: ERROR_CODES.INTERNAL_ERROR,
          status: 500,
          message: "Failed to send the task query.",
          cause: notificationError,
        });
      }

      await admin.from("task_logs").insert({
        task_id: task.id,
        actor_id: actor.userId,
        from_status: task.status,
        to_status: task.status,
        note: `Administrator query: ${input.message}`,
      });

      await recordAudit(admin, deps.logger, {
        actorId: actor.userId,
        requestMeta,
        action: "task.query_sent",
        targetType: "tasks",
        targetId: task.id,
        metadata: {
          taskCode: task.task_code,
          assignedTo: task.assigned_to,
          eventId: task.event_id,
        },
      });
    },

    async softDeleteTask({ id, actor, requestMeta }) {
      const admin = requireAdminSupabase(deps);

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

      await recordAudit(admin, deps.logger, {
        actorId: actor.userId,
        requestMeta,
        action: "task.soft_deleted",
        targetType: "tasks",
        targetId: id,
        metadata: {
          taskCode: existing.task_code,
          eventId: existing.event_id,
          status: existing.status,
        },
      });
    },
  };
}
