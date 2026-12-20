import type { Logger } from "pino";
import type { EmailSender } from "../application/ports/email.port.js";
import { getEnv, type AppEnv } from "../env.js";
import {
  createAdminSupabaseClient,
  type TypedSupabaseClient,
} from "../infrastructure/db/supabase.js";
import { createResendEmailSender } from "../infrastructure/email/resend.sender.js";
import { createLogger } from "../infrastructure/observability/logger.js";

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
