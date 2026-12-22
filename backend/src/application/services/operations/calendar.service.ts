import {
  type CalendarQuery,
  type CalendarResponseSchema,
  type Database,
  ERROR_CODES,
} from "@elegans/shared";
import type { z } from "zod";
import { AppError } from "../../../application/common/errors.js";
import type { AuthContext } from "../../../application/ports/auth.port.js";
import {
  formatDateInTimezone,
  getCalendarWindow,
} from "../../../domain/time/timezone.js";
import {
  toIsoString,
  withActorRls,
} from "../../../infrastructure/db/rls-query.js";
import type { TypedSupabaseClient } from "../../../infrastructure/db/supabase.js";
import type { AppDependencies } from "../../../types.js";

export type CalendarResponse = z.infer<typeof CalendarResponseSchema>;

export interface CalendarService {
  getCalendar(params: {
    query: CalendarQuery;
    actor: AuthContext;
    userSupabase: TypedSupabaseClient;
  }): Promise<CalendarResponse>;
}

export function createSupabaseCalendarService(
  deps: AppDependencies,
): CalendarService {
  return {
    async getCalendar({ query, actor, userSupabase }) {
      if (deps.dbConnection) {
        return withActorRls(deps.dbConnection.sql, actor.userId, async (tx) => {
          const [studioRow] = await tx<Array<{ timezone: string }>>`
            SELECT timezone
            FROM public.studio_settings
            WHERE singleton_key = true
            LIMIT 1
          `;

          const timezone =
            studioRow?.timezone ?? actor.studio.timezone ?? "America/New_York";
          const win = getCalendarWindow(query.view, query.date, timezone);

          const [evSummary] = await tx<Array<{ events_this_month: number }>>`
            SELECT COUNT(*)::int AS events_this_month
            FROM public.events
            WHERE deleted_at IS NULL
              AND status <> 'cancelled'::public.event_status
              AND (start_time AT TIME ZONE ${timezone})::date >= ${win.monthStartDate}::date
              AND (start_time AT TIME ZONE ${timezone})::date < ${win.monthEndExclusiveDate}::date
          `;

          const [taskSummary] = await tx<
            Array<{ tasks_this_month: number; weekly_task_deadlines: number }>
          >`
            SELECT
              COUNT(*) FILTER (
                WHERE (due_at AT TIME ZONE ${timezone})::date >= ${win.monthStartDate}::date
                  AND (due_at AT TIME ZONE ${timezone})::date < ${win.monthEndExclusiveDate}::date
              )::int AS tasks_this_month,
              COUNT(*) FILTER (
                WHERE status <> 'completed'::public.task_status
                  AND (due_at AT TIME ZONE ${timezone})::date >= ${win.weekStartDate}::date
                  AND (due_at AT TIME ZONE ${timezone})::date < ${win.weekEndExclusiveDate}::date
              )::int AS weekly_task_deadlines
            FROM public.tasks
            WHERE deleted_at IS NULL
          `;

          const mappedEventsInWindow: CalendarResponse["events"] = [];
          if (query.include !== "tasks") {
            const evRows = await tx<
              Array<{
                id: string;
                event_code: string;
                title: string;
                event_type: string;
                client_name: string | null;
                start_time: Date | string;
                end_time: Date | string;
                venue: string;
                status: CalendarResponse["events"][number]["status"];
                my_access_tier: CalendarResponse["events"][number]["myAccessTier"];
              }>
            >`
              SELECT
                e.id,
                e.event_code,
                e.title,
                e.event_type,
                c.full_name AS client_name,
                e.start_time,
                e.end_time,
                e.venue,
                e.status,
                sa.access_tier AS my_access_tier
              FROM public.events e
              LEFT JOIN public.clients c ON c.id = e.client_id AND c.deleted_at IS NULL
              LEFT JOIN public.staff_assignments sa
                ON sa.event_id = e.id
                AND sa.staff_id = ${actor.userId}::uuid
                AND sa.deleted_at IS NULL
              WHERE e.deleted_at IS NULL
                AND e.status <> 'cancelled'::public.event_status
                AND (e.start_time AT TIME ZONE ${timezone})::date >= ${win.windowStartDate}::date
                AND (e.start_time AT TIME ZONE ${timezone})::date < ${win.windowEndExclusiveDate}::date
              ORDER BY e.start_time ASC
            `;

            for (const ev of evRows) {
              const startIso = toIsoString(ev.start_time);
              mappedEventsInWindow.push({
                id: ev.id,
                eventCode: ev.event_code,
                title: ev.title,
                eventType: ev.event_type,
                clientName: ev.client_name ?? "Client",
                localDate: formatDateInTimezone(startIso, timezone),
                startTime: startIso,
                endTime: toIsoString(ev.end_time),
                venue: ev.venue,
                status: ev.status,
                myAccessTier: ev.my_access_tier,
              });
            }
          }

          const mappedTasksInWindow: CalendarResponse["tasks"] = [];
          if (query.include !== "events") {
            const nowMs = Date.now();
            const taskRows = await tx<
              Array<{
                id: string;
                task_code: string;
                title: string;
                event_id: string;
                event_code: string | null;
                event_title: string | null;
                assigned_to: string;
                assigned_to_name: string | null;
                due_at: Date | string;
                priority: CalendarResponse["tasks"][number]["priority"];
                status: CalendarResponse["tasks"][number]["status"];
              }>
            >`
              SELECT
                t.id,
                t.task_code,
                t.title,
                t.event_id,
                e.event_code,
                e.title AS event_title,
                t.assigned_to,
                sp.full_name AS assigned_to_name,
                t.due_at,
                t.priority,
                t.status
              FROM public.tasks t
              LEFT JOIN public.events e ON e.id = t.event_id AND e.deleted_at IS NULL
              LEFT JOIN public.staff_profiles sp ON sp.id = t.assigned_to
              WHERE t.deleted_at IS NULL
                AND (t.due_at AT TIME ZONE ${timezone})::date >= ${win.windowStartDate}::date
                AND (t.due_at AT TIME ZONE ${timezone})::date < ${win.windowEndExclusiveDate}::date
              ORDER BY t.due_at ASC
            `;

            for (const t of taskRows) {
              const dueIso = toIsoString(t.due_at);
              mappedTasksInWindow.push({
                id: t.id,
                taskCode: t.task_code,
                title: t.title,
                eventId: t.event_id,
                eventCode: t.event_code ?? "",
                eventTitle: t.event_title ?? "Event",
                assignedTo: t.assigned_to,
                assignedToName: t.assigned_to_name ?? "Staff Member",
                localDate: formatDateInTimezone(dueIso, timezone),
                dueAt: dueIso,
                priority: t.priority,
                status: t.status,
                isOverdue: t.status !== "completed" && Date.parse(dueIso) < nowMs,
              });
            }
          }

          return {
            timezone,
            view: query.view,
            anchorDate: win.anchorDate,
            windowStartIso: win.windowStartIso,
            windowEndIso: win.windowEndIso,
            summary: {
              eventsThisMonth: evSummary?.events_this_month ?? 0,
              tasksThisMonth: taskSummary?.tasks_this_month ?? 0,
              weeklyTaskDeadlines: taskSummary?.weekly_task_deadlines ?? 0,
              eventsCount: mappedEventsInWindow.length,
              tasksCount: mappedTasksInWindow.length,
            },
            events: mappedEventsInWindow,
            tasks: mappedTasksInWindow,
          };
        });
      }

      const admin = deps.adminSupabase;

      const [
        { data: studio },
        { data: events, error: evErr },
        { data: clients },
        { data: assignments },
        { data: tasks, error: tErr },
        staffResp,
      ] = await Promise.all([
        userSupabase
          .from("studio_settings")
          .select("timezone")
          .eq("singleton_key", true)
          .maybeSingle(),
        userSupabase
          .from("events")
          .select("*")
          .is("deleted_at", null)
          .neq("status", "cancelled")
          .order("start_time", { ascending: true }),
        userSupabase
          .from("clients")
          .select("id, full_name")
          .is("deleted_at", null),
        userSupabase
          .from("staff_assignments")
          .select("event_id, access_tier")
          .eq("staff_id", actor.userId)
          .is("deleted_at", null),
        userSupabase
          .from("tasks")
          .select("*")
          .is("deleted_at", null)
          .order("due_at", { ascending: true }),
        admin
          ? admin.from("staff_profiles").select("id, full_name")
          : Promise.resolve({ data: [], error: null }),
      ]);

      if (evErr || tErr) {
        throw new AppError({
          code: ERROR_CODES.INTERNAL_ERROR,
          status: 500,
          message: "Failed to load calendar items.",
          cause: evErr ?? tErr,
        });
      }

      const timezone = studio?.timezone ?? actor.studio.timezone ?? "America/New_York";
      const win = getCalendarWindow(query.view, query.date, timezone);

      const clientNames = new Map(
        (clients ?? []).map((c) => [c.id, c.full_name]),
      );
      const accessMap = new Map<
        string,
        Database["public"]["Enums"]["assignment_access_tier"]
      >((assignments ?? []).map((a) => [a.event_id, a.access_tier]));
      const staffNames = new Map(
        (staffResp.data ?? []).map((s) => [s.id, s.full_name]),
      );

      const allEvents = events ?? [];
      const eventLookup = new Map(allEvents.map((e) => [e.id, e]));

      let eventsThisMonth = 0;
      const mappedEventsInWindow: CalendarResponse["events"] = [];

      for (const ev of allEvents) {
        const localDate = formatDateInTimezone(ev.start_time, timezone);
        if (
          localDate >= win.monthStartDate &&
          localDate < win.monthEndExclusiveDate
        ) {
          eventsThisMonth += 1;
        }

        if (
          query.include !== "tasks" &&
          localDate >= win.windowStartDate &&
          localDate < win.windowEndExclusiveDate
        ) {
          mappedEventsInWindow.push({
            id: ev.id,
            eventCode: ev.event_code,
            title: ev.title,
            eventType: ev.event_type,
            clientName: clientNames.get(ev.client_id) ?? "Client",
            localDate,
            startTime: ev.start_time,
            endTime: ev.end_time,
            venue: ev.venue,
            status: ev.status,
            myAccessTier: accessMap.get(ev.id) ?? null,
          });
        }
      }

      const nowMs = Date.now();
      let tasksThisMonth = 0;
      let weeklyTaskDeadlines = 0;
      const mappedTasksInWindow: CalendarResponse["tasks"] = [];

      for (const t of tasks ?? []) {
        const localDate = formatDateInTimezone(t.due_at, timezone);
        if (
          localDate >= win.monthStartDate &&
          localDate < win.monthEndExclusiveDate
        ) {
          tasksThisMonth += 1;
        }
        if (
          t.status !== "completed" &&
          localDate >= win.weekStartDate &&
          localDate < win.weekEndExclusiveDate
        ) {
          weeklyTaskDeadlines += 1;
        }

        if (
          query.include !== "events" &&
          localDate >= win.windowStartDate &&
          localDate < win.windowEndExclusiveDate
        ) {
          const ev = eventLookup.get(t.event_id);
          mappedTasksInWindow.push({
            id: t.id,
            taskCode: t.task_code,
            title: t.title,
            eventId: t.event_id,
            eventCode: ev?.event_code ?? "",
            eventTitle: ev?.title ?? "Event",
            assignedTo: t.assigned_to,
            assignedToName: staffNames.get(t.assigned_to) ?? "Staff Member",
            localDate,
            dueAt: t.due_at,
            priority: t.priority,
            status: t.status,
            isOverdue: t.status !== "completed" && Date.parse(t.due_at) < nowMs,
          });
        }
      }

      return {
        timezone,
        view: query.view,
        anchorDate: win.anchorDate,
        windowStartIso: win.windowStartIso,
        windowEndIso: win.windowEndIso,
        summary: {
          eventsThisMonth,
          tasksThisMonth,
          weeklyTaskDeadlines,
          eventsCount: mappedEventsInWindow.length,
          tasksCount: mappedTasksInWindow.length,
        },
        events: mappedEventsInWindow,
        tasks: mappedTasksInWindow,
      };
    },
  };
}
