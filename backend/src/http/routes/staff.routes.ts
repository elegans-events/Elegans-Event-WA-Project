import {
  ActionSuccessResponseSchema,
  CreateStaffRequestSchema,
  ERROR_CODES,
  ErrorEnvelopeSchema,
  StaffListQuerySchema,
  StaffListResponseSchema,
  StaffRecordSchema,
  UpdateStaffRequestSchema,
} from "@elegans/shared";
import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import { AppError } from "../../application/common/errors.js";
import {
  createSupabaseStaffService,
  type StaffService,
} from "../../application/services/staff/staff.service.js";
import type { AppBindings, AppDependencies } from "../../types.js";
import { createAuthMiddleware } from "../middleware/auth.middleware.js";
import { resolveIdempotencyMiddleware } from "../middleware/idempotency.middleware.js";
import { forMethods, requireAdmin } from "../middleware/rbac.middleware.js";
import { extractRequestMeta } from "../middleware/request-meta.js";

const listStaffRoute = createRoute({
  method: "get",
  path: "/",
  tags: ["Staff"],
  summary: "List staff directory, pending invites, and access-control KPIs",
  request: { query: StaffListQuerySchema },
  responses: {
    200: {
      description: "Paginated staff directory",
      content: { "application/json": { schema: StaffListResponseSchema } },
    },
    403: {
      description: "Administrator role required",
      content: { "application/json": { schema: ErrorEnvelopeSchema } },
    },
  },
});

const createStaffRoute = createRoute({
  method: "post",
  path: "/",
  tags: ["Staff"],
  summary:
    "Provision staff account via initial password or Resend invitation link",
  request: {
    body: {
      content: { "application/json": { schema: CreateStaffRequestSchema } },
    },
  },
  responses: {
    201: {
      description: "Staff member created or invited",
      content: { "application/json": { schema: StaffRecordSchema } },
    },
    409: {
      description: "Duplicate email or idempotency conflict",
      content: { "application/json": { schema: ErrorEnvelopeSchema } },
    },
    422: {
      description: "Validation error",
      content: { "application/json": { schema: ErrorEnvelopeSchema } },
    },
  },
});

const getStaffRoute = createRoute({
  method: "get",
  path: "/{id}",
  tags: ["Staff"],
  summary: "Inspect staff member or pending invite details",
  request: { params: z.object({ id: z.string().uuid() }) },
  responses: {
    200: {
      description: "Staff record",
      content: { "application/json": { schema: StaffRecordSchema } },
    },
    404: {
      description: "Not found",
      content: { "application/json": { schema: ErrorEnvelopeSchema } },
    },
  },
});

const updateStaffRoute = createRoute({
  method: "patch",
  path: "/{id}",
  tags: ["Staff"],
  summary: "Update staff role tier, specialty, phone, or active/suspended status",
  request: {
    params: z.object({ id: z.string().uuid() }),
    body: {
      content: { "application/json": { schema: UpdateStaffRequestSchema } },
    },
  },
  responses: {
    200: {
      description: "Updated staff profile",
      content: { "application/json": { schema: StaffRecordSchema } },
    },
    409: {
      description: "Last active admin protection or stale record conflict",
      content: { "application/json": { schema: ErrorEnvelopeSchema } },
    },
  },
});

const resendInviteRoute = createRoute({
  method: "post",
  path: "/{id}/resend-invite",
  tags: ["Staff"],
  summary: "Revoke previous invite token and dispatch fresh invitation email",
  request: { params: z.object({ id: z.string().uuid() }) },
  responses: {
    200: {
      description: "Invitation resent",
      content: { "application/json": { schema: ActionSuccessResponseSchema } },
    },
    404: {
      description: "Invitation not found",
      content: { "application/json": { schema: ErrorEnvelopeSchema } },
    },
    409: {
      description: "Already accepted",
      content: { "application/json": { schema: ErrorEnvelopeSchema } },
    },
  },
});

export function createStaffRouter(
  deps: AppDependencies,
  options: { service?: StaffService } = {},
): OpenAPIHono<AppBindings> {
  const router = new OpenAPIHono<AppBindings>({
    defaultHook: (result, _c) => {
      if (!result.success) throw result.error;
      return undefined;
    },
  });

  const service = options.service ?? createSupabaseStaffService(deps);

  router.use("*", createAuthMiddleware(deps), requireAdmin());

  router.openapi(listStaffRoute, async (c) => {
    const query = c.req.valid("query");
    const result = await service.listStaff(query);
    return c.json(result, 200);
  });

  router.use("/", forMethods(["POST"], resolveIdempotencyMiddleware(deps)));
  router.openapi(createStaffRoute, async (c) => {
    const auth = c.get("auth")!;
    const input = c.req.valid("json");
    const created = await service.createStaff({
      input,
      actor: auth,
      requestMeta: extractRequestMeta(c),
    });
    return c.json(created, 201);
  });

  router.openapi(getStaffRoute, async (c) => {
    const { id } = c.req.valid("param");
    const record = await service.getStaffById(id);
    if (!record) {
      throw new AppError({
        code: ERROR_CODES.RESOURCE_NOT_FOUND,
        status: 404,
        message: "Staff account or invitation was not found.",
      });
    }
    return c.json(record, 200);
  });

  router.openapi(updateStaffRoute, async (c) => {
    const auth = c.get("auth")!;
    const { id } = c.req.valid("param");
    const input = c.req.valid("json");
    const updated = await service.updateStaff({
      id,
      input,
      actor: auth,
      requestMeta: extractRequestMeta(c),
    });
    return c.json(updated, 200);
  });

  router.openapi(resendInviteRoute, async (c) => {
    const auth = c.get("auth")!;
    const { id } = c.req.valid("param");
    await service.resendInvite({
      id,
      actor: auth,
      requestMeta: extractRequestMeta(c),
    });
    return c.json(
      {
        ok: true as const,
        message: "A fresh staff invitation email has been dispatched.",
      },
      200,
    );
  });

  return router;
}
