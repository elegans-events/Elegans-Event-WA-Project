import { ERROR_CODES } from "@elegans/shared";
import { OpenAPIHono } from "@hono/zod-openapi";
import { cors } from "hono/cors";
import {
  buildErrorEnvelope,
  createErrorHandler,
  zodToFieldErrors,
} from "./lib/errors.js";
import {
  createRateLimiterFromEnv,
  createRateLimitMiddleware,
  RATE_LIMIT_POLICIES,
} from "./lib/rate-limit.js";
import { createAdminSupabaseClient } from "./lib/supabase.js";
import { createBodyLimitMiddleware } from "./middleware/body-limit.js";
import {
  InMemoryIdempotencyStore,
  SupabaseIdempotencyStore,
} from "./middleware/idempotency.js";
import { createRequestIdMiddleware } from "./middleware/request-id.js";
import { createSecurityHeadersMiddleware } from "./middleware/security-headers.js";
import { createAuditLogsRouter } from "./routes/audit-logs.js";
import { createAuthRouter } from "./routes/auth.js";
import { createBookingsRouter } from "./routes/bookings.js";
import { createCalendarRouter } from "./routes/calendar.js";
import { createClientsRouter } from "./routes/clients.js";
import { createDashboardRouter } from "./routes/dashboard.js";
import { createEnquiriesRouter } from "./routes/enquiries.js";
import { createEventsRouter } from "./routes/events.js";
import { createExportsRouter } from "./routes/exports.js";
import { createHealthRouter } from "./routes/health.js";
import { createNotificationsRouter } from "./routes/notifications.js";
import { createPaymentsRouter } from "./routes/payments.js";
import { createGalleryRouter, createPublicRouter } from "./routes/public.js";
import { createSettingsRouter } from "./routes/settings.js";
import { createStaffRouter } from "./routes/staff.js";
import { createTasksRouter } from "./routes/tasks.js";
import { createVendorsRouter } from "./routes/vendors.js";
import type { AppBindings, AppDependencies } from "./types.js";

export function createApp(deps: AppDependencies): OpenAPIHono<AppBindings> {
  const adminSupabase =
    deps.adminSupabase ?? createAdminSupabaseClient(deps.env);
  const rateLimiter =
    deps.rateLimiter ?? createRateLimiterFromEnv(deps.env, deps.logger);
  const idempotencyStore =
    deps.idempotencyStore ??
    (deps.env.NODE_ENV === "test"
      ? new InMemoryIdempotencyStore()
      : new SupabaseIdempotencyStore(adminSupabase));

  const resolvedDeps: AppDependencies = {
    ...deps,
    adminSupabase,
    rateLimiter,
    idempotencyStore,
  };

  const app = new OpenAPIHono<AppBindings>({
    defaultHook: (result, c) => {
      if (!result.success) {
        const requestId = c.get("requestId") ?? "unknown";
        return c.json(
          buildErrorEnvelope({
            code: ERROR_CODES.VALIDATION_ERROR,
            message: "Request validation failed.",
            requestId,
            fieldErrors: zodToFieldErrors(result.error),
          }),
          422,
        );
      }
      return undefined;
    },
  });

  const allowedOrigins = new Set(resolvedDeps.env.FRONTEND_ORIGIN);

  app.use("*", createRequestIdMiddleware(resolvedDeps.logger));
  app.use(
    "*",
    createSecurityHeadersMiddleware(resolvedDeps.env.NODE_ENV === "production"),
  );
  app.use(
    "*",
    cors({
      origin: (origin) => {
        if (!origin) return "";
        return allowedOrigins.has(origin) ? origin : "";
      },
      credentials: true,
      allowMethods: ["GET", "POST", "PATCH", "PUT", "DELETE", "OPTIONS"],
      allowHeaders: [
        "Content-Type",
        "Authorization",
        "Idempotency-Key",
        "X-Request-Id",
      ],
      exposeHeaders: [
        "X-Request-Id",
        "X-Idempotency-Replayed",
        "Retry-After",
        "X-RateLimit-Limit",
        "X-RateLimit-Remaining",
        "X-RateLimit-Reset",
      ],
      maxAge: 600,
    }),
  );
  app.use("*", createBodyLimitMiddleware());
  app.use(
    "/api/*",
    createRateLimitMiddleware(rateLimiter, RATE_LIMIT_POLICIES.GENERAL_API),
  );

  app.onError(
    createErrorHandler(
      resolvedDeps.logger,
      resolvedDeps.env.NODE_ENV === "production",
    ),
  );

  app.notFound((c) => {
    const requestId = c.get("requestId") ?? "unknown";
    return c.json(
      buildErrorEnvelope({
        code: ERROR_CODES.RESOURCE_NOT_FOUND,
        message: `Route ${c.req.method} ${c.req.path} was not found.`,
        requestId,
      }),
      404,
    );
  });

  app.route("/", createHealthRouter(resolvedDeps));
  app.route("/api/public", createPublicRouter(resolvedDeps));
  app.route("/api/gallery", createGalleryRouter(resolvedDeps));
  app.route("/api/auth", createAuthRouter(resolvedDeps));
  app.route("/api/staff", createStaffRouter(resolvedDeps));
  app.route("/api/settings", createSettingsRouter(resolvedDeps));
  app.route("/api/clients", createClientsRouter(resolvedDeps));
  app.route("/api/vendors", createVendorsRouter(resolvedDeps));
  app.route("/api/enquiries", createEnquiriesRouter(resolvedDeps));
  app.route("/api/bookings", createBookingsRouter(resolvedDeps));
  app.route("/api/events", createEventsRouter(resolvedDeps));
  app.route("/api/tasks", createTasksRouter(resolvedDeps));
  app.route("/api/payments", createPaymentsRouter(resolvedDeps));
  app.route("/api/calendar", createCalendarRouter(resolvedDeps));
  app.route("/api/dashboard", createDashboardRouter(resolvedDeps));
  app.route("/api/notifications", createNotificationsRouter(resolvedDeps));
  app.route("/api/exports", createExportsRouter(resolvedDeps));
  app.route("/api/audit-logs", createAuditLogsRouter(resolvedDeps));

  if (
    resolvedDeps.env.NODE_ENV !== "production" ||
    resolvedDeps.env.ENABLE_OPENAPI_DOCS
  ) {
    app.openAPIRegistry.registerComponent("securitySchemes", "bearerAuth", {
      type: "http",
      scheme: "bearer",
      bearerFormat: "JWT",
      description:
        "Supabase Auth JWT passed in Authorization: Bearer <token>. Public and health routes do not require a token.",
    });

    app.doc("/openapi.json", {
      openapi: "3.1.0",
      info: {
        title: "Élégans Events Backend API",
        version: "0.1.0",
        description:
          "Unified Hono + Supabase REST API powering Public Enquiries, Business Owner Portal, and Event Coordinator Workspace.",
      },
      security: [{ bearerAuth: [] }],
    });

    app.get("/docs", (c) =>
      c.html(`<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>Élégans Events API Reference</title>
    <style>
      body { margin: 0; padding: 0; }
    </style>
  </head>
  <body>
    <script
      id="api-reference"
      data-url="/openapi.json"
    ></script>
    <script src="https://cdn.jsdelivr.net/npm/@scalar/api-reference"></script>
  </body>
</html>`),
    );
  }

  return app;
}
