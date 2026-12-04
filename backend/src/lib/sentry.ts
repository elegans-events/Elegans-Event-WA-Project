import * as Sentry from "@sentry/node";

const SENSITIVE_HEADER_KEYS = new Set([
  "authorization",
  "cookie",
  "set-cookie",
  "x-api-key",
]);

const SENSITIVE_BODY_KEYS = new Set([
  "password",
  "newPassword",
  "currentPassword",
  "confirmPassword",
  "token",
  "token_hash",
  "access_token",
  "refresh_token",
  "secret",
]);

function scrubRecord(obj: Record<string, unknown>): Record<string, unknown> {
  const clean: Record<string, unknown> = {};
  for (const [key, val] of Object.entries(obj)) {
    if (SENSITIVE_BODY_KEYS.has(key)) {
      clean[key] = "[REDACTED]";
    } else if (val && typeof val === "object" && !Array.isArray(val)) {
      clean[key] = scrubRecord(val as Record<string, unknown>);
    } else {
      clean[key] = val;
    }
  }
  return clean;
}

let sentryInitialized = false;

export function initSentry(dsn: string | undefined, environment: string): void {
  if (!dsn || sentryInitialized) return;
  Sentry.init({
    dsn,
    environment,
    tracesSampleRate: environment === "production" ? 0.1 : 1.0,
    sendDefaultPii: false,
    beforeSend(event) {
      if (event.request?.headers) {
        for (const key of Object.keys(event.request.headers)) {
          if (SENSITIVE_HEADER_KEYS.has(key.toLowerCase())) {
            event.request.headers[key] = "[REDACTED]";
          }
        }
      }
      if (
        event.request?.data &&
        typeof event.request.data === "object" &&
        !Array.isArray(event.request.data)
      ) {
        event.request.data = scrubRecord(
          event.request.data as Record<string, unknown>,
        );
      }
      return event;
    },
  });
  sentryInitialized = true;
}

export function captureUnexpectedException(
  err: unknown,
  context: { requestId: string; path: string; method: string; userId?: string },
): void {
  if (!sentryInitialized) return;
  Sentry.withScope((scope) => {
    scope.setTag("requestId", context.requestId);
    scope.setTag("route", `${context.method} ${context.path}`);
    if (context.userId) {
      scope.setUser({ id: context.userId });
    }
    Sentry.captureException(err);
  });
}
