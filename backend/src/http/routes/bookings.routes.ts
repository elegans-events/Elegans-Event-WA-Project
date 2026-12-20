import {
  BookingDetailResponseSchema,
  BookingsListQuerySchema,
  BookingsListResponseSchema,
  CreateBookingNoteRequestSchema,
  ERROR_CODES,
  ErrorEnvelopeSchema,
  PERMISSIONS,
  UpdateBookingReadinessRequestSchema,
  UpdateBookingRequestSchema,
  UpdateBookingStatusRequestSchema,
  UuidSchema,
} from "@elegans/shared";
import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import { AppError } from "../../application/common/errors.js";
import {
  type BookingsService,
  createSupabaseBookingsService,
} from "../../application/services/crm/bookings.service.js";
import type { AppBindings, AppDependencies } from "../../types.js";
import { createAuthMiddleware } from "../middleware/auth.middleware.js";
import {
  forMethods,
  requirePermission,
} from "../middleware/rbac.middleware.js";
import { extractRequestMeta } from "../middleware/request-meta.js";
import {
  BookingNoteRecordSchema,
  BookingReadinessResponseSchema,
  BookingStatusTransitionResponseSchema,
} from "../schemas/bookings.schemas.js";

const listBookingsRoute = createRoute({
  method: "get",
  path: "/",
  tags: ["Bookings"],
  summary: "List bookings within authorized role scope",
  request: { query: BookingsListQuerySchema },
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
  request: { params: z.object({ id: UuidSchema }) },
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
  summary:
    "Transition booking lifecycle stage with role-based state machine enforcement",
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
    const auth = c.get("auth")!;
    const userSupabase = c.get("userSupabase")!;
    const query = c.req.valid("query");
    const result = await service.listBookings({ query, userSupabase, actor: auth });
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
      requestMeta: extractRequestMeta(c),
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
      requestMeta: extractRequestMeta(c),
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
      requestMeta: extractRequestMeta(c),
    });
    return c.json(result, 200);
  });

  return router;
}
