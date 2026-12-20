import {
  ERROR_CODES,
  ErrorEnvelopeSchema,
  PaymentDetailResponseSchema,
  PaymentReceiptResponseSchema,
  PaymentRecordSchema,
  PaymentsListQuerySchema,
  PaymentsListResponseSchema,
  PaymentsSummaryResponseSchema,
  PERMISSIONS,
  RecordManualPaymentRequestSchema,
  UpdatePaymentNotesRequestSchema,
  UuidSchema,
} from "@elegans/shared";
import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import { AppError } from "../../application/common/errors.js";
import {
  createSupabasePaymentsService,
  type PaymentsService,
} from "../../application/services/finance/payments.service.js";
import type { AppBindings, AppDependencies } from "../../types.js";
import { createAuthMiddleware } from "../middleware/auth.middleware.js";
import { resolveIdempotencyMiddleware } from "../middleware/idempotency.middleware.js";
import {
  forMethods,
  requireAdmin,
  requirePermission,
} from "../middleware/rbac.middleware.js";
import { extractRequestMeta } from "../middleware/request-meta.js";
import { RecordManualPaymentResponseSchema } from "../schemas/payments.schemas.js";

const getPaymentsSummaryRoute = createRoute({
  method: "get",
  path: "/summary",
  tags: ["Payments"],
  summary:
    "Fetch aggregated studio payment KPIs and currency breakdown (Admin only)",
  responses: {
    200: {
      description: "Aggregated payment metrics",
      content: { "application/json": { schema: PaymentsSummaryResponseSchema } },
    },
    403: {
      description: "Admin authorization required",
      content: { "application/json": { schema: ErrorEnvelopeSchema } },
    },
  },
});

const listPaymentsRoute = createRoute({
  method: "get",
  path: "/",
  tags: ["Payments"],
  summary:
    "Filter and paginate the immutable manual payments ledger (Admin only)",
  request: { query: PaymentsListQuerySchema },
  responses: {
    200: {
      description: "Filtered payment ledger entries",
      content: { "application/json": { schema: PaymentsListResponseSchema } },
    },
  },
});

const recordPaymentRoute = createRoute({
  method: "post",
  path: "/",
  tags: ["Payments"],
  summary:
    "Atomically record an immutable manual deposit, additional payment, or refund (Admin only)",
  request: {
    body: {
      required: true,
      content: {
        "application/json": { schema: RecordManualPaymentRequestSchema },
      },
    },
  },
  responses: {
    201: {
      description: "Immutable ledger entry posted",
      content: {
        "application/json": { schema: RecordManualPaymentResponseSchema },
      },
    },
    422: {
      description: "Balance/refund/currency validation failed",
      content: { "application/json": { schema: ErrorEnvelopeSchema } },
    },
  },
});

const getPaymentDetailRoute = createRoute({
  method: "get",
  path: "/{id}",
  tags: ["Payments"],
  summary: "View a payment entry alongside live booking balance (Admin only)",
  request: { params: z.object({ id: UuidSchema }) },
  responses: {
    200: {
      description: "Payment detail",
      content: { "application/json": { schema: PaymentDetailResponseSchema } },
    },
    404: {
      description: "Payment not found",
      content: { "application/json": { schema: ErrorEnvelopeSchema } },
    },
  },
});

const getPaymentReceiptRoute = createRoute({
  method: "get",
  path: "/{id}/receipt",
  tags: ["Payments"],
  summary: "Fetch structured printable receipt data (Admin only)",
  request: { params: z.object({ id: UuidSchema }) },
  responses: {
    200: {
      description: "Structured receipt payload",
      content: { "application/json": { schema: PaymentReceiptResponseSchema } },
    },
    404: {
      description: "Payment not found",
      content: { "application/json": { schema: ErrorEnvelopeSchema } },
    },
  },
});

const updatePaymentNotesRoute = createRoute({
  method: "patch",
  path: "/{id}/notes",
  tags: ["Payments"],
  summary:
    "Update only descriptive reference number or notes on a payment entry (Admin only)",
  request: {
    params: z.object({ id: UuidSchema }),
    body: {
      required: true,
      content: {
        "application/json": { schema: UpdatePaymentNotesRequestSchema },
      },
    },
  },
  responses: {
    200: {
      description: "Updated payment entry",
      content: { "application/json": { schema: PaymentRecordSchema } },
    },
  },
});

export function createPaymentsRouter(
  deps: AppDependencies,
  service: PaymentsService = createSupabasePaymentsService(deps),
) {
  const router = new OpenAPIHono<AppBindings>();

  router.use("*", createAuthMiddleware(deps));
  router.use("*", requireAdmin());
  router.use("*", requirePermission(PERMISSIONS.PAYMENT_READ_LEDGER));

  router.openapi(getPaymentsSummaryRoute, async (c) => {
    const summary = await service.getPaymentsSummary();
    return c.json(summary, 200);
  });

  router.openapi(listPaymentsRoute, async (c) => {
    const query = c.req.valid("query");
    const result = await service.listPayments(query);
    return c.json(result, 200);
  });

  router.use(
    "/",
    forMethods(["POST"], requirePermission(PERMISSIONS.PAYMENT_RECORD)),
  );
  router.use("/", forMethods(["POST"], resolveIdempotencyMiddleware(deps)));
  router.openapi(recordPaymentRoute, async (c) => {
    const auth = c.get("auth")!;
    const input = c.req.valid("json");
    const created = await service.recordManualPayment({
      input,
      actor: auth,
      requestMeta: extractRequestMeta(c),
    });
    return c.json(created, 201);
  });

  router.openapi(getPaymentDetailRoute, async (c) => {
    const { id } = c.req.valid("param");
    const detail = await service.getPaymentDetail(id);
    if (!detail) {
      throw new AppError({
        code: ERROR_CODES.RESOURCE_NOT_FOUND,
        status: 404,
        message: "Payment entry was not found.",
      });
    }
    return c.json(detail, 200);
  });

  router.openapi(getPaymentReceiptRoute, async (c) => {
    const { id } = c.req.valid("param");
    const receipt = await service.getPaymentReceipt(id);
    if (!receipt) {
      throw new AppError({
        code: ERROR_CODES.RESOURCE_NOT_FOUND,
        status: 404,
        message: "Payment receipt was not found.",
      });
    }
    return c.json(receipt, 200);
  });

  router.openapi(updatePaymentNotesRoute, async (c) => {
    const auth = c.get("auth")!;
    const { id } = c.req.valid("param");
    const input = c.req.valid("json");
    const updated = await service.updatePaymentNotes({
      id,
      input,
      actor: auth,
      requestMeta: extractRequestMeta(c),
    });
    return c.json(updated, 200);
  });

  return router;
}
