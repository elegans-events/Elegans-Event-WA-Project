import { ERROR_CODES } from "@elegans/shared";
import { AppError } from "../../application/common/errors.js";

interface PgLikeError {
  code?: string;
  message?: string;
  detail?: string;
  constraint?: string;
}

const P0001_MAPPINGS: ReadonlyArray<{
  token: string;
  code: (typeof ERROR_CODES)[keyof typeof ERROR_CODES];
  status: 404 | 409 | 422;
  message?: string;
}> = [
  {
    token: "PAYMENT_EXCEEDS_BALANCE",
    code: ERROR_CODES.PAYMENT_EXCEEDS_BALANCE,
    status: 422,
    message: "Payment amount exceeds the remaining booking balance.",
  },
  {
    token: "REFUND_EXCEEDS_PAID",
    code: ERROR_CODES.REFUND_EXCEEDS_PAID,
    status: 422,
    message: "Refund amount exceeds the net paid balance.",
  },
  {
    token: "PAYMENT_CURRENCY_MISMATCH",
    code: ERROR_CODES.PAYMENT_CURRENCY_MISMATCH,
    status: 422,
  },
  {
    token: "INVALID_PAYMENT_AMOUNT",
    code: ERROR_CODES.VALIDATION_ERROR,
    status: 422,
    message: "Payment amount must be greater than zero.",
  },
  {
    token: "EVENT_BOOKING_MISMATCH",
    code: ERROR_CODES.VALIDATION_ERROR,
    status: 422,
    message: "Linked event does not belong to the selected booking or client.",
  },
  {
    token: "STAFF_SHIFT_OVERLAP",
    code: ERROR_CODES.STAFF_SHIFT_OVERLAP,
    status: 409,
    message: "Staff member is already booked during this time window.",
  },
  {
    token: "ENQUIRY_ALREADY_CONVERTED",
    code: ERROR_CODES.STALE_RECORD,
    status: 409,
    message: "This enquiry has already been converted into a booking.",
  },
  {
    token: "ENQUIRY_NOT_FOUND",
    code: ERROR_CODES.RESOURCE_NOT_FOUND,
    status: 404,
    message: "The requested record was not found.",
  },
  {
    token: "BOOKING_NOT_FOUND",
    code: ERROR_CODES.RESOURCE_NOT_FOUND,
    status: 404,
    message: "The requested record was not found.",
  },
  {
    token: "EVENT_NOT_FOUND",
    code: ERROR_CODES.RESOURCE_NOT_FOUND,
    status: 404,
    message: "The requested record was not found.",
  },
  {
    token: "INVALID_STATUS_TRANSITION",
    code: ERROR_CODES.INVALID_STATUS_TRANSITION,
    status: 422,
  },
  {
    token: "STAFF_INACTIVE_OR_NOT_FOUND",
    code: ERROR_CODES.VALIDATION_ERROR,
    status: 422,
    message: "Selected staff member is inactive or unavailable for assignment.",
  },
  {
    token: "INVALID_SHIFT_WINDOW",
    code: ERROR_CODES.VALIDATION_ERROR,
    status: 422,
    message: "Shift end time must be after shift start time.",
  },
];

/** Translates PostgreSQL / PostgREST error codes into structured AppError instances. */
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
        message:
          "A conflicting record with this unique identifier already exists.",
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
      const msg =
        pg.message ?? "Business rule constraint rejected the operation.";
      const match = P0001_MAPPINGS.find((entry) => msg.includes(entry.token));
      if (match) {
        return new AppError({
          code: match.code,
          status: match.status,
          message: match.message ?? msg,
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
