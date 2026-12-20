import { describe, expect, it } from "vitest";
import { parseEnv } from "../../src/env.js";

const VALID_ENV = {
  NODE_ENV: "test",
  PORT: "4000",
  LOG_LEVEL: "silent",
  FRONTEND_ORIGIN: "http://localhost:3000",
  SUPABASE_URL: "https://example.supabase.co",
  SUPABASE_ANON_KEY: "anon-key-placeholder-at-least-20-chars",
  SUPABASE_SERVICE_ROLE_KEY: "service-role-placeholder-at-least-20-chars",
  DATABASE_URL: "postgresql://postgres:secret@localhost:6543/postgres",
  INVITE_TOKEN_SECRET: "12345678901234567890123456789012",
};

describe("parseEnv", () => {
  it("accepts a complete valid environment configuration", () => {
    const parsed = parseEnv(VALID_ENV);
    expect(parsed.PORT).toBe(4000);
    expect(parsed.FRONTEND_ORIGIN).toEqual(["http://localhost:3000"]);
    expect(parsed.NODE_ENV).toBe("test");
  });

  it("supports comma-separated FRONTEND_ORIGIN values", () => {
    const parsed = parseEnv({
      ...VALID_ENV,
      FRONTEND_ORIGIN: "http://localhost:3000, https://studio.elegansevents.com",
    });
    expect(parsed.FRONTEND_ORIGIN).toEqual([
      "http://localhost:3000",
      "https://studio.elegansevents.com",
    ]);
  });

  it("fails fast when required Supabase or secret variables are missing", () => {
    expect(() =>
      parseEnv({
        ...VALID_ENV,
        SUPABASE_SERVICE_ROLE_KEY: undefined,
      }),
    ).toThrow(/SUPABASE_SERVICE_ROLE_KEY/);
  });

  it("rejects short INVITE_TOKEN_SECRET values", () => {
    expect(() =>
      parseEnv({
        ...VALID_ENV,
        INVITE_TOKEN_SECRET: "too-short",
      }),
    ).toThrow(/INVITE_TOKEN_SECRET/);
  });

  it("rejects non-postgres DATABASE_URL values", () => {
    expect(() =>
      parseEnv({
        ...VALID_ENV,
        DATABASE_URL: "mysql://root@localhost:3306/db",
      }),
    ).toThrow(/DATABASE_URL/);
  });

  it("fails fast in production when Turnstile, Redis, or disabled OpenAPI docs are missing", () => {
    expect(() =>
      parseEnv({
        ...VALID_ENV,
        NODE_ENV: "production",
        ENABLE_OPENAPI_DOCS: "true",
      }),
    ).toThrow(/TURNSTILE_SECRET_KEY/);

    const prod = parseEnv({
      ...VALID_ENV,
      NODE_ENV: "production",
      ENABLE_OPENAPI_DOCS: "false",
      TURNSTILE_SECRET_KEY: "prod-turnstile-secret",
      UPSTASH_REDIS_REST_URL: "https://redis.upstash.io",
      UPSTASH_REDIS_REST_TOKEN: "prod-upstash-token",
    });
    expect(prod.NODE_ENV).toBe("production");
    expect(prod.TRUSTED_PROXY_COUNT).toBe(1);
  });
});
