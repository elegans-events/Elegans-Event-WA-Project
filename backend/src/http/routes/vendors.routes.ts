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
} from "@elegans/shared";
import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import { AppError } from "../../application/common/errors.js";
import {
  createSupabaseVendorsService,
  type VendorsService,
} from "../../application/services/operations/vendors.service.js";
import type { AppBindings, AppDependencies } from "../../types.js";
import { createAuthMiddleware } from "../middleware/auth.middleware.js";
import { forMethods, requireAdmin } from "../middleware/rbac.middleware.js";
import { extractRequestMeta } from "../middleware/request-meta.js";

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
    const auth = c.get("auth")!;
    const query = c.req.valid("query");
    const userSupabase = c.get("userSupabase")!;
    const result = await service.listVendors({ query, userSupabase, actor: auth });
    return c.json(result, 200);
  });

  router.use("/", forMethods(["POST"], requireAdmin()));
  router.openapi(createVendorRoute, async (c) => {
    const auth = c.get("auth")!;
    const input = c.req.valid("json");
    const created = await service.createVendor({
      input,
      actor: auth,
      requestMeta: extractRequestMeta(c),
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
      requestMeta: extractRequestMeta(c),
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
      requestMeta: extractRequestMeta(c),
    });
    return c.json(linked, 201);
  });

  router.openapi(deleteVendorRoute, async (c) => {
    const auth = c.get("auth")!;
    const { id } = c.req.valid("param");
    await service.softDeleteVendor({
      id,
      actor: auth,
      requestMeta: extractRequestMeta(c),
    });
    return c.json(
      { ok: true as const, message: "Vendor record archived successfully." },
      200,
    );
  });

  return router;
}
