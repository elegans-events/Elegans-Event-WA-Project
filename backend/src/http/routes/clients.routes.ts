import {
  ActionSuccessResponseSchema,
  ClientDetailResponseSchema,
  ClientListItemSchema,
  ClientsListQuerySchema,
  ClientsListResponseSchema,
  CreateClientRequestSchema,
  ERROR_CODES,
  ErrorEnvelopeSchema,
  PERMISSIONS,
  UpdateClientRequestSchema,
} from "@elegans/shared";
import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import { AppError } from "../../application/common/errors.js";
import {
  type ClientsService,
  createSupabaseClientsService,
} from "../../application/services/crm/clients.service.js";
import type { AppBindings, AppDependencies } from "../../types.js";
import { createAuthMiddleware } from "../middleware/auth.middleware.js";
import { resolveIdempotencyMiddleware } from "../middleware/idempotency.middleware.js";
import {
  forMethods,
  requireAdmin,
  requirePermission,
} from "../middleware/rbac.middleware.js";
import { extractRequestMeta } from "../middleware/request-meta.js";

const listClientsRoute = createRoute({
  method: "get",
  path: "/",
  tags: ["Clients"],
  summary: "List role-scoped client directory with search, filters, and KPIs",
  request: { query: ClientsListQuerySchema },
  responses: {
    200: {
      description: "Paginated clients list",
      content: { "application/json": { schema: ClientsListResponseSchema } },
    },
  },
});

const createClientRoute = createRoute({
  method: "post",
  path: "/",
  tags: ["Clients"],
  summary: "Create a new client profile",
  request: {
    body: {
      content: { "application/json": { schema: CreateClientRequestSchema } },
    },
  },
  responses: {
    201: {
      description: "Created client profile",
      content: {
        "application/json": {
          schema: ClientListItemSchema.extend({ notes: z.string().nullable() }),
        },
      },
    },
    403: {
      description: "Missing client:create permission",
      content: { "application/json": { schema: ErrorEnvelopeSchema } },
    },
  },
});

const getClientRoute = createRoute({
  method: "get",
  path: "/{id}",
  tags: ["Clients"],
  summary:
    "Retrieve client profile, linked records, and role-projected financial overview",
  request: { params: z.object({ id: z.string().uuid() }) },
  responses: {
    200: {
      description: "Client detail view",
      content: { "application/json": { schema: ClientDetailResponseSchema } },
    },
    404: {
      description: "Not found or outside coordinator scope",
      content: { "application/json": { schema: ErrorEnvelopeSchema } },
    },
  },
});

const updateClientRoute = createRoute({
  method: "patch",
  path: "/{id}",
  tags: ["Clients"],
  summary:
    "Update client details (Admin) or permitted coordination notes (Coordinator)",
  request: {
    params: z.object({ id: z.string().uuid() }),
    body: {
      content: {
        "application/json": {
          schema: UpdateClientRequestSchema,
        },
      },
    },
  },
  responses: {
    200: {
      description: "Updated client record",
      content: {
        "application/json": {
          schema: ClientListItemSchema.extend({ notes: z.string().nullable() }),
        },
      },
    },
    403: {
      description: "Forbidden field or permission",
      content: { "application/json": { schema: ErrorEnvelopeSchema } },
    },
    409: {
      description: "Stale record conflict",
      content: { "application/json": { schema: ErrorEnvelopeSchema } },
    },
  },
});

const deleteClientRoute = createRoute({
  method: "delete",
  path: "/{id}",
  tags: ["Clients"],
  summary: "Soft-delete client profile (Administrator only)",
  request: { params: z.object({ id: z.string().uuid() }) },
  responses: {
    200: {
      description: "Client soft-deleted",
      content: { "application/json": { schema: ActionSuccessResponseSchema } },
    },
    409: {
      description: "Client has active bookings",
      content: { "application/json": { schema: ErrorEnvelopeSchema } },
    },
  },
});

export function createClientsRouter(
  deps: AppDependencies,
  options: { service?: ClientsService } = {},
): OpenAPIHono<AppBindings> {
  const router = new OpenAPIHono<AppBindings>({
    defaultHook: (result, _c) => {
      if (!result.success) throw result.error;
      return undefined;
    },
  });

  const service = options.service ?? createSupabaseClientsService(deps);

  router.use("*", createAuthMiddleware(deps));

  router.openapi(listClientsRoute, async (c) => {
    const auth = c.get("auth")!;
    const query = c.req.valid("query");
    const userSupabase = c.get("userSupabase")!;
    const result = await service.listClients({ query, userSupabase, actor: auth });
    return c.json(result, 200);
  });

  router.use("/", forMethods(["POST"], requirePermission(PERMISSIONS.CLIENT_CREATE)));
  router.use("/", forMethods(["POST"], resolveIdempotencyMiddleware(deps)));
  router.openapi(createClientRoute, async (c) => {
    const auth = c.get("auth")!;
    const userSupabase = c.get("userSupabase")!;
    const input = c.req.valid("json");
    const created = await service.createClient({
      input,
      actor: auth,
      userSupabase,
      requestMeta: extractRequestMeta(c),
    });
    return c.json(created, 201);
  });

  router.openapi(getClientRoute, async (c) => {
    const auth = c.get("auth")!;
    const userSupabase = c.get("userSupabase")!;
    const { id } = c.req.valid("param");
    const detail = await service.getClientDetail({
      id,
      actor: auth,
      userSupabase,
    });
    if (!detail) {
      throw new AppError({
        code: ERROR_CODES.RESOURCE_NOT_FOUND,
        status: 404,
        message: "Client profile was not found.",
      });
    }
    return c.json(detail, 200);
  });

  router.openapi(updateClientRoute, async (c) => {
    const auth = c.get("auth")!;
    const userSupabase = c.get("userSupabase")!;
    const { id } = c.req.valid("param");
    const rawBody = c.req.valid("json");
    const updated = await service.updateClient({
      id,
      rawBody,
      actor: auth,
      userSupabase,
      requestMeta: extractRequestMeta(c),
    });
    return c.json(updated, 200);
  });

  router.use("/:id", forMethods(["DELETE"], requireAdmin()));
  router.openapi(deleteClientRoute, async (c) => {
    const auth = c.get("auth")!;
    const { id } = c.req.valid("param");
    await service.softDeleteClient({
      id,
      actor: auth,
      requestMeta: extractRequestMeta(c),
    });
    return c.json(
      { ok: true as const, message: "Client profile archived successfully." },
      200,
    );
  });

  return router;
}
