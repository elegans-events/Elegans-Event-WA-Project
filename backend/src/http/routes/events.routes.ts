import {
  ActionSuccessResponseSchema,
  AssignStaffRequestSchema,
  CreateEventWizardRequestSchema,
  ERROR_CODES,
  ErrorEnvelopeSchema,
  EventsListQuerySchema,
  EventsListResponseSchema,
  EventWorkspaceResponseSchema,
  LinkEventVendorRequestSchema,
  PERMISSIONS,
  UpdateEventRequestSchema,
  UuidSchema,
} from "@elegans/shared";
import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import { AppError } from "../../application/common/errors.js";
import {
  createSupabaseEventsService,
  type EventsService,
} from "../../application/services/operations/events.service.js";
import type { AppBindings, AppDependencies } from "../../types.js";
import { createAuthMiddleware } from "../middleware/auth.middleware.js";
import { resolveIdempotencyMiddleware } from "../middleware/idempotency.middleware.js";
import {
  forMethods,
  requireAdmin,
  requirePermission,
} from "../middleware/rbac.middleware.js";
import { extractRequestMeta } from "../middleware/request-meta.js";
import {
  AssignStaffResponseSchema,
  CreateEventWizardResponseSchema,
  EventVendorLinkResponseSchema,
  UpdateEventVendorRequestSchema,
} from "../schemas/events.schemas.js";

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
  summary:
    "Update event details (Coordinators limited to permitted operational fields)",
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
  request: { params: z.object({ id: UuidSchema }) },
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
  router.use("/", forMethods(["POST"], resolveIdempotencyMiddleware(deps)));
  router.openapi(createEventWizardRoute, async (c) => {
    const auth = c.get("auth")!;
    const input = c.req.valid("json");
    const created = await service.createEventWizard({
      input,
      actor: auth,
      requestMeta: extractRequestMeta(c),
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
      requestMeta: extractRequestMeta(c),
    });
    return c.json(updated, 200);
  });

  router.use(
    "/:id/staff",
    forMethods(["POST"], requirePermission(PERMISSIONS.EVENT_ASSIGN_STAFF)),
  );
  router.use(
    "/:id/staff",
    forMethods(["POST"], resolveIdempotencyMiddleware(deps)),
  );
  router.openapi(assignStaffRoute, async (c) => {
    const auth = c.get("auth")!;
    const { id } = c.req.valid("param");
    const input = c.req.valid("json");
    const result = await service.assignStaff({
      id,
      input,
      actor: auth,
      requestMeta: extractRequestMeta(c),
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
      requestMeta: extractRequestMeta(c),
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
      requestMeta: extractRequestMeta(c),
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
      requestMeta: extractRequestMeta(c),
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
      requestMeta: extractRequestMeta(c),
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
      requestMeta: extractRequestMeta(c),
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
