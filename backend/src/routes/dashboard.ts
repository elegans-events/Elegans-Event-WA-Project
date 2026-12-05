import {
  AdminDashboardResponseSchema,
  type BookingLifecycleStatus,
  CoordinatorDashboardQuerySchema,
  type CoordinatorDashboardQuery,
  CoordinatorDashboardResponseSchema,
  type CurrencyCode,
  type Database,
  ERROR_CODES,
  ErrorEnvelopeSchema,
} from "@elegans/shared";
import { createRoute, OpenAPIHono } from "@hono/zod-openapi";
import type { z } from "zod";
import { AppError } from "../lib/errors.js";
import type { TypedSupabaseClient } from "../lib/supabase.js";
import { formatDateInTimezone } from "../lib/timezone.js";
import { createAuthMiddleware } from "../middleware/auth.js";
import { forMethods, requireAdmin } from "../middleware/rbac.js";
import type { AppBindings, AppDependencies, AuthContext } from "../types.js";

export type AdminDashboardResponse = z.infer<
  typeof AdminDashboardResponseSchema
>;
export type CoordinatorDashboardResponse = z.infer<
  typeof CoordinatorDashboardResponseSchema
>;

export interface DashboardService {
  getAdminDashboard(actor: AuthContext): Promise<AdminDashboardResponse>;
  getCoordinatorDashboard(params: {
    query: CoordinatorDashboardQuery;
    actor: AuthContext;
    userSupabase: TypedSupabaseClient;
  }): Promise<CoordinatorDashboardResponse>;
}

const CONFIRMED_BOOKING_STATUSES = new Set<BookingLifecycleStatus>([
  "confirmed",
  "ready_for_setup",
  "in_progress",
]);

const DUE_SOON_WINDOW_MS = 48 * 60 * 60 * 1000;

export function createSupabaseDashboardService(
  deps: AppDependencies,
): DashboardService {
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
    async getAdminDashboard(actor) {
      const admin = requireAdminClient();
      const todayLocal = formatDateInTimezone(new Date(), actor.studio.timezone);

      const [
        { count: totalClients, error: cErr },
        { count: totalEnquiries, error: enqErr },
        { data: events, error: evErr },
        { data: bookings, error: bErr },
        { data: summaries, error: sumErr },
        { data: tasks, error: tErr },
        { data: clients },
        { data: staffList },
        { data: auditRows },
      ] = await Promise.all([
        admin
          .from("clients")
          .select("id", { count: "exact", head: true })
          .is("deleted_at", null),
        admin
          .from("enquiries")
          .select("id", { count: "exact", head: true })
          .is("deleted_at", null)
          .in("status", ["new_enquiry", "awaiting_response", "proposal_sent"]),
        admin
          .from("events")
          .select("*")
          .is("deleted_at", null)
          .neq("status", "cancelled")
          .order("start_time", { ascending: true }),
        admin
          .from("bookings")
          .select("id, status, currency")
          .is("deleted_at", null),
        admin.from("booking_financial_summary").select("*"),
        admin
          .from("tasks")
          .select("*")
          .is("deleted_at", null)
          .neq("status", "completed")
          .order("due_at", { ascending: true }),
        admin.from("clients").select("id, full_name").is("deleted_at", null),
        admin.from("staff_profiles").select("id, full_name"),
        admin
          .from("audit_logs")
          .select("*")
          .order("created_at", { ascending: false })
          .limit(10),
      ]);

      const queryErr = cErr ?? enqErr ?? evErr ?? bErr ?? sumErr ?? tErr;
      if (queryErr) {
        throw new AppError({
          code: ERROR_CODES.INTERNAL_ERROR,
          status: 500,
          message: "Failed to aggregate executive dashboard.",
          cause: queryErr,
        });
      }

      const clientMap = new Map(
        (clients ?? []).map((c) => [c.id, c.full_name]),
      );
      const staffMap = new Map(
        (staffList ?? []).map((s) => [s.id, s.full_name]),
      );
      const eventMap = new Map((events ?? []).map((e) => [e.id, e]));

      let confirmedBookings = 0;
      const activeBookingIds = new Set<string>();
      for (const b of bookings ?? []) {
        if (CONFIRMED_BOOKING_STATUSES.has(b.status)) {
          confirmedBookings += 1;
        }
        if (
          b.status === "awaiting_deposit" ||
          CONFIRMED_BOOKING_STATUSES.has(b.status)
        ) {
          activeBookingIds.add(b.id);
        }
      }

      let pendingPayments = 0;
      const curAcc = new Map<CurrencyCode, { outstanding: number; paid: number }>();
      for (const s of summaries ?? []) {
        const rem = Number(s.remaining_balance);
        const paid = Number(s.net_paid);
        const entry = curAcc.get(s.currency) ?? { outstanding: 0, paid: 0 };
        entry.outstanding += rem;
        entry.paid += paid;
        curAcc.set(s.currency, entry);
        if (rem > 0 && activeBookingIds.has(s.booking_id)) {
          pendingPayments += 1;
        }
      }

      const primaryCurrency = actor.studio.defaultCurrency;
      const primaryOutstanding = (
        curAcc.get(primaryCurrency)?.outstanding ?? 0
      ).toFixed(2);

      const upcomingEvents = (events ?? [])
        .filter((e) => e.event_date >= todayLocal && e.status !== "completed")
        .slice(0, 6)
        .map((e) => ({
          id: e.id,
          eventCode: e.event_code,
          title: e.title,
          clientName: clientMap.get(e.client_id) ?? "Client",
          eventDate: e.event_date,
          startTime: e.start_time,
          venue: e.venue,
          status: e.status,
        }));

      const nowMs = Date.now();
      const attentionTasks = (tasks ?? [])
        .map((t) => {
          const dueMs = Date.parse(t.due_at);
          const isOverdue = dueMs < nowMs;
          const isDueSoon = !isOverdue && dueMs <= nowMs + DUE_SOON_WINDOW_MS;
          return {
            id: t.id,
            taskCode: t.task_code,
            title: t.title,
            eventId: t.event_id,
            eventTitle: eventMap.get(t.event_id)?.title ?? "Event",
            assignedTo: t.assigned_to,
            assignedToName: staffMap.get(t.assigned_to) ?? "Staff",
            dueAt: t.due_at,
            priority: t.priority,
            status: t.status,
            isOverdue,
            isDueSoon,
          };
        })
        .filter((t) => t.isOverdue || t.isDueSoon)
        .slice(0, 10);

      const recentActivity = (auditRows ?? []).map((a) => ({
        id: a.id,
        kind: a.action,
        title: a.action.replaceAll(".", " · "),
        subtitle: `${a.target_type}${a.target_id ? ` (${a.target_id.slice(0, 8)})` : ""}`,
        actorName: a.actor_id ? (staffMap.get(a.actor_id) ?? null) : null,
        targetType: a.target_type,
        targetId: a.target_id,
        targetCode: null,
        createdAt: a.created_at,
      }));

      return {
        kpis: {
          totalClients: totalClients ?? 0,
          totalEnquiries: totalEnquiries ?? 0,
          upcomingEvents: (events ?? []).filter(
            (e) => e.event_date >= todayLocal && e.status !== "completed",
          ).length,
          confirmedBookings,
          pendingPayments,
          outstandingBalances: primaryOutstanding,
          primaryCurrency,
        },
        currencyBreakdown: [...curAcc.entries()].map(([currency, v]) => ({
          currency,
          outstandingBalance: v.outstanding.toFixed(2),
          totalPaid: v.paid.toFixed(2),
        })),
        upcomingEvents,
        recentActivity,
        attentionTasks,
      };
    },

    async getCoordinatorDashboard({ query, actor, userSupabase }) {
      const admin = deps.adminSupabase;
      const todayLocal = formatDateInTimezone(new Date(), actor.studio.timezone);

      const [
        { data: myTasks, error: tErr },
        { data: events, error: evErr },
        { data: myAssignments },
        { data: clients },
        { data: notifications },
        { data: timelineRows },
        staffResp,
      ] = await Promise.all([
        userSupabase
          .from("tasks")
          .select("*")
          .eq("assigned_to", actor.userId)
          .is("deleted_at", null)
          .order("due_at", { ascending: true }),
        userSupabase
          .from("events")
          .select("*")
          .is("deleted_at", null)
          .neq("status", "cancelled")
          .order("start_time", { ascending: true }),
        userSupabase
          .from("staff_assignments")
          .select("event_id, assignment_role, access_tier")
          .eq("staff_id", actor.userId)
          .is("deleted_at", null),
        userSupabase
          .from("clients")
          .select("id, full_name")
          .is("deleted_at", null),
        userSupabase
          .from("notifications")
          .select("*")
          .eq("recipient_id", actor.userId)
          .order("created_at", { ascending: false })
          .limit(8),
        userSupabase
          .from("booking_timeline")
          .select("*")
          .order("created_at", { ascending: false })
          .limit(8),
        admin
          ? admin.from("staff_profiles").select("id, full_name")
          : Promise.resolve({ data: [], error: null }),
      ]);

      if (tErr || evErr) {
        throw new AppError({
          code: ERROR_CODES.INTERNAL_ERROR,
          status: 500,
          message: "Failed to load coordinator dashboard.",
          cause: tErr ?? evErr,
        });
      }

      const clientMap = new Map(
        (clients ?? []).map((c) => [c.id, c.full_name]),
      );
      const staffMap = new Map(
        (staffResp.data ?? []).map((s) => [s.id, s.full_name]),
      );
      const assignMap = new Map<
        string,
        {
          role: string;
          accessTier: Database["public"]["Enums"]["assignment_access_tier"];
        }
      >(
        (myAssignments ?? []).map((a) => [
          a.event_id,
          { role: a.assignment_role, accessTier: a.access_tier },
        ]),
      );
      const eventMap = new Map((events ?? []).map((e) => [e.id, e]));

      const allTasks = myTasks ?? [];
      let pendingCount = 0;
      let inProgressCount = 0;
      let completedCount = 0;

      const nowMs = Date.now();
      const mappedTasks = allTasks.map((t) => {
        if (t.status === "pending") pendingCount += 1;
        else if (t.status === "in_progress") inProgressCount += 1;
        else completedCount += 1;

        const dueMs = Date.parse(t.due_at);
        const notDone = t.status !== "completed";
        const isOverdue = notDone && dueMs < nowMs;
        const isDueSoon =
          notDone && !isOverdue && dueMs <= nowMs + DUE_SOON_WINDOW_MS;

        return {
          id: t.id,
          taskCode: t.task_code,
          title: t.title,
          eventId: t.event_id,
          eventTitle: eventMap.get(t.event_id)?.title ?? "Event",
          assignedTo: t.assigned_to,
          assignedToName: staffMap.get(t.assigned_to) ?? actor.fullName,
          dueAt: t.due_at,
          priority: t.priority,
          status: t.status,
          isOverdue,
          isDueSoon,
        };
      });

      const attentionTasks = mappedTasks
        .filter((t) => {
          if (query.tab === "overdue") return t.isOverdue;
          if (query.tab === "due_soon") return t.isDueSoon;
          if (query.tab === "completed") return t.status === "completed";
          return t.isOverdue || t.isDueSoon || t.status !== "completed";
        })
        .slice(0, 12);

      const upcomingAssignedEvents = (events ?? [])
        .filter((e) => e.event_date >= todayLocal && e.status !== "completed")
        .slice(0, 6)
        .map((e) => {
          const assignment = assignMap.get(e.id);
          return {
            id: e.id,
            eventCode: e.event_code,
            title: e.title,
            clientName: clientMap.get(e.client_id) ?? "Client",
            eventDate: e.event_date,
            startTime: e.start_time,
            venue: e.venue,
            status: e.status,
            assignmentRole: assignment?.role ?? null,
            accessTier: assignment?.accessTier ?? null,
          };
        });

      const recentActivity: CoordinatorDashboardResponse["recentActivity"] = [
        ...(notifications ?? []).map((n) => ({
          id: n.id,
          kind: n.category,
          title: n.title,
          subtitle: n.body,
          actorName: n.actor_id ? (staffMap.get(n.actor_id) ?? null) : null,
          targetType: n.target_type,
          targetId: n.target_id,
          targetCode: n.target_code,
          createdAt: n.created_at,
        })),
        ...(timelineRows ?? []).map((t) => ({
          id: t.id,
          kind: t.event_kind,
          title: t.title,
          subtitle: t.description ?? "",
          actorName: t.actor_id ? (staffMap.get(t.actor_id) ?? null) : null,
          targetType: "booking",
          targetId: t.booking_id,
          targetCode: null,
          createdAt: t.created_at,
        })),
      ]
        .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
        .slice(0, 10);

      return {
        kpis: {
          assignedTasksTotal: allTasks.length,
          pendingCount,
          inProgressCount,
          completedCount,
        },
        upcomingAssignedEvents,
        recentActivity,
        attentionTasks,
      };
    },
  };
}

const adminDashboardRoute = createRoute({
  method: "get",
  path: "/admin",
  tags: ["Dashboard"],
  summary: "Fetch Admin executive dashboard KPIs, upcoming events, activity, and attention tasks",
  responses: {
    200: {
      description: "Executive dashboard overview",
      content: {
        "application/json": { schema: AdminDashboardResponseSchema },
      },
    },
    403: {
      description: "Admin access required",
      content: { "application/json": { schema: ErrorEnvelopeSchema } },
    },
  },
});

const coordinatorDashboardRoute = createRoute({
  method: "get",
  path: "/coordinator",
  tags: ["Dashboard"],
  summary: "Fetch Coordinator scoped operational dashboard overview",
  request: { query: CoordinatorDashboardQuerySchema },
  responses: {
    200: {
      description: "Coordinator dashboard overview",
      content: {
        "application/json": { schema: CoordinatorDashboardResponseSchema },
      },
    },
  },
});

export function createDashboardRouter(
  deps: AppDependencies,
  service: DashboardService = createSupabaseDashboardService(deps),
) {
  const router = new OpenAPIHono<AppBindings>();

  router.use("*", createAuthMiddleware(deps));

  router.use("/admin", forMethods(["GET"], requireAdmin()));
  router.openapi(adminDashboardRoute, async (c) => {
    const auth = c.get("auth")!;
    const result = await service.getAdminDashboard(auth);
    return c.json(result, 200);
  });

  router.openapi(coordinatorDashboardRoute, async (c) => {
    const auth = c.get("auth")!;
    const userSupabase = c.get("userSupabase")!;
    const query = c.req.valid("query");
    const result = await service.getCoordinatorDashboard({
      query,
      actor: auth,
      userSupabase,
    });
    return c.json(result, 200);
  });

  return router;
}
