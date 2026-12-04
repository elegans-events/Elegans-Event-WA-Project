import { ERROR_CODES } from "@elegans/shared";
import { OpenAPIHono } from "@hono/zod-openapi";
import { cors } from "hono/cors";
import {
  buildErrorEnvelope,
  createErrorHandler,
  zodToFieldErrors,
} from "./lib/errors.js";
import { createBodyLimitMiddleware } from "./middleware/body-limit.js";
import { createRequestIdMiddleware } from "./middleware/request-id.js";
import { createSecurityHeadersMiddleware } from "./middleware/security-headers.js";
import { createHealthRouter } from "./routes/health.js";
import type { AppBindings, AppDependencies } from "./types.js";

export function createApp(deps: AppDependencies): OpenAPIHono<AppBindings> {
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

  const allowedOrigins = new Set(deps.env.FRONTEND_ORIGIN);

  app.use("*", createRequestIdMiddleware(deps.logger));
  app.use("*", createSecurityHeadersMiddleware());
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
      ],
      maxAge: 600,
    }),
  );
  app.use("*", createBodyLimitMiddleware());

  app.onError(
    createErrorHandler(deps.logger, deps.env.NODE_ENV === "production"),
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

  app.route("/", createHealthRouter(deps));

  if (deps.env.NODE_ENV !== "production" || deps.env.ENABLE_OPENAPI_DOCS) {
    app.doc("/openapi.json", {
      openapi: "3.1.0",
      info: {
        title: "Élégans Events Backend API",
        version: "0.1.0",
        description:
          "Unified Hono + Supabase REST API powering Public Enquiries, Business Owner Portal, and Event Coordinator Workspace.",
      },
    });
  }

  return app;
}
