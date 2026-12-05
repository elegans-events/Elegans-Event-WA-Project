import { getEnv } from "../env.js";
import { createLogger } from "../lib/logger.js";
import { createResendEmailSender } from "../lib/resend.js";
import {
  createAdminSupabaseClient,
  type TypedSupabaseClient,
} from "../lib/supabase.js";
import type { EmailSender } from "../lib/resend.js";
import type { AppEnv } from "../env.js";
import type { Logger } from "pino";

export interface JobRuntimeDependencies {
  env: AppEnv;
  logger: Logger;
  adminSupabase: TypedSupabaseClient;
  emailSender: EmailSender;
}

export function createJobRuntimeDependencies(): JobRuntimeDependencies {
  const env = getEnv();
  const logger = createLogger(env.LOG_LEVEL, env.NODE_ENV);
  const adminSupabase = createAdminSupabaseClient(env);
  const emailSender = createResendEmailSender(env, logger);

  return {
    env,
    logger,
    adminSupabase,
    emailSender,
  };
}
