import {
  ERROR_CODES,
  hasPermission,
  isRoleAdmin,
  type PermissionKey,
} from "@elegans/shared";
import type { MiddlewareHandler } from "hono";
import { AppError } from "../../application/common/errors.js";
import type { AppBindings } from "../../types.js";

export function requireAdmin(): MiddlewareHandler<AppBindings> {
  return async (c, next) => {
    const auth = c.get("auth");
    if (!auth) {
      throw new AppError({
        code: ERROR_CODES.UNAUTHENTICATED,
        status: 401,
        message: "Authentication context is required.",
      });
    }

    if (!isRoleAdmin(auth.roleTier)) {
      throw new AppError({
        code: ERROR_CODES.FORBIDDEN_ROLE,
        status: 403,
        message:
          "This action requires Administrator / Business Owner privileges.",
      });
    }

    await next();
  };
}

export function requirePermission(
  permission: PermissionKey,
): MiddlewareHandler<AppBindings> {
  return async (c, next) => {
    const auth = c.get("auth");
    if (!auth) {
      throw new AppError({
        code: ERROR_CODES.UNAUTHENTICATED,
        status: 401,
        message: "Authentication context is required.",
      });
    }

    if (!hasPermission(auth.permissions, permission)) {
      throw new AppError({
        code: ERROR_CODES.FORBIDDEN_ROLE,
        status: 403,
        message: `Missing required permission: ${permission}.`,
      });
    }

    await next();
  };
}

export function forMethods(
  methods: readonly string[],
  middleware: MiddlewareHandler<AppBindings>,
): MiddlewareHandler<AppBindings> {
  const allowed = new Set(methods.map((m) => m.toUpperCase()));
  return async (c, next) => {
    if (allowed.has(c.req.method.toUpperCase())) {
      return middleware(c, next);
    }
    await next();
    return undefined;
  };
}
