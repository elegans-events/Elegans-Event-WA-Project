import {
  ERROR_CODES,
  type ErrorCode,
  type ErrorEnvelope,
} from "@elegans/shared";
import type { Context } from "hono";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import type { Logger } from "pino";
import { ZodError } from "zod";
import type { AppBindings } from "../types.js";
import { captureUnexpectedException } from "./sentry.js";

export interface AppErrorOptions {
  code: ErrorCode;
  status: ContentfulStatusCode;
  message: string;
  fieldErrors?: Record<string, string[]>;
  details?: Record<string, unknown>;
  cause?: unknown;
}

export class AppError extends Error {
  public readonly code: ErrorCode;
  public readonly status: ContentfulStatusCode;
  public readonly fieldErrors?: Record<string, string[]>;
  public readonly details?: Record<string, unknown>;

  constructor(options: AppErrorOptions) {
    super(options.message, options.cause ? { cause: options.cause } : undefined);
    this.name = "AppError";
    this.code = options.code;
    this.status = options.status;
    if (options.fieldErrors !== undefined) {
      this.fieldErrors = options.fieldErrors;
    }
    if (options.details !== undefined) {
      this.details = options.details;
    }
  }
}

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

interface PgLikeError {
  code?: string;
  message?: string;
  detail?: string;
  constraint?: string;
}

export function translateDatabaseError(err: unknown): AppError | null {
  if (!err || typeof err !== "object") return null;
  const pg = err as PgLikeError;
  if (!pg.code) return null;

  switch (pg.code) {
    case "23P01":
      return new AppError({
        code: ERROR_CODES.STAFF_SHIFT_OVERLAP,
        status: 409,
        message:
          "Staff assignment overlaps with an existing scheduled shift window.",
        cause: err,
      });
    case "23505":
      return new AppError({
        code: ERROR_CODES.STALE_RECORD,
        status: 409,
        message: "A conflicting record with this unique identifier already exists.",
        ...(pg.constraint ? { details: { constraint: pg.constraint } } : {}),
        cause: err,
      });
    case "42501": {
      const msg = pg.message ?? "";
      if (msg.includes("ADMIN_AUTHORIZATION_REQUIRED")) {
        return new AppError({
          code: ERROR_CODES.ADMIN_AUTHORIZATION_REQUIRED,
          status: 403,
          message: "Administrator authorization is required for this action.",
          cause: err,
        });
      }
      if (msg.includes("ACCOUNT_INACTIVE")) {
        return new AppError({
          code: ERROR_CODES.ACCOUNT_INACTIVE,
          status: 403,
          message: "Your staff account is inactive.",
          cause: err,
        });
      }
      return new AppError({
        code: ERROR_CODES.FORBIDDEN_SCOPE,
        status: 403,
        message: "You do not have permission to access or modify this record.",
        cause: err,
      });
    }
    case "P0001": {
      const msg = pg.message ?? "Business rule constraint rejected the operation.";
      if (msg.includes("PAYMENT_EXCEEDS_BALANCE")) {
        return new AppError({
          code: ERROR_CODES.PAYMENT_EXCEEDS_BALANCE,
          status: 422,
          message: "Payment amount exceeds the remaining booking balance.",
          cause: err,
        });
      }
      if (msg.includes("REFUND_EXCEEDS_PAID")) {
        return new AppError({
          code: ERROR_CODES.REFUND_EXCEEDS_PAID,
          status: 422,
          message: "Refund amount exceeds the net paid balance.",
          cause: err,
        });
      }
      if (msg.includes("PAYMENT_CURRENCY_MISMATCH")) {
        return new AppError({
          code: ERROR_CODES.PAYMENT_CURRENCY_MISMATCH,
          status: 422,
          message: msg,
          cause: err,
        });
      }
      if (msg.includes("INVALID_PAYMENT_AMOUNT")) {
        return new AppError({
          code: ERROR_CODES.VALIDATION_ERROR,
          status: 422,
          message: "Payment amount must be greater than zero.",
          cause: err,
        });
      }
      if (msg.includes("EVENT_BOOKING_MISMATCH")) {
        return new AppError({
          code: ERROR_CODES.VALIDATION_ERROR,
          status: 422,
          message: "Linked event does not belong to the selected booking or client.",
          cause: err,
        });
      }
      if (msg.includes("STAFF_SHIFT_OVERLAP")) {
        return new AppError({
          code: ERROR_CODES.STAFF_SHIFT_OVERLAP,
          status: 409,
          message: "Staff member is already booked during this time window.",
          cause: err,
        });
      }
      if (msg.includes("ENQUIRY_ALREADY_CONVERTED")) {
        return new AppError({
          code: ERROR_CODES.STALE_RECORD,
          status: 409,
          message: "This enquiry has already been converted into a booking.",
          cause: err,
        });
      }
      if (
        msg.includes("ENQUIRY_NOT_FOUND") ||
        msg.includes("BOOKING_NOT_FOUND") ||
        msg.includes("EVENT_NOT_FOUND")
      ) {
        return new AppError({
          code: ERROR_CODES.RESOURCE_NOT_FOUND,
          status: 404,
          message: "The requested record was not found.",
          cause: err,
        });
      }
      if (msg.includes("INVALID_STATUS_TRANSITION")) {
        return new AppError({
          code: ERROR_CODES.INVALID_STATUS_TRANSITION,
          status: 422,
          message: msg,
          cause: err,
        });
      }
      if (msg.includes("STAFF_INACTIVE_OR_NOT_FOUND")) {
        return new AppError({
          code: ERROR_CODES.VALIDATION_ERROR,
          status: 422,
          message: "Selected staff member is inactive or unavailable for assignment.",
          cause: err,
        });
      }
      if (msg.includes("INVALID_SHIFT_WINDOW")) {
        return new AppError({
          code: ERROR_CODES.VALIDATION_ERROR,
          status: 422,
          message: "Shift end time must be after shift start time.",
          cause: err,
        });
      }
      return new AppError({
        code: ERROR_CODES.VALIDATION_ERROR,
        status: 422,
        message: msg,
        cause: err,
      });
    }
    default:
      return null;
  }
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
