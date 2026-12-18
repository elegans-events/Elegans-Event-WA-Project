import { ERROR_CODES, type ErrorEnvelope } from "@elegans/shared";
import type { Context } from "hono";
import type { Logger } from "pino";
import { ZodError } from "zod";
import { AppError } from "../../application/common/errors.js";
import { translateDatabaseError } from "../../infrastructure/db/errors.js";
import { captureUnexpectedException } from "../../infrastructure/observability/sentry.js";
import type { AppBindings } from "../../types.js";

export function zodToFieldErrors(error: ZodError): Record<string, string[]> {
  const fieldErrors: Record<string, string[]> = {};
  for (const issue of error.issues) {
    const key = issue.path.length > 0 ? issue.path.join(".") : "_root";
    const existing = fieldErrors[key] ?? [];
    existing.push(issue.message);
    fieldErrors[key] = existing;
  }
  return fieldErrors;
}

export function buildErrorEnvelope(params: {
  code: string;
  message: string;
  requestId: string;
  fieldErrors?: Record<string, string[]>;
  details?: Record<string, unknown>;
}): ErrorEnvelope {
  return {
    error: {
      code: params.code,
      message: params.message,
      requestId: params.requestId,
      ...(params.fieldErrors ? { fieldErrors: params.fieldErrors } : {}),
      ...(params.details ? { details: params.details } : {}),
    },
  };
}

export function createErrorHandler(logger: Logger, isProduction: boolean) {
  return (err: Error, c: Context<AppBindings>): Response => {
    const requestId = c.get("requestId") ?? "unknown";
    const userId = c.get("userId");

    if (err instanceof AppError) {
      if (err.status >= 500) {
        logger.error(
          {
            err,
            cause: err.cause,
            requestId,
            method: c.req.method,
            path: c.req.path,
            userId,
          },
          err.message,
        );
        captureUnexpectedException(err.cause ?? err, {
          requestId,
          path: c.req.path,
          method: c.req.method,
          ...(userId ? { userId } : {}),
        });
      }
      const envelope = buildErrorEnvelope({
        code: err.code,
        message: err.message,
        requestId,
        ...(err.fieldErrors ? { fieldErrors: err.fieldErrors } : {}),
        ...(err.details ? { details: err.details } : {}),
      });
      return c.json(envelope, err.status);
    }

    if (err instanceof ZodError) {
      const envelope = buildErrorEnvelope({
        code: ERROR_CODES.VALIDATION_ERROR,
        message: "Request validation failed.",
        requestId,
        fieldErrors: zodToFieldErrors(err),
      });
      return c.json(envelope, 422);
    }

    const translated = translateDatabaseError(err);
    if (translated) {
      const envelope = buildErrorEnvelope({
        code: translated.code,
        message: translated.message,
        requestId,
        ...(translated.details ? { details: translated.details } : {}),
      });
      return c.json(envelope, translated.status);
    }

    logger.error(
      {
        err,
        requestId,
        method: c.req.method,
        path: c.req.path,
        userId,
      },
      "Unhandled backend error",
    );

    captureUnexpectedException(err, {
      requestId,
      path: c.req.path,
      method: c.req.method,
      ...(userId ? { userId } : {}),
    });

    const envelope = buildErrorEnvelope({
      code: ERROR_CODES.INTERNAL_ERROR,
      message: isProduction
        ? "An unexpected internal error occurred. Please reference the requestId if contacting support."
        : err.message || "Unexpected internal error.",
      requestId,
    });
    return c.json(envelope, 500);
  };
}
