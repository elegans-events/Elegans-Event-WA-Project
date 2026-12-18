import { ERROR_CODES } from "@elegans/shared";
import { z } from "@hono/zod-openapi";
import { createRoute } from "@hono/zod-openapi";
import { describe, expect, it } from "vitest";
import { createApp } from "../../src/app.js";
import { parseEnv } from "../../src/env.js";
import { createLogger } from "../../src/infrastructure/observability/logger.js";

function buildTestDeps(
  overrides: Partial<Parameters<typeof createApp>[0]> = {},
) {
  const env = parseEnv({
    NODE_ENV: "test",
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

  const logger = createLogger("silent", "test");

  return {
    env,
    logger,
    checkDbHealth: () => Promise.resolve({ ok: true, latencyMs: 1.5 }),
    checkSupabaseHealth: () => Promise.resolve({ ok: true, latencyMs: 3.2 }),
    ...overrides,
  };
}

describe("Phase 0 Hono App Security & UX Contracts", () => {
  it("returns /health with strict security headers and X-Request-Id", async () => {
    const app = createApp(buildTestDeps());
    const res = await app.request("/health", {
      headers: { "X-Request-Id": "req_custom_123456" },
    });

    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.status).toBe("ok");
    expect(body.service).toBe("elegans-backend");

    expect(res.headers.get("X-Request-Id")).toBe("req_custom_123456");
    expect(res.headers.get("X-Content-Type-Options")).toBe("nosniff");
    expect(res.headers.get("X-Frame-Options")).toBe("DENY");
    expect(res.headers.get("Cache-Control")).toBe("no-store");
  });

  it("returns 200 on /ready when DB and Supabase checks pass, and 503 when degraded", async () => {
    const healthyApp = createApp(buildTestDeps());
    const okRes = await healthyApp.request("/ready");
    expect(okRes.status).toBe(200);
    const okJson = await okRes.json();
    expect(okJson.status).toBe("ready");

    const degradedApp = createApp(
      buildTestDeps({
        checkDbHealth: () =>
          Promise.resolve({
            ok: false,
            latencyMs: 5,
            detail: "Database connectivity check failed",
          }),
      }),
    );
    const failRes = await degradedApp.request("/ready");
    expect(failRes.status).toBe(503);
    const failJson = await failRes.json();
    expect(failJson.error.code).toBe(ERROR_CODES.SERVICE_UNAVAILABLE);
    expect(failJson.error.requestId).toBeDefined();
  });

  it("allows configured FRONTEND_ORIGIN in CORS and omits disallowed origins", async () => {
    const app = createApp(buildTestDeps());

    const allowed = await app.request("/health", {
      headers: { Origin: "http://localhost:3000" },
    });
    expect(allowed.headers.get("Access-Control-Allow-Origin")).toBe(
      "http://localhost:3000",
    );

    const disallowed = await app.request("/health", {
      headers: { Origin: "https://evil.example.com" },
    });
    expect(disallowed.headers.get("Access-Control-Allow-Origin")).toBeNull();
  });

  it("exposes OpenAPI 3.1 document when enabled", async () => {
    const app = createApp(buildTestDeps());
    const res = await app.request("/openapi.json");
    expect(res.status).toBe(200);
    const spec = await res.json();
    expect(spec.openapi).toBe("3.1.0");
    expect(spec.paths["/health"]).toBeDefined();
    expect(spec.paths["/ready"]).toBeDefined();
  });

  it("returns canonical 404 envelope on unknown routes", async () => {
    const app = createApp(buildTestDeps());
    const res = await app.request("/api/nonexistent");
    expect(res.status).toBe(404);
    const json = await res.json();
    expect(json.error.code).toBe(ERROR_CODES.RESOURCE_NOT_FOUND);
    expect(json.error.requestId).toMatch(/^req_/);
  });

  it("rejects request payloads exceeding 100KB with 413 PAYLOAD_TOO_LARGE", async () => {
    const app = createApp(buildTestDeps());
    app.post("/test-body", (c) => c.json({ ok: true }));

    const hugePayload = JSON.stringify({ data: "x".repeat(110 * 1024) });
    const res = await app.request("/test-body", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: hugePayload,
    });

    expect(res.status).toBe(413);
    const json = await res.json();
    expect(json.error.code).toBe(ERROR_CODES.PAYLOAD_TOO_LARGE);
  });

  it("formats OpenAPI Zod validation failures into 422 fieldErrors envelope", async () => {
    const app = createApp(buildTestDeps());
    const route = createRoute({
      method: "post",
      path: "/test-validate",
      request: {
        body: {
          content: {
            "application/json": {
              schema: z.object({
                email: z.string().email(),
                guests: z.number().int().min(1),
              }),
            },
          },
        },
      },
      responses: {
        200: {
          description: "ok",
          content: {
            "application/json": {
              schema: z.object({ ok: z.boolean() }),
            },
          },
        },
      },
    });
    app.openapi(route, (c) => c.json({ ok: true }, 200));

    const res = await app.request("/test-validate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: "bad-email", guests: 0 }),
    });

    expect(res.status).toBe(422);
    const json = await res.json();
    expect(json.error.code).toBe(ERROR_CODES.VALIDATION_ERROR);
    expect(json.error.fieldErrors.email).toBeDefined();
    expect(json.error.fieldErrors.guests).toBeDefined();
  });

  it("sanitizes unhandled errors in production mode without leaking internal messages", async () => {
    const deps = buildTestDeps();
    const prodApp = createApp({
      ...deps,
      env: { ...deps.env, NODE_ENV: "production" },
    });

    prodApp.get("/boom", () => {
      throw new Error("postgresql://secret:leak@internal:5432/prod");
    });

    const res = await prodApp.request("/boom");
    expect(res.status).toBe(500);
    const json = await res.json();
    expect(json.error.code).toBe(ERROR_CODES.INTERNAL_ERROR);
    expect(json.error.message).not.toContain("secret:leak");
    expect(json.error.requestId).toMatch(/^req_/);
  });
});
