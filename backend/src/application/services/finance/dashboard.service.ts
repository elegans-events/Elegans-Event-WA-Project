import {
  type AdminDashboardResponseSchema,
  type CoordinatorDashboardQuery,
  type CoordinatorDashboardResponseSchema,
  type CurrencyCode,
  type Database,
  ERROR_CODES,
} from "@elegans/shared";
import type { z } from "zod";
import { AppError } from "../../../application/common/errors.js";
import { requireAdminSupabase } from "../../../application/common/supabase-context.js";
import type { AuthContext } from "../../../application/ports/auth.port.js";
import { CONFIRMED_BOOKING_STATUSES } from "../../../domain/bookings/lifecycle.js";
import { formatDateInTimezone } from "../../../domain/time/timezone.js";
import {
  toIsoString,
  withActorRls,
} from "../../../infrastructure/db/rls-query.js";
import type { TypedSupabaseClient } from "../../../infrastructure/db/supabase.js";
import type { AppDependencies } from "../../../types.js";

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

const DUE_SOON_WINDOW_MS = 48 * 60 * 60 * 1000;

export function createSupabaseDashboardService(
  deps: AppDependencies,
): DashboardService {
  return {
    async getAdminDashboard(actor) {
      const todayLocal = formatDateInTimezone(new Date(), actor.studio.timezone);

      if (deps.dbConnection) {
        const nowMs = Date.now();
        const dueSoonIso = new Date(nowMs + DUE_SOON_WINDOW_MS).toISOString();
        const confirmedStatuses = [...CONFIRMED_BOOKING_STATUSES];
        const activeFinStatuses = [
          "awaiting_deposit",
          ...CONFIRMED_BOOKING_STATUSES,
        ];
        const primaryCurrency = actor.studio.defaultCurrency;

        return withActorRls(deps.dbConnection.sql, actor.userId, async (tx) => {
          const [countsRow] = await tx<
            Array<{
              total_clients: number;
              total_enquiries: number;
              upcoming_events: number;
              confirmed_bookings: number;
              pending_payments: number;
            }>
          >`
            SELECT
              (SELECT COUNT(*)::int FROM public.clients WHERE deleted_at IS NULL) AS total_clients,
              (SELECT COUNT(*)::int FROM public.enquiries WHERE deleted_at IS NULL AND status IN ('new_enquiry', 'awaiting_response', 'proposal_sent')) AS total_enquiries,
              (SELECT COUNT(*)::int FROM public.events WHERE deleted_at IS NULL AND status NOT IN ('cancelled', 'completed') AND event_date >= ${todayLocal}::date) AS upcoming_events,
              (SELECT COUNT(*)::int FROM public.bookings WHERE deleted_at IS NULL AND status::text = ANY(${confirmedStatuses}::text[])) AS confirmed_bookings,
              (
                SELECT COUNT(*)::int
                FROM public.booking_financial_summary bfs
                JOIN public.bookings b ON b.id = bfs.booking_id AND b.deleted_at IS NULL
                WHERE bfs.remaining_balance > 0
                  AND b.status::text = ANY(${activeFinStatuses}::text[])
              ) AS pending_payments
          `;

          const currencyRows = await tx<
            Array<{
              currency: CurrencyCode;
              outstanding_balance: string;
              total_paid: string;
            }>
          >`
            SELECT
              currency,
              COALESCE(SUM(remaining_balance), 0)::numeric(14,2)::text AS outstanding_balance,
              COALESCE(SUM(net_paid), 0)::numeric(14,2)::text AS total_paid
            FROM public.booking_financial_summary
            GROUP BY currency
          `;

          const primaryRow = currencyRows.find(
            (r) => r.currency === primaryCurrency,
          );

          const upcomingRows = await tx<
            Array<{
              id: string;
              event_code: string;
              title: string;
              client_name: string | null;
              event_date: string;
              start_time: Date | string;
              venue: string;
              status: AdminDashboardResponse["upcomingEvents"][number]["status"];
            }>
          >`
            SELECT
              e.id,
              e.event_code,
              e.title,
              c.full_name AS client_name,
              e.event_date::text AS event_date,
              e.start_time,
              e.venue,
              e.status
            FROM public.events e
            LEFT JOIN public.clients c ON c.id = e.client_id AND c.deleted_at IS NULL
            WHERE e.deleted_at IS NULL
              AND e.status NOT IN ('cancelled', 'completed')
              AND e.event_date >= ${todayLocal}::date
            ORDER BY e.start_time ASC
            LIMIT 6
          `;

          const taskRows = await tx<
            Array<{
              id: string;
              task_code: string;
              title: string;
              event_id: string;
              event_title: string | null;
              assigned_to: string;
              assigned_to_name: string | null;
              due_at: Date | string;
              priority: AdminDashboardResponse["attentionTasks"][number]["priority"];
              status: AdminDashboardResponse["attentionTasks"][number]["status"];
            }>
          >`
            SELECT
              t.id,
              t.task_code,
              t.title,
              t.event_id,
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
              AND t.status <> 'completed'::public.task_status
              AND t.due_at <= ${dueSoonIso}::timestamptz
            ORDER BY t.due_at ASC
            LIMIT 10
          `;

          const auditRows = await tx<
            Array<{
              id: string;
              action: string;
              target_type: string;
              target_id: string | null;
              actor_name: string | null;
              created_at: Date | string;
            }>
          >`
            SELECT
              al.id,
              al.action,
              al.target_type,
              al.target_id,
              sp.full_name AS actor_name,
              al.created_at
            FROM public.audit_logs al
            LEFT JOIN public.staff_profiles sp ON sp.id = al.actor_id
            ORDER BY al.created_at DESC
            LIMIT 10
          `;

          return {
            kpis: {
              totalClients: countsRow?.total_clients ?? 0,
              totalEnquiries: countsRow?.total_enquiries ?? 0,
              upcomingEvents: countsRow?.upcoming_events ?? 0,
              confirmedBookings: countsRow?.confirmed_bookings ?? 0,
              pendingPayments: countsRow?.pending_payments ?? 0,
              outstandingBalances: Number(
                primaryRow?.outstanding_balance ?? 0,
              ).toFixed(2),
              primaryCurrency,
            },
            currencyBreakdown: currencyRows.map((v) => ({
              currency: v.currency,
              outstandingBalance: Number(v.outstanding_balance).toFixed(2),
              totalPaid: Number(v.total_paid).toFixed(2),
            })),
            upcomingEvents: upcomingRows.map((e) => ({
              id: e.id,
              eventCode: e.event_code,
              title: e.title,
              clientName: e.client_name ?? "Client",
              eventDate: e.event_date,
              startTime: toIsoString(e.start_time),
              venue: e.venue,
              status: e.status,
            })),
            recentActivity: auditRows.map((a) => ({
              id: a.id,
              kind: a.action,
              title: a.action.replaceAll(".", " · "),
              subtitle: `${a.target_type}${a.target_id ? ` (${a.target_id.slice(0, 8)})` : ""}`,
              actorName: a.actor_name,
              targetType: a.target_type,
              targetId: a.target_id,
              targetCode: null,
              createdAt: toIsoString(a.created_at),
            })),
            attentionTasks: taskRows.map((t) => {
              const dueIso = toIsoString(t.due_at);
              const dueMs = Date.parse(dueIso);
              const isOverdue = dueMs < nowMs;
              return {
                id: t.id,
                taskCode: t.task_code,
                title: t.title,
                eventId: t.event_id,
                eventTitle: t.event_title ?? "Event",
                assignedTo: t.assigned_to,
                assignedToName: t.assigned_to_name ?? "Staff",
                dueAt: dueIso,
                priority: t.priority,
                status: t.status,
                isOverdue,
                isDueSoon: !isOverdue && dueMs <= nowMs + DUE_SOON_WINDOW_MS,
              };
            }),
          };
        });
      }

      const admin = requireAdminSupabase(deps);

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
      const todayLocal = formatDateInTimezone(new Date(), actor.studio.timezone);

      if (deps.dbConnection) {
        const nowMs = Date.now();
        const nowIso = new Date(nowMs).toISOString();
        const dueSoonIso = new Date(nowMs + DUE_SOON_WINDOW_MS).toISOString();

        return withActorRls(deps.dbConnection.sql, actor.userId, async (tx) => {
          const [taskKpiRow] = await tx<
            Array<{
              assigned_tasks_total: number;
              pending_count: number;
              in_progress_count: number;
              completed_count: number;
            }>
          >`
            SELECT
              COUNT(*)::int AS assigned_tasks_total,
              COUNT(*) FILTER (WHERE status = 'pending'::public.task_status)::int AS pending_count,
              COUNT(*) FILTER (WHERE status = 'in_progress'::public.task_status)::int AS in_progress_count,
              COUNT(*) FILTER (WHERE status = 'completed'::public.task_status)::int AS completed_count
            FROM public.tasks
            WHERE deleted_at IS NULL
              AND assigned_to = ${actor.userId}::uuid
          `;

          const tabCond =
            query.tab === "overdue"
              ? tx`t.status <> 'completed'::public.task_status AND t.due_at < ${nowIso}::timestamptz`
              : query.tab === "due_soon"
                ? tx`t.status <> 'completed'::public.task_status AND t.due_at >= ${nowIso}::timestamptz AND t.due_at <= ${dueSoonIso}::timestamptz`
                : query.tab === "completed"
                  ? tx`t.status = 'completed'::public.task_status`
                  : tx`(t.status <> 'completed'::public.task_status OR t.due_at <= ${dueSoonIso}::timestamptz)`;

          const taskRows = await tx<
            Array<{
              id: string;
              task_code: string;
              title: string;
              event_id: string;
              event_title: string | null;
              assigned_to: string;
              assigned_to_name: string | null;
              due_at: Date | string;
              priority: CoordinatorDashboardResponse["attentionTasks"][number]["priority"];
              status: CoordinatorDashboardResponse["attentionTasks"][number]["status"];
            }>
          >`
            SELECT
              t.id,
              t.task_code,
              t.title,
              t.event_id,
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
              AND t.assigned_to = ${actor.userId}::uuid
              AND ${tabCond}
            ORDER BY t.due_at ASC
            LIMIT 12
          `;

          const upcomingRows = await tx<
            Array<{
              id: string;
              event_code: string;
              title: string;
              client_name: string | null;
              event_date: string;
              start_time: Date | string;
              venue: string;
              status: CoordinatorDashboardResponse["upcomingAssignedEvents"][number]["status"];
              assignment_role: string | null;
              access_tier: CoordinatorDashboardResponse["upcomingAssignedEvents"][number]["accessTier"];
            }>
          >`
            SELECT
              e.id,
              e.event_code,
              e.title,
              c.full_name AS client_name,
              e.event_date::text AS event_date,
              e.start_time,
              e.venue,
              e.status,
              sa.assignment_role,
              sa.access_tier
            FROM public.events e
            LEFT JOIN public.clients c ON c.id = e.client_id AND c.deleted_at IS NULL
            LEFT JOIN public.staff_assignments sa
              ON sa.event_id = e.id
              AND sa.staff_id = ${actor.userId}::uuid
              AND sa.deleted_at IS NULL
            WHERE e.deleted_at IS NULL
              AND e.status NOT IN ('cancelled', 'completed')
              AND e.event_date >= ${todayLocal}::date
            ORDER BY e.start_time ASC
            LIMIT 6
          `;

          const notifRows = await tx<
            Array<{
              id: string;
              category: string;
              title: string;
              body: string;
              actor_name: string | null;
              target_type: string | null;
              target_id: string | null;
              target_code: string | null;
              created_at: Date | string;
            }>
          >`
            SELECT
              n.id,
              n.category,
              n.title,
              n.body,
              sp.full_name AS actor_name,
              n.target_type,
              n.target_id,
              n.target_code,
              n.created_at
            FROM public.notifications n
            LEFT JOIN public.staff_profiles sp ON sp.id = n.actor_id
            WHERE n.recipient_id = ${actor.userId}::uuid
            ORDER BY n.created_at DESC
            LIMIT 8
          `;

          const timelineRows = await tx<
            Array<{
              id: string;
              event_kind: string;
              title: string;
              description: string | null;
              actor_name: string | null;
              booking_id: string;
              created_at: Date | string;
            }>
          >`
            SELECT
              bt.id,
              bt.event_kind,
              bt.title,
              bt.description,
              sp.full_name AS actor_name,
              bt.booking_id,
              bt.created_at
            FROM public.booking_timeline bt
            LEFT JOIN public.staff_profiles sp ON sp.id = bt.actor_id
            ORDER BY bt.created_at DESC
            LIMIT 8
          `;

          const recentActivity: CoordinatorDashboardResponse["recentActivity"] = [
            ...notifRows.map((n) => ({
              id: n.id,
              kind: n.category,
              title: n.title,
              subtitle: n.body,
              actorName: n.actor_name,
              targetType: n.target_type,
              targetId: n.target_id,
              targetCode: n.target_code,
              createdAt: toIsoString(n.created_at),
            })),
            ...timelineRows.map((t) => ({
              id: t.id,
              kind: t.event_kind,
              title: t.title,
              subtitle: t.description ?? "",
              actorName: t.actor_name,
              targetType: "booking",
              targetId: t.booking_id,
              targetCode: null,
              createdAt: toIsoString(t.created_at),
            })),
          ]
            .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
            .slice(0, 10);

          return {
            kpis: {
              assignedTasksTotal: taskKpiRow?.assigned_tasks_total ?? 0,
              pendingCount: taskKpiRow?.pending_count ?? 0,
              inProgressCount: taskKpiRow?.in_progress_count ?? 0,
              completedCount: taskKpiRow?.completed_count ?? 0,
            },
            upcomingAssignedEvents: upcomingRows.map((e) => ({
              id: e.id,
              eventCode: e.event_code,
              title: e.title,
              clientName: e.client_name ?? "Client",
              eventDate: e.event_date,
              startTime: toIsoString(e.start_time),
              venue: e.venue,
              status: e.status,
              assignmentRole: e.assignment_role,
              accessTier: e.access_tier,
            })),
            recentActivity,
            attentionTasks: taskRows.map((t) => {
              const dueIso = toIsoString(t.due_at);
              const dueMs = Date.parse(dueIso);
              const notDone = t.status !== "completed";
              const isOverdue = notDone && dueMs < nowMs;
              return {
                id: t.id,
                taskCode: t.task_code,
                title: t.title,
                eventId: t.event_id,
                eventTitle: t.event_title ?? "Event",
                assignedTo: t.assigned_to,
                assignedToName: t.assigned_to_name ?? actor.fullName,
                dueAt: dueIso,
                priority: t.priority,
                status: t.status,
                isOverdue,
                isDueSoon:
                  notDone && !isOverdue && dueMs <= nowMs + DUE_SOON_WINDOW_MS,
              };
            }),
          };
        });
      }

      const admin = deps.adminSupabase;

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
