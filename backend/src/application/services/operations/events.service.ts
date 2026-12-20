import {
  type AssignStaffRequest,
  type CreateEventWizardRequest,
  type Database,
  ERROR_CODES,
  type EventListItemSchema,
  type EventsListQuery,
  type EventsListResponseSchema,
  type EventWorkspaceResponseSchema,
  isRoleAdmin,
  type LinkEventVendorRequest,
  type UpdateEventRequest,
} from "@elegans/shared";
import type { z } from "zod";
import { recordAudit } from "../../../application/common/audit-recorder.js";
import { AppError } from "../../../application/common/errors.js";
import type { RequestMeta } from "../../../application/common/request-meta.js";
import { requireAdminSupabase } from "../../../application/common/supabase-context.js";
import type { AuthContext } from "../../../application/ports/auth.port.js";
import {
  projectFinancialView,
  resolveFinancialVisibility,
} from "../../../domain/financial/visibility.js";
import { buildPaginationMeta, slicePage } from "../../../domain/shared/pagination.js";
import type {
  AssignStaffResponseSchema,
  CreateEventWizardResponseSchema,
  EventVendorLinkResponseSchema,
  UpdateEventVendorRequestSchema,
} from "../../../http/schemas/events.schemas.js";
import { translateDatabaseError } from "../../../infrastructure/db/errors.js";
import {
  escapeIlikePattern,
  toIsoString,
  withActorRls,
} from "../../../infrastructure/db/rls-query.js";
import type { TypedSupabaseClient } from "../../../infrastructure/db/supabase.js";
import type { AppDependencies } from "../../../types.js";
import {
  assignStaffToEvent,
  removeStaffAssignmentFromEvent,
} from "./events-assignments.js";
import {
  linkVendorToEvent,
  unlinkVendorFromEvent,
  updateVendorOnEvent,
} from "./events-vendors.js";

export type EventListItem = z.infer<typeof EventListItemSchema>;
export type EventsListResponse = z.infer<typeof EventsListResponseSchema>;
export type EventWorkspaceResponse = z.infer<
  typeof EventWorkspaceResponseSchema
>;

export interface EventsService {
  listEvents(params: {
    query: EventsListQuery;
    actor: AuthContext;
    userSupabase: TypedSupabaseClient;
  }): Promise<EventsListResponse>;
  createEventWizard(params: {
    input: CreateEventWizardRequest;
    actor: AuthContext;
    requestMeta: RequestMeta;
  }): Promise<z.infer<typeof CreateEventWizardResponseSchema>>;
  getEventWorkspace(params: {
    id: string;
    actor: AuthContext;
    userSupabase: TypedSupabaseClient;
  }): Promise<EventWorkspaceResponse | null>;
  updateEvent(params: {
    id: string;
    input: UpdateEventRequest;
    actor: AuthContext;
    userSupabase: TypedSupabaseClient;
    requestMeta: RequestMeta;
  }): Promise<EventWorkspaceResponse["event"]>;
  assignStaff(params: {
    id: string;
    input: AssignStaffRequest;
    actor: AuthContext;
    requestMeta: RequestMeta;
  }): Promise<z.infer<typeof AssignStaffResponseSchema>>;
  removeStaffAssignment(params: {
    id: string;
    staffId: string;
    actor: AuthContext;
    requestMeta: RequestMeta;
  }): Promise<void>;
  linkEventVendor(params: {
    id: string;
    input: LinkEventVendorRequest;
    actor: AuthContext;
    requestMeta: RequestMeta;
  }): Promise<z.infer<typeof EventVendorLinkResponseSchema>>;
  updateEventVendor(params: {
    id: string;
    vendorId: string;
    input: z.infer<typeof UpdateEventVendorRequestSchema>;
    actor: AuthContext;
    requestMeta: RequestMeta;
  }): Promise<z.infer<typeof EventVendorLinkResponseSchema>>;
  unlinkEventVendor(params: {
    id: string;
    vendorId: string;
    actor: AuthContext;
    requestMeta: RequestMeta;
  }): Promise<void>;
  softDeleteEvent(params: {
    id: string;
    actor: AuthContext;
    requestMeta: RequestMeta;
  }): Promise<void>;
}

export function createSupabaseEventsService(
  deps: AppDependencies,
): EventsService {
  return {
    async listEvents({ query, actor, userSupabase }) {
      if (deps.dbConnection) {
        const offset = (query.page - 1) * query.pageSize;
        const now = new Date();
        const monthPrefix = `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, "0")}`;
        const searchTrim = query.search?.trim() ?? "";
        const searchEventTrim = query.searchEvent?.trim() ?? "";
        const searchClientTrim = query.searchClient?.trim() ?? "";
        const typeTrim = query.eventType?.trim() ?? "";

        return withActorRls(deps.dbConnection.sql, actor.userId, async (tx) => {
          const [kpiRow] = await tx<
            Array<{
              total_events: number;
              confirmed: number;
              in_planning: number;
              completed: number;
              upcoming_this_month: number;
            }>
          >`
            SELECT
              COUNT(*)::int AS total_events,
              COUNT(*) FILTER (WHERE status = 'confirmed'::public.event_status)::int AS confirmed,
              COUNT(*) FILTER (WHERE status = 'in_planning'::public.event_status)::int AS in_planning,
              COUNT(*) FILTER (WHERE status = 'completed'::public.event_status)::int AS completed,
              COUNT(*) FILTER (
                WHERE to_char(event_date, 'YYYY-MM') = ${monthPrefix}
                  AND status <> 'cancelled'::public.event_status
              )::int AS upcoming_this_month
            FROM public.events
            WHERE deleted_at IS NULL
          `;

          const conditions = [tx`e.deleted_at IS NULL`];
          if (query.accessScope === "directly_assigned") {
            conditions.push(
              tx`sa.access_tier = 'assigned_lead'::public.assignment_access_tier`,
            );
          } else if (query.accessScope === "co_lead") {
            conditions.push(
              tx`sa.access_tier = 'co_lead'::public.assignment_access_tier`,
            );
          }
          if (query.status !== "all") {
            conditions.push(
              tx`e.status = ${query.status}::public.event_status`,
            );
          }
          if (query.eventDate) {
            conditions.push(tx`e.event_date = ${query.eventDate}::date`);
          }
          if (typeTrim.length > 0) {
            const typePattern = escapeIlikePattern(typeTrim);
            conditions.push(tx`e.event_type ILIKE ${typePattern} ESCAPE '\\'`);
          }
          if (searchEventTrim.length > 0) {
            const p = escapeIlikePattern(searchEventTrim);
            conditions.push(
              tx`(e.title ILIKE ${p} ESCAPE '\\' OR e.event_code ILIKE ${p} ESCAPE '\\')`,
            );
          }
          if (searchClientTrim.length > 0) {
            const p = escapeIlikePattern(searchClientTrim);
            conditions.push(
              tx`COALESCE(c.full_name, '') ILIKE ${p} ESCAPE '\\'`,
            );
          }
          if (searchTrim.length > 0) {
            const p = escapeIlikePattern(searchTrim);
            conditions.push(tx`(
              e.title ILIKE ${p} ESCAPE '\\'
              OR e.event_code ILIKE ${p} ESCAPE '\\'
              OR e.venue ILIKE ${p} ESCAPE '\\'
              OR COALESCE(c.full_name, '') ILIKE ${p} ESCAPE '\\'
            )`);
          }

          const whereClause = conditions.reduce(
            (acc, cond) => tx`${acc} AND ${cond}`,
          );

          const [countRow] = await tx<Array<{ total: number }>>`
            SELECT COUNT(*)::int AS total
            FROM public.events e
            LEFT JOIN public.clients c ON c.id = e.client_id AND c.deleted_at IS NULL
            LEFT JOIN public.staff_assignments sa
              ON sa.event_id = e.id
              AND sa.staff_id = ${actor.userId}::uuid
              AND sa.deleted_at IS NULL
            WHERE ${whereClause}
          `;

          const rows = await tx<
            Array<{
              id: string;
              event_code: string;
              title: string;
              event_type: string;
              client_id: string;
              client_name: string | null;
              booking_id: string;
              event_date: string;
              start_time: Date | string;
              end_time: Date | string;
              venue: string;
              guest_count: number;
              status: EventListItem["status"];
              my_access_tier: EventListItem["myAccessTier"];
              created_at: Date | string;
              updated_at: Date | string;
            }>
          >`
            SELECT
              e.id,
              e.event_code,
              e.title,
              e.event_type,
              e.client_id,
              c.full_name AS client_name,
              e.booking_id,
              e.event_date::text AS event_date,
              e.start_time,
              e.end_time,
              e.venue,
              e.guest_count,
              e.status,
              sa.access_tier AS my_access_tier,
              e.created_at,
              e.updated_at
            FROM public.events e
            LEFT JOIN public.clients c ON c.id = e.client_id AND c.deleted_at IS NULL
            LEFT JOIN public.staff_assignments sa
              ON sa.event_id = e.id
              AND sa.staff_id = ${actor.userId}::uuid
              AND sa.deleted_at IS NULL
            WHERE ${whereClause}
            ORDER BY e.event_date ASC
            LIMIT ${query.pageSize}
            OFFSET ${offset}
          `;

          return {
            items: rows.map((row) => ({
              id: row.id,
              eventCode: row.event_code,
              title: row.title,
              eventType: row.event_type,
              clientId: row.client_id,
              clientName: row.client_name ?? "Client",
              bookingId: row.booking_id,
              eventDate: row.event_date,
              startTime: toIsoString(row.start_time),
              endTime: toIsoString(row.end_time),
              venue: row.venue,
              guestCount: row.guest_count,
              status: row.status,
              myAccessTier: row.my_access_tier,
              createdAt: toIsoString(row.created_at),
              updatedAt: toIsoString(row.updated_at),
            })),
            meta: buildPaginationMeta(
              countRow?.total ?? 0,
              query.page,
              query.pageSize,
            ),
            kpis: {
              totalEvents: kpiRow?.total_events ?? 0,
              confirmed: kpiRow?.confirmed ?? 0,
              inPlanning: kpiRow?.in_planning ?? 0,
              completed: kpiRow?.completed ?? 0,
              upcomingThisMonth: kpiRow?.upcoming_this_month ?? 0,
            },
          };
        });
      }

      const [
        { data: events, error: eErr },
        { data: clients },
        { data: myAssignments },
      ] = await Promise.all([
        userSupabase
          .from("events")
          .select("*")
          .is("deleted_at", null)
          .order("event_date", { ascending: true }),
        userSupabase
          .from("clients")
          .select("id, full_name")
          .is("deleted_at", null),
        userSupabase
          .from("staff_assignments")
          .select("event_id, access_tier")
          .eq("staff_id", actor.userId)
          .is("deleted_at", null),
      ]);

      if (eErr) {
        throw new AppError({
          code: ERROR_CODES.INTERNAL_ERROR,
          status: 500,
          message: "Failed to load events.",
          cause: eErr,
        });
      }

      const clientNames = new Map<string, string>();
      for (const c of clients ?? []) {
        clientNames.set(c.id, c.full_name);
      }

      const accessMap = new Map<
        string,
        Database["public"]["Enums"]["assignment_access_tier"]
      >();
      for (const a of myAssignments ?? []) {
        accessMap.set(a.event_id, a.access_tier);
      }

      const now = new Date();
      const monthPrefix = `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, "0")}`;

      const allEvents = events ?? [];
      let confirmed = 0;
      let inPlanning = 0;
      let completed = 0;
      let upcomingThisMonth = 0;

      for (const ev of allEvents) {
        if (ev.status === "confirmed") confirmed += 1;
        else if (ev.status === "in_planning") inPlanning += 1;
        else if (ev.status === "completed") completed += 1;
        if (
          ev.event_date.startsWith(monthPrefix) &&
          ev.status !== "cancelled"
        ) {
          upcomingThisMonth += 1;
        }
      }

      const searchLower = query.search?.trim().toLowerCase() ?? "";
      const searchEventLower = query.searchEvent?.trim().toLowerCase() ?? "";
      const searchClientLower = query.searchClient?.trim().toLowerCase() ?? "";
      const typeLower = query.eventType?.trim().toLowerCase() ?? "";

      const filtered = allEvents.filter((row) => {
        const myTier = accessMap.get(row.id) ?? null;
        if (
          query.accessScope === "directly_assigned" &&
          myTier !== "assigned_lead"
        ) {
          return false;
        }
        if (query.accessScope === "co_lead" && myTier !== "co_lead") {
          return false;
        }
        if (query.status !== "all" && row.status !== query.status) {
          return false;
        }
        if (query.eventDate && row.event_date !== query.eventDate) {
          return false;
        }
        if (typeLower && !row.event_type.toLowerCase().includes(typeLower)) {
          return false;
        }
        const clientName = clientNames.get(row.client_id) ?? "Client";
        if (
          searchEventLower &&
          !row.title.toLowerCase().includes(searchEventLower) &&
          !row.event_code.toLowerCase().includes(searchEventLower)
        ) {
          return false;
        }
        if (
          searchClientLower &&
          !clientName.toLowerCase().includes(searchClientLower)
        ) {
          return false;
        }
        if (searchLower) {
          const matched =
            row.title.toLowerCase().includes(searchLower) ||
            row.event_code.toLowerCase().includes(searchLower) ||
            row.venue.toLowerCase().includes(searchLower) ||
            clientName.toLowerCase().includes(searchLower);
          if (!matched) return false;
        }
        return true;
      });

      const items = slicePage(filtered, query.page, query.pageSize).map(
        (row) => ({
          id: row.id,
          eventCode: row.event_code,
          title: row.title,
          eventType: row.event_type,
          clientId: row.client_id,
          clientName: clientNames.get(row.client_id) ?? "Client",
          bookingId: row.booking_id,
          eventDate: row.event_date,
          startTime: row.start_time,
          endTime: row.end_time,
          venue: row.venue,
          guestCount: row.guest_count,
          status: row.status,
          myAccessTier: accessMap.get(row.id) ?? null,
          createdAt: row.created_at,
          updatedAt: row.updated_at,
        }),
      );

      return {
        items,
        meta: buildPaginationMeta(filtered.length, query.page, query.pageSize),
        kpis: {
          totalEvents: allEvents.length,
          confirmed,
          inPlanning,
          completed,
          upcomingThisMonth,
        },
      };
    },

    async createEventWizard({ input, actor, requestMeta }) {
      const admin = requireAdminSupabase(deps);

      const { data: client } = await admin
        .from("clients")
        .select("id")
        .eq("id", input.clientId)
        .is("deleted_at", null)
        .maybeSingle();

      if (!client) {
        throw new AppError({
          code: ERROR_CODES.RESOURCE_NOT_FOUND,
          status: 404,
          message: "Selected client profile was not found.",
        });
      }

      if (input.bookingId) {
        const { data: booking } = await admin
          .from("bookings")
          .select("id, client_id")
          .eq("id", input.bookingId)
          .is("deleted_at", null)
          .maybeSingle();

        if (!booking) {
          throw new AppError({
            code: ERROR_CODES.RESOURCE_NOT_FOUND,
            status: 404,
            message: "Linked booking was not found.",
          });
        }
        if (booking.client_id !== input.clientId) {
          throw new AppError({
            code: ERROR_CODES.VALIDATION_ERROR,
            status: 422,
            message: "Linked booking does not belong to the selected client.",
          });
        }
      }

      const { data, error } = await admin.rpc("create_event_with_links", {
        p_event: {
          title: input.title,
          eventType: input.eventType,
          clientId: input.clientId,
          bookingId: input.bookingId ?? "",
          eventDate: input.eventDate,
          startTime: input.startTime,
          endTime: input.endTime,
          teardownTime: input.teardownTime ?? "",
          venue: input.venue,
          area: input.area ?? "",
          guestCount: input.guestCount ?? "",
          vipCount: input.vipCount ?? "",
          description: input.description ?? "",
          status: input.status,
        },
        p_staff: input.staffAssignments.map((s) => ({
          staffId: s.staffId,
          assignmentRole: s.assignmentRole,
          accessTier: s.accessTier,
          shiftStart: s.shiftStart ?? input.startTime,
          shiftEnd: s.shiftEnd ?? input.endTime,
        })),
        p_vendors: input.vendorLinks.map((v) => ({
          vendorId: v.vendorId,
          status: v.status,
          notes: v.notes ?? "",
        })),
        p_tasks: input.tasks.map((t) => ({
          title: t.title,
          description: t.description ?? "",
          assignedTo: t.assignedTo,
          dueAt: t.dueAt,
          priority: t.priority,
        })),
        p_actor_id: actor.userId,
      });

      if (error || !data || typeof data !== "object" || Array.isArray(data)) {
        throw (
          translateDatabaseError(error) ??
          new AppError({
            code: ERROR_CODES.INTERNAL_ERROR,
            status: 500,
            message: "Failed to create event.",
            cause: error,
          })
        );
      }

      const payload = data as { eventId?: string; eventCode?: string };
      if (!payload.eventId || !payload.eventCode) {
        throw new AppError({
          code: ERROR_CODES.INTERNAL_ERROR,
          status: 500,
          message: "Event creation RPC returned an incomplete response.",
        });
      }

      if (input.staffAssignments.length > 0) {
        const staffIds = [
          ...new Set(input.staffAssignments.map((s) => s.staffId)),
        ];
        const { data: staffRows } = await admin
          .from("staff_profiles")
          .select("id, full_name, email")
          .in("id", staffIds);

        const staffMap = new Map(
          (staffRows ?? []).map((row) => [row.id, row]),
        );

        for (const assignment of input.staffAssignments) {
          const staff = staffMap.get(assignment.staffId);
          if (!staff) continue;
          try {
            await deps.emailSender?.sendShiftAssignmentEmail?.({
              to: staff.email,
              staffName: staff.full_name,
              eventCode: payload.eventCode,
              eventTitle: input.title,
              venue: input.venue,
              assignmentRole: assignment.assignmentRole,
              shiftStartIso: assignment.shiftStart ?? input.startTime,
              shiftEndIso: assignment.shiftEnd ?? input.endTime,
            });
          } catch (emailErr) {
            deps.logger.error(
              { err: emailErr, staffId: staff.id, eventId: payload.eventId },
              "Failed to send shift assignment email after event creation",
            );
          }
        }
      }

      await recordAudit(admin, deps.logger, {
        actorId: actor.userId,
        requestMeta,
        action: "event.wizard_created",
        targetType: "events",
        targetId: payload.eventId,
        metadata: { eventCode: payload.eventCode },
      });

      return {
        ok: true,
        eventId: payload.eventId,
        eventCode: payload.eventCode,
      };
    },

    async getEventWorkspace({ id, actor, userSupabase }) {
      const { data: ev, error: evErr } = await userSupabase
        .from("events")
        .select("*")
        .eq("id", id)
        .is("deleted_at", null)
        .maybeSingle();

      if (evErr) {
        throw new AppError({
          code: ERROR_CODES.INTERNAL_ERROR,
          status: 500,
          message: "Failed to load event workspace.",
          cause: evErr,
        });
      }
      if (!ev) return null;

      const admin = requireAdminSupabase(deps);
      const visibility = resolveFinancialVisibility(actor);

      const [
        { data: client },
        bookingResp,
        { data: assignments },
        { data: evVendors },
        { data: tasks },
        { data: staffList },
        financialResp,
      ] = await Promise.all([
        userSupabase
          .from("clients")
          .select("id, client_code, full_name, email, phone")
          .eq("id", ev.client_id)
          .maybeSingle(),
        ev.booking_id
          ? userSupabase
              .from("bookings")
              .select(
                "id, booking_code, status, currency, agreed_amount, balance_due_date",
              )
              .eq("id", ev.booking_id)
              .is("deleted_at", null)
              .maybeSingle()
          : Promise.resolve({ data: null, error: null }),
        userSupabase
          .from("staff_assignments")
          .select("*")
          .eq("event_id", ev.id)
          .is("deleted_at", null)
          .order("shift_start", { ascending: true }),
        userSupabase.from("event_vendors").select("*").eq("event_id", ev.id),
        userSupabase
          .from("tasks")
          .select("*")
          .eq("event_id", ev.id)
          .is("deleted_at", null)
          .order("due_at", { ascending: true }),
        admin.from("staff_profiles").select("id, full_name, specialty_title"),
        ev.booking_id && visibility !== "hidden"
          ? admin
              .from("booking_financial_summary")
              .select("*")
              .eq("booking_id", ev.booking_id)
              .maybeSingle()
          : Promise.resolve({ data: null, error: null }),
      ]);

      const vendorIds = (evVendors ?? []).map((v) => v.vendor_id);
      const { data: vendors } =
        vendorIds.length > 0
          ? await userSupabase
              .from("vendors")
              .select(
                "id, business_name, contact_person, phone, email, service_category",
              )
              .in("id", vendorIds)
              .is("deleted_at", null)
          : { data: [] };

      const vendorMap = new Map((vendors ?? []).map((v) => [v.id, v]));
      const staffMap = new Map((staffList ?? []).map((s) => [s.id, s]));

      const myAssignment = (assignments ?? []).find(
        (a) => a.staff_id === actor.userId,
      );

      const bookingRow = bookingResp.data ?? null;
      const financial = ev.booking_id
        ? projectFinancialView({
            actor,
            summary: financialResp.data ?? null,
            ...(bookingRow ? { fallbackCurrency: bookingRow.currency } : {}),
            ...(bookingRow
              ? { fallbackAgreedAmount: bookingRow.agreed_amount }
              : {}),
            ...(bookingRow
              ? { fallbackBalanceDueDate: bookingRow.balance_due_date }
              : {}),
          })
        : {
            financialVisibility: visibility,
            financialOverview: null,
            paymentSummary: null,
          };

      const nowMs = Date.now();

      return {
        event: {
          id: ev.id,
          eventCode: ev.event_code,
          title: ev.title,
          eventType: ev.event_type,
          clientId: ev.client_id,
          clientName: client?.full_name ?? "Client",
          bookingId: ev.booking_id,
          eventDate: ev.event_date,
          startTime: ev.start_time,
          endTime: ev.end_time,
          teardownTime: ev.teardown_time,
          area: ev.area,
          vipCount: ev.vip_count,
          description: ev.description,
          venue: ev.venue,
          guestCount: ev.guest_count,
          status: ev.status,
          myAccessTier: myAssignment?.access_tier ?? null,
          createdAt: ev.created_at,
          updatedAt: ev.updated_at,
        },
        client: {
          id: client?.id ?? ev.client_id,
          clientCode: client?.client_code ?? "",
          fullName: client?.full_name ?? "Client",
          email: client?.email ?? "",
          phone: client?.phone ?? "",
        },
        booking: bookingRow
          ? {
              id: bookingRow.id,
              bookingCode: bookingRow.booking_code,
              status: bookingRow.status,
            }
          : null,
        assignedStaff: (assignments ?? []).map((a) => {
          const st = staffMap.get(a.staff_id);
          return {
            assignmentId: a.id,
            staffId: a.staff_id,
            fullName: st?.full_name ?? "Staff Member",
            specialtyTitle: st?.specialty_title ?? "Coordinator",
            assignmentRole: a.assignment_role,
            accessTier: a.access_tier,
            shiftStart: a.shift_start,
            shiftEnd: a.shift_end,
            checkInStatus: a.check_in_status,
          };
        }),
        relatedVendors: (evVendors ?? []).map((evv) => {
          const v = vendorMap.get(evv.vendor_id);
          return {
            linkId: evv.id,
            vendorId: evv.vendor_id,
            businessName: v?.business_name ?? "Vendor",
            contactPerson: v?.contact_person ?? "",
            phone: v?.phone ?? null,
            email: v?.email ?? null,
            serviceCategory: v?.service_category ?? "other",
            status: evv.status,
          };
        }),
        relatedTasks: (tasks ?? []).map((t) => ({
          id: t.id,
          taskCode: t.task_code,
          title: t.title,
          assignedTo: t.assigned_to,
          assignedToName:
            staffMap.get(t.assigned_to)?.full_name ?? "Assignee",
          dueAt: t.due_at,
          priority: t.priority,
          status: t.status,
          isOverdue: t.status !== "completed" && Date.parse(t.due_at) < nowMs,
        })),
        financialVisibility: financial.financialVisibility,
        financialOverview: financial.financialOverview,
        paymentSummary: financial.paymentSummary,
      };
    },

    async updateEvent({ id, input, actor, userSupabase, requestMeta }) {
      const admin = requireAdminSupabase(deps);

      const { data: existing, error: fetchErr } = await userSupabase
        .from("events")
        .select("*")
        .eq("id", id)
        .is("deleted_at", null)
        .maybeSingle();

      if (fetchErr) {
        throw new AppError({
          code: ERROR_CODES.INTERNAL_ERROR,
          status: 500,
          message: "Failed to load event.",
          cause: fetchErr,
        });
      }
      if (!existing) {
        throw new AppError({
          code: ERROR_CODES.RESOURCE_NOT_FOUND,
          status: 404,
          message: "Event was not found.",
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
            "This event was updated by another user. Refresh before saving.",
        });
      }

      const isAdmin = isRoleAdmin(actor.roleTier);
      const { data: myAssignment } = await userSupabase
        .from("staff_assignments")
        .select("access_tier")
        .eq("event_id", existing.id)
        .eq("staff_id", actor.userId)
        .is("deleted_at", null)
        .maybeSingle();

      if (!isAdmin) {
        if (myAssignment?.access_tier === "support") {
          throw new AppError({
            code: ERROR_CODES.FORBIDDEN_ROLE,
            status: 403,
            message:
              "Support-tier assignments have read-only access to event logistics.",
          });
        }

        const restrictedTouched =
          input.clientId !== undefined ||
          input.bookingId !== undefined ||
          input.title !== undefined ||
          input.eventType !== undefined ||
          input.eventDate !== undefined ||
          input.startTime !== undefined ||
          input.endTime !== undefined ||
          input.status === "cancelled";

        if (restrictedTouched) {
          throw new AppError({
            code: ERROR_CODES.ADMIN_AUTHORIZATION_REQUIRED,
            status: 403,
            message:
              "Coordinators can only update venue logistics, guest counts, teardown time, descriptions, and non-cancellation statuses.",
          });
        }
      }

      const nextStart = Date.parse(input.startTime ?? existing.start_time);
      const nextEnd = Date.parse(input.endTime ?? existing.end_time);
      if (nextEnd <= nextStart) {
        throw new AppError({
          code: ERROR_CODES.VALIDATION_ERROR,
          status: 422,
          message: "Event end time must be after start time.",
        });
      }

      const nextBookingId =
        input.bookingId !== undefined ? input.bookingId : existing.booking_id;
      const nextClientId =
        input.clientId !== undefined ? input.clientId : existing.client_id;

      if (
        (input.bookingId !== undefined || input.clientId !== undefined) &&
        nextBookingId
      ) {
        const { data: booking } = await admin
          .from("bookings")
          .select("id, client_id")
          .eq("id", nextBookingId)
          .is("deleted_at", null)
          .maybeSingle();

        if (!booking) {
          throw new AppError({
            code: ERROR_CODES.RESOURCE_NOT_FOUND,
            status: 404,
            message: "Linked booking was not found.",
          });
        }
        if (booking.client_id !== nextClientId) {
          throw new AppError({
            code: ERROR_CODES.VALIDATION_ERROR,
            status: 422,
            message: "Linked booking does not belong to the selected client.",
          });
        }
      }

      const updatePayload: Database["public"]["Tables"]["events"]["Update"] =
        {};
      if (input.title !== undefined) updatePayload.title = input.title;
      if (input.eventType !== undefined) {
        updatePayload.event_type = input.eventType;
      }
      if (input.bookingId !== undefined) {
        updatePayload.booking_id = input.bookingId;
      }
      if (input.clientId !== undefined) updatePayload.client_id = input.clientId;
      if (input.eventDate !== undefined) {
        updatePayload.event_date = input.eventDate;
      }
      if (input.startTime !== undefined) {
        updatePayload.start_time = input.startTime;
      }
      if (input.endTime !== undefined) updatePayload.end_time = input.endTime;
      if (input.teardownTime !== undefined) {
        updatePayload.teardown_time = input.teardownTime;
      }
      if (input.venue !== undefined) updatePayload.venue = input.venue;
      if (input.area !== undefined) updatePayload.area = input.area;
      if (input.guestCount !== undefined) {
        updatePayload.guest_count = input.guestCount;
      }
      if (input.vipCount !== undefined) updatePayload.vip_count = input.vipCount;
      if (input.description !== undefined) {
        updatePayload.description = input.description;
      }
      if (input.status !== undefined) updatePayload.status = input.status;

      const { data: updated, error: updErr } = await userSupabase
        .from("events")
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
            message: "Failed to update event.",
            cause: updErr,
          })
        );
      }

      const { data: client } = await userSupabase
        .from("clients")
        .select("full_name")
        .eq("id", updated.client_id)
        .maybeSingle();

      await recordAudit(admin, deps.logger, {
        actorId: actor.userId,
        requestMeta,
        action: isAdmin ? "event.updated" : "event.coordinator_updated",
        targetType: "events",
        targetId: updated.id,
      });

      return {
        id: updated.id,
        eventCode: updated.event_code,
        title: updated.title,
        eventType: updated.event_type,
        clientId: updated.client_id,
        clientName: client?.full_name ?? "Client",
        bookingId: updated.booking_id,
        eventDate: updated.event_date,
        startTime: updated.start_time,
        endTime: updated.end_time,
        teardownTime: updated.teardown_time,
        area: updated.area,
        vipCount: updated.vip_count,
        description: updated.description,
        venue: updated.venue,
        guestCount: updated.guest_count,
        status: updated.status,
        myAccessTier: myAssignment?.access_tier ?? null,
        createdAt: updated.created_at,
        updatedAt: updated.updated_at,
      };
    },

    assignStaff: (params) => assignStaffToEvent(deps, params),
    removeStaffAssignment: (params) =>
      removeStaffAssignmentFromEvent(deps, params),
    linkEventVendor: (params) => linkVendorToEvent(deps, params),
    updateEventVendor: (params) => updateVendorOnEvent(deps, params),
    unlinkEventVendor: (params) => unlinkVendorFromEvent(deps, params),

    async softDeleteEvent({ id, actor, requestMeta }) {
      const admin = requireAdminSupabase(deps);

      const { data: existing, error: fetchErr } = await admin
        .from("events")
        .select("id, event_code")
        .eq("id", id)
        .is("deleted_at", null)
        .maybeSingle();

      if (fetchErr) {
        throw new AppError({
          code: ERROR_CODES.INTERNAL_ERROR,
          status: 500,
          message: "Failed to verify event before archiving.",
          cause: fetchErr,
        });
      }

      if (!existing) {
        throw new AppError({
          code: ERROR_CODES.RESOURCE_NOT_FOUND,
          status: 404,
          message: "Event was not found.",
        });
      }

      const nowIso = new Date().toISOString();

      const { error: evErr } = await admin
        .from("events")
        .update({ deleted_at: nowIso })
        .eq("id", id)
        .is("deleted_at", null);

      if (evErr) {
        throw new AppError({
          code: ERROR_CODES.INTERNAL_ERROR,
          status: 500,
          message: "Failed to archive event.",
          cause: evErr,
        });
      }

      const [
        { data: deletedTasks, error: tasksErr },
        { data: releasedAssignments, error: assignErr },
      ] = await Promise.all([
        admin
          .from("tasks")
          .update({ deleted_at: nowIso })
          .eq("event_id", id)
          .is("deleted_at", null)
          .select("id"),
        admin
          .from("staff_assignments")
          .update({ deleted_at: nowIso })
          .eq("event_id", id)
          .is("deleted_at", null)
          .select("id"),
      ]);

      if (tasksErr || assignErr) {
        throw new AppError({
          code: ERROR_CODES.INTERNAL_ERROR,
          status: 500,
          message:
            "Failed to archive child event tasks or staff assignments.",
          cause: tasksErr ?? assignErr,
        });
      }

      await recordAudit(admin, deps.logger, {
        actorId: actor.userId,
        requestMeta,
        action: "event.soft_deleted",
        targetType: "events",
        targetId: id,
        metadata: {
          eventCode: existing.event_code,
          archivedTaskCount: (deletedTasks ?? []).length,
          releasedAssignmentCount: (releasedAssignments ?? []).length,
        },
      });
    },
  };
}
