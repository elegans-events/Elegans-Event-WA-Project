import dotenv from "dotenv";
import { initSentryWithClient } from "./infrastructure/observability/sentry.js";

dotenv.config();

const dsn = process.env.SENTRY_DSN;
if (dsn) {
  const Sentry = await import("@sentry/node");
  initSentryWithClient(
    Sentry,
    dsn,
    process.env.NODE_ENV ?? "development",
    process.env.SENTRY_RELEASE,
  );
}
