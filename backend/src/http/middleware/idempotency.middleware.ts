import { ERROR_CODES } from "@elegans/shared";
import type { MiddlewareHandler } from "hono";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import { AppError } from "../../application/common/errors.js";
import type { IdempotencyStore } from "../../application/ports/idempotency.port.js";
import { InMemoryIdempotencyStore } from "../../infrastructure/security/idempotency-store.js";
import { canonicalRequestHash } from "../../infrastructure/security/tokens.js";
import type { AppBindings, AppDependencies } from "../../types.js";
import { extractClientIp } from "./rate-limit.middleware.js";

const IDEMPOTENCY_KEY_RE = /^[A-Za-z0-9._:-]{8,128}$/;

export function createIdempotencyMiddleware(
  store: IdempotencyStore,
  options: { required?: boolean } = {},
): MiddlewareHandler<AppBindings> {
  return async (c, next) => {
    const key = c.req.header("Idempotency-Key")?.trim();
    if (!key) {
      if (options.required) {
        throw new AppError({
          code: ERROR_CODES.INVALID_IDEMPOTENCY_KEY,
          status: 400,
          message: "Idempotency-Key header is required for this operation.",
        });
      }
      await next();
      return;
    }

    if (!IDEMPOTENCY_KEY_RE.test(key)) {
      throw new AppError({
        code: ERROR_CODES.INVALID_IDEMPOTENCY_KEY,
        status: 400,
        message:
          "Idempotency-Key must be 8–128 alphanumeric, '.', '_', ':', or '-' characters.",
      });
    }

    const rawText = await c.req.raw.clone().text();
    let parsedBody: unknown = rawText;
    if (rawText.trim().length > 0) {
      try {
        parsedBody = JSON.parse(rawText);
      } catch {
        parsedBody = rawText;
      }
    }

    const requestHash = canonicalRequestHash({
      method: c.req.method,
      path: c.req.path,
      body: parsedBody,
    });
    const actorScope = c.get("userId") ?? `ip:${extractClientIp(c)}`;
    const route = `${c.req.method}:${c.req.path}`;

    const acquired = await store.acquire({
      key,
      actorScope,
      route,
      requestHash,
    });

    if (acquired.outcome === "conflict") {
      throw new AppError({
        code: ERROR_CODES.IDEMPOTENCY_CONFLICT,
        status: 409,
        message:
          "Idempotency-Key was already used with a different request payload.",
      });
    }

    if (acquired.outcome === "in_progress") {
      throw new AppError({
        code: ERROR_CODES.IDEMPOTENCY_CONFLICT,
        status: 409,
        message: "A request with this Idempotency-Key is currently in progress.",
      });
    }

    if (acquired.outcome === "replay") {
      c.header("X-Idempotency-Replayed", "true");
      return c.json(
        acquired.responseBody,
        acquired.responseStatus as ContentfulStatusCode,
      );
    }

    try {
      await next();
      if (c.res.status >= 200 && c.res.status < 500) {
        let responseBody: unknown = null;
        try {
          responseBody = await c.res.clone().json();
        } catch {
          responseBody = null;
        }
        await store.complete({
          key,
          actorScope,
          route,
          responseStatus: c.res.status,
          responseBody,
        });
      } else {
        await store.abort({ key, actorScope, route });
      }
    } catch (err) {
      await store.abort({ key, actorScope, route });
      throw err;
    }

    return undefined;
  };
}

/**
 * Resolves the active IdempotencyStore with an in-memory fallback for isolated router tests.
 * ponytail: eliminates repeated `deps.idempotencyStore ?? new InMemoryIdempotencyStore()` across routers.
 */
export function resolveIdempotencyMiddleware(
  deps: Pick<AppDependencies, "idempotencyStore">,
  options?: { required?: boolean },
): MiddlewareHandler<AppBindings> {
  return createIdempotencyMiddleware(
    deps.idempotencyStore ?? new InMemoryIdempotencyStore(),
    options,
  );
}
