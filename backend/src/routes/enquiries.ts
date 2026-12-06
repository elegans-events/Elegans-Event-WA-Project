import {
  ActionSuccessResponseSchema,
  ADMIN_BOOKING_TRANSITIONS,
  COORDINATOR_PERMITTED_BOOKING_TRANSITIONS,
  ConvertEnquiryToBookingRequestSchema,
  CreateEnquiryRequestSchema,
  EnquiriesListQuerySchema,
  EnquiriesListResponseSchema,
  EnquiryRecordSchema,
  ERROR_CODES,
  ErrorEnvelopeSchema,
  isRoleAdmin,
  PERMISSIONS,
  UpdateEnquiryRequestSchema,
  UuidSchema,
  type BookingLifecycleStatus,
  type ConvertEnquiryToBookingRequest,
  type CreateEnquiryRequest,
  type Database,
  type EnquiriesListQuery,
  type UpdateEnquiryRequest,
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
import {
  forMethods,
  requireAdmin,
  requirePermission,
} from "../middleware/rbac.js";
import type { AppBindings, AppDependencies, AuthContext } from "../types.js";
import type { RequestMeta } from "./staff.js";

export type EnquiryRecord = z.infer<typeof EnquiryRecordSchema>;
export type EnquiriesListResponse = z.infer<typeof EnquiriesListResponseSchema>;

export const ConvertEnquiryResponseSchema = z.object({
  ok: z.literal(true),
  bookingId: z.string().uuid(),
  bookingCode: z.string(),
  clientId: z.string().uuid(),
});
export type ConvertEnquiryResponse = z.infer<
  typeof ConvertEnquiryResponseSchema
>;

export interface EnquiriesService {
  listEnquiries(params: {
    query: EnquiriesListQuery;
    userSupabase: TypedSupabaseClient;
  }): Promise<EnquiriesListResponse>;
  createEnquiry(params: {
    input: CreateEnquiryRequest;
    actor: AuthContext;
    requestMeta: RequestMeta;
  }): Promise<EnquiryRecord>;
  updateEnquiry(params: {
    id: string;
    input: UpdateEnquiryRequest;
    actor: AuthContext;
    userSupabase: TypedSupabaseClient;
    requestMeta: RequestMeta;
  }): Promise<EnquiryRecord>;
  convertEnquiryToBooking(params: {
    id: string;
    input: ConvertEnquiryToBookingRequest;
    actor: AuthContext;
    requestMeta: RequestMeta;
  }): Promise<ConvertEnquiryResponse>;
  softDeleteEnquiry(params: {
    id: string;
    actor: AuthContext;
    requestMeta: RequestMeta;
  }): Promise<void>;
}

const RESTRICTED_COORDINATOR_STATUSES = new Set<BookingLifecycleStatus>([
  "awaiting_deposit",
  "confirmed",
  "completed",
  "cancelled",
  "refunded",
  "archived",
]);

function mapEnquiryRow(
  row: Database["public"]["Tables"]["enquiries"]["Row"],
): EnquiryRecord {
  return {
    id: row.id,
    enquiryCode: row.enquiry_code,
    source: row.source,
    clientId: row.client_id,
    contactName: row.contact_name,
    contactEmail: row.contact_email,
    contactPhone: row.contact_phone,
    eventType: row.event_type,
    preferredEventDate: row.preferred_event_date,
    isDateTbd: row.is_date_tbd,
    eventInformation: row.event_information,
    relevantNotes: row.relevant_notes,
    status: row.status,
    assignedCoordinatorId: row.assigned_coordinator_id,
    convertedBookingId: row.converted_booking_id,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function createSupabaseEnquiriesService(
  deps: AppDependencies,
): EnquiriesService {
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

  async function assertActiveStaffExists(
    admin: TypedSupabaseClient,
    staffId: string,
  ): Promise<void> {
    const { data: staff } = await admin
      .from("staff_profiles")
      .select("id, status, deleted_at")
      .eq("id", staffId)
      .maybeSingle();

    if (!staff || staff.deleted_at !== null || staff.status !== "active") {
      throw new AppError({
        code: ERROR_CODES.VALIDATION_ERROR,
        status: 422,
        message: "Assigned coordinator must be an active staff member.",
      });
    }
  }

  return {
    async listEnquiries({ query, userSupabase }) {
      const { data: rows, error } = await userSupabase
        .from("enquiries")
        .select("*")
        .is("deleted_at", null)
        .order("created_at", { ascending: false });

      if (error) {
        throw new AppError({
          code: ERROR_CODES.INTERNAL_ERROR,
          status: 500,
          message: "Failed to load enquiries.",
          cause: error,
        });
      }

      const authorized = rows ?? [];
      const searchLower = query.search?.trim().toLowerCase() ?? "";

      const baseFiltered = authorized.filter((row) => {
        if (query.source !== "all" && row.source !== query.source) {
          return false;
        }
        if (searchLower) {
          const matches =
            row.enquiry_code.toLowerCase().includes(searchLower) ||
            row.contact_name.toLowerCase().includes(searchLower) ||
            row.contact_email.toLowerCase().includes(searchLower) ||
            row.event_type.toLowerCase().includes(searchLower) ||
            row.event_information.toLowerCase().includes(searchLower);
          if (!matches) return false;
        }
        return true;
      });

      const statusCounts: Record<string, number> = {};
      for (const row of baseFiltered) {
        statusCounts[row.status] = (statusCounts[row.status] ?? 0) + 1;
      }

      const filtered =
        query.status === "all"
          ? baseFiltered
          : baseFiltered.filter((r) => r.status === query.status);

      const items = slicePage(filtered, query.page, query.pageSize).map(
        mapEnquiryRow,
      );

      return {
        items,
        meta: buildPaginationMeta(filtered.length, query.page, query.pageSize),
        statusCounts,
      };
    },

    async createEnquiry({ input, actor, requestMeta }) {
      const admin = requireAdminClient();

      const { data: client } = await admin
        .from("clients")
        .select("id, full_name, email, phone, deleted_at")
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

      if (input.assignedCoordinatorId) {
        await assertActiveStaffExists(admin, input.assignedCoordinatorId);
      }

      const insertPayload: Database["public"]["Tables"]["enquiries"]["Insert"] =
        {
          source: "internal_portal",
          client_id: client.id,
          contact_name: client.full_name,
          contact_email: client.email,
          contact_phone: client.phone,
          event_type: input.eventType,
          preferred_event_date: input.isDateTbd
            ? null
            : (input.preferredEventDate ?? null),
          is_date_tbd: input.isDateTbd,
          event_information: input.eventInformation,
          relevant_notes: input.relevantNotes ?? null,
          status: input.initialStatus,
          assigned_coordinator_id: input.assignedCoordinatorId ?? null,
          created_by: actor.userId,
        };

      const { data: created, error } = await admin
        .from("enquiries")
        .insert(insertPayload)
        .select("*")
        .single();

      if (error || !created) {
        throw new AppError({
          code: ERROR_CODES.INTERNAL_ERROR,
          status: 500,
          message: "Failed to create internal enquiry.",
          cause: error,
        });
      }

      if (
        created.assigned_coordinator_id &&
        created.assigned_coordinator_id !== actor.userId
      ) {
        await admin.from("notifications").insert({
          recipient_id: created.assigned_coordinator_id,
          actor_id: actor.userId,
          category: "new_enquiry",
          title: `Enquiry Assigned: ${created.enquiry_code}`,
          body: `You have been assigned enquiry "${created.event_type}" for ${created.contact_name}.`,
          target_type: "enquiry",
          target_id: created.id,
          target_code: created.enquiry_code,
        });
      }

      await writeAuditLog(admin, deps.logger, {
        actorId: actor.userId,
        action: "enquiry.created",
        targetType: "enquiries",
        targetId: created.id,
        metadata: {
          enquiryCode: created.enquiry_code,
          clientId: client.id,
        },
        ipAddress: requestMeta.ip,
        userAgent: requestMeta.userAgent,
        requestId: requestMeta.requestId,
      });

      return mapEnquiryRow(created);
    },

    async updateEnquiry({ id, input, actor, userSupabase, requestMeta }) {
      const admin = requireAdminClient();

      const { data: existing, error: fetchErr } = await userSupabase
        .from("enquiries")
        .select("*")
        .eq("id", id)
        .is("deleted_at", null)
        .maybeSingle();

      if (fetchErr) {
        throw new AppError({
          code: ERROR_CODES.INTERNAL_ERROR,
          status: 500,
          message: "Failed to load enquiry record.",
          cause: fetchErr,
        });
      }
      if (!existing) {
        throw new AppError({
          code: ERROR_CODES.RESOURCE_NOT_FOUND,
          status: 404,
          message: "Enquiry was not found.",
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
            "This enquiry was updated by another user. Refresh before saving.",
        });
      }

      const adminUser = isRoleAdmin(actor.roleTier);

      if (!adminUser && input.assignedCoordinatorId !== undefined) {
        throw new AppError({
          code: ERROR_CODES.ADMIN_AUTHORIZATION_REQUIRED,
          status: 403,
          message: "Only administrators can assign or change enquiry coordinators.",
        });
      }

      if (input.assignedCoordinatorId) {
        await assertActiveStaffExists(admin, input.assignedCoordinatorId);
      }

      if (input.status && input.status !== existing.status) {
        if (!adminUser && RESTRICTED_COORDINATOR_STATUSES.has(input.status)) {
          throw new AppError({
            code: ERROR_CODES.ADMIN_AUTHORIZATION_REQUIRED,
            status: 403,
            message:
              "Only administrators can move an enquiry to deposit, confirmed, or terminal status.",
          });
        }
        const allowedTargets = adminUser
          ? ADMIN_BOOKING_TRANSITIONS[existing.status]
          : (COORDINATOR_PERMITTED_BOOKING_TRANSITIONS[existing.status] ?? []);

        if (!allowedTargets.includes(input.status)) {
          throw new AppError({
            code: ERROR_CODES.INVALID_STATUS_TRANSITION,
            status: 422,
            message: `Invalid enquiry status transition from ${existing.status} to ${input.status}.`,
          });
        }
      }

      const updatePayload: Database["public"]["Tables"]["enquiries"]["Update"] =
        {};
      if (input.eventType !== undefined) {
        updatePayload.event_type = input.eventType;
      }
      if (input.preferredEventDate !== undefined) {
        updatePayload.preferred_event_date = input.preferredEventDate;
      }
      if (input.isDateTbd !== undefined) {
        updatePayload.is_date_tbd = input.isDateTbd;
        if (input.isDateTbd) {
          updatePayload.preferred_event_date = null;
        }
      }
      if (input.eventInformation !== undefined) {
        updatePayload.event_information = input.eventInformation;
      }
      if (input.relevantNotes !== undefined) {
        updatePayload.relevant_notes = input.relevantNotes;
      }
      if (input.assignedCoordinatorId !== undefined) {
        updatePayload.assigned_coordinator_id = input.assignedCoordinatorId;
      }
      if (input.status !== undefined) {
        updatePayload.status = input.status;
      }

      const { data: updated, error: updErr } = await userSupabase
        .from("enquiries")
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
            message: "Failed to update enquiry.",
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
          category: "new_enquiry",
          title: `Enquiry Assigned: ${updated.enquiry_code}`,
          body: `You have been assigned enquiry "${updated.event_type}" for ${updated.contact_name}.`,
          target_type: "enquiry",
          target_id: updated.id,
          target_code: updated.enquiry_code,
        });
      }

      await writeAuditLog(admin, deps.logger, {
        actorId: actor.userId,
        action: "enquiry.updated",
        targetType: "enquiries",
        targetId: updated.id,
        metadata: {
          statusFrom: existing.status,
          statusTo: updated.status,
        },
        ipAddress: requestMeta.ip,
        userAgent: requestMeta.userAgent,
        requestId: requestMeta.requestId,
      });

      return mapEnquiryRow(updated);
    },

    async convertEnquiryToBooking({ id, input, actor, requestMeta }) {
      const admin = requireAdminClient();

      if (input.assignedCoordinatorId) {
        await assertActiveStaffExists(admin, input.assignedCoordinatorId);
      }

      const { data, error } = await admin.rpc("convert_enquiry_to_booking", {
        p_enquiry_id: id,
        p_actor_id: actor.userId,
        p_title: input.title,
        p_booking_package: input.bookingPackage ?? null,
        p_event_date: input.eventDate ?? null,
        p_start_time: input.startTime ?? null,
        p_end_time: input.endTime ?? null,
        p_venue: input.venue ?? null,
        p_area: input.area ?? null,
        p_estimated_guests: input.estimatedGuests ?? null,
        p_currency: input.currency,
        p_agreed_amount: input.agreedAmount,
        p_payment_term: input.paymentTerm ?? null,
        p_balance_due_date: input.balanceDueDate ?? null,
        p_assigned_coordinator_id: input.assignedCoordinatorId ?? null,
        p_setup_details: input.setupDetails ?? null,
        p_notes: input.notes ?? null,
      });

      if (error || !data || typeof data !== "object" || Array.isArray(data)) {
        throw (
          translateDatabaseError(error) ??
          new AppError({
            code: ERROR_CODES.INTERNAL_ERROR,
            status: 500,
            message: "Failed to convert enquiry into a booking.",
            cause: error,
          })
        );
      }

      const payload = data as {
        bookingId?: string;
        bookingCode?: string;
        clientId?: string;
      };

      if (!payload.bookingId || !payload.bookingCode || !payload.clientId) {
        throw new AppError({
          code: ERROR_CODES.INTERNAL_ERROR,
          status: 500,
          message: "Enquiry conversion RPC returned an incomplete response.",
        });
      }

      await writeAuditLog(admin, deps.logger, {
        actorId: actor.userId,
        action: "enquiry.conversion_completed",
        targetType: "bookings",
        targetId: payload.bookingId,
        metadata: {
          enquiryId: id,
          bookingCode: payload.bookingCode,
          clientId: payload.clientId,
        },
        ipAddress: requestMeta.ip,
        userAgent: requestMeta.userAgent,
        requestId: requestMeta.requestId,
      });

      return {
        ok: true,
        bookingId: payload.bookingId,
        bookingCode: payload.bookingCode,
        clientId: payload.clientId,
      };
    },

    async softDeleteEnquiry({ id, actor, requestMeta }) {
      const admin = requireAdminClient();

      const { data: existing, error: fetchErr } = await admin
        .from("enquiries")
        .select("id, enquiry_code, converted_booking_id")
        .eq("id", id)
        .is("deleted_at", null)
        .maybeSingle();

      if (fetchErr) {
        throw new AppError({
          code: ERROR_CODES.INTERNAL_ERROR,
          status: 500,
          message: "Failed to verify enquiry before archiving.",
          cause: fetchErr,
        });
      }

      if (!existing) {
        throw new AppError({
          code: ERROR_CODES.RESOURCE_NOT_FOUND,
          status: 404,
          message: "Enquiry was not found.",
        });
      }

      if (existing.converted_booking_id !== null) {
        throw new AppError({
          code: ERROR_CODES.INVALID_STATUS_TRANSITION,
          status: 409,
          message:
            "Cannot delete an enquiry that has already been converted to a booking.",
        });
      }

      const { error: delErr } = await admin
        .from("enquiries")
        .update({ deleted_at: new Date().toISOString() })
        .eq("id", id)
        .is("deleted_at", null);

      if (delErr) {
        throw new AppError({
          code: ERROR_CODES.INTERNAL_ERROR,
          status: 500,
          message: "Failed to archive enquiry.",
          cause: delErr,
        });
      }

      await writeAuditLog(admin, deps.logger, {
        actorId: actor.userId,
        action: "enquiry.soft_deleted",
        targetType: "enquiries",
        targetId: id,
        metadata: { enquiryCode: existing.enquiry_code },
        ipAddress: requestMeta.ip,
        userAgent: requestMeta.userAgent,
        requestId: requestMeta.requestId,
      });
    },
  };
}

const listEnquiriesRoute = createRoute({
  method: "get",
  path: "/",
  tags: ["Enquiries"],
  summary: "List enquiries in the caller's authorized scope",
  request: {
    query: EnquiriesListQuerySchema,
  },
  responses: {
    200: {
      description: "Scoped enquiries list and status counts",
      content: { "application/json": { schema: EnquiriesListResponseSchema } },
    },
    403: {
      description: "Insufficient enquiry permissions",
      content: { "application/json": { schema: ErrorEnvelopeSchema } },
    },
  },
});

const createEnquiryRoute = createRoute({
  method: "post",
  path: "/",
  tags: ["Enquiries"],
  summary: "Create a new internal client enquiry (Admin)",
  request: {
    body: {
      required: true,
      content: { "application/json": { schema: CreateEnquiryRequestSchema } },
    },
  },
  responses: {
    201: {
      description: "Created enquiry record",
      content: { "application/json": { schema: EnquiryRecordSchema } },
    },
    403: {
      description: "Insufficient permission",
      content: { "application/json": { schema: ErrorEnvelopeSchema } },
    },
  },
});

const updateEnquiryRoute = createRoute({
  method: "patch",
  path: "/{id}",
  tags: ["Enquiries"],
  summary: "Triage or update an enquiry within authorized field/status scope",
  request: {
    params: z.object({ id: UuidSchema }),
    body: {
      required: true,
      content: { "application/json": { schema: UpdateEnquiryRequestSchema } },
    },
  },
  responses: {
    200: {
      description: "Updated enquiry record",
      content: { "application/json": { schema: EnquiryRecordSchema } },
    },
    403: {
      description: "Admin authorization required for restricted stage or assignment",
      content: { "application/json": { schema: ErrorEnvelopeSchema } },
    },
    404: {
      description: "Enquiry not found",
      content: { "application/json": { schema: ErrorEnvelopeSchema } },
    },
    409: {
      description: "Stale optimistic concurrency conflict",
      content: { "application/json": { schema: ErrorEnvelopeSchema } },
    },
  },
});

const convertEnquiryRoute = createRoute({
  method: "post",
  path: "/{id}/convert",
  tags: ["Enquiries"],
  summary: "Atomically convert an enquiry into a client + awaiting-deposit booking (Admin)",
  request: {
    params: z.object({ id: UuidSchema }),
    body: {
      required: true,
      content: {
        "application/json": { schema: ConvertEnquiryToBookingRequestSchema },
      },
    },
  },
  responses: {
    201: {
      description: "Booking and client records linked/created",
      content: { "application/json": { schema: ConvertEnquiryResponseSchema } },
    },
    403: {
      description: "Admin authorization required",
      content: { "application/json": { schema: ErrorEnvelopeSchema } },
    },
    404: {
      description: "Enquiry not found",
      content: { "application/json": { schema: ErrorEnvelopeSchema } },
    },
    409: {
      description: "Enquiry has already been converted",
      content: { "application/json": { schema: ErrorEnvelopeSchema } },
    },
  },
});

const deleteEnquiryRoute = createRoute({
  method: "delete",
  path: "/{id}",
  tags: ["Enquiries"],
  summary: "Soft-delete an unconverted enquiry (Administrator only)",
  request: {
    params: z.object({ id: UuidSchema }),
  },
  responses: {
    200: {
      description: "Enquiry archived",
      content: { "application/json": { schema: ActionSuccessResponseSchema } },
    },
    403: {
      description: "Admin access required",
      content: { "application/json": { schema: ErrorEnvelopeSchema } },
    },
    404: {
      description: "Enquiry not found",
      content: { "application/json": { schema: ErrorEnvelopeSchema } },
    },
    409: {
      description: "Enquiry has already been converted to a booking",
      content: { "application/json": { schema: ErrorEnvelopeSchema } },
    },
  },
});

export function createEnquiriesRouter(
  deps: AppDependencies,
  service: EnquiriesService = createSupabaseEnquiriesService(deps),
) {
  const router = new OpenAPIHono<AppBindings>();
  const idempotencyStore =
    deps.idempotencyStore ?? new InMemoryIdempotencyStore();

  router.use("*", createAuthMiddleware(deps));
  router.use("*", requirePermission(PERMISSIONS.ENQUIRY_READ_SCOPED));

  router.openapi(listEnquiriesRoute, async (c) => {
    const userSupabase = c.get("userSupabase")!;
    const query = c.req.valid("query");
    const result = await service.listEnquiries({ query, userSupabase });
    return c.json(result, 200);
  });

  router.use(
    "/",
    forMethods(["POST"], requirePermission(PERMISSIONS.ENQUIRY_CREATE)),
  );
  router.use(
    "/",
    forMethods(["POST"], createIdempotencyMiddleware(idempotencyStore)),
  );
  router.openapi(createEnquiryRoute, async (c) => {
    const auth = c.get("auth")!;
    const input = c.req.valid("json");
    const created = await service.createEnquiry({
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

  router.openapi(updateEnquiryRoute, async (c) => {
    const auth = c.get("auth")!;
    const userSupabase = c.get("userSupabase")!;
    const { id } = c.req.valid("param");
    const input = c.req.valid("json");
    const updated = await service.updateEnquiry({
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
    "/:id/convert",
    forMethods(["POST"], requirePermission(PERMISSIONS.ENQUIRY_CONVERT)),
  );
  router.use(
    "/:id/convert",
    forMethods(["POST"], createIdempotencyMiddleware(idempotencyStore)),
  );
  router.openapi(convertEnquiryRoute, async (c) => {
    const auth = c.get("auth")!;
    const { id } = c.req.valid("param");
    const input = c.req.valid("json");
    const result = await service.convertEnquiryToBooking({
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

  router.use("/:id", forMethods(["DELETE"], requireAdmin()));
  router.openapi(deleteEnquiryRoute, async (c) => {
    const auth = c.get("auth")!;
    const { id } = c.req.valid("param");
    await service.softDeleteEnquiry({
      id,
      actor: auth,
      requestMeta: {
        ip: extractClientIp(c),
        userAgent: c.req.header("user-agent") ?? null,
        requestId: c.get("requestId"),
      },
    });
    return c.json(
      { ok: true as const, message: "Enquiry archived successfully." },
      200,
    );
  });

  return router;
}
