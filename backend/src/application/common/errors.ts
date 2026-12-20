import type { ErrorCode } from "@elegans/shared";
import type { ContentfulStatusCode } from "hono/utils/http-status";

export interface AppErrorOptions {
  code: ErrorCode;
  status: ContentfulStatusCode;
  message: string;
  fieldErrors?: Record<string, string[]>;
  details?: Record<string, unknown>;
  cause?: unknown;
}

/** Application-level domain/use-case error mapped to a standardized HTTP ErrorEnvelope. */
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
