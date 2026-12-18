import { randomUUID } from "node:crypto";
import type { MiddlewareHandler } from "hono";
import type { Logger } from "pino";
import type { AppBindings } from "../../types.js";

const REQUEST_ID_HEADER = "X-Request-Id";
const SAFE_REQUEST_ID_RE = /^[A-Za-z0-9_-]{8,64}$/;

export function createRequestIdMiddleware(
  logger: Logger,
): MiddlewareHandler<AppBindings> {
  return async (c, next) => {
    const incoming = c.req.header(REQUEST_ID_HEADER);
    const requestId =
      incoming && SAFE_REQUEST_ID_RE.test(incoming)
        ? incoming
        : `req_${randomUUID()}`;

    c.set("requestId", requestId);
    c.header(REQUEST_ID_HEADER, requestId);

    const start = performance.now();
    await next();
    const durationMs = Math.round((performance.now() - start) * 100) / 100;

    logger.info(
      {
        requestId,
        method: c.req.method,
        path: c.req.path,
        status: c.res.status,
        durationMs,
        userId: c.get("userId"),
      },
      "HTTP request completed",
    );
  };
}
