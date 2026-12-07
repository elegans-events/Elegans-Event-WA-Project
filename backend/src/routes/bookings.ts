import {
  BookingDetailResponseSchema,
  type BookingLifecycleStatus,
  BookingsListQuerySchema,
  type BookingsListQuery,
  BookingsListResponseSchema,
  CreateBookingNoteRequestSchema,
  type CreateBookingNoteRequest,
  type Database,
  ERROR_CODES,
  ErrorEnvelopeSchema,
  PERMISSIONS,
  ReadinessItemSchema,
  UpdateBookingReadinessRequestSchema,
  type UpdateBookingReadinessRequest,
  UpdateBookingRequestSchema,
  type UpdateBookingRequest,
  UpdateBookingStatusRequestSchema,
  type UpdateBookingStatusRequest,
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
import { forMethods, requirePermission } from "../middleware/rbac.js";
import type { AppBindings, AppDependencies, AuthContext } from "../types.js";
import type { RequestMeta } from "./staff.js";

export type BookingsListResponse = z.infer<typeof BookingsListResponseSchema>;
export type BookingDetailResponse = z.infer<typeof BookingDetailResponseSchema>;

export const BookingStatusTransitionResponseSchema = z.object({
  ok: z.literal(true),
  bookingId: z.string().uuid(),
  fromStatus: z.string(),
  toStatus: z.string(),
});

export const BookingNoteRecordSchema = z.object({
  id: z.string().uuid(),
  bookingId: z.string().uuid(),
  authorId: z.string().uuid().nullable(),
  title: z.string(),
  body: z.string(),
  isStaffNote: z.boolean(),
  createdAt: z.string(),
});

export const BookingReadinessResponseSchema = z.object({
  ok: z.literal(true),
  bookingId: z.string().uuid(),
  readinessChecklist: z.array(ReadinessItemSchema),
  updatedAt: z.string(),
});

export interface BookingsService {
  listBookings(params: {
    query: BookingsListQuery;
    userSupabase: TypedSupabaseClient;
  }): Promise<BookingsListResponse>;
  getBookingDetail(params: {
    id: string;
    actor: AuthContext;
    userSupabase: TypedSupabaseClient;
  }): Promise<BookingDetailResponse | null>;
  updateBooking(params: {
    id: string;
    input: UpdateBookingRequest;
    actor: AuthContext;
    userSupabase: TypedSupabaseClient;
    requestMeta: RequestMeta;
  }): Promise<BookingDetailResponse["booking"]>;
  updateBookingStatus(params: {
    id: string;
    input: UpdateBookingStatusRequest;
    actor: AuthContext;
  }): Promise<{
    ok: true;
    bookingId: string;
    fromStatus: string;
    toStatus: string;
  }>;
  addBookingNote(params: {
    id: string;
    input: CreateBookingNoteRequest;
    actor: AuthContext;
    userSupabase: TypedSupabaseClient;
    requestMeta: RequestMeta;
  }): Promise<z.infer<typeof BookingNoteRecordSchema>>;
  updateBookingReadiness(params: {
    id: string;
    input: UpdateBookingReadinessRequest;
    actor: AuthContext;
    userSupabase: TypedSupabaseClient;
    requestMeta: RequestMeta;
  }): Promise<z.infer<typeof BookingReadinessResponseSchema>>;
}

const OPEN_ENQUIRY_STATUSES = new Set<BookingLifecycleStatus>([
  "new_enquiry",
  "awaiting_response",
  "proposal_sent",
]);

const CONFIRMED_ACTIVE_STATUSES = new Set<BookingLifecycleStatus>([
  "confirmed",
  "ready_for_setup",
  "in_progress",
]);

function parseChecklist(
  raw: unknown,
): Array<z.infer<typeof ReadinessItemSchema>> {
  const parsed = z.array(ReadinessItemSchema).safeParse(raw);
  return parsed.success ? parsed.data : [];
}

export function createSupabaseBookingsService(
  deps: AppDependencies,
): BookingsService {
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
    async listBookings({ query, userSupabase }) {
      const [{ data: bookings, error: bErr }, { data: clients }] =
        await Promise.all([
          userSupabase
            .from("bookings")
            .select("*")
            .is("deleted_at", null)
            .order("created_at", { ascending: false }),
          userSupabase
            .from("clients")
            .select("id, full_name")
            .is("deleted_at", null),
        ]);

      if (bErr) {
        throw new AppError({
          code: ERROR_CODES.INTERNAL_ERROR,
          status: 500,
          message: "Failed to load bookings.",
          cause: bErr,
        });
      }

      const clientNameMap = new Map<string, string>();
      for (const c of clients ?? []) {
        clientNameMap.set(c.id, c.full_name);
      }

      const allBookings = bookings ?? [];
      const statusCounts: Record<string, number> = {};
      let openEnquiriesAndProposals = 0;
      let confirmedAndActive = 0;
      let awaitingDeposit = 0;

      for (const row of allBookings) {
        statusCounts[row.status] = (statusCounts[row.status] ?? 0) + 1;
        if (OPEN_ENQUIRY_STATUSES.has(row.status)) {
          openEnquiriesAndProposals += 1;
        } else if (CONFIRMED_ACTIVE_STATUSES.has(row.status)) {
          confirmedAndActive += 1;
        } else if (row.status === "awaiting_deposit") {
          awaitingDeposit += 1;
        }
      }

      const searchLower = query.search?.trim().toLowerCase() ?? "";
      const areaLower = query.area?.trim().toLowerCase() ?? "";

      const filtered = allBookings.filter((row) => {
        if (query.status !== "all" && row.status !== query.status) {
          return false;
        }
        if (query.clientId && row.client_id !== query.clientId) {
          return false;
        }
        if (areaLower && !(row.area ?? "").toLowerCase().includes(areaLower)) {
          return false;
        }
        if (searchLower) {
          const clientName = (clientNameMap.get(row.client_id) ?? "").toLowerCase();
          const matches =
            row.booking_code.toLowerCase().includes(searchLower) ||
            row.reference_id.toLowerCase().includes(searchLower) ||
            row.title.toLowerCase().includes(searchLower) ||
            row.event_type.toLowerCase().includes(searchLower) ||
            (row.venue ?? "").toLowerCase().includes(searchLower) ||
            clientName.includes(searchLower);
          if (!matches) return false;
        }
        return true;
      });

      const items = slicePage(filtered, query.page, query.pageSize).map(
        (row) => ({
          id: row.id,
          bookingCode: row.booking_code,
          referenceId: row.reference_id,
          clientId: row.client_id,
          clientName: clientNameMap.get(row.client_id) ?? "Client",
          assignedCoordinatorId: row.assigned_coordinator_id,
          title: row.title,
          eventType: row.event_type,
          eventDate: row.event_date,
          venue: row.venue,
          area: row.area,
          status: row.status,
          createdAt: row.created_at,
          updatedAt: row.updated_at,
        }),
      );

      return {
        items,
        meta: buildPaginationMeta(filtered.length, query.page, query.pageSize),
        kpis: {
          totalBookings: allBookings.length,
          openEnquiriesAndProposals,
          confirmedAndActive,
          awaitingDeposit,
        },
        statusCounts,
      };
    },

    async getBookingDetail({ id, actor, userSupabase }) {
      const { data: booking, error: bErr } = await userSupabase
        .from("bookings")
        .select("*")
        .eq("id", id)
        .is("deleted_at", null)
        .maybeSingle();

      if (bErr) {
        throw new AppError({
          code: ERROR_CODES.INTERNAL_ERROR,
          status: 500,
          message: "Failed to load booking detail.",
          cause: bErr,
        });
      }
      if (!booking) return null;

      const admin = requireAdminClient();
      const visibility = resolveFinancialVisibility(actor);

      const [
        { data: client },
        { data: notes },
        { data: timeline },
        { data: events },
        { data: staffList },
        financialResp,
      ] = await Promise.all([
        userSupabase
          .from("clients")
          .select("id, client_code, full_name, email, phone")
          .eq("id", booking.client_id)
          .maybeSingle(),
        userSupabase
          .from("booking_notes")
          .select("*")
          .eq("booking_id", booking.id)
          .order("created_at", { ascending: false }),
        userSupabase
          .from("booking_timeline")
          .select("*")
          .eq("booking_id", booking.id)
          .order("created_at", { ascending: false }),
        userSupabase
          .from("events")
          .select("id, event_code, title, event_date, venue, status")
          .eq("booking_id", booking.id)
          .is("deleted_at", null)
          .order("event_date", { ascending: true }),
        admin
          .from("staff_profiles")
          .select("id, full_name"),
        visibility !== "hidden"
          ? admin
              .from("booking_financial_summary")
              .select("*")
              .eq("booking_id", booking.id)
              .maybeSingle()
          : Promise.resolve({ data: null, error: null }),
      ]);

      const staffNames = new Map<string, string>();
      for (const s of staffList ?? []) {
        staffNames.set(s.id, s.full_name);
      }

      const financial = projectFinancialView({
        actor,
        summary: financialResp.data ?? null,
        fallbackCurrency: booking.currency,
        fallbackAgreedAmount: booking.agreed_amount,
        fallbackBalanceDueDate: booking.balance_due_date,
      });

      return {
        booking: {
          id: booking.id,
          bookingCode: booking.booking_code,
          referenceId: booking.reference_id,
          clientId: booking.client_id,
          clientName: client?.full_name ?? "Client",
          assignedCoordinatorId: booking.assigned_coordinator_id,
          title: booking.title,
          eventType: booking.event_type,
          eventDate: booking.event_date,
          venue: booking.venue,
          area: booking.area,
          status: booking.status,
          createdAt: booking.created_at,
          updatedAt: booking.updated_at,
          contractCode: booking.contract_code,
          enquiryId: booking.enquiry_id,
          bookingPackage: booking.booking_package,
          startTime: booking.start_time,
          endTime: booking.end_time,
          setupWindow: booking.setup_window,
          estimatedGuests: booking.estimated_guests,
          cateringPartner: booking.catering_partner,
          floorLeadSummary: booking.floor_lead_summary,
          setupDetails: booking.setup_details,
          notes: booking.notes,
          readinessChecklist: parseChecklist(booking.readiness_checklist),
          paymentTerm: booking.payment_term,
          balanceDueDate: booking.balance_due_date,
        },
        client: {
          id: client?.id ?? booking.client_id,
          clientCode: client?.client_code ?? "",
          fullName: client?.full_name ?? "Client",
          email: client?.email ?? "",
          phone: client?.phone ?? "",
        },
        financialVisibility: financial.financialVisibility,
        financialOverview: financial.financialOverview,
        paymentSummary: financial.paymentSummary,
        notesLog: (notes ?? []).map((n) => ({
          id: n.id,
          authorId: n.author_id,
          authorName: n.author_id ? (staffNames.get(n.author_id) ?? null) : null,
          title: n.title,
          body: n.body,
          isStaffNote: n.is_staff_note,
          createdAt: n.created_at,
        })),
        timeline: (timeline ?? []).map((t) => ({
          id: t.id,
          actorId: t.actor_id,
          actorName: t.actor_id ? (staffNames.get(t.actor_id) ?? null) : null,
          eventKind: t.event_kind,
          title: t.title,
          description: t.description,
          fromStatus: t.from_status,
          toStatus: t.to_status,
          createdAt: t.created_at,
        })),
        linkedEvents: (events ?? []).map((e) => ({
          id: e.id,
          eventCode: e.event_code,
          title: e.title,
          eventDate: e.event_date,
          venue: e.venue,
          status: e.status,
        })),
      };
    },

    async updateBooking({ id, input, actor, userSupabase, requestMeta }) {
      const admin = requireAdminClient();

      const { data: existing, error: fetchErr } = await userSupabase
        .from("bookings")
        .select("*")
        .eq("id", id)
        .is("deleted_at", null)
        .maybeSingle();

      if (fetchErr) {
        throw new AppError({
          code: ERROR_CODES.INTERNAL_ERROR,
          status: 500,
          message: "Failed to load booking record.",
          cause: fetchErr,
        });
      }
      if (!existing) {
        throw new AppError({
          code: ERROR_CODES.RESOURCE_NOT_FOUND,
          status: 404,
          message: "Booking was not found.",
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
            "This booking was updated by another user. Refresh before saving.",
        });
      }

      if (input.assignedCoordinatorId) {
        const { data: staff } = await admin
          .from("staff_profiles")
          .select("id, status, deleted_at")
          .eq("id", input.assignedCoordinatorId)
          .maybeSingle();

        if (!staff || staff.deleted_at !== null || staff.status !== "active") {
          throw new AppError({
            code: ERROR_CODES.VALIDATION_ERROR,
            status: 422,
            message: "Assigned coordinator must be an active staff member.",
          });
        }
      }

      const updatePayload: Database["public"]["Tables"]["bookings"]["Update"] =
        {};
      if (input.clientId !== undefined) updatePayload.client_id = input.clientId;
      if (input.title !== undefined) updatePayload.title = input.title;
      if (input.eventType !== undefined) {
        updatePayload.event_type = input.eventType;
      }
      if (input.bookingPackage !== undefined) {
        updatePayload.booking_package = input.bookingPackage;
      }
      if (input.eventDate !== undefined) {
        updatePayload.event_date = input.eventDate;
      }
      if (input.startTime !== undefined) {
        updatePayload.start_time = input.startTime;
      }
      if (input.endTime !== undefined) updatePayload.end_time = input.endTime;
      if (input.setupWindow !== undefined) {
        updatePayload.setup_window = input.setupWindow;
      }
      if (input.venue !== undefined) updatePayload.venue = input.venue;
      if (input.area !== undefined) updatePayload.area = input.area;
      if (input.estimatedGuests !== undefined) {
        updatePayload.estimated_guests = input.estimatedGuests;
      }
      if (input.cateringPartner !== undefined) {
        updatePayload.catering_partner = input.cateringPartner;
      }
      if (input.floorLeadSummary !== undefined) {
        updatePayload.floor_lead_summary = input.floorLeadSummary;
      }
      if (input.setupDetails !== undefined) {
        updatePayload.setup_details = input.setupDetails;
      }
      if (input.notes !== undefined) updatePayload.notes = input.notes;
      if (input.agreedAmount !== undefined) {
        updatePayload.agreed_amount = input.agreedAmount.toFixed(2);
      }
      if (input.currency !== undefined) updatePayload.currency = input.currency;
      if (input.paymentTerm !== undefined) {
        updatePayload.payment_term = input.paymentTerm;
      }
      if (input.balanceDueDate !== undefined) {
        updatePayload.balance_due_date = input.balanceDueDate;
      }
      if (input.assignedCoordinatorId !== undefined) {
        updatePayload.assigned_coordinator_id = input.assignedCoordinatorId;
      }

      const { data: updated, error: updErr } = await userSupabase
        .from("bookings")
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
            message: "Failed to update booking.",
            cause: updErr,
          })
        );
      }

      if (
        input.assignedCoordinatorId &&
        input.assignedCoordinatorId !== existing.assigned_coordinator_id &&
        input.assignedCoordinatorId !== actor.userId
      ) {
        await admin.from("notifications").insert({
          recipient_id: input.assignedCoordinatorId,
          actor_id: actor.userId,
          category: "booking_updated",
          title: `Booking Assigned: ${updated.booking_code}`,
          body: `You were assigned to booking "${updated.title}".`,
          target_type: "booking",
          target_id: updated.id,
          target_code: updated.booking_code,
        });
      }

      if (
        input.agreedAmount !== undefined &&
        Number(input.agreedAmount) !== Number(existing.agreed_amount)
      ) {
        await admin.from("booking_timeline").insert({
          booking_id: updated.id,
          actor_id: actor.userId,
          event_kind: "amount_updated",
          title: "Booking financial total updated",
          description: `Total updated to ${updated.currency} ${updated.agreed_amount}.`,
        });
      }

      await writeAuditLog(admin, deps.logger, {
        actorId: actor.userId,
        action: "booking.updated",
        targetType: "bookings",
        targetId: updated.id,
        ipAddress: requestMeta.ip,
        userAgent: requestMeta.userAgent,
        requestId: requestMeta.requestId,
      });

      const { data: client } = await userSupabase
        .from("clients")
        .select("full_name")
        .eq("id", updated.client_id)
        .maybeSingle();

      return {
        id: updated.id,
        bookingCode: updated.booking_code,
        referenceId: updated.reference_id,
        clientId: updated.client_id,
        clientName: client?.full_name ?? "Client",
        assignedCoordinatorId: updated.assigned_coordinator_id,
        title: updated.title,
        eventType: updated.event_type,
        eventDate: updated.event_date,
        venue: updated.venue,
        area: updated.area,
        status: updated.status,
        createdAt: updated.created_at,
        updatedAt: updated.updated_at,
        contractCode: updated.contract_code,
        enquiryId: updated.enquiry_id,
        bookingPackage: updated.booking_package,
        startTime: updated.start_time,
        endTime: updated.end_time,
        setupWindow: updated.setup_window,
        estimatedGuests: updated.estimated_guests,
        cateringPartner: updated.catering_partner,
        floorLeadSummary: updated.floor_lead_summary,
        setupDetails: updated.setup_details,
        notes: updated.notes,
        readinessChecklist: parseChecklist(updated.readiness_checklist),
        paymentTerm: updated.payment_term,
        balanceDueDate: updated.balance_due_date,
      };
    },

    async updateBookingStatus({ id, input, actor }) {
      const admin = requireAdminClient();

      const { data, error } = await admin.rpc("update_booking_status", {
        p_booking_id: id,
        p_next_status: input.status,
        p_note: input.note ?? null,
        p_actor_id: actor.userId,
      });

      if (error || !data || typeof data !== "object" || Array.isArray(data)) {
        throw (
          translateDatabaseError(error) ??
          new AppError({
            code: ERROR_CODES.INTERNAL_ERROR,
            status: 500,
            message: "Failed to transition booking status.",
            cause: error,
          })
        );
      }

      const payload = data as {
        bookingId?: string;
        fromStatus?: string;
        toStatus?: string;
      };

      const resolvedBookingId = payload.bookingId ?? id;
      const fromStatus = payload.fromStatus ?? "";
      const toStatus = payload.toStatus ?? input.status;

      const MAJOR_STATUS_EMAIL_TARGETS = new Set([
        "confirmed",
        "completed",
        "cancelled",
        "refunded",
      ]);

      if (
        MAJOR_STATUS_EMAIL_TARGETS.has(toStatus) &&
        deps.emailSender?.sendBookingStatusEmail
      ) {
        try {
          const { data: booking } = await admin
            .from("bookings")
            .select("booking_code, title, client_id, assigned_coordinator_id")
            .eq("id", resolvedBookingId)
            .maybeSingle();

          if (booking) {
            const [{ data: client }, { data: coordinator }] = await Promise.all([
              admin
                .from("clients")
                .select("full_name, email")
                .eq("id", booking.client_id)
                .maybeSingle(),
              booking.assigned_coordinator_id
                ? admin
                    .from("staff_profiles")
                    .select("email, notify_booking_updates, status, deleted_at")
                    .eq("id", booking.assigned_coordinator_id)
                    .maybeSingle()
                : Promise.resolve({ data: null }),
            ]);

            const recipients: string[] = [];
            if (client?.email) {
              recipients.push(client.email);
            }
            if (
              coordinator &&
              coordinator.deleted_at === null &&
              coordinator.status === "active" &&
              coordinator.notify_booking_updates &&
              coordinator.email &&
              !recipients.includes(coordinator.email)
            ) {
              recipients.push(coordinator.email);
            }

            if (recipients.length > 0) {
              const primaryOrigin =
                deps.env.FRONTEND_ORIGIN[0] ?? "http://localhost:3000";
              await deps.emailSender.sendBookingStatusEmail({
                to: recipients,
                recipientName: client?.full_name ?? "Client",
                bookingCode: booking.booking_code,
                bookingTitle: booking.title,
                fromStatus,
                toStatus,
                note: input.note ?? null,
                portalUrl: `${primaryOrigin.replace(/\/+$/, "")}/bookings/${resolvedBookingId}`,
              });
            }
          }
        } catch (emailErr) {
          deps.logger.warn(
            { err: emailErr, bookingId: resolvedBookingId, toStatus },
            "Booking status transitioned cleanly, but status email dispatch threw",
          );
        }
      }

      return {
        ok: true,
        bookingId: resolvedBookingId,
        fromStatus,
        toStatus,
      };
    },

    async addBookingNote({ id, input, actor, userSupabase, requestMeta }) {
      const admin = requireAdminClient();

      const { data: booking } = await userSupabase
        .from("bookings")
        .select("id")
        .eq("id", id)
        .is("deleted_at", null)
        .maybeSingle();

      if (!booking) {
        throw new AppError({
          code: ERROR_CODES.RESOURCE_NOT_FOUND,
          status: 404,
          message: "Booking was not found.",
        });
      }

      const isStaffNote = actor.roleTier !== "admin";

      const { data: created, error } = await userSupabase
        .from("booking_notes")
        .insert({
          booking_id: booking.id,
          author_id: actor.userId,
          title: input.title,
          body: input.body,
          is_staff_note: isStaffNote,
        })
        .select("*")
        .single();

      if (error || !created) {
        throw (
          translateDatabaseError(error) ??
          new AppError({
            code: ERROR_CODES.INTERNAL_ERROR,
            status: 500,
            message: "Failed to add booking note.",
            cause: error,
          })
        );
      }

      await userSupabase.from("booking_timeline").insert({
        booking_id: booking.id,
        actor_id: actor.userId,
        event_kind: "note_added",
        title: input.title,
        description: input.body,
      });

      await writeAuditLog(admin, deps.logger, {
        actorId: actor.userId,
        action: "booking.note_added",
        targetType: "booking_notes",
        targetId: created.id,
        metadata: { bookingId: booking.id },
        ipAddress: requestMeta.ip,
        userAgent: requestMeta.userAgent,
        requestId: requestMeta.requestId,
      });

      return {
        id: created.id,
        bookingId: created.booking_id,
        authorId: created.author_id,
        title: created.title,
        body: created.body,
        isStaffNote: created.is_staff_note,
        createdAt: created.created_at,
      };
    },

    async updateBookingReadiness({
      id,
      input,
      actor,
      userSupabase,
      requestMeta,
    }) {
      const admin = requireAdminClient();

      const { data: booking } = await userSupabase
        .from("bookings")
        .select("id")
        .eq("id", id)
        .is("deleted_at", null)
        .maybeSingle();

      if (!booking) {
        throw new AppError({
          code: ERROR_CODES.RESOURCE_NOT_FOUND,
          status: 404,
          message: "Booking was not found.",
        });
      }

      const { data: updated, error } = await userSupabase
        .from("bookings")
        .update({ readiness_checklist: input.items })
        .eq("id", booking.id)
        .select("id, readiness_checklist, updated_at")
        .single();

      if (error || !updated) {
        throw (
          translateDatabaseError(error) ??
          new AppError({
            code: ERROR_CODES.INTERNAL_ERROR,
            status: 500,
            message: "Failed to update readiness checklist.",
            cause: error,
          })
        );
      }

      await writeAuditLog(admin, deps.logger, {
        actorId: actor.userId,
        action: "booking.readiness_updated",
        targetType: "bookings",
        targetId: updated.id,
        metadata: { itemCount: input.items.length },
        ipAddress: requestMeta.ip,
        userAgent: requestMeta.userAgent,
        requestId: requestMeta.requestId,
      });

      return {
        ok: true,
        bookingId: updated.id,
        readinessChecklist: parseChecklist(updated.readiness_checklist),
        updatedAt: updated.updated_at,
      };
    },
  };
}

const listBookingsRoute = createRoute({
  method: "get",
  path: "/",
  tags: ["Bookings"],
  summary: "List bookings within authorized role scope",
  request: {
    query: BookingsListQuerySchema,
  },
  responses: {
    200: {
      description: "Scoped bookings list and KPI counters",
      content: { "application/json": { schema: BookingsListResponseSchema } },
    },
  },
});

const getBookingRoute = createRoute({
  method: "get",
  path: "/{id}",
  tags: ["Bookings"],
  summary: "Fetch booking workspace details with tiered financial visibility",
  request: {
    params: z.object({ id: UuidSchema }),
  },
  responses: {
    200: {
      description: "Booking workspace projection",
      content: { "application/json": { schema: BookingDetailResponseSchema } },
    },
    404: {
      description: "Booking not found",
      content: { "application/json": { schema: ErrorEnvelopeSchema } },
    },
  },
});

const updateBookingRoute = createRoute({
  method: "patch",
  path: "/{id}",
  tags: ["Bookings"],
  summary: "Update booking metadata and contract details (Admin)",
  request: {
    params: z.object({ id: UuidSchema }),
    body: {
      required: true,
      content: { "application/json": { schema: UpdateBookingRequestSchema } },
    },
  },
  responses: {
    200: {
      description: "Updated booking details",
      content: {
        "application/json": { schema: BookingDetailResponseSchema.shape.booking },
      },
    },
    403: {
      description: "Insufficient booking update permission",
      content: { "application/json": { schema: ErrorEnvelopeSchema } },
    },
    409: {
      description: "Stale optimistic concurrency conflict",
      content: { "application/json": { schema: ErrorEnvelopeSchema } },
    },
  },
});

const updateBookingStatusRoute = createRoute({
  method: "patch",
  path: "/{id}/status",
  tags: ["Bookings"],
  summary: "Transition booking lifecycle stage with role-based state machine enforcement",
  request: {
    params: z.object({ id: UuidSchema }),
    body: {
      required: true,
      content: {
        "application/json": { schema: UpdateBookingStatusRequestSchema },
      },
    },
  },
  responses: {
    200: {
      description: "Status transitioned cleanly",
      content: {
        "application/json": { schema: BookingStatusTransitionResponseSchema },
      },
    },
    403: {
      description: "Admin authorization required for target stage",
      content: { "application/json": { schema: ErrorEnvelopeSchema } },
    },
    422: {
      description: "Invalid lifecycle transition",
      content: { "application/json": { schema: ErrorEnvelopeSchema } },
    },
  },
});

const addBookingNoteRoute = createRoute({
  method: "post",
  path: "/{id}/notes",
  tags: ["Bookings"],
  summary: "Append a coordination note to a booking timeline",
  request: {
    params: z.object({ id: UuidSchema }),
    body: {
      required: true,
      content: {
        "application/json": { schema: CreateBookingNoteRequestSchema },
      },
    },
  },
  responses: {
    201: {
      description: "Coordination note added",
      content: { "application/json": { schema: BookingNoteRecordSchema } },
    },
  },
});

const updateBookingReadinessRoute = createRoute({
  method: "patch",
  path: "/{id}/readiness",
  tags: ["Bookings"],
  summary: "Save event-day readiness checklist state on a booking",
  request: {
    params: z.object({ id: UuidSchema }),
    body: {
      required: true,
      content: {
        "application/json": { schema: UpdateBookingReadinessRequestSchema },
      },
    },
  },
  responses: {
    200: {
      description: "Updated readiness checklist",
      content: {
        "application/json": { schema: BookingReadinessResponseSchema },
      },
    },
  },
});

export function createBookingsRouter(
  deps: AppDependencies,
  service: BookingsService = createSupabaseBookingsService(deps),
) {
  const router = new OpenAPIHono<AppBindings>();

  router.use("*", createAuthMiddleware(deps));
  router.use("*", requirePermission(PERMISSIONS.BOOKING_READ_SCOPED));

  router.openapi(listBookingsRoute, async (c) => {
    const userSupabase = c.get("userSupabase")!;
    const query = c.req.valid("query");
    const result = await service.listBookings({ query, userSupabase });
    return c.json(result, 200);
  });

  router.openapi(getBookingRoute, async (c) => {
    const auth = c.get("auth")!;
    const userSupabase = c.get("userSupabase")!;
    const { id } = c.req.valid("param");
    const detail = await service.getBookingDetail({
      id,
      actor: auth,
      userSupabase,
    });
    if (!detail) {
      throw new AppError({
        code: ERROR_CODES.RESOURCE_NOT_FOUND,
        status: 404,
        message: "Booking was not found.",
      });
    }
    return c.json(detail, 200);
  });

  router.use(
    "/:id",
    forMethods(["PATCH"], requirePermission(PERMISSIONS.BOOKING_UPDATE_ALL)),
  );
  router.openapi(updateBookingRoute, async (c) => {
    const auth = c.get("auth")!;
    const userSupabase = c.get("userSupabase")!;
    const { id } = c.req.valid("param");
    const input = c.req.valid("json");
    const updated = await service.updateBooking({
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
    "/:id/status",
    forMethods(
      ["PATCH"],
      requirePermission(PERMISSIONS.BOOKING_UPDATE_SETUP_STATUS),
    ),
  );
  router.openapi(updateBookingStatusRoute, async (c) => {
    const auth = c.get("auth")!;
    const { id } = c.req.valid("param");
    const input = c.req.valid("json");
    const result = await service.updateBookingStatus({
      id,
      input,
      actor: auth,
    });
    return c.json(result, 200);
  });

  router.use(
    "/:id/notes",
    forMethods(["POST"], requirePermission(PERMISSIONS.BOOKING_UPDATE_NOTES)),
  );
  router.openapi(addBookingNoteRoute, async (c) => {
    const auth = c.get("auth")!;
    const userSupabase = c.get("userSupabase")!;
    const { id } = c.req.valid("param");
    const input = c.req.valid("json");
    const note = await service.addBookingNote({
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
    return c.json(note, 201);
  });

  router.use(
    "/:id/readiness",
    forMethods(
      ["PATCH"],
      requirePermission(PERMISSIONS.BOOKING_UPDATE_SETUP_STATUS),
    ),
  );
  router.openapi(updateBookingReadinessRoute, async (c) => {
    const auth = c.get("auth")!;
    const userSupabase = c.get("userSupabase")!;
    const { id } = c.req.valid("param");
    const input = c.req.valid("json");
    const result = await service.updateBookingReadiness({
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
    return c.json(result, 200);
  });

  return router;
}
