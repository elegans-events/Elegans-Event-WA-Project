import { serve } from "@hono/node-server";
import { createApp } from "./app.js";
import { getEnv } from "./env.js";
import { createPooledDb } from "./lib/db.js";
import { createLogger } from "./lib/logger.js";
import { initSentry } from "./lib/sentry.js";
import { createAdminSupabaseClient } from "./lib/supabase.js";

const env = getEnv();
const logger = createLogger(env.LOG_LEVEL, env.NODE_ENV);

initSentry(env.SENTRY_DSN, env.NODE_ENV);

const dbConnection = createPooledDb(env.DATABASE_URL);
const adminSupabase = createAdminSupabaseClient(env);
const app = createApp({ env, logger, dbConnection, adminSupabase });

const server = serve(
  {
    fetch: app.fetch,
    port: env.PORT,
  },
  (info) => {
    logger.info(
      { port: info.port, nodeEnv: env.NODE_ENV },
      "Élégans Events backend server listening",
    );
  },
);

let shuttingDown = false;

async function shutdown(signal: string): Promise<void> {
  if (shuttingDown) return;
  shuttingDown = true;
  logger.info({ signal }, "Graceful shutdown initiated");

  await new Promise<void>((resolve) => {
    server.close(() => resolve());
  });

  try {
    await dbConnection.close();
    logger.info("Database connection pool closed");
  } catch (err) {
    logger.error({ err }, "Failed while closing database connection pool");
  }

  process.exit(0);
}

process.on("SIGINT", () => {
  void shutdown("SIGINT");
});
process.on("SIGTERM", () => {
  void shutdown("SIGTERM");
});
