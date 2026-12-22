import {
  ActionSuccessResponseSchema,
  AvatarUploadUrlResponseSchema,
  CreateGalleryItemRequestSchema,
  ErrorEnvelopeSchema,
  GalleryItemSchema,
  GalleryListQuerySchema,
  GalleryListResponseSchema,
  GalleryUploadUrlRequestSchema,
  PublicEnquiryRequestSchema,
  PublicEnquiryResponseSchema,
  UpdateGalleryItemRequestSchema,
  UuidSchema,
} from "@elegans/shared";
import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import {
  createSupabasePublicAndGalleryService,
  type PublicAndGalleryService,
} from "../../application/services/platform/public.service.js";
import { InMemoryRateLimiter } from "../../infrastructure/security/rate-limiter.js";
import { verifyTurnstileToken } from "../../infrastructure/security/turnstile.js";
import type { AppBindings, AppDependencies } from "../../types.js";
import { createAuthMiddleware } from "../middleware/auth.middleware.js";
import { resolveIdempotencyMiddleware } from "../middleware/idempotency.middleware.js";
import {
  createRateLimitMiddleware,
  enforceEmailRateLimit,
  extractClientIp,
  RATE_LIMIT_POLICIES,
} from "../middleware/rate-limit.middleware.js";
import { requireAdmin } from "../middleware/rbac.middleware.js";
import { extractRequestMeta } from "../middleware/request-meta.js";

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
  request: { query: GalleryListQuerySchema },
  responses: {
    200: {
      description: "Published portfolio items",
      content: { "application/json": { schema: GalleryListResponseSchema } },
    },
  },
});

const listAdminGalleryRoute = createRoute({
  method: "get",
  path: "/",
  tags: ["Gallery"],
  summary: "List all curated portfolio gallery items including drafts (Admin)",
  request: { query: GalleryListQuerySchema },
  responses: {
    200: {
      description: "All portfolio gallery items",
      content: { "application/json": { schema: GalleryListResponseSchema } },
    },
    403: {
      description: "Admin access required",
      content: { "application/json": { schema: ErrorEnvelopeSchema } },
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
  request: { params: z.object({ id: UuidSchema }) },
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

export function createPublicRouter(
  deps: AppDependencies,
  service: PublicAndGalleryService = createSupabasePublicAndGalleryService(deps),
) {
  const router = new OpenAPIHono<AppBindings>();
  const rateLimiter = deps.rateLimiter ?? new InMemoryRateLimiter();

  router.use(
    "/enquiries",
    createRateLimitMiddleware(rateLimiter, RATE_LIMIT_POLICIES.PUBLIC_ENQUIRY),
  );
  router.use("/enquiries", resolveIdempotencyMiddleware(deps));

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
      requestMeta: extractRequestMeta(c),
    });
    return c.json(
      {
        ok: true as const,
        enquiryCode: result.enquiryCode,
        message: result.message,
      },
      result.acceptedSilently ? 202 : 201,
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

  router.openapi(listAdminGalleryRoute, async (c) => {
    const query = c.req.valid("query");
    const result = await service.listAdminGallery(query);
    return c.json(result, 200);
  });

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
      requestMeta: extractRequestMeta(c),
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
      requestMeta: extractRequestMeta(c),
    });
    return c.json(updated, 200);
  });

  router.openapi(deleteGalleryItemRoute, async (c) => {
    const auth = c.get("auth")!;
    const { id } = c.req.valid("param");
    await service.deleteGalleryItem({
      id,
      actor: auth,
      requestMeta: extractRequestMeta(c),
    });
    return c.json(
      { ok: true as const, message: "Gallery item removed successfully." },
      200,
    );
  });

  return router;
}
