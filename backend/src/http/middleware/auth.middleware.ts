import { ERROR_CODES } from "@elegans/shared";
import type { MiddlewareHandler } from "hono";
import { AppError } from "../../application/common/errors.js";
import { createSupabaseAuthAdapter } from "../../infrastructure/auth/supabase-auth.adapter.js";
import { createUserSupabaseClient } from "../../infrastructure/db/supabase.js";
import type { AppBindings, AppDependencies } from "../../types.js";
import { RATE_LIMIT_POLICIES } from "./rate-limit.middleware.js";

const LAST_ACTIVE_TOUCH_INTERVAL_MS = 120_000;

export interface AuthMiddlewareOptions {
  allowPasswordChangeRequired?: boolean;
}

export function createAuthMiddleware(
  deps: AppDependencies,
  options: AuthMiddlewareOptions = {},
): MiddlewareHandler<AppBindings> {
  return async (c, next) => {
    const authHeader = c.req.header("authorization");
    if (!authHeader || !authHeader.startsWith("Bearer ")) {
      throw new AppError({
        code: ERROR_CODES.UNAUTHENTICATED,
        status: 401,
        message: "Missing or malformed Authorization Bearer token.",
      });
    }

    const token = authHeader.slice("Bearer ".length).trim();
    if (!token || (!deps.authService && token.split(".").length !== 3)) {
      throw new AppError({
        code: ERROR_CODES.UNAUTHENTICATED,
        status: 401,
        message: "Missing or malformed Authorization Bearer token.",
      });
    }

    const adapter =
      deps.authService ??
      (deps.adminSupabase
        ? createSupabaseAuthAdapter({
            env: deps.env,
            logger: deps.logger,
            adminSupabase: deps.adminSupabase,
            ...(deps.dbConnection ? { dbConnection: deps.dbConnection } : {}),
          })
        : null);

    if (!adapter) {
      throw new AppError({
        code: ERROR_CODES.SERVICE_UNAVAILABLE,
        status: 503,
        message: "Authentication service is not configured.",
      });
    }

    const verified = await adapter.verifyAccessToken(token);
    if (!verified) {
      throw new AppError({
        code: ERROR_CODES.UNAUTHENTICATED,
        status: 401,
        message: "Authentication token is invalid or has expired.",
      });
    }

    const authContext = await adapter.loadAuthContext({
      userId: verified.userId,
      accessToken: token,
      mfaEnabled: verified.mfaEnabled,
    });

    if (!authContext) {
      throw new AppError({
        code: ERROR_CODES.ACCOUNT_INACTIVE,
        status: 403,
        message: "Staff profile was not found or has been deactivated.",
      });
    }

    if (authContext.status !== "active") {
      throw new AppError({
        code: ERROR_CODES.ACCOUNT_INACTIVE,
        status: 403,
        message: `Your account is currently ${authContext.status.replace("_", " ")}. Contact an Administrator.`,
      });
    }

    if (
      authContext.mustChangePassword &&
      !options.allowPasswordChangeRequired
    ) {
      throw new AppError({
        code: ERROR_CODES.PASSWORD_CHANGE_REQUIRED,
        status: 403,
        message:
          "You must update your initial password before accessing the workspace.",
      });
    }

    c.set("userId", authContext.userId);
    c.set("auth", authContext);
    c.set("userSupabase", createUserSupabaseClient(deps.env, token));

    if (deps.rateLimiter) {
      const userLimit = await deps.rateLimiter.consume(
        `${RATE_LIMIT_POLICIES.GENERAL_API_USER.name}:user:${authContext.userId}`,
        RATE_LIMIT_POLICIES.GENERAL_API_USER.limit,
        RATE_LIMIT_POLICIES.GENERAL_API_USER.windowMs,
      );
      if (!userLimit.allowed) {
        c.header("Retry-After", String(userLimit.retryAfterSeconds));
        throw new AppError({
          code: ERROR_CODES.RATE_LIMIT_EXCEEDED,
          status: 429,
          message: "Too many requests. Please wait before trying again.",
          details: { retryAfterSeconds: userLimit.retryAfterSeconds },
        });
      }
    }

    const lastActiveMs = authContext.lastActiveAt
      ? Date.parse(authContext.lastActiveAt)
      : 0;
    if (
      adapter.touchLastActive &&
      (Number.isNaN(lastActiveMs) ||
        Date.now() - lastActiveMs > LAST_ACTIVE_TOUCH_INTERVAL_MS)
    ) {
      void adapter
        .touchLastActive(authContext.userId)
        .catch((err: unknown) => {
          deps.logger.warn(
            { err, userId: authContext.userId },
            "Failed updating staff last_active_at timestamp",
          );
        });
    }

    await next();
  };
}
