import pino, { type DestinationStream, type Logger } from "pino";

const BASE_REDACT_PATHS = [
  "req.headers.authorization",
  "req.headers.cookie",
  "req.headers['x-supabase-auth']",
  "*.password",
  "*.newPassword",
  "*.currentPassword",
  "*.confirmPassword",
  "*.token",
  "*.access_token",
  "*.refresh_token",
  "*.token_hash",
  "*.secret",
  "*.SUPABASE_SERVICE_ROLE_KEY",
  "*.RESEND_API_KEY",
  "*.TRIGGER_SECRET_KEY",
  "*.DATABASE_URL",
];

const PRODUCTION_EMAIL_REDACT_PATHS = [
  "email",
  "contact_email",
  "contactEmail",
  "*.email",
  "*.contact_email",
  "*.contactEmail",
  "*.*.email",
  "*.*.contact_email",
  "*.*.contactEmail",
  "req.body.email",
];

export function getLoggerRedactPaths(nodeEnv: string = "development"): string[] {
  if (nodeEnv === "production") {
    return [...BASE_REDACT_PATHS, ...PRODUCTION_EMAIL_REDACT_PATHS];
  }
  return [...BASE_REDACT_PATHS];
}

export function createLogger(
  level: string = "info",
  nodeEnv: string = "development",
  destination?: DestinationStream,
): Logger {
  const options: pino.LoggerOptions = {
    level: nodeEnv === "test" ? "silent" : level,
    redact: {
      paths: getLoggerRedactPaths(nodeEnv),
      censor: "[REDACTED]",
    },
    base: {
      service: "elegans-backend",
      env: nodeEnv,
    },
    timestamp: pino.stdTimeFunctions.isoTime,
  };
  return destination ? pino(options, destination) : pino(options);
}

export function maskEmail(email: string): string {
  const [local, domain] = email.split("@");
  if (!local || !domain) return "***";
  const prefix = local.slice(0, 2);
  return `${prefix}***@${domain}`;
}
