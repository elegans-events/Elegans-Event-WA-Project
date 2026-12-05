import {
  ActionSuccessResponseSchema,
  AssociateVendorEventRequestSchema,
  CreateVendorRequestSchema,
  ERROR_CODES,
  ErrorEnvelopeSchema,
  UpdateVendorRequestSchema,
  VendorDetailResponseSchema,
  VendorRecordSchema,
  VendorsListQuerySchema,
  VendorsListResponseSchema,
  type AssociateVendorEventRequest,
  type CreateVendorRequest,
  type EventStatus,
  type EventVendorStatus,
  type UpdateVendorRequest,
  type VendorsListQuery,
} from "@elegans/shared";
import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import { writeAuditLog } from "../lib/audit.js";
import { AppError } from "../lib/errors.js";
import { buildPaginationMeta, slicePage } from "../lib/pagination.js";
import { extractClientIp } from "../lib/rate-limit.js";
import type { TypedSupabaseClient } from "../lib/supabase.js";
import { createAuthMiddleware } from "../middleware/auth.js";
import { forMethods, requireAdmin } from "../middleware/rbac.js";
import type { AppBindings, AppDependencies, AuthContext } from "../types.js";
import type { RequestMeta } from "./staff.js";

export type VendorRecord = z.infer<typeof VendorRecordSchema>;
export type VendorsListResponse = z.infer<typeof VendorsListResponseSchema>;
export type VendorDetailResponse = z.infer<typeof VendorDetailResponseSchema>;

export interface VendorsService {
  listVendors(params: {
    query: VendorsListQuery;
    userSupabase: TypedSupabaseClient;
  }): Promise<VendorsListResponse>;
  createVendor(params: {
    input: CreateVendorRequest;
    actor: AuthContext;
    requestMeta: RequestMeta;
  }): Promise<VendorRecord>;
  getVendorDetail(params: {
    id: string;
    userSupabase: TypedSupabaseClient;
  }): Promise<VendorDetailResponse | null>;
  updateVendor(params: {
    id: string;
    input: UpdateVendorRequest;
    actor: AuthContext;
    requestMeta: RequestMeta;
  }): Promise<VendorRecord>;
  associateEvent(params: {
    vendorId: string;
    input: AssociateVendorEventRequest;
    actor: AuthContext;
    requestMeta: RequestMeta;
  }): Promise<{
    linkId: string;
    eventId: string;
    vendorId: string;
    status: EventVendorStatus;
  }>;
  softDeleteVendor(params: {
    id: string;
    actor: AuthContext;
    requestMeta: RequestMeta;
  }): Promise<void>;
}

export function createSupabaseVendorsService(
  deps: AppDependencies,
): VendorsService {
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

  function mapRow(v: {
    id: string;
    vendor_code: string;
    business_name: string;
    contact_person: string;
    phone: string | null;
    email: string | null;
    service_category: VendorRecord["serviceCategory"];
    address: string | null;
    specialties: string | null;
    notes: string | null;
    status: "active" | "inactive";
    created_at: string;
    updated_at: string;
  }): VendorRecord {
    return {
      id: v.id,
      vendorCode: v.vendor_code,
      businessName: v.business_name,
      contactPerson: v.contact_person,
      phone: v.phone,
      email: v.email,
      serviceCategory: v.service_category,
      address: v.address,
      specialties: v.specialties,
      notes: v.notes,
      status: v.status,
      createdAt: v.created_at,
      updatedAt: v.updated_at,
    };
  }

  return {
    async listVendors({ query, userSupabase }) {
      const { data: rows, error } = await userSupabase
        .from("vendors")
        .select("*")
        .is("deleted_at", null)
        .order("business_name", { ascending: true });

      if (error) {
        throw new AppError({
          code: ERROR_CODES.INTERNAL_ERROR,
          status: 500,
          message: "Failed to load vendor directory.",
          cause: error,
        });
      }

      const vendorSearch = query.searchVendor?.trim().toLowerCase() ?? "";
      const contactSearch = query.searchContact?.trim().toLowerCase() ?? "";
      const generalSearch = query.search?.trim().toLowerCase() ?? "";

      const mapped = (rows ?? []).map(mapRow);
      const filtered = mapped.filter((v) => {
        if (query.category !== "all" && v.serviceCategory !== query.category) {
          return false;
        }
        if (query.status !== "all" && v.status !== query.status) {
          return false;
        }
        if (
          vendorSearch &&
          !`${v.businessName} ${v.vendorCode}`.toLowerCase().includes(vendorSearch)
        ) {
          return false;
        }
        if (
          contactSearch &&
          !v.contactPerson.toLowerCase().includes(contactSearch)
        ) {
          return false;
        }
        if (generalSearch) {
          const hay = `${v.businessName} ${v.contactPerson} ${v.email ?? ""} ${v.vendorCode}`.toLowerCase();
          if (!hay.includes(generalSearch)) return false;
        }
        return true;
      });

      return {
        items: slicePage(filtered, query.page, query.pageSize),
        meta: buildPaginationMeta(filtered.length, query.page, query.pageSize),
      };
    },

    async createVendor({ input, actor, requestMeta }) {
      const admin = requireAdminClient();

      const { data: created, error } = await admin
        .from("vendors")
        .insert({
          business_name: input.businessName,
          contact_person: input.contactPerson,
          phone: input.phone ?? null,
          email: input.email ? input.email.toLowerCase() : null,
          service_category: input.serviceCategory,
          address: input.address ?? null,
          specialties: input.specialties ?? null,
          notes: input.notes ?? null,
          created_by: actor.userId,
        })
        .select("*")
        .single();

      if (error || !created) {
        throw new AppError({
          code: ERROR_CODES.INTERNAL_ERROR,
          status: 500,
          message: "Failed to create vendor record.",
          cause: error,
        });
      }

      await writeAuditLog(admin, deps.logger, {
        actorId: actor.userId,
        action: "vendor.created",
        targetType: "vendors",
        targetId: created.id,
        metadata: { vendorCode: created.vendor_code },
        ipAddress: requestMeta.ip,
        userAgent: requestMeta.userAgent,
        requestId: requestMeta.requestId,
      });

      return mapRow(created);
    },

    async getVendorDetail({ id, userSupabase }) {
      const { data: vendor, error: vErr } = await userSupabase
        .from("vendors")
        .select("*")
        .eq("id", id)
        .is("deleted_at", null)
        .maybeSingle();

      if (vErr || !vendor) return null;

      const { data: links } = await userSupabase
        .from("event_vendors")
        .select("id, event_id, status")
        .eq("vendor_id", id);

      const linkRows = links ?? [];
      const eventIds = linkRows.map((l) => l.event_id);
      const eventsMap = new Map<
        string,
        {
          id: string;
          event_code: string;
          title: string;
          event_date: string;
          venue: string;
          status: EventStatus;
        }
      >();

      if (eventIds.length > 0) {
        const { data: events } = await userSupabase
          .from("events")
          .select("id, event_code, title, event_date, venue, status")
          .in("id", eventIds)
          .is("deleted_at", null);

        for (const ev of events ?? []) {
          eventsMap.set(ev.id, {
            id: ev.id,
            event_code: ev.event_code,
            title: ev.title,
            event_date: ev.event_date,
            venue: ev.venue,
            status: ev.status,
          });
        }
      }

      const associatedEvents = linkRows
        .map((l) => {
          const ev = eventsMap.get(l.event_id);
          if (!ev) return null;
          return {
            linkId: l.id,
            eventId: ev.id,
            eventCode: ev.event_code,
            title: ev.title,
            eventDate: ev.event_date,
            venue: ev.venue,
            eventStatus: ev.status,
            vendorLinkStatus: l.status,
          };
        })
        .filter((x): x is NonNullable<typeof x> => x !== null);

      return {
        vendor: mapRow(vendor),
        associatedEvents,
      };
    },

    async updateVendor({ id, input, actor, requestMeta }) {
      const admin = requireAdminClient();

      const { data: current } = await admin
        .from("vendors")
        .select("*")
        .eq("id", id)
        .is("deleted_at", null)
        .maybeSingle();

      if (!current) {
        throw new AppError({
          code: ERROR_CODES.RESOURCE_NOT_FOUND,
          status: 404,
          message: "Vendor record was not found.",
        });
      }

      if (
        input.expected_updated_at &&
        current.updated_at !== input.expected_updated_at
      ) {
        throw new AppError({
          code: ERROR_CODES.STALE_RECORD,
          status: 409,
          message:
            "This vendor record was updated elsewhere. Refresh and retry.",
        });
      }

      const updatePayload = {
        ...(input.businessName !== undefined
          ? { business_name: input.businessName }
          : {}),
        ...(input.contactPerson !== undefined
          ? { contact_person: input.contactPerson }
          : {}),
        ...(input.phone !== undefined ? { phone: input.phone } : {}),
        ...(input.email !== undefined
          ? { email: input.email ? input.email.toLowerCase() : null }
          : {}),
        ...(input.serviceCategory !== undefined
          ? { service_category: input.serviceCategory }
          : {}),
        ...(input.address !== undefined ? { address: input.address } : {}),
        ...(input.specialties !== undefined
          ? { specialties: input.specialties }
          : {}),
        ...(input.notes !== undefined ? { notes: input.notes } : {}),
        ...(input.status !== undefined ? { status: input.status } : {}),
      };

      const { data: updated, error: updErr } = await admin
        .from("vendors")
        .update(updatePayload)
        .eq("id", id)
        .select("*")
        .single();

      if (updErr || !updated) {
        throw new AppError({
          code: ERROR_CODES.INTERNAL_ERROR,
          status: 500,
          message: "Failed to update vendor record.",
          cause: updErr,
        });
      }

      await writeAuditLog(admin, deps.logger, {
        actorId: actor.userId,
        action: "vendor.updated",
        targetType: "vendors",
        targetId: id,
        ipAddress: requestMeta.ip,
        userAgent: requestMeta.userAgent,
        requestId: requestMeta.requestId,
      });

      return mapRow(updated);
    },

    async associateEvent({ vendorId, input, actor, requestMeta }) {
      const admin = requireAdminClient();

      const [{ data: vendor }, { data: event }, { data: existingLink }] =
        await Promise.all([
          admin
            .from("vendors")
            .select("id")
            .eq("id", vendorId)
            .is("deleted_at", null)
            .maybeSingle(),
          admin
            .from("events")
            .select("id")
            .eq("id", input.eventId)
            .is("deleted_at", null)
            .maybeSingle(),
          admin
            .from("event_vendors")
            .select("id")
            .eq("vendor_id", vendorId)
            .eq("event_id", input.eventId)
            .maybeSingle(),
        ]);

      if (!vendor) {
        throw new AppError({
          code: ERROR_CODES.RESOURCE_NOT_FOUND,
          status: 404,
          message: "Vendor record was not found.",
        });
      }
      if (!event) {
        throw new AppError({
          code: ERROR_CODES.RESOURCE_NOT_FOUND,
          status: 404,
          message: "Event record was not found.",
        });
      }
      if (existingLink) {
        throw new AppError({
          code: ERROR_CODES.VENDOR_ALREADY_LINKED,
          status: 409,
          message: "This vendor is already linked to the selected event.",
        });
      }

      const { data: link, error } = await admin
        .from("event_vendors")
        .insert({
          vendor_id: vendorId,
          event_id: input.eventId,
          status: input.status,
          notes: input.notes ?? null,
          linked_by: actor.userId,
        })
        .select("id, event_id, vendor_id, status")
        .single();

      if (error || !link) {
        throw new AppError({
          code: ERROR_CODES.INTERNAL_ERROR,
          status: 500,
          message: "Failed to associate vendor with event.",
          cause: error,
        });
      }

      await writeAuditLog(admin, deps.logger, {
        actorId: actor.userId,
        action: "vendor.associated_event",
        targetType: "event_vendors",
        targetId: link.id,
        metadata: { vendorId, eventId: input.eventId, status: input.status },
        ipAddress: requestMeta.ip,
        userAgent: requestMeta.userAgent,
        requestId: requestMeta.requestId,
      });

      return {
        linkId: link.id,
        eventId: link.event_id,
        vendorId: link.vendor_id,
        status: link.status,
      };
    },

    async softDeleteVendor({ id, actor, requestMeta }) {
      const admin = requireAdminClient();

      const { data: existing } = await admin
        .from("vendors")
        .select("id")
        .eq("id", id)
        .is("deleted_at", null)
        .maybeSingle();

      if (!existing) {
        throw new AppError({
          code: ERROR_CODES.RESOURCE_NOT_FOUND,
          status: 404,
          message: "Vendor record was not found.",
        });
      }

      await admin
        .from("vendors")
        .update({ deleted_at: new Date().toISOString() })
        .eq("id", id);

      await writeAuditLog(admin, deps.logger, {
        actorId: actor.userId,
        action: "vendor.soft_deleted",
        targetType: "vendors",
        targetId: id,
        ipAddress: requestMeta.ip,
        userAgent: requestMeta.userAgent,
        requestId: requestMeta.requestId,
      });
    },
  };
}

const listVendorsRoute = createRoute({
  method: "get",
  path: "/",
  tags: ["Vendors"],
  summary: "List vendor partners with category & contact search",
  request: { query: VendorsListQuerySchema },
  responses: {
    200: {
      description: "Paginated vendor directory",
      content: { "application/json": { schema: VendorsListResponseSchema } },
    },
  },
});

const createVendorRoute = createRoute({
  method: "post",
  path: "/",
  tags: ["Vendors"],
  summary: "Register a new vendor partner (Administrator only)",
  request: {
    body: {
      content: { "application/json": { schema: CreateVendorRequestSchema } },
    },
  },
  responses: {
    201: {
      description: "Vendor created",
      content: { "application/json": { schema: VendorRecordSchema } },
    },
    403: {
      description: "Administrator role required",
      content: { "application/json": { schema: ErrorEnvelopeSchema } },
    },
  },
});

const getVendorRoute = createRoute({
  method: "get",
  path: "/{id}",
  tags: ["Vendors"],
  summary: "Retrieve vendor details and associated events",
  request: { params: z.object({ id: z.string().uuid() }) },
  responses: {
    200: {
      description: "Vendor details",
      content: { "application/json": { schema: VendorDetailResponseSchema } },
    },
    404: {
      description: "Vendor not found",
      content: { "application/json": { schema: ErrorEnvelopeSchema } },
    },
  },
});

const updateVendorRoute = createRoute({
  method: "patch",
  path: "/{id}",
  tags: ["Vendors"],
  summary: "Update vendor profile & notes (Administrator only)",
  request: {
    params: z.object({ id: z.string().uuid() }),
    body: {
      content: { "application/json": { schema: UpdateVendorRequestSchema } },
    },
  },
  responses: {
    200: {
      description: "Updated vendor",
      content: { "application/json": { schema: VendorRecordSchema } },
    },
    409: {
      description: "Stale record conflict",
      content: { "application/json": { schema: ErrorEnvelopeSchema } },
    },
  },
});

const associateVendorEventRoute = createRoute({
  method: "post",
  path: "/{id}/events",
  tags: ["Vendors"],
  summary: "Associate vendor with an event (Administrator only)",
  request: {
    params: z.object({ id: z.string().uuid() }),
    body: {
      content: {
        "application/json": { schema: AssociateVendorEventRequestSchema },
      },
    },
  },
  responses: {
    201: {
      description: "Vendor associated",
      content: {
        "application/json": {
          schema: z.object({
            linkId: z.string().uuid(),
            eventId: z.string().uuid(),
            vendorId: z.string().uuid(),
            status: z.enum(["pending_quote", "confirmed", "cancelled"]),
          }),
        },
      },
    },
    409: {
      description: "Vendor already linked to event",
      content: { "application/json": { schema: ErrorEnvelopeSchema } },
    },
  },
});

const deleteVendorRoute = createRoute({
  method: "delete",
  path: "/{id}",
  tags: ["Vendors"],
  summary: "Soft-delete vendor record (Administrator only)",
  request: { params: z.object({ id: z.string().uuid() }) },
  responses: {
    200: {
      description: "Vendor archived",
      content: { "application/json": { schema: ActionSuccessResponseSchema } },
    },
  },
});

export function createVendorsRouter(
  deps: AppDependencies,
  options: { service?: VendorsService } = {},
): OpenAPIHono<AppBindings> {
  const router = new OpenAPIHono<AppBindings>({
    defaultHook: (result, _c) => {
      if (!result.success) throw result.error;
      return undefined;
    },
  });

  const service = options.service ?? createSupabaseVendorsService(deps);

  router.use("*", createAuthMiddleware(deps));

  router.openapi(listVendorsRoute, async (c) => {
    const query = c.req.valid("query");
    const userSupabase = c.get("userSupabase")!;
    const result = await service.listVendors({ query, userSupabase });
    return c.json(result, 200);
  });

  router.use("/", forMethods(["POST"], requireAdmin()));
  router.openapi(createVendorRoute, async (c) => {
    const auth = c.get("auth")!;
    const input = c.req.valid("json");
    const created = await service.createVendor({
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

  router.openapi(getVendorRoute, async (c) => {
    const userSupabase = c.get("userSupabase")!;
    const { id } = c.req.valid("param");
    const detail = await service.getVendorDetail({ id, userSupabase });
    if (!detail) {
      throw new AppError({
        code: ERROR_CODES.RESOURCE_NOT_FOUND,
        status: 404,
        message: "Vendor record was not found.",
      });
    }
    return c.json(detail, 200);
  });

  router.use("/:id", forMethods(["PATCH", "DELETE"], requireAdmin()));
  router.openapi(updateVendorRoute, async (c) => {
    const auth = c.get("auth")!;
    const { id } = c.req.valid("param");
    const input = c.req.valid("json");
    const updated = await service.updateVendor({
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

  router.use("/:id/events", requireAdmin());
  router.openapi(associateVendorEventRoute, async (c) => {
    const auth = c.get("auth")!;
    const { id } = c.req.valid("param");
    const input = c.req.valid("json");
    const linked = await service.associateEvent({
      vendorId: id,
      input,
      actor: auth,
      requestMeta: {
        ip: extractClientIp(c),
        userAgent: c.req.header("user-agent") ?? null,
        requestId: c.get("requestId"),
      },
    });
    return c.json(linked, 201);
  });

  router.openapi(deleteVendorRoute, async (c) => {
    const auth = c.get("auth")!;
    const { id } = c.req.valid("param");
    await service.softDeleteVendor({
      id,
      actor: auth,
      requestMeta: {
        ip: extractClientIp(c),
        userAgent: c.req.header("user-agent") ?? null,
        requestId: c.get("requestId"),
      },
    });
    return c.json(
      { ok: true as const, message: "Vendor record archived successfully." },
      200,
    );
  });

  return router;
}
