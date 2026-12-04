import type { Logger } from "pino";
import type { AppEnv } from "./env.js";
import type { DbConnection } from "./lib/db.js";
import type { TypedSupabaseClient } from "./lib/supabase.js";

export interface AppVariables {
  requestId: string;
  userId?: string;
  userSupabase?: TypedSupabaseClient;
}

export interface AppBindings {
  Variables: AppVariables;
}

export interface AppDependencies {
  env: AppEnv;
  logger: Logger;
  dbConnection?: DbConnection;
  checkSupabaseHealth?: () => Promise<{ ok: boolean; latencyMs: number; detail?: string }>;
  checkDbHealth?: () => Promise<{ ok: boolean; latencyMs: number; detail?: string }>;
}
