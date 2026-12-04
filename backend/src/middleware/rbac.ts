import {
  ERROR_CODES,
  hasPermission,
  isRoleAdmin,
  type PermissionKey,
} from "@elegans/shared";
import type { MiddlewareHandler } from "hono";
import { AppError } from "../lib/errors.js";
import type { AppBindings } from "../types.js";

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
