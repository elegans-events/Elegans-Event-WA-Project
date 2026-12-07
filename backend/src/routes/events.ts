import {
  ActionSuccessResponseSchema,
  AssignStaffRequestSchema,
  type AssignStaffRequest,
  CreateEventWizardRequestSchema,
  type CreateEventWizardRequest,
  type Database,
  ERROR_CODES,
  ErrorEnvelopeSchema,
  type EventListItemSchema,
  EventsListQuerySchema,
  type EventsListQuery,
  EventsListResponseSchema,
  EventVendorStatusSchema,
  EventWorkspaceResponseSchema,
  isRoleAdmin,
  LinkEventVendorRequestSchema,
  type LinkEventVendorRequest,
  PERMISSIONS,
  UpdateEventRequestSchema,
  type UpdateEventRequest,
  UuidSchema,
} from "@elegans/shared";
import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import { writeAuditLog } from "../lib/audit.js";
import { AppError, translateDatabaseError } from "../lib/errors.js";
import {
  projectFinancialView,
  resolveFinancialVisibility,
} from "../lib/financial-visibility.js";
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

export type EventListItem = z.infer<typeof EventListItemSchema>;
export type EventsListResponse = z.infer<typeof EventsListResponseSchema>;
export type EventWorkspaceResponse = z.infer<
  typeof EventWorkspaceResponseSchema
>;

export const CreateEventWizardResponseSchema = z.object({
  ok: z.literal(true),
  eventId: z.string().uuid(),
  eventCode: z.string(),
});

export const AssignStaffResponseSchema = z.object({
  ok: z.literal(true),
  assignmentId: z.string().uuid(),
  eventId: z.string().uuid(),
  staffId: z.string().uuid(),
  shiftStart: z.string(),
  shiftEnd: z.string(),
});

export const UpdateEventVendorRequestSchema = z.object({
  status: EventVendorStatusSchema.optional(),
  notes: z.string().trim().max(500).nullable().optional(),
});

export const EventVendorLinkResponseSchema = z.object({
  linkId: z.string().uuid(),
  eventId: z.string().uuid(),
  vendorId: z.string().uuid(),
  status: EventVendorStatusSchema,
  notes: z.string().nullable(),
});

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
    async listEvents({ query, actor, userSupabase }) {
      const [{ data: events, error: eErr }, { data: clients }, { data: myAssignments }] =
        await Promise.all([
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
      const admin = requireAdminClient();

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

      await writeAuditLog(admin, deps.logger, {
        actorId: actor.userId,
        action: "event.wizard_created",
        targetType: "events",
        targetId: payload.eventId,
        metadata: { eventCode: payload.eventCode },
        ipAddress: requestMeta.ip,
        userAgent: requestMeta.userAgent,
        requestId: requestMeta.requestId,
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

      const admin = requireAdminClient();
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
              .select("id, booking_code, status, currency, agreed_amount, balance_due_date")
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
        userSupabase
          .from("event_vendors")
          .select("*")
          .eq("event_id", ev.id),
        userSupabase
          .from("tasks")
          .select("*")
          .eq("event_id", ev.id)
          .is("deleted_at", null)
          .order("due_at", { ascending: true }),
        admin
          .from("staff_profiles")
          .select("id, full_name, specialty_title"),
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
      const admin = requireAdminClient();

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

      await writeAuditLog(admin, deps.logger, {
        actorId: actor.userId,
        action: isAdmin ? "event.updated" : "event.coordinator_updated",
        targetType: "events",
        targetId: updated.id,
        ipAddress: requestMeta.ip,
        userAgent: requestMeta.userAgent,
        requestId: requestMeta.requestId,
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

    async assignStaff({ id, input, actor, requestMeta }) {
      const admin = requireAdminClient();

      const { data, error } = await admin.rpc("assign_staff_to_event", {
        p_event_id: id,
        p_staff_id: input.staffId,
        p_assignment_role: input.assignmentRole,
        p_access_tier: input.accessTier,
        p_shift_start: input.shiftStart ?? null,
        p_shift_end: input.shiftEnd ?? null,
        p_actor_id: actor.userId,
      });

      if (error || !data || typeof data !== "object" || Array.isArray(data)) {
        throw (
          translateDatabaseError(error) ??
          new AppError({
            code: ERROR_CODES.INTERNAL_ERROR,
            status: 500,
            message: "Failed to assign staff to event.",
            cause: error,
          })
        );
      }

      const payload = data as {
        assignmentId?: string;
        eventId?: string;
        staffId?: string;
        shiftStart?: string;
        shiftEnd?: string;
      };

      const [{ data: staff }, { data: ev }] = await Promise.all([
        admin
          .from("staff_profiles")
          .select("full_name, email")
          .eq("id", input.staffId)
          .maybeSingle(),
        admin
          .from("events")
          .select("event_code, title, venue")
          .eq("id", id)
          .maybeSingle(),
      ]);

      if (staff && ev) {
        try {
          await deps.emailSender?.sendShiftAssignmentEmail?.({
            to: staff.email,
            staffName: staff.full_name,
            eventCode: ev.event_code,
            eventTitle: ev.title,
            venue: ev.venue,
            assignmentRole: input.assignmentRole,
            shiftStartIso: payload.shiftStart ?? input.shiftStart ?? "",
            shiftEndIso: payload.shiftEnd ?? input.shiftEnd ?? "",
          });
        } catch (emailErr) {
          deps.logger.error(
            { err: emailErr, eventId: id, staffId: input.staffId },
            "Failed to send shift assignment notification email",
          );
        }
      }

      await writeAuditLog(admin, deps.logger, {
        actorId: actor.userId,
        action: "event.staff_assignment_recorded",
        targetType: "staff_assignments",
        targetId: payload.assignmentId ?? id,
        metadata: { eventId: id, staffId: input.staffId },
        ipAddress: requestMeta.ip,
        userAgent: requestMeta.userAgent,
        requestId: requestMeta.requestId,
      });

      return {
        ok: true,
        assignmentId: payload.assignmentId ?? "",
        eventId: payload.eventId ?? id,
        staffId: payload.staffId ?? input.staffId,
        shiftStart: payload.shiftStart ?? "",
        shiftEnd: payload.shiftEnd ?? "",
      };
    },

    async removeStaffAssignment({ id, staffId, actor, requestMeta }) {
      const admin = requireAdminClient();

      const { data: existing } = await admin
        .from("staff_assignments")
        .select("id")
        .eq("event_id", id)
        .eq("staff_id", staffId)
        .is("deleted_at", null)
        .maybeSingle();

      if (!existing) {
        throw new AppError({
          code: ERROR_CODES.RESOURCE_NOT_FOUND,
          status: 404,
          message: "Active staff assignment was not found on this event.",
        });
      }

      const { error } = await admin
        .from("staff_assignments")
        .update({ deleted_at: new Date().toISOString() })
        .eq("id", existing.id);

      if (error) {
        throw new AppError({
          code: ERROR_CODES.INTERNAL_ERROR,
          status: 500,
          message: "Failed to remove staff assignment.",
          cause: error,
        });
      }

      await writeAuditLog(admin, deps.logger, {
        actorId: actor.userId,
        action: "event.staff_unassigned",
        targetType: "staff_assignments",
        targetId: existing.id,
        metadata: { eventId: id, staffId },
        ipAddress: requestMeta.ip,
        userAgent: requestMeta.userAgent,
        requestId: requestMeta.requestId,
      });
    },

    async linkEventVendor({ id, input, actor, requestMeta }) {
      const admin = requireAdminClient();

      const [{ data: event }, { data: vendor }] = await Promise.all([
        admin
          .from("events")
          .select("id")
          .eq("id", id)
          .is("deleted_at", null)
          .maybeSingle(),
        admin
          .from("vendors")
          .select("id")
          .eq("id", input.vendorId)
          .is("deleted_at", null)
          .maybeSingle(),
      ]);

      if (!event) {
        throw new AppError({
          code: ERROR_CODES.RESOURCE_NOT_FOUND,
          status: 404,
          message: "Event was not found.",
        });
      }
      if (!vendor) {
        throw new AppError({
          code: ERROR_CODES.RESOURCE_NOT_FOUND,
          status: 404,
          message: "Vendor was not found.",
        });
      }

      const { data: created, error } = await admin
        .from("event_vendors")
        .insert({
          event_id: id,
          vendor_id: input.vendorId,
          status: input.status,
          notes: input.notes?.trim() || null,
          linked_by: actor.userId,
        })
        .select("*")
        .single();

      if (error?.code === "23505") {
        throw new AppError({
          code: ERROR_CODES.VENDOR_ALREADY_LINKED,
          status: 409,
          message: "This vendor is already linked to the event.",
          cause: error,
        });
      }

      if (error || !created) {
        throw new AppError({
          code: ERROR_CODES.INTERNAL_ERROR,
          status: 500,
          message: "Failed to link vendor to event.",
          cause: error,
        });
      }

      await writeAuditLog(admin, deps.logger, {
        actorId: actor.userId,
        action: "event.vendor_linked",
        targetType: "event_vendors",
        targetId: created.id,
        metadata: {
          eventId: id,
          vendorId: input.vendorId,
          status: created.status,
        },
        ipAddress: requestMeta.ip,
        userAgent: requestMeta.userAgent,
        requestId: requestMeta.requestId,
      });

      return {
        linkId: created.id,
        eventId: created.event_id,
        vendorId: created.vendor_id,
        status: created.status,
        notes: created.notes,
      };
    },

    async updateEventVendor({ id, vendorId, input, actor, requestMeta }) {
      const admin = requireAdminClient();

      const { data: existing } = await admin
        .from("event_vendors")
        .select("*")
        .eq("event_id", id)
        .eq("vendor_id", vendorId)
        .maybeSingle();

      if (!existing) {
        throw new AppError({
          code: ERROR_CODES.RESOURCE_NOT_FOUND,
          status: 404,
          message: "Vendor link was not found for this event.",
        });
      }

      const updatePayload: Database["public"]["Tables"]["event_vendors"]["Update"] =
        {};
      if (input.status !== undefined) updatePayload.status = input.status;
      if (input.notes !== undefined) {
        updatePayload.notes = input.notes?.trim() || null;
      }

      const { data: updated, error } = await admin
        .from("event_vendors")
        .update(updatePayload)
        .eq("id", existing.id)
        .select("*")
        .single();

      if (error || !updated) {
        throw new AppError({
          code: ERROR_CODES.INTERNAL_ERROR,
          status: 500,
          message: "Failed to update event vendor status.",
          cause: error,
        });
      }

      await writeAuditLog(admin, deps.logger, {
        actorId: actor.userId,
        action: "event.vendor_updated",
        targetType: "event_vendors",
        targetId: updated.id,
        metadata: { eventId: id, vendorId, status: updated.status },
        ipAddress: requestMeta.ip,
        userAgent: requestMeta.userAgent,
        requestId: requestMeta.requestId,
      });

      return {
        linkId: updated.id,
        eventId: updated.event_id,
        vendorId: updated.vendor_id,
        status: updated.status,
        notes: updated.notes,
      };
    },

    async unlinkEventVendor({ id, vendorId, actor, requestMeta }) {
      const admin = requireAdminClient();

      const { data: existing } = await admin
        .from("event_vendors")
        .select("id")
        .eq("event_id", id)
        .eq("vendor_id", vendorId)
        .maybeSingle();

      if (!existing) {
        throw new AppError({
          code: ERROR_CODES.RESOURCE_NOT_FOUND,
          status: 404,
          message: "Vendor link was not found for this event.",
        });
      }

      const { error } = await admin
        .from("event_vendors")
        .delete()
        .eq("id", existing.id);

      if (error) {
        throw new AppError({
          code: ERROR_CODES.INTERNAL_ERROR,
          status: 500,
          message: "Failed to unlink vendor from event.",
          cause: error,
        });
      }

      await writeAuditLog(admin, deps.logger, {
        actorId: actor.userId,
        action: "event.vendor_unlinked",
        targetType: "event_vendors",
        targetId: existing.id,
        metadata: { eventId: id, vendorId },
        ipAddress: requestMeta.ip,
        userAgent: requestMeta.userAgent,
        requestId: requestMeta.requestId,
      });
    },

    async softDeleteEvent({ id, actor, requestMeta }) {
      const admin = requireAdminClient();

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
          message: "Failed to archive child event tasks or staff assignments.",
          cause: tasksErr ?? assignErr,
        });
      }

      await writeAuditLog(admin, deps.logger, {
        actorId: actor.userId,
        action: "event.soft_deleted",
        targetType: "events",
        targetId: id,
        metadata: {
          eventCode: existing.event_code,
          archivedTaskCount: (deletedTasks ?? []).length,
          releasedAssignmentCount: (releasedAssignments ?? []).length,
        },
        ipAddress: requestMeta.ip,
        userAgent: requestMeta.userAgent,
        requestId: requestMeta.requestId,
      });
    },
  };
}

const listEventsRoute = createRoute({
  method: "get",
  path: "/",
  tags: ["Events"],
  summary: "List events in caller's authorized scope with KPI summaries",
  request: { query: EventsListQuerySchema },
  responses: {
    200: {
      description: "Events list",
      content: { "application/json": { schema: EventsListResponseSchema } },
    },
  },
});

const createEventWizardRoute = createRoute({
  method: "post",
  path: "/",
  tags: ["Events"],
  summary:
    "Atomically create an event with staff shifts, vendor links, and initial tasks (Admin)",
  request: {
    body: {
      required: true,
      content: {
        "application/json": { schema: CreateEventWizardRequestSchema },
      },
    },
  },
  responses: {
    201: {
      description: "Event and linked records created atomically",
      content: {
        "application/json": { schema: CreateEventWizardResponseSchema },
      },
    },
    409: {
      description: "Staff shift overlap conflict rolled back entire wizard",
      content: { "application/json": { schema: ErrorEnvelopeSchema } },
    },
  },
});

const getEventWorkspaceRoute = createRoute({
  method: "get",
  path: "/{id}",
  tags: ["Events"],
  summary:
    "Load full Event Workspace including staff shifts, vendors, tasks, and tiered financials",
  request: { params: z.object({ id: UuidSchema }) },
  responses: {
    200: {
      description: "Event workspace payload",
      content: { "application/json": { schema: EventWorkspaceResponseSchema } },
    },
    404: {
      description: "Event not found",
      content: { "application/json": { schema: ErrorEnvelopeSchema } },
    },
  },
});

const updateEventRoute = createRoute({
  method: "patch",
  path: "/{id}",
  tags: ["Events"],
  summary: "Update event details (Coordinators limited to permitted operational fields)",
  request: {
    params: z.object({ id: UuidSchema }),
    body: {
      required: true,
      content: { "application/json": { schema: UpdateEventRequestSchema } },
    },
  },
  responses: {
    200: {
      description: "Updated event summary",
      content: {
        "application/json": {
          schema: EventWorkspaceResponseSchema.shape.event,
        },
      },
    },
    403: {
      description: "Restricted field/status or read-only support access",
      content: { "application/json": { schema: ErrorEnvelopeSchema } },
    },
    409: {
      description: "Optimistic concurrency conflict",
      content: { "application/json": { schema: ErrorEnvelopeSchema } },
    },
  },
});

const assignStaffRoute = createRoute({
  method: "post",
  path: "/{id}/staff",
  tags: ["Events"],
  summary:
    "Assign a staff member to an event with strict GiST overlap protection (Admin)",
  request: {
    params: z.object({ id: UuidSchema }),
    body: {
      required: true,
      content: { "application/json": { schema: AssignStaffRequestSchema } },
    },
  },
  responses: {
    201: {
      description: "Staff shift assigned cleanly",
      content: { "application/json": { schema: AssignStaffResponseSchema } },
    },
    409: {
      description: "Staff shift overlap rejected",
      content: { "application/json": { schema: ErrorEnvelopeSchema } },
    },
  },
});

const removeStaffRoute = createRoute({
  method: "delete",
  path: "/{id}/staff/{staffId}",
  tags: ["Events"],
  summary: "Remove a staff member assignment from an event (Admin)",
  request: {
    params: z.object({ id: UuidSchema, staffId: UuidSchema }),
  },
  responses: {
    200: {
      description: "Staff assignment removed",
      content: { "application/json": { schema: ActionSuccessResponseSchema } },
    },
  },
});

const linkEventVendorRoute = createRoute({
  method: "post",
  path: "/{id}/vendors",
  tags: ["Events"],
  summary: "Link a vendor to an event (Admin)",
  request: {
    params: z.object({ id: UuidSchema }),
    body: {
      required: true,
      content: {
        "application/json": { schema: LinkEventVendorRequestSchema },
      },
    },
  },
  responses: {
    201: {
      description: "Vendor linked to event",
      content: {
        "application/json": { schema: EventVendorLinkResponseSchema },
      },
    },
    404: {
      description: "Event or vendor not found",
      content: { "application/json": { schema: ErrorEnvelopeSchema } },
    },
    409: {
      description: "Vendor already linked to this event",
      content: { "application/json": { schema: ErrorEnvelopeSchema } },
    },
  },
});

const updateEventVendorRoute = createRoute({
  method: "patch",
  path: "/{id}/vendors/{vendorId}",
  tags: ["Events"],
  summary: "Update linked vendor status or notes on an event (Admin)",
  request: {
    params: z.object({ id: UuidSchema, vendorId: UuidSchema }),
    body: {
      required: true,
      content: {
        "application/json": { schema: UpdateEventVendorRequestSchema },
      },
    },
  },
  responses: {
    200: {
      description: "Vendor link updated",
      content: {
        "application/json": { schema: EventVendorLinkResponseSchema },
      },
    },
  },
});

const unlinkEventVendorRoute = createRoute({
  method: "delete",
  path: "/{id}/vendors/{vendorId}",
  tags: ["Events"],
  summary: "Unlink a vendor from an event (Admin)",
  request: {
    params: z.object({ id: UuidSchema, vendorId: UuidSchema }),
  },
  responses: {
    200: {
      description: "Vendor unlinked from event",
      content: { "application/json": { schema: ActionSuccessResponseSchema } },
    },
    404: {
      description: "Vendor link not found",
      content: { "application/json": { schema: ErrorEnvelopeSchema } },
    },
  },
});

const deleteEventRoute = createRoute({
  method: "delete",
  path: "/{id}",
  tags: ["Events"],
  summary:
    "Soft-delete event, archive active child tasks, and release staff shift slots (Admin)",
  request: {
    params: z.object({ id: UuidSchema }),
  },
  responses: {
    200: {
      description: "Event archived and active staff assignments released",
      content: { "application/json": { schema: ActionSuccessResponseSchema } },
    },
    403: {
      description: "Admin access required",
      content: { "application/json": { schema: ErrorEnvelopeSchema } },
    },
    404: {
      description: "Event not found",
      content: { "application/json": { schema: ErrorEnvelopeSchema } },
    },
  },
});

export function createEventsRouter(
  deps: AppDependencies,
  service: EventsService = createSupabaseEventsService(deps),
) {
  const router = new OpenAPIHono<AppBindings>();
  const idempotencyStore =
    deps.idempotencyStore ?? new InMemoryIdempotencyStore();

  router.use("*", createAuthMiddleware(deps));
  router.use("*", requirePermission(PERMISSIONS.EVENT_READ_SCOPED));

  router.openapi(listEventsRoute, async (c) => {
    const auth = c.get("auth")!;
    const userSupabase = c.get("userSupabase")!;
    const query = c.req.valid("query");
    const result = await service.listEvents({
      query,
      actor: auth,
      userSupabase,
    });
    return c.json(result, 200);
  });

  router.use(
    "/",
    forMethods(["POST"], requirePermission(PERMISSIONS.EVENT_CREATE)),
  );
  router.use(
    "/",
    forMethods(["POST"], createIdempotencyMiddleware(idempotencyStore)),
  );
  router.openapi(createEventWizardRoute, async (c) => {
    const auth = c.get("auth")!;
    const input = c.req.valid("json");
    const created = await service.createEventWizard({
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

  router.openapi(getEventWorkspaceRoute, async (c) => {
    const auth = c.get("auth")!;
    const userSupabase = c.get("userSupabase")!;
    const { id } = c.req.valid("param");
    const workspace = await service.getEventWorkspace({
      id,
      actor: auth,
      userSupabase,
    });
    if (!workspace) {
      throw new AppError({
        code: ERROR_CODES.RESOURCE_NOT_FOUND,
        status: 404,
        message: "Event was not found.",
      });
    }
    return c.json(workspace, 200);
  });

  router.use(
    "/:id",
    forMethods(["PATCH"], requirePermission(PERMISSIONS.EVENT_UPDATE_PERMITTED)),
  );
  router.openapi(updateEventRoute, async (c) => {
    const auth = c.get("auth")!;
    const userSupabase = c.get("userSupabase")!;
    const { id } = c.req.valid("param");
    const input = c.req.valid("json");
    const updated = await service.updateEvent({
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

  router.use(
    "/:id/staff",
    forMethods(["POST"], requirePermission(PERMISSIONS.EVENT_ASSIGN_STAFF)),
  );
  router.use(
    "/:id/staff",
    forMethods(["POST"], createIdempotencyMiddleware(idempotencyStore)),
  );
  router.openapi(assignStaffRoute, async (c) => {
    const auth = c.get("auth")!;
    const { id } = c.req.valid("param");
    const input = c.req.valid("json");
    const result = await service.assignStaff({
      id,
      input,
      actor: auth,
      requestMeta: {
        ip: extractClientIp(c),
        userAgent: c.req.header("user-agent") ?? null,
        requestId: c.get("requestId"),
      },
    });
    return c.json(result, 201);
  });

  router.use(
    "/:id/staff/:staffId",
    forMethods(["DELETE"], requirePermission(PERMISSIONS.EVENT_ASSIGN_STAFF)),
  );
  router.openapi(removeStaffRoute, async (c) => {
    const auth = c.get("auth")!;
    const { id, staffId } = c.req.valid("param");
    await service.removeStaffAssignment({
      id,
      staffId,
      actor: auth,
      requestMeta: {
        ip: extractClientIp(c),
        userAgent: c.req.header("user-agent") ?? null,
        requestId: c.get("requestId"),
      },
    });
    return c.json(
      { ok: true as const, message: "Staff assignment removed." },
      200,
    );
  });

  router.use("/:id/vendors", forMethods(["POST"], requireAdmin()));
  router.openapi(linkEventVendorRoute, async (c) => {
    const auth = c.get("auth")!;
    const { id } = c.req.valid("param");
    const input = c.req.valid("json");
    const result = await service.linkEventVendor({
      id,
      input,
      actor: auth,
      requestMeta: {
        ip: extractClientIp(c),
        userAgent: c.req.header("user-agent") ?? null,
        requestId: c.get("requestId"),
      },
    });
    return c.json(result, 201);
  });

  router.use(
    "/:id/vendors/:vendorId",
    forMethods(["PATCH"], requirePermission(PERMISSIONS.VENDOR_MANAGE)),
  );
  router.use(
    "/:id/vendors/:vendorId",
    forMethods(["DELETE"], requireAdmin()),
  );
  router.openapi(updateEventVendorRoute, async (c) => {
    const auth = c.get("auth")!;
    const { id, vendorId } = c.req.valid("param");
    const input = c.req.valid("json");
    const result = await service.updateEventVendor({
      id,
      vendorId,
      input,
      actor: auth,
      requestMeta: {
        ip: extractClientIp(c),
        userAgent: c.req.header("user-agent") ?? null,
        requestId: c.get("requestId"),
      },
    });
    return c.json(result, 200);
  });
  router.openapi(unlinkEventVendorRoute, async (c) => {
    const auth = c.get("auth")!;
    const { id, vendorId } = c.req.valid("param");
    await service.unlinkEventVendor({
      id,
      vendorId,
      actor: auth,
      requestMeta: {
        ip: extractClientIp(c),
        userAgent: c.req.header("user-agent") ?? null,
        requestId: c.get("requestId"),
      },
    });
    return c.json(
      { ok: true as const, message: "Vendor unlinked from event." },
      200,
    );
  });

  router.use("/:id", forMethods(["DELETE"], requireAdmin()));
  router.openapi(deleteEventRoute, async (c) => {
    const auth = c.get("auth")!;
    const { id } = c.req.valid("param");
    await service.softDeleteEvent({
      id,
      actor: auth,
      requestMeta: {
        ip: extractClientIp(c),
        userAgent: c.req.header("user-agent") ?? null,
        requestId: c.get("requestId"),
      },
    });
    return c.json(
      {
        ok: true as const,
        message: "Event archived and active staff shift slots released.",
      },
      200,
    );
  });

  return router;
}
