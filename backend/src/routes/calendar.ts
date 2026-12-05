import {
  CalendarQuerySchema,
  type CalendarQuery,
  CalendarResponseSchema,
  type Database,
  ERROR_CODES,
  ErrorEnvelopeSchema,
} from "@elegans/shared";
import { createRoute, OpenAPIHono } from "@hono/zod-openapi";
import type { z } from "zod";
import { AppError } from "../lib/errors.js";
import type { TypedSupabaseClient } from "../lib/supabase.js";
import {
  formatDateInTimezone,
  getCalendarWindow,
} from "../lib/timezone.js";
import { createAuthMiddleware } from "../middleware/auth.js";
import type { AppBindings, AppDependencies, AuthContext } from "../types.js";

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

      const timezone = studio?.timezone ?? actor.studio.timezone ?? "Asia/Karachi";
      const win = getCalendarWindow(query.view, query.date, timezone);

      const clientNames = new Map(
        (clients ?? []).map((c) => [c.id, c.full_name]),
      );
      const accessMap = new Map<
        string,
        Database["public"]["Enums"]["assignment_access_tier"]
      >(
        (assignments ?? []).map((a) => [a.event_id, a.access_tier]),
      );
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
