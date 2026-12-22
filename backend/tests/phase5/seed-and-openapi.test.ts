import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { createApp } from "../../src/app.js";
import { parseEnv } from "../../src/env.js";
import { createLogger } from "../../src/infrastructure/observability/logger.js";

const SEED_PATH = resolve(process.cwd(), "../supabase/seed.sql");
const OPENAPI_PATH = resolve(process.cwd(), "../docs/openapi.json");

describe("Phase 5: Realistic Seed Verification & OpenAPI 3.1 Contract Sync", () => {
  it("validates the seed contains no dummy domain records", () => {
    const seedSql = readFileSync(SEED_PATH, "utf8");

    expect(seedSql).not.toContain("STF-001");
    expect(seedSql).not.toContain("CL-1001");
    expect(seedSql).not.toContain("PKR");
    expect(seedSql).toContain("United States · Luxury Events");
    expect(seedSql).toContain("America/New_York");
    expect(seedSql).toContain("ON CONFLICT");
  });

  it("ensures docs/openapi.json matches live createApp() routes without drift", async () => {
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

    const app = createApp({ env, logger: createLogger("silent", "development") });
    const res = await app.request("/openapi.json");
    expect(res.status).toBe(200);
    const liveSpec = (await res.json()) as {
      openapi: string;
      paths: Record<string, unknown>;
    };

    expect(liveSpec.openapi).toBe("3.1.0");
    for (const expectedPath of [
      "/health",
      "/ready",
      "/api/public/enquiries",
      "/api/public/gallery",
      "/api/auth/me",
      "/api/staff",
      "/api/clients",
      "/api/enquiries",
      "/api/bookings",
      "/api/events",
      "/api/vendors",
      "/api/payments",
      "/api/payments/summary",
      "/api/tasks",
      "/api/calendar",
      "/api/dashboard/admin",
      "/api/dashboard/coordinator",
      "/api/notifications",
      "/api/exports/{module}",
    ]) {
      expect(liveSpec.paths[expectedPath]).toBeDefined();
    }

    const committedRaw = readFileSync(OPENAPI_PATH, "utf8").replaceAll(
      "\r\n",
      "\n",
    );
    expect(committedRaw).toBe(`${JSON.stringify(liveSpec, null, 2)}\n`);
  });
});
