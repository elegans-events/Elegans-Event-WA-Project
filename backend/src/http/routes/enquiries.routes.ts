import {
  ActionSuccessResponseSchema,
  ConvertEnquiryToBookingRequestSchema,
  CreateEnquiryRequestSchema,
  EnquiriesListQuerySchema,
  EnquiriesListResponseSchema,
  EnquiryRecordSchema,
  ErrorEnvelopeSchema,
  PERMISSIONS,
  UpdateEnquiryRequestSchema,
  UuidSchema,
} from "@elegans/shared";
import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import {
  createSupabaseEnquiriesService,
  type EnquiriesService,
} from "../../application/services/crm/enquiries.service.js";
import type { AppBindings, AppDependencies } from "../../types.js";
import { createAuthMiddleware } from "../middleware/auth.middleware.js";
import { resolveIdempotencyMiddleware } from "../middleware/idempotency.middleware.js";
import {
  forMethods,
  requireAdmin,
  requirePermission,
} from "../middleware/rbac.middleware.js";
import { extractRequestMeta } from "../middleware/request-meta.js";
import { ConvertEnquiryResponseSchema } from "../schemas/enquiries.schemas.js";

const listEnquiriesRoute = createRoute({
  method: "get",
  path: "/",
  tags: ["Enquiries"],
  summary: "List enquiries in the caller's authorized scope",
  request: { query: EnquiriesListQuerySchema },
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
      description:
        "Admin authorization required for restricted stage or assignment",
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
  summary:
    "Atomically convert an enquiry into a client + awaiting-deposit booking (Admin)",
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
  request: { params: z.object({ id: UuidSchema }) },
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

  router.use("*", createAuthMiddleware(deps));
  router.use("*", requirePermission(PERMISSIONS.ENQUIRY_READ_SCOPED));

  router.openapi(listEnquiriesRoute, async (c) => {
    const auth = c.get("auth")!;
    const userSupabase = c.get("userSupabase")!;
    const query = c.req.valid("query");
    const result = await service.listEnquiries({ query, userSupabase, actor: auth });
    return c.json(result, 200);
  });

  router.use(
    "/",
    forMethods(["POST"], requirePermission(PERMISSIONS.ENQUIRY_CREATE)),
  );
  router.use("/", forMethods(["POST"], resolveIdempotencyMiddleware(deps)));
  router.openapi(createEnquiryRoute, async (c) => {
    const auth = c.get("auth")!;
    const input = c.req.valid("json");
    const created = await service.createEnquiry({
      input,
      actor: auth,
      requestMeta: extractRequestMeta(c),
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
      requestMeta: extractRequestMeta(c),
    });
    return c.json(updated, 200);
  });

  router.use(
    "/:id/convert",
    forMethods(["POST"], requirePermission(PERMISSIONS.ENQUIRY_CONVERT)),
  );
  router.use(
    "/:id/convert",
    forMethods(["POST"], resolveIdempotencyMiddleware(deps)),
  );
  router.openapi(convertEnquiryRoute, async (c) => {
    const auth = c.get("auth")!;
    const { id } = c.req.valid("param");
    const input = c.req.valid("json");
    const result = await service.convertEnquiryToBooking({
      id,
      input,
      actor: auth,
      requestMeta: extractRequestMeta(c),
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
      requestMeta: extractRequestMeta(c),
    });
    return c.json(
      { ok: true as const, message: "Enquiry archived successfully." },
      200,
    );
  });

  return router;
}
