import { ERROR_CODES } from "@elegans/shared";
import type { Context } from "hono";
import type { z } from "zod";
import { AppError } from "../../application/common/errors.js";
import type { RequestMeta } from "../../application/common/request-meta.js";
import type { AppBindings } from "../../types.js";
import { extractClientIp } from "./rate-limit.middleware.js";

/**
 * Extracts normalized audit/logging metadata from a Hono request context.
 * ponytail: single helper replaces 15+ inline requestMeta literals across route handlers.
 */
export function extractRequestMeta(c: Context<AppBindings>): RequestMeta {
  return {
    ip: extractClientIp(c),
    userAgent: c.req.header("user-agent") ?? null,
    requestId: c.get("requestId") ?? "unknown",
  };
}

/**
 * Parses an optional JSON request body against a Zod schema, returning `fallback` when empty.
 * ponytail: eliminates repeated raw-body JSON.parse + INVALID_JSON try/catch blocks.
 */
export async function parseOptionalJsonBody<T>(
  c: Context<AppBindings>,
  schema: z.ZodType<T>,
  fallback: T,
): Promise<T> {
  const raw = await c.req.text();
  if (raw.trim().length === 0) {
    return fallback;
  }
  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(raw);
  } catch {
    throw new AppError({
      code: ERROR_CODES.INVALID_JSON,
      status: 400,
      message: "Request body is not valid JSON.",
    });
  }
  return schema.parse(parsedJson);
}
