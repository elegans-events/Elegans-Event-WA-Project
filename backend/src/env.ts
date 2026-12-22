import { z } from "zod";
import dotenv from "dotenv";

dotenv.config();

const EnvSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  LOG_LEVEL: z
    .enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"])
    .default("info"),
  FRONTEND_ORIGIN: z
    .string()
    .min(1)
    .transform((v) =>
      v
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean),
    )
    .pipe(z.array(z.string().url()).min(1)),
  ENABLE_OPENAPI_DOCS: z
    .enum(["true", "false"])
    .optional()
    .transform((v) => v === "true"),

  SUPABASE_URL: z.string().url(),
  SUPABASE_ANON_KEY: z.string().min(20),
  SUPABASE_SERVICE_ROLE_KEY: z.string().min(20),

  DATABASE_URL: z
    .string()
    .refine(
      (v) => v.startsWith("postgres://") || v.startsWith("postgresql://"),
      "DATABASE_URL must be a postgres:// or postgresql:// connection string",
    ),
  DIRECT_DATABASE_URL: z
    .string()
    .refine(
      (v) => v.startsWith("postgres://") || v.startsWith("postgresql://"),
      "DIRECT_DATABASE_URL must be a postgres:// or postgresql:// connection string",
    )
    .optional(),

  INVITE_TOKEN_SECRET: z
    .string()
    .min(32, "INVITE_TOKEN_SECRET must be at least 32 characters"),

  RESEND_API_KEY: z.string().min(1).optional(),
  RESEND_FROM_EMAIL: z
    .string()
    .default("Élégans Events <concierge@elegansevents.com>"),
  TRIGGER_SECRET_KEY: z.string().min(1).optional(),
  SENTRY_DSN: z
    .string()
    .refine(
      (v) => v === "" || v.startsWith("https://") || v.startsWith("http://"),
      "SENTRY_DSN must be empty or a valid URL",
    )
    .optional(),
  SENTRY_RELEASE: z.string().optional(),
  TURNSTILE_SECRET_KEY: z.string().min(1).optional(),
  TRUSTED_PROXY_COUNT: z.coerce.number().int().min(0).max(10).default(1),
  RATE_LIMIT_REDIS_URL: z.string().optional(),
  UPSTASH_REDIS_REST_URL: z.string().url().optional(),
  UPSTASH_REDIS_REST_TOKEN: z.string().min(1).optional(),
}).superRefine((env, ctx) => {
  if (env.NODE_ENV === "production") {
    if (!env.TURNSTILE_SECRET_KEY) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["TURNSTILE_SECRET_KEY"],
        message: "TURNSTILE_SECRET_KEY is required in production",
      });
    }
    if (!env.UPSTASH_REDIS_REST_URL) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["UPSTASH_REDIS_REST_URL"],
        message: "UPSTASH_REDIS_REST_URL is required in production",
      });
    }
    if (!env.UPSTASH_REDIS_REST_TOKEN) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["UPSTASH_REDIS_REST_TOKEN"],
        message: "UPSTASH_REDIS_REST_TOKEN is required in production",
      });
    }
    if (env.ENABLE_OPENAPI_DOCS) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["ENABLE_OPENAPI_DOCS"],
        message: "ENABLE_OPENAPI_DOCS must be false in production",
      });
    }
  }
});

export type AppEnv = z.infer<typeof EnvSchema>;

export function parseEnv(
  raw: Record<string, string | undefined> = process.env,
): AppEnv {
  const result = EnvSchema.safeParse(raw);
  if (!result.success) {
    const formatted = result.error.issues
      .map((issue) => `  - ${issue.path.join(".")}: ${issue.message}`)
      .join("\n");
    throw new Error(`Invalid backend environment configuration:\n${formatted}`);
  }
  return result.data;
}

let cachedEnv: AppEnv | null = null;

export function getEnv(): AppEnv {
  if (!cachedEnv) {
    cachedEnv = parseEnv(process.env);
  }
  return cachedEnv;
}

export function resetEnvCacheForTests(): void {
  cachedEnv = null;
}
