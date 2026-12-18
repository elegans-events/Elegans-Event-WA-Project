import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { createApp } from "../app.js";
import { parseEnv } from "../env.js";
import { createLogger } from "../infrastructure/observability/logger.js";

const OUTPUT_PATH = resolve(process.cwd(), "../docs/openapi.json");

async function main(): Promise<void> {
  const checkOnly = process.argv.includes("--check");

  const env = parseEnv({
    NODE_ENV: "development",
    PORT: "4000",
    LOG_LEVEL: "silent",
    FRONTEND_ORIGIN: "http://localhost:3000",
    ENABLE_OPENAPI_DOCS: "true",
    SUPABASE_URL: "https://example.supabase.co",
    SUPABASE_ANON_KEY: "anon-key-placeholder-at-least-20-chars",
    SUPABASE_SERVICE_ROLE_KEY: "service-role-placeholder-at-least-20-chars",
    DATABASE_URL: "postgresql://postgres:secret@localhost:6543/postgres",
    INVITE_TOKEN_SECRET: "12345678901234567890123456789012",
  });

  const logger = createLogger("silent", "development");
  const app = createApp({ env, logger });

  const response = await app.request("/openapi.json");
  if (!response.ok) {
    throw new Error(`Failed to generate OpenAPI spec: HTTP ${response.status}`);
  }

  const specJson = `${JSON.stringify(await response.json(), null, 2)}\n`;

  if (checkOnly) {
    if (!existsSync(OUTPUT_PATH)) {
      throw new Error(
        `OpenAPI contract missing at ${OUTPUT_PATH}. Run "npm run openapi:generate".`,
      );
    }
    const existing = readFileSync(OUTPUT_PATH, "utf8").replaceAll("\r\n", "\n");
    if (existing !== specJson) {
      throw new Error(
        `OpenAPI contract drift detected at ${OUTPUT_PATH}. Run "npm run openapi:generate".`,
      );
    }
    console.log("OpenAPI 3.1 contract check passed (up to date).");
    return;
  }

  writeFileSync(OUTPUT_PATH, specJson, "utf8");
  console.log(`Generated OpenAPI 3.1 specification at ${OUTPUT_PATH}`);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
