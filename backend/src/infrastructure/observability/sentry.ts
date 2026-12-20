import type * as SentryNamespace from "@sentry/node";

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

let sentryClient: typeof SentryNamespace | null = null;
let sentryInitializing = false;

export function initSentryWithClient(
  Sentry: typeof SentryNamespace,
  dsn: string | undefined,
  environment: string,
  release?: string,
): void {
  if (!dsn || sentryClient) return;
  const trimmedRelease = release?.trim();
  Sentry.init({
    dsn,
    environment,
    ...(trimmedRelease ? { release: trimmedRelease } : {}),
    tracesSampleRate: environment === "production" ? 0.1 : 1.0,
    integrations: [
      Sentry.pinoIntegration({
        log: { levels: ["info", "warn", "error", "fatal"] },
      }),
    ],
    dataCollection: {
      userInfo: false,
      cookies: false,
      httpBodies: [],
    },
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
  sentryClient = Sentry;
}

export function initSentry(
  dsn: string | undefined,
  environment: string,
  release?: string,
): void {
  if (!dsn || sentryClient || sentryInitializing) return;
  sentryInitializing = true;

  void import("@sentry/node")
    .then((Sentry) => {
      initSentryWithClient(Sentry, dsn, environment, release);
    })
    .catch(() => {
      sentryInitializing = false;
    });
}

export function captureUnexpectedException(
  err: unknown,
  context: { requestId: string; path: string; method: string; userId?: string },
): void {
  if (!sentryClient) return;
  sentryClient.withScope((scope) => {
    scope.setTag("requestId", context.requestId);
    scope.setTag("route", `${context.method} ${context.path}`);
    if (context.userId) {
      scope.setUser({ id: context.userId });
    }
    sentryClient?.captureException(err);
  });
}
