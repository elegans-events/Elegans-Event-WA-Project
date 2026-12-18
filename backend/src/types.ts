import type { Logger } from "pino";
import type {
  AuthContext,
  AuthServiceAdapter,
} from "./application/ports/auth.port.js";
import type { EmailSender } from "./application/ports/email.port.js";
import type { IdempotencyStore } from "./application/ports/idempotency.port.js";
import type { RateLimiterStore } from "./application/ports/rate-limit.port.js";
import type { AppEnv } from "./env.js";
import type { DbConnection } from "./infrastructure/db/pool.js";
import type { TypedSupabaseClient } from "./infrastructure/db/supabase.js";

export type {
  AuthContext,
  AuthenticatedStudioInfo,
  AuthServiceAdapter,
} from "./application/ports/auth.port.js";
export type {
  IdempotencyRecord,
  IdempotencyStore,
} from "./application/ports/idempotency.port.js";

export interface AppVariables {
  requestId: string;
  userId?: string;
  userSupabase?: TypedSupabaseClient;
  auth?: AuthContext;
}

export interface AppBindings {
  Variables: AppVariables;
}

export interface AppDependencies {
  env: AppEnv;
  logger: Logger;
  dbConnection?: DbConnection;
  adminSupabase?: TypedSupabaseClient;
  authService?: AuthServiceAdapter;
  emailSender?: EmailSender;
  rateLimiter?: RateLimiterStore;
  idempotencyStore?: IdempotencyStore;
  checkSupabaseHealth?: () => Promise<{
    ok: boolean;
    latencyMs: number;
    detail?: string;
  }>;
  checkDbHealth?: () => Promise<{
    ok: boolean;
    latencyMs: number;
    detail?: string;
  }>;
}
