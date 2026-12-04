import pino, { type Logger } from "pino";

const REDACT_PATHS = [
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

export function createLogger(
  level: string = "info",
  nodeEnv: string = "development",
): Logger {
  return pino({
    level: nodeEnv === "test" ? "silent" : level,
    redact: {
      paths: REDACT_PATHS,
      censor: "[REDACTED]",
    },
    base: {
      service: "elegans-backend",
      env: nodeEnv,
    },
    timestamp: pino.stdTimeFunctions.isoTime,
  });
}

export function maskEmail(email: string): string {
  const [local, domain] = email.split("@");
  if (!local || !domain) return "***";
  const prefix = local.slice(0, 2);
  return `${prefix}***@${domain}`;
}
