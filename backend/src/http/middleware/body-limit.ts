import { ERROR_CODES } from "@elegans/shared";
import type { MiddlewareHandler } from "hono";
import { AppError } from "../../application/common/errors.js";
import type { AppBindings } from "../../types.js";

const DEFAULT_MAX_BODY_BYTES = 100 * 1024; // 100 KB

export function createBodyLimitMiddleware(
  maxBytes: number = DEFAULT_MAX_BODY_BYTES,
): MiddlewareHandler<AppBindings> {
  return async (c, next) => {
    const method = c.req.method.toUpperCase();
    if (method === "GET" || method === "HEAD" || method === "OPTIONS") {
      await next();
      return;
    }

    const contentLengthHeader = c.req.header("content-length");
    if (contentLengthHeader) {
      const declared = Number.parseInt(contentLengthHeader, 10);
      if (!Number.isNaN(declared) && declared > maxBytes) {
        throw new AppError({
          code: ERROR_CODES.PAYLOAD_TOO_LARGE,
          status: 413,
          message: `Request body exceeds maximum allowed size of ${maxBytes} bytes.`,
        });
      }
    }

    const rawText = await c.req.raw.clone().text();
    const actualBytes = Buffer.byteLength(rawText, "utf8");
    if (actualBytes > maxBytes) {
      throw new AppError({
        code: ERROR_CODES.PAYLOAD_TOO_LARGE,
        status: 413,
        message: `Request body exceeds maximum allowed size of ${maxBytes} bytes.`,
      });
    }

    await next();
  };
}
