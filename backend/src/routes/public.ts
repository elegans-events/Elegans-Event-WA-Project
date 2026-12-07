import {
  ActionSuccessResponseSchema,
  AvatarUploadUrlResponseSchema,
  CreateGalleryItemRequestSchema,
  ERROR_CODES,
  ErrorEnvelopeSchema,
  GalleryItemSchema,
  GalleryListQuerySchema,
  GalleryListResponseSchema,
  GalleryUploadUrlRequestSchema,
  type CreateGalleryItemRequest,
  type Database,
  type GalleryListQuery,
  type GalleryUploadUrlRequest,
  type PublicEnquiryRequest,
  PublicEnquiryRequestSchema,
  PublicEnquiryResponseSchema,
  type UpdateGalleryItemRequest,
  UpdateGalleryItemRequestSchema,
  UuidSchema,
} from "@elegans/shared";
import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import { randomUUID } from "node:crypto";
import { writeAuditLog } from "../lib/audit.js";
import { AppError } from "../lib/errors.js";
import {
  createRateLimitMiddleware,
  enforceEmailRateLimit,
  extractClientIp,
  InMemoryRateLimiter,
  RATE_LIMIT_POLICIES,
} from "../lib/rate-limit.js";
import { createAuthMiddleware } from "../middleware/auth.js";
import {
  createIdempotencyMiddleware,
  InMemoryIdempotencyStore,
} from "../middleware/idempotency.js";
import { requireAdmin } from "../middleware/rbac.js";
import type { AppBindings, AppDependencies, AuthContext } from "../types.js";
import type { RequestMeta } from "./staff.js";

export type GalleryItem = z.infer<typeof GalleryItemSchema>;

export interface PublicAndGalleryService {
  submitPublicEnquiry(params: {
    input: PublicEnquiryRequest;
    requestMeta: RequestMeta;
  }): Promise<{
    acceptedSilently: boolean;
    enquiryCode: string;
    message: string;
  }>;
  listPublicGallery(query: GalleryListQuery): Promise<{ items: GalleryItem[] }>;
  createGalleryUploadUrl(params: {
    input: GalleryUploadUrlRequest;
    actor: AuthContext;
  }): Promise<{
    uploadUrl: string;
    storagePath: string;
    expiresInSeconds: number;
  }>;
  createGalleryItem(params: {
    input: CreateGalleryItemRequest;
    actor: AuthContext;
    requestMeta: RequestMeta;
  }): Promise<GalleryItem>;
  updateGalleryItem(params: {
    id: string;
    input: UpdateGalleryItemRequest;
    actor: AuthContext;
    requestMeta: RequestMeta;
  }): Promise<GalleryItem>;
  deleteGalleryItem(params: {
    id: string;
    actor: AuthContext;
    requestMeta: RequestMeta;
  }): Promise<void>;
}

const CONTENT_TYPE_TO_EXT: Record<
  GalleryUploadUrlRequest["contentType"],
  string
> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};

export function createSupabasePublicAndGalleryService(
  deps: AppDependencies,
): PublicAndGalleryService {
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

  function resolveGalleryPublicUrl(storagePath: string): string {
    if (!deps.adminSupabase) return storagePath;
    const { data } = deps.adminSupabase.storage
      .from("public-gallery")
      .getPublicUrl(storagePath);
    return data.publicUrl;
  }

  function mapGalleryRow(
    row: Database["public"]["Tables"]["gallery_items"]["Row"],
  ): GalleryItem {
    return {
      id: row.id,
      title: row.title,
      locationLabel: row.location_label,
      category: row.category,
      subTag: row.sub_tag,
      storagePath: row.storage_path,
      publicUrl: resolveGalleryPublicUrl(row.storage_path),
      isFeatured: row.is_featured,
      isPublished: row.is_published,
      displayOrder: row.display_order,
      createdAt: row.created_at,
    };
  }

  return {
    async submitPublicEnquiry({ input, requestMeta }) {
      // Hidden anti-bot honeypot trap: return plausible 202 without writing DB rows or sending email.
      if (input.website && input.website.trim().length > 0) {
        deps.logger.warn(
          { ip: requestMeta.ip, requestId: requestMeta.requestId },
          "Honeypot triggered on public enquiry submission; dropping silently",
        );
        return {
          acceptedSilently: true,
          enquiryCode: "ENQ-RECEIVED",
          message:
            "Thank you for reaching out. Our concierge team will respond shortly.",
        };
      }

      const admin = requireAdminClient();

      const insertPayload: Database["public"]["Tables"]["enquiries"]["Insert"] =
        {
          source: "public_web",
          client_id: null,
          contact_name: input.fullName,
          contact_email: input.email.toLowerCase(),
          contact_phone: input.phone,
          event_type: input.eventType,
          preferred_event_date: input.eventDate ?? null,
          is_date_tbd: !input.eventDate,
          event_information: input.message,
          status: "new_enquiry",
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
          message: "Unable to submit your enquiry right now.",
          cause: error,
        });
      }

      const [{ data: studio }, { data: adminStaff }] = await Promise.all([
        admin
          .from("studio_settings")
          .select("studio_name, concierge_email")
          .eq("singleton_key", true)
          .maybeSingle(),
        admin
          .from("staff_profiles")
          .select("id, email, notify_booking_updates")
          .eq("role_tier", "admin")
          .eq("status", "active")
          .is("deleted_at", null),
      ]);

      const activeAdmins = adminStaff ?? [];
      if (activeAdmins.length > 0) {
        const notifications: Database["public"]["Tables"]["notifications"]["Insert"][] =
          activeAdmins.map((staff) => ({
            recipient_id: staff.id,
            actor_id: null,
            category: "new_enquiry",
            title: `New Website Enquiry: ${created.enquiry_code}`,
            body: `${created.contact_name} enquired about ${created.event_type}.`,
            target_type: "enquiry",
            target_id: created.id,
            target_code: created.enquiry_code,
          }));
        const { error: notifErr } = await admin
          .from("notifications")
          .insert(notifications);
        if (notifErr) {
          deps.logger.error(
            { err: notifErr, enquiryId: created.id },
            "Failed to create admin notifications for public enquiry",
          );
        }
      }

      const studioName = studio?.studio_name ?? "Élégans Events";
      const conciergeEmail =
        studio?.concierge_email ?? "concierge@elegansevents.com";
      const primaryOrigin =
        deps.env.FRONTEND_ORIGIN[0] ?? "http://localhost:3000";

      try {
        await deps.emailSender?.sendPublicEnquiryAcknowledgement?.({
          to: created.contact_email,
          contactName: created.contact_name,
          enquiryCode: created.enquiry_code,
          eventType: created.event_type,
          preferredEventDate: created.preferred_event_date,
          studioName,
          conciergeEmail,
        });

        const ownerRecipients = activeAdmins
          .filter((a) => a.notify_booking_updates)
          .map((a) => a.email);
        const alertRecipients =
          ownerRecipients.length > 0 ? ownerRecipients : [conciergeEmail];

        await deps.emailSender?.sendOwnerNewEnquiryAlert?.({
          to: alertRecipients,
          enquiryCode: created.enquiry_code,
          contactName: created.contact_name,
          contactEmail: created.contact_email,
          contactPhone: created.contact_phone,
          eventType: created.event_type,
          preferredEventDate: created.preferred_event_date,
          portalUrl: `${primaryOrigin.replace(/\/+$/, "")}/enquiries`,
        });
      } catch (emailErr) {
        deps.logger.error(
          { err: emailErr, enquiryCode: created.enquiry_code },
          "Enquiry persisted cleanly, but follow-up email dispatch threw",
        );
      }

      await writeAuditLog(admin, deps.logger, {
        actorId: null,
        action: "public_enquiry.submitted",
        targetType: "enquiries",
        targetId: created.id,
        metadata: {
          enquiryCode: created.enquiry_code,
          source: "public_web",
        },
        ipAddress: requestMeta.ip,
        userAgent: requestMeta.userAgent,
        requestId: requestMeta.requestId,
      });

      return {
        acceptedSilently: false,
        enquiryCode: created.enquiry_code,
        message:
          "Thank you for your enquiry. Our concierge team will respond within 24 business hours.",
      };
    },

    async listPublicGallery(query) {
      const admin = requireAdminClient();

      let req = admin
        .from("gallery_items")
        .select("*")
        .eq("is_published", true);

      if (query.category !== "all") {
        req = req.eq("category", query.category);
      }
      if (query.featuredOnly) {
        req = req.eq("is_featured", true);
      }

      const { data, error } = await req
        .order("display_order", { ascending: true })
        .order("created_at", { ascending: false });

      if (error) {
        throw new AppError({
          code: ERROR_CODES.INTERNAL_ERROR,
          status: 500,
          message: "Failed to load curated gallery items.",
          cause: error,
        });
      }

      return {
        items: (data ?? []).map(mapGalleryRow),
      };
    },

    async createGalleryUploadUrl({ input }) {
      const admin = requireAdminClient();
      const ext = CONTENT_TYPE_TO_EXT[input.contentType];
      const storagePath = `gallery/${input.category}/${Date.now()}-${randomUUID()}.${ext}`;

      const { data, error } = await admin.storage
        .from("public-gallery")
        .createSignedUploadUrl(storagePath);

      if (error || !data) {
        throw new AppError({
          code: ERROR_CODES.SERVICE_UNAVAILABLE,
          status: 503,
          message: "Unable to provision gallery signed upload URL.",
          cause: error,
        });
      }

      return {
        uploadUrl: data.signedUrl,
        storagePath,
        expiresInSeconds: 7200,
      };
    },

    async createGalleryItem({ input, actor, requestMeta }) {
      const admin = requireAdminClient();

      const { data: created, error } = await admin
        .from("gallery_items")
        .insert({
          title: input.title,
          location_label: input.locationLabel,
          category: input.category,
          sub_tag: input.subTag ?? null,
          storage_path: input.storagePath,
          is_featured: input.isFeatured,
          is_published: input.isPublished,
          display_order: input.displayOrder,
          created_by: actor.userId,
        })
        .select("*")
        .single();

      if (error || !created) {
        throw new AppError({
          code: ERROR_CODES.INTERNAL_ERROR,
          status: 500,
          message: "Failed to save gallery item.",
          cause: error,
        });
      }

      await writeAuditLog(admin, deps.logger, {
        actorId: actor.userId,
        action: "gallery.item_created",
        targetType: "gallery_items",
        targetId: created.id,
        metadata: { category: created.category, title: created.title },
        ipAddress: requestMeta.ip,
        userAgent: requestMeta.userAgent,
        requestId: requestMeta.requestId,
      });

      return mapGalleryRow(created);
    },

    async updateGalleryItem({ id, input, actor, requestMeta }) {
      const admin = requireAdminClient();

      const { data: existing } = await admin
        .from("gallery_items")
        .select("*")
        .eq("id", id)
        .maybeSingle();

      if (!existing) {
        throw new AppError({
          code: ERROR_CODES.RESOURCE_NOT_FOUND,
          status: 404,
          message: "Gallery item was not found.",
        });
      }

      const patch: Database["public"]["Tables"]["gallery_items"]["Update"] = {};
      if (input.title !== undefined) patch.title = input.title;
      if (input.locationLabel !== undefined)
        patch.location_label = input.locationLabel;
      if (input.category !== undefined) patch.category = input.category;
      if (input.subTag !== undefined) patch.sub_tag = input.subTag;
      if (input.isFeatured !== undefined) patch.is_featured = input.isFeatured;
      if (input.isPublished !== undefined)
        patch.is_published = input.isPublished;
      if (input.displayOrder !== undefined)
        patch.display_order = input.displayOrder;

      if (Object.keys(patch).length === 0) {
        return mapGalleryRow(existing);
      }

      const { data: updated, error: updErr } = await admin
        .from("gallery_items")
        .update(patch)
        .eq("id", existing.id)
        .select("*")
        .single();

      if (updErr || !updated) {
        throw new AppError({
          code: ERROR_CODES.INTERNAL_ERROR,
          status: 500,
          message: "Failed to update gallery item.",
          cause: updErr,
        });
      }

      await writeAuditLog(admin, deps.logger, {
        actorId: actor.userId,
        action: "gallery.item_updated",
        targetType: "gallery_items",
        targetId: updated.id,
        metadata: { updatedFields: Object.keys(patch) },
        ipAddress: requestMeta.ip,
        userAgent: requestMeta.userAgent,
        requestId: requestMeta.requestId,
      });

      return mapGalleryRow(updated);
    },

    async deleteGalleryItem({ id, actor, requestMeta }) {
      const admin = requireAdminClient();

      const { data: existing } = await admin
        .from("gallery_items")
        .select("id, storage_path")
        .eq("id", id)
        .maybeSingle();

      if (!existing) {
        throw new AppError({
          code: ERROR_CODES.RESOURCE_NOT_FOUND,
          status: 404,
          message: "Gallery item was not found.",
        });
      }

      const { error: delErr } = await admin
        .from("gallery_items")
        .delete()
        .eq("id", existing.id);

      if (delErr) {
        throw new AppError({
          code: ERROR_CODES.INTERNAL_ERROR,
          status: 500,
          message: "Failed to delete gallery item.",
          cause: delErr,
        });
      }

      const { error: storageErr } = await admin.storage
        .from("public-gallery")
        .remove([existing.storage_path]);
      if (storageErr) {
        deps.logger.warn(
          { err: storageErr, storagePath: existing.storage_path },
          "Gallery database record deleted, but Storage asset removal failed",
        );
      }

      await writeAuditLog(admin, deps.logger, {
        actorId: actor.userId,
        action: "gallery.item_deleted",
        targetType: "gallery_items",
        targetId: existing.id,
        ipAddress: requestMeta.ip,
        userAgent: requestMeta.userAgent,
        requestId: requestMeta.requestId,
      });
    },
  };
}

const submitPublicEnquiryRoute = createRoute({
  method: "post",
  path: "/enquiries",
  tags: ["Public"],
  summary: "Submit an event enquiry from the public marketing website",
  request: {
    body: {
      required: true,
      content: { "application/json": { schema: PublicEnquiryRequestSchema } },
    },
  },
  responses: {
    201: {
      description: "Enquiry logged and confirmation dispatched",
      content: { "application/json": { schema: PublicEnquiryResponseSchema } },
    },
    202: {
      description: "Enquiry request acknowledged",
      content: { "application/json": { schema: PublicEnquiryResponseSchema } },
    },
    429: {
      description: "Public enquiry IP rate limit exceeded",
      content: { "application/json": { schema: ErrorEnvelopeSchema } },
    },
  },
});

const listPublicGalleryRoute = createRoute({
  method: "get",
  path: "/gallery",
  tags: ["Public"],
  summary: "List published curated portfolio gallery items",
  request: {
    query: GalleryListQuerySchema,
  },
  responses: {
    200: {
      description: "Published portfolio items",
      content: { "application/json": { schema: GalleryListResponseSchema } },
    },
  },
});

const galleryUploadUrlRoute = createRoute({
  method: "post",
  path: "/upload-url",
  tags: ["Gallery"],
  summary: "Request a signed upload URL for a curated portfolio image (Admin)",
  request: {
    body: {
      required: true,
      content: { "application/json": { schema: GalleryUploadUrlRequestSchema } },
    },
  },
  responses: {
    200: {
      description: "Signed Storage upload URL",
      content: { "application/json": { schema: AvatarUploadUrlResponseSchema } },
    },
    403: {
      description: "Admin access required",
      content: { "application/json": { schema: ErrorEnvelopeSchema } },
    },
  },
});

const createGalleryItemRoute = createRoute({
  method: "post",
  path: "/",
  tags: ["Gallery"],
  summary: "Create a curated portfolio gallery record (Admin)",
  request: {
    body: {
      required: true,
      content: { "application/json": { schema: CreateGalleryItemRequestSchema } },
    },
  },
  responses: {
    201: {
      description: "Created gallery item",
      content: { "application/json": { schema: GalleryItemSchema } },
    },
    403: {
      description: "Admin access required",
      content: { "application/json": { schema: ErrorEnvelopeSchema } },
    },
  },
});

const updateGalleryItemRoute = createRoute({
  method: "patch",
  path: "/{id}",
  tags: ["Gallery"],
  summary: "Update a curated portfolio gallery record (Admin)",
  request: {
    params: z.object({ id: UuidSchema }),
    body: {
      required: true,
      content: { "application/json": { schema: UpdateGalleryItemRequestSchema } },
    },
  },
  responses: {
    200: {
      description: "Updated gallery item",
      content: { "application/json": { schema: GalleryItemSchema } },
    },
    403: {
      description: "Admin access required",
      content: { "application/json": { schema: ErrorEnvelopeSchema } },
    },
    404: {
      description: "Gallery item not found",
      content: { "application/json": { schema: ErrorEnvelopeSchema } },
    },
    422: {
      description: "Validation error",
      content: { "application/json": { schema: ErrorEnvelopeSchema } },
    },
  },
});

const deleteGalleryItemRoute = createRoute({
  method: "delete",
  path: "/{id}",
  tags: ["Gallery"],
  summary: "Delete a portfolio gallery item and its Storage object (Admin)",
  request: {
    params: z.object({ id: UuidSchema }),
  },
  responses: {
    200: {
      description: "Gallery item deleted",
      content: { "application/json": { schema: ActionSuccessResponseSchema } },
    },
    404: {
      description: "Gallery item not found",
      content: { "application/json": { schema: ErrorEnvelopeSchema } },
    },
    422: {
      description: "Validation error",
      content: { "application/json": { schema: ErrorEnvelopeSchema } },
    },
  },
});

async function verifyTurnstileToken(
  secretKey: string,
  token: string | undefined,
  remoteIp: string,
): Promise<void> {
  if (!token || token.trim().length === 0) {
    throw new AppError({
      code: ERROR_CODES.VALIDATION_ERROR,
      status: 422,
      message: "Security verification token is required.",
    });
  }

  let body: { success?: boolean };
  try {
    const formBody = new URLSearchParams({
      secret: secretKey,
      response: token,
      remoteip: remoteIp,
    });
    const response = await fetch(
      "https://challenges.cloudflare.com/turnstile/v0/siteverify",
      {
        method: "POST",
        body: formBody,
        signal: AbortSignal.timeout(5000),
      },
    );
    if (!response.ok) {
      throw new AppError({
        code: ERROR_CODES.VALIDATION_ERROR,
        status: 422,
        message: "Security verification failed. Please try again.",
      });
    }
    body = (await response.json()) as { success?: boolean };
  } catch (err) {
    if (err instanceof AppError) throw err;
    throw new AppError({
      code: ERROR_CODES.VALIDATION_ERROR,
      status: 422,
      message: "Security verification failed. Please try again.",
      cause: err,
    });
  }

  if (!body.success) {
    throw new AppError({
      code: ERROR_CODES.VALIDATION_ERROR,
      status: 422,
      message: "Security verification failed. Please try again.",
    });
  }
}

export function createPublicRouter(
  deps: AppDependencies,
  service: PublicAndGalleryService = createSupabasePublicAndGalleryService(deps),
) {
  const router = new OpenAPIHono<AppBindings>();
  const rateLimiter = deps.rateLimiter ?? new InMemoryRateLimiter();
  const idempotencyStore =
    deps.idempotencyStore ?? new InMemoryIdempotencyStore();

  router.use(
    "/enquiries",
    createRateLimitMiddleware(rateLimiter, RATE_LIMIT_POLICIES.PUBLIC_ENQUIRY),
  );
  router.use("/enquiries", createIdempotencyMiddleware(idempotencyStore));

  router.openapi(submitPublicEnquiryRoute, async (c) => {
    const input = c.req.valid("json");
    const ip = extractClientIp(c);
    if (!input.website || input.website.trim().length === 0) {
      if (deps.env.TURNSTILE_SECRET_KEY) {
        await verifyTurnstileToken(
          deps.env.TURNSTILE_SECRET_KEY,
          input.turnstileToken,
          ip,
        );
      }
      await enforceEmailRateLimit(
        rateLimiter,
        RATE_LIMIT_POLICIES.PUBLIC_ENQUIRY_EMAIL,
        input.email,
      );
    }
    const result = await service.submitPublicEnquiry({
      input,
      requestMeta: {
        ip,
        userAgent: c.req.header("user-agent") ?? null,
        requestId: c.get("requestId"),
      },
    });
    if (result.acceptedSilently) {
      return c.json(
        {
          ok: true as const,
          enquiryCode: result.enquiryCode,
          message: result.message,
        },
        202,
      );
    }
    return c.json(
      {
        ok: true as const,
        enquiryCode: result.enquiryCode,
        message: result.message,
      },
      201,
    );
  });

  router.openapi(listPublicGalleryRoute, async (c) => {
    const query = c.req.valid("query");
    const result = await service.listPublicGallery(query);
    return c.json(result, 200);
  });

  return router;
}

export function createGalleryRouter(
  deps: AppDependencies,
  service: PublicAndGalleryService = createSupabasePublicAndGalleryService(deps),
) {
  const router = new OpenAPIHono<AppBindings>();

  router.use("*", createAuthMiddleware(deps));
  router.use("*", requireAdmin());

  router.openapi(galleryUploadUrlRoute, async (c) => {
    const auth = c.get("auth")!;
    const input = c.req.valid("json");
    const result = await service.createGalleryUploadUrl({
      input,
      actor: auth,
    });
    return c.json(result, 200);
  });

  router.openapi(createGalleryItemRoute, async (c) => {
    const auth = c.get("auth")!;
    const input = c.req.valid("json");
    const created = await service.createGalleryItem({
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

  router.openapi(updateGalleryItemRoute, async (c) => {
    const auth = c.get("auth")!;
    const { id } = c.req.valid("param");
    const input = c.req.valid("json");
    const updated = await service.updateGalleryItem({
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

  router.openapi(deleteGalleryItemRoute, async (c) => {
    const auth = c.get("auth")!;
    const { id } = c.req.valid("param");
    await service.deleteGalleryItem({
      id,
      actor: auth,
      requestMeta: {
        ip: extractClientIp(c),
        userAgent: c.req.header("user-agent") ?? null,
        requestId: c.get("requestId"),
      },
    });
    return c.json(
      { ok: true as const, message: "Gallery item removed successfully." },
      200,
    );
  });

  return router;
}
