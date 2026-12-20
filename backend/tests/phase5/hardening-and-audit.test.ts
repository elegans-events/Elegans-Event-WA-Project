import {
  DEFAULT_ADMIN_PERMISSIONS,
  DEFAULT_COORDINATOR_PERMISSIONS,
  ERROR_CODES,
} from "@elegans/shared";
import { OpenAPIHono } from "@hono/zod-openapi";
import { PassThrough } from "node:stream";
import type { Logger } from "pino";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp } from "../../src/app.js";
import { parseEnv } from "../../src/env.js";
import { AppError } from "../../src/application/common/errors.js";
import type { AuthOpsAdapter } from "../../src/application/ports/auth.port.js";
import { createSupabasePaymentsService } from "../../src/application/services/finance/payments.service.js";
import { createSupabaseNotificationsService } from "../../src/application/services/platform/notifications.service.js";
import { type PublicAndGalleryService } from "../../src/application/services/platform/public.service.js";
import { createSupabaseSettingsService } from "../../src/application/services/staff/settings.service.js";
import { createErrorHandler } from "../../src/http/middleware/error-handler.js";
import { RATE_LIMIT_POLICIES } from "../../src/http/middleware/rate-limit.middleware.js";
import { createAuditLogsRouter } from "../../src/http/routes/audit-logs.routes.js";
import { createAuthRouter } from "../../src/http/routes/auth.routes.js";
import { createEnquiriesRouter } from "../../src/http/routes/enquiries.routes.js";
import { createEventsRouter } from "../../src/http/routes/events.routes.js";
import { createPublicRouter } from "../../src/http/routes/public.routes.js";
import { createTasksRouter } from "../../src/http/routes/tasks.routes.js";
import { createSupabaseAuthAdapter } from "../../src/infrastructure/auth/supabase-auth.adapter.js";
import type { DbConnection } from "../../src/infrastructure/db/pool.js";
import { invalidateStudioSettingsCache } from "../../src/infrastructure/db/studio-cache.js";
import type { TypedSupabaseClient } from "../../src/infrastructure/db/supabase.js";
import { createLogger, getLoggerRedactPaths } from "../../src/infrastructure/observability/logger.js";
import {
  createRateLimiterFromEnv,
  InMemoryRateLimiter,
  UpstashRedisRateLimiter,
} from "../../src/infrastructure/security/rate-limiter.js";
import type {
  AppBindings,
  AppDependencies,
  AuthContext,
  AuthServiceAdapter,
} from "../../src/types.js";

function makeEnv(
  overrides: Partial<Record<string, string>> = {},
): ReturnType<typeof parseEnv> {
  return parseEnv({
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
    ...overrides,
  });
}

const TEST_ENV = makeEnv();

function makeAuth(overrides: Partial<AuthContext> = {}): AuthContext {
  return {
    userId: "11111111-1111-4111-8111-111111111111",
    accessToken: "valid-token",
    staffCode: "STF-001",
    email: "ayesha@elegansevents.pk",
    fullName: "Ayesha Khan",
    specialtyTitle: "Executive Director",
    phone: null,
    avatarUrl: null,
    roleTier: "admin",
    status: "active",
    mustChangePassword: false,
    mfaEnabled: true,
    permissions: [...DEFAULT_ADMIN_PERMISSIONS],
    lastActiveAt: new Date().toISOString(),
    studio: {
      studioName: "Élégans Events",
      studioVersion: "v2.4",
      officeLabel: "Karachi · Luxury Events",
      defaultCurrency: "USD",
      timezone: "Asia/Karachi",
    },
    ...overrides,
  };
}

function makeCoordinatorAuth(): AuthContext {
  return makeAuth({
    userId: "22222222-2222-4222-8222-222222222222",
    accessToken: "coord-token",
    staffCode: "STF-002",
    email: "bilal@elegansevents.pk",
    fullName: "Bilal Coordinator",
    specialtyTitle: "Senior Coordinator",
    roleTier: "coordinator",
    permissions: [...DEFAULT_COORDINATOR_PERMISSIONS],
  });
}

function makeAuthAdapter(map: Record<string, AuthContext>): AuthServiceAdapter {
  return {
    verifyAccessToken: (token) => {
      const ctx = map[token];
      if (!ctx) return Promise.resolve(null);
      return Promise.resolve({
        userId: ctx.userId,
        email: ctx.email,
        mfaEnabled: ctx.mfaEnabled,
      });
    },
    loadAuthContext: ({ accessToken }) =>
      Promise.resolve(map[accessToken] ?? null),
  };
}

function makeSqlDb(
  handler: (sqlText: string, params: unknown[]) => unknown[] | Promise<unknown[]>,
): DbConnection {
  const resolveQuery = (
    parts: TemplateStringsArray,
    values: unknown[],
  ): { text: string; params: unknown[] } => {
    let text = "";
    const params: unknown[] = [];
    for (let i = 0; i < parts.length; i += 1) {
      text += parts[i] ?? "";
      if (i < values.length) {
        const val = values[i];
        if (
          val &&
          typeof val === "object" &&
          "__fragmentText" in val &&
          "__fragmentParams" in val
        ) {
          const frag = val as {
            __fragmentText: string;
            __fragmentParams: unknown[];
          };
          text += frag.__fragmentText;
          params.push(...frag.__fragmentParams);
        } else {
          text += "$?";
          params.push(val);
        }
      }
    }
    return { text, params };
  };

  const sqlFn = (parts: TemplateStringsArray, ...values: unknown[]) => {
    const resolved = resolveQuery(parts, values);
    const promise = Promise.resolve(handler(resolved.text, resolved.params));
    return Object.assign(promise, {
      __fragmentText: resolved.text,
      __fragmentParams: resolved.params,
    });
  };

  return {
    sql: sqlFn as unknown as DbConnection["sql"],
    db: {} as DbConnection["db"],
    close: () => Promise.resolve(),
  };
}

describe("Production Backend Hardening, Audit & Soft-Delete Suite", () => {
  beforeEach(() => {
    invalidateStudioSettingsCache();
  });

  afterEach(() => {
    invalidateStudioSettingsCache();
  });

  it("enforces per-email rate limit on POST /api/public/enquiries and ignores honeypot traps", async () => {
    const rateLimiter = new InMemoryRateLimiter();
    const submittedEmails: string[] = [];

    const mockService: PublicAndGalleryService = {
      submitPublicEnquiry: ({ input }) => {
        if (input.website && input.website.trim().length > 0) {
          return Promise.resolve({
            acceptedSilently: true,
            enquiryCode: "ENQ-RECEIVED",
            message: "Received",
          });
        }
        submittedEmails.push(input.email.toLowerCase());
        return Promise.resolve({
          acceptedSilently: false,
          enquiryCode: `ENQ-2026-00${submittedEmails.length}`,
          message: "Saved",
        });
      },
      listPublicGallery: () => Promise.resolve({ items: [] }),
      createGalleryUploadUrl: () =>
        Promise.reject(new Error("unused in test")),
      createGalleryItem: () => Promise.reject(new Error("unused in test")),
      deleteGalleryItem: () => Promise.reject(new Error("unused in test")),
    };

    const app = new OpenAPIHono<AppBindings>();
    app.onError(createErrorHandler(createLogger("silent", "test"), false));
    app.route(
      "/api/public",
      createPublicRouter(
        {
          env: TEST_ENV,
          logger: createLogger("silent", "test"),
          rateLimiter,
        },
        mockService,
      ),
    );

    const payloadBase = {
      fullName: "Hina Tariq",
      email: "Hina.Tariq@example.com",
      phone: "+92 300 1112233",
      eventType: "Wedding",
      message: "Looking for winter ballroom floral decor for 350 guests.",
    };

    // Bot hits honeypot repeatedly using victim's email: must not consume real user's email quota
    for (let i = 0; i < 2; i += 1) {
      const botRes = await app.request("/api/public/enquiries", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-forwarded-for": `198.51.100.${i + 1}`,
        },
        body: JSON.stringify({
          ...payloadBase,
          website: "https://spam-bot.invalid",
        }),
      });
      expect(botRes.status).toBe(202);
    }

    // Real submissions across rotating IPs still get all 3 email slots before hitting 429
    for (let i = 0; i < 3; i += 1) {
      const res = await app.request("/api/public/enquiries", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-forwarded-for": `203.0.113.${i + 10}`,
        },
        body: JSON.stringify(payloadBase),
      });
      expect(res.status).toBe(201);
    }

    const blocked = await app.request("/api/public/enquiries", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-forwarded-for": "203.0.113.99",
      },
      body: JSON.stringify({
        ...payloadBase,
        email: "  hina.tariq@example.com ",
      }),
    });
    expect(blocked.status).toBe(429);
    const body = await blocked.json();
    expect(body.error.code).toBe(ERROR_CODES.RATE_LIMIT_EXCEEDED);
  });

  it("enforces per-email rate limit on POST /api/auth/forgot-password across rotating IPs", async () => {
    const rateLimiter = new InMemoryRateLimiter();
    const resetCalls: string[] = [];

    const mockOps: AuthOpsAdapter = {
      findInviteByHash: () => Promise.resolve(null),
      completeFirstLogin: () => Promise.resolve(),
      acceptInvite: () => Promise.reject(new Error("unused")),
      sendPasswordReset: (email) => {
        resetCalls.push(email);
        return Promise.resolve();
      },
      revokeSessions: () => Promise.resolve(),
    };

    const app = new OpenAPIHono<AppBindings>();
    app.onError(createErrorHandler(createLogger("silent", "test"), false));
    app.route(
      "/api/auth",
      createAuthRouter(
        {
          env: TEST_ENV,
          logger: createLogger("silent", "test"),
          rateLimiter,
        },
        { ops: mockOps },
      ),
    );

    for (let i = 0; i < 5; i += 1) {
      const res = await app.request("/api/auth/forgot-password", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-forwarded-for": `192.0.2.${i + 1}`,
        },
        body: JSON.stringify({ email: "coordinator@elegansevents.pk" }),
      });
      expect(res.status).toBe(200);
    }

    const sixth = await app.request("/api/auth/forgot-password", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-forwarded-for": "192.0.2.250",
      },
      body: JSON.stringify({ email: "COORDINATOR@elegansevents.pk" }),
    });
    expect(sixth.status).toBe(429);
    const errBody = await sixth.json();
    expect(errBody.error.code).toBe(ERROR_CODES.RATE_LIMIT_EXCEEDED);
    expect(resetCalls).toHaveLength(5);
  });

  it("mounts global GENERAL_API limiter (120 req/min) on /api/* keyed by verified IP while keeping /health unthrottled", async () => {
    const limiter = new InMemoryRateLimiter();
    const deps: AppDependencies = {
      env: makeEnv({
        NODE_ENV: "production",
        ENABLE_OPENAPI_DOCS: "false",
        TURNSTILE_SECRET_KEY: "turnstile-prod-secret",
        UPSTASH_REDIS_REST_URL: "https://redis.upstash.io",
        UPSTASH_REDIS_REST_TOKEN: "upstash-prod-token",
      }),
      logger: createLogger("silent", "production"),
      rateLimiter: limiter,
      authService: makeAuthAdapter({
        "tok-alpha-12345678": makeAuth({ accessToken: "tok-alpha-12345678" }),
        "tok-beta-876543210": makeCoordinatorAuth(),
      }),
      checkSupabase: () => Promise.resolve({ ok: true, latencyMs: 1 }),
    };

    const app = createApp(deps);

    for (let i = 0; i < RATE_LIMIT_POLICIES.GENERAL_API.limit; i += 1) {
      const res = await app.request("/api/auth/me", {
        headers: {
          authorization: "Bearer tok-alpha-12345678",
          "x-forwarded-for": "203.0.113.5",
        },
      });
      expect(res.status).toBe(200);
    }

    // Rotating Bearer token from the same IP cannot bypass the pre-auth IP bucket
    const throttled = await app.request("/api/auth/me", {
      headers: {
        authorization: "Bearer tok-beta-876543210",
        "x-forwarded-for": "203.0.113.5",
      },
    });
    expect(throttled.status).toBe(429);
    expect(throttled.headers.get("X-RateLimit-Limit")).toBe("120");
    expect(throttled.headers.get("X-RateLimit-Remaining")).toBe("0");
    expect(Number(throttled.headers.get("Retry-After"))).toBeGreaterThanOrEqual(
      1,
    );

    // Different client IP still has its own clean bucket
    const otherIpUser = await app.request("/api/auth/me", {
      headers: {
        authorization: "Bearer tok-beta-876543210",
        "x-forwarded-for": "203.0.113.6",
      },
    });
    expect(otherIpUser.status).toBe(200);

    // Health check bypasses /api/* throttling
    const health = await app.request("/health", {
      headers: { "x-forwarded-for": "203.0.113.5" },
    });
    expect(health.status).toBe(200);
    expect(health.headers.get("Strict-Transport-Security")).toBe(
      "max-age=31536000; includeSubDomains",
    );
    expect(health.headers.get("Content-Security-Policy")).toBe(
      "default-src 'none'; frame-ancestors 'none'",
    );
    expect(health.headers.get("Cache-Control")).toBe("no-store");

    // OpenAPI + Docs hidden when NODE_ENV=production & ENABLE_OPENAPI_DOCS=false
    const docsHidden = await app.request("/docs");
    expect(docsHidden.status).toBe(404);
  });

  it("uses SQL fast path in auth adapter, caches studio_settings in prod, reflects suspension immediately, and invalidates on studio update", async () => {
    const prodEnv = makeEnv({
      NODE_ENV: "production",
      ENABLE_OPENAPI_DOCS: "false",
      TURNSTILE_SECRET_KEY: "turnstile-prod-secret",
      UPSTASH_REDIS_REST_URL: "https://redis.upstash.io",
      UPSTASH_REDIS_REST_TOKEN: "upstash-prod-token",
    });
    let staffStatus: "active" | "suspended" = "active";
    let studioNameInDb = "Élégans Events";
    let staffQueryCount = 0;
    let studioQueryCount = 0;

    const dbConnection = makeSqlDb((sqlText) => {
      if (sqlText.includes("FROM public.staff_profiles sp")) {
        staffQueryCount += 1;
        return [
          {
            id: "11111111-1111-4111-8111-111111111111",
            staff_code: "STF-001",
            email: "ayesha@elegansevents.pk",
            full_name: "Ayesha Khan",
            specialty_title: "Director",
            phone: null,
            avatar_url: null,
            role_tier: "admin",
            status: staffStatus,
            must_change_password: false,
            last_active_at: new Date("2026-12-06T00:00:00Z"),
            permission_keys: ["staff.manage", "audit.read"],
          },
        ];
      }
      if (sqlText.includes("FROM public.studio_settings")) {
        studioQueryCount += 1;
        return [
          {
            studio_name: studioNameInDb,
            studio_version: "v2.4",
            office_label: "Karachi · Luxury Events",
            default_currency: "PKR",
            timezone: "Asia/Karachi",
          },
        ];
      }
      return [];
    });

    const mockAdminSupabase = {
      from: (table: string) => {
        if (table === "studio_settings") {
          const studioRow = {
            id: "99999999-9999-4999-8999-999999999999",
            singleton_key: true,
            studio_name: studioNameInDb,
            studio_version: "v2.4",
            office_label: "Karachi · Luxury Events",
            default_currency: "PKR" as const,
            timezone: "Asia/Karachi",
            support_email: "support@elegansevents.pk",
            concierge_email: "concierge@elegansevents.pk",
            created_at: "2026-01-01T00:00:00Z",
            updated_at: "2026-12-06T00:00:00Z",
          };
          const chain = {
            select: () => chain,
            update: (payload: Record<string, unknown>) => {
              if (typeof payload.studio_name === "string") {
                studioNameInDb = payload.studio_name;
              }
              return {
                eq: () => ({
                  select: () => ({
                    single: () =>
                      Promise.resolve({
                        data: { ...studioRow, studio_name: studioNameInDb },
                        error: null,
                      }),
                  }),
                }),
              };
            },
            eq: () => chain,
            single: () => Promise.resolve({ data: studioRow, error: null }),
          };
          return chain;
        }
        return {
          insert: () => Promise.resolve({ error: null }),
        };
      },
    } as unknown as TypedSupabaseClient;

    const adapter = createSupabaseAuthAdapter({
      env: prodEnv,
      logger: createLogger("silent", "production"),
      adminSupabase: mockAdminSupabase,
      dbConnection,
    });

    // First call queries staff + studio
    const first = await adapter.loadAuthContext({
      userId: "11111111-1111-4111-8111-111111111111",
      accessToken: "t1",
      mfaEnabled: true,
    });
    expect(first?.studio.studioName).toBe("Élégans Events");
    expect(first?.studio.defaultCurrency).toBe("PKR");
    expect(typeof first?.lastActiveAt).toBe("string");
    expect(staffQueryCount).toBe(1);
    expect(studioQueryCount).toBe(1);

    // Second call uses studio cache, still checks live staff status
    staffStatus = "suspended";
    const second = await adapter.loadAuthContext({
      userId: "11111111-1111-4111-8111-111111111111",
      accessToken: "t1",
      mfaEnabled: true,
    });
    expect(second?.status).toBe("suspended");
    expect(staffQueryCount).toBe(2);
    expect(studioQueryCount).toBe(1);

    // Updating studio settings invalidates cached studio metadata immediately
    const settingsSvc = createSupabaseSettingsService({
      env: prodEnv,
      logger: createLogger("silent", "production"),
      adminSupabase: mockAdminSupabase,
    });
    await settingsSvc.updateStudioSettings({
      actor: makeAuth(),
      input: { studioName: "Élégans Atelier" },
      requestMeta: { ip: "127.0.0.1", userAgent: null, requestId: "req-1" },
    });

    staffStatus = "active";
    const third = await adapter.loadAuthContext({
      userId: "11111111-1111-4111-8111-111111111111",
      accessToken: "t1",
      mfaEnabled: true,
    });
    expect(studioQueryCount).toBe(2);
    expect(third?.studio.studioName).toBe("Élégans Atelier");
  });

  it("logs 5xx AppError via logger.error while keeping 4xx AppError clean", async () => {
    const spyError = vi.fn();
    const mockLogger = {
      error: spyError,
      warn: vi.fn(),
      info: vi.fn(),
      debug: vi.fn(),
    } as unknown as Logger;

    const app = new OpenAPIHono<AppBindings>();
    app.onError(createErrorHandler(mockLogger, true));
    app.get("/client-err", () => {
      throw new AppError({
        code: ERROR_CODES.VALIDATION_ERROR,
        status: 400,
        message: "Bad request payload",
      });
    });
    app.get("/server-err", () => {
      throw new AppError({
        code: ERROR_CODES.INTERNAL_ERROR,
        status: 500,
        message: "Database write failure",
        cause: new Error("connection reset"),
      });
    });

    const res400 = await app.request("/client-err");
    expect(res400.status).toBe(400);
    expect(spyError).not.toHaveBeenCalled();

    const res500 = await app.request("/server-err");
    expect(res500.status).toBe(500);
    expect(spyError).toHaveBeenCalledTimes(1);
  });

  it("enforces Admin-only RBAC and SQL filtering on GET /api/audit-logs", async () => {
    const adminAuth = makeAuth();
    const coordAuth = makeCoordinatorAuth();
    let capturedSql = "";
    let capturedParams: unknown[] = [];

    const dbConnection = makeSqlDb((sqlText, params) => {
      if (sqlText.includes("COUNT(*)::int AS total")) {
        capturedSql = sqlText;
        capturedParams = params;
        return [{ total: 1 }];
      }
      if (sqlText.includes("FROM public.audit_logs al")) {
        return [
          {
            id: "aaaa0000-0000-4000-8000-000000000001",
            actor_id: adminAuth.userId,
            actor_name: adminAuth.fullName,
            actor_email: adminAuth.email,
            actor_staff_code: adminAuth.staffCode,
            action: "event.soft_deleted",
            target_type: "events",
            target_id: "bbbb0000-0000-4000-8000-000000000001",
            metadata: { releasedAssignmentCount: 2 },
            ip_address: "127.0.0.1",
            user_agent: "Vitest",
            request_id: "req-audit-1",
            created_at: new Date("2026-12-06T01:00:00Z"),
          },
        ];
      }
      return [];
    });

    const app = new OpenAPIHono<AppBindings>();
    app.onError(createErrorHandler(createLogger("silent", "test"), false));
    app.route(
      "/api/audit-logs",
      createAuditLogsRouter({
        env: TEST_ENV,
        logger: createLogger("silent", "test"),
        dbConnection,
        authService: makeAuthAdapter({
          [adminAuth.accessToken]: adminAuth,
          [coordAuth.accessToken]: coordAuth,
        }),
      }),
    );

    const forbidden = await app.request("/api/audit-logs", {
      headers: { authorization: `Bearer ${coordAuth.accessToken}` },
    });
    expect(forbidden.status).toBe(403);
    const forbiddenJson = await forbidden.json();
    expect(forbiddenJson.error.code).toBe(ERROR_CODES.FORBIDDEN_ROLE);

    const okRes = await app.request(
      `/api/audit-logs?action=event.soft_deleted&targetType=events&dateFrom=2026-12-01&dateTo=2026-12-07&search=released`,
      {
        headers: { authorization: `Bearer ${adminAuth.accessToken}` },
      },
    );
    expect(okRes.status).toBe(200);
    const okJson = await okRes.json();
    expect(okJson.meta.total).toBe(1);
    expect(okJson.items[0].actorStaffCode).toBe("STF-001");
    expect(okJson.items[0].metadata.releasedAssignmentCount).toBe(2);
    expect(capturedSql).toContain("al.action =");
    expect(capturedSql).toContain("al.target_type =");
    expect(capturedParams).toContain("event.soft_deleted");
    expect(capturedParams).toContain("events");
  });

  it("enforces Admin-only DELETE soft-deletes across enquiries (409 on converted), events (releasing shift slots), and tasks", async () => {
    const adminAuth = makeAuth();
    const coordAuth = makeCoordinatorAuth();
    const updates: Array<{ table: string; payload: Record<string, unknown> }> = [];
    const inserts: Array<{ table: string; payload: Record<string, unknown> }> = [];

    const unconvertedId = "cccc0000-0000-4000-8000-000000000001";
    const convertedId = "cccc0000-0000-4000-8000-000000000002";
    const eventId = "dddd0000-0000-4000-8000-000000000001";
    const taskId = "eeee0000-0000-4000-8000-000000000001";

    const mockAdmin = {
      from: (table: string) => {
        if (table === "enquiries") {
          let selectedId = "";
          return {
            select: () => ({
              eq: (_c: string, val: string) => {
                selectedId = val;
                return {
                  is: () => ({
                    maybeSingle: () => {
                      if (selectedId === unconvertedId) {
                        return Promise.resolve({
                          data: {
                            id: unconvertedId,
                            enquiry_code: "ENQ-2026-901",
                            converted_booking_id: null,
                          },
                          error: null,
                        });
                      }
                      if (selectedId === convertedId) {
                        return Promise.resolve({
                          data: {
                            id: convertedId,
                            enquiry_code: "ENQ-2026-902",
                            converted_booking_id:
                              "ffff0000-0000-4000-8000-000000000001",
                          },
                          error: null,
                        });
                      }
                      return Promise.resolve({ data: null, error: null });
                    },
                  }),
                };
              },
            }),
            update: (payload: Record<string, unknown>) => {
              updates.push({ table, payload });
              return {
                eq: () => ({
                  is: () => Promise.resolve({ error: null }),
                }),
              };
            },
          };
        }

        if (table === "events") {
          return {
            select: () => ({
              eq: () => ({
                is: () => ({
                  maybeSingle: () =>
                    Promise.resolve({
                      data: { id: eventId, event_code: "EVT-2026-777" },
                      error: null,
                    }),
                }),
              }),
            }),
            update: (payload: Record<string, unknown>) => {
              updates.push({ table, payload });
              return {
                eq: () => ({
                  is: () => Promise.resolve({ error: null }),
                }),
              };
            },
          };
        }

        if (table === "staff_assignments") {
          return {
            update: (payload: Record<string, unknown>) => {
              updates.push({ table, payload });
              return {
                eq: () => ({
                  is: () => ({
                    select: () =>
                      Promise.resolve({
                        data: [{ id: "assign-1" }, { id: "assign-2" }],
                        error: null,
                      }),
                  }),
                }),
              };
            },
          };
        }

        if (table === "tasks") {
          return {
            select: () => ({
              eq: () => ({
                is: () => ({
                  maybeSingle: () =>
                    Promise.resolve({
                      data: {
                        id: taskId,
                        task_code: "TSK-9001",
                        status: "pending",
                        event_id: eventId,
                      },
                      error: null,
                    }),
                }),
              }),
            }),
            update: (payload: Record<string, unknown>) => {
              updates.push({ table, payload });
              return {
                eq: () => ({
                  is: () => {
                    const base = Promise.resolve({ error: null });
                    return Object.assign(base, {
                      select: () =>
                        Promise.resolve({
                          data: [{ id: "child-task-1" }],
                          error: null,
                        }),
                    });
                  },
                }),
              };
            },
          };
        }

        return {
          insert: (payload: Record<string, unknown>) => {
            inserts.push({ table, payload });
            return Promise.resolve({ error: null });
          },
        };
      },
    } as unknown as TypedSupabaseClient;

    const app = createApp({
      env: TEST_ENV,
      logger: createLogger("silent", "test"),
      adminSupabase: mockAdmin,
      authService: makeAuthAdapter({
        [adminAuth.accessToken]: adminAuth,
        [coordAuth.accessToken]: coordAuth,
      }),
    });

    // Replace routers explicitly? No, createApp wires our exact adminSupabase + authService!
    // Coordinator is blocked from all three DELETE endpoints
    expect(
      (
        await app.request(`/api/enquiries/${unconvertedId}`, {
          method: "DELETE",
          headers: { authorization: `Bearer ${coordAuth.accessToken}` },
        })
      ).status,
    ).toBe(403);
    expect(
      (
        await app.request(`/api/events/${eventId}`, {
          method: "DELETE",
          headers: { authorization: `Bearer ${coordAuth.accessToken}` },
        })
      ).status,
    ).toBe(403);
    expect(
      (
        await app.request(`/api/tasks/${taskId}`, {
          method: "DELETE",
          headers: { authorization: `Bearer ${coordAuth.accessToken}` },
        })
      ).status,
    ).toBe(403);

    // Converted enquiry cannot be deleted (409)
    const convRes = await app.request(`/api/enquiries/${convertedId}`, {
      method: "DELETE",
      headers: { authorization: `Bearer ${adminAuth.accessToken}` },
    });
    expect(convRes.status).toBe(409);

    // Unconverted enquiry soft-deletes cleanly
    const enqDel = await app.request(`/api/enquiries/${unconvertedId}`, {
      method: "DELETE",
      headers: { authorization: `Bearer ${adminAuth.accessToken}` },
    });
    expect(enqDel.status).toBe(200);

    // Event soft-deletes event + child tasks + staff_assignments
    const evDel = await app.request(`/api/events/${eventId}`, {
      method: "DELETE",
      headers: { authorization: `Bearer ${adminAuth.accessToken}` },
    });
    expect(evDel.status).toBe(200);
    expect(updates.some((u) => u.table === "staff_assignments")).toBe(true);
    expect(
      updates.filter((u) => u.table === "tasks").length,
    ).toBeGreaterThanOrEqual(1);

    // Task soft-deletes and logs task_logs + audit_logs
    const taskDel = await app.request(`/api/tasks/${taskId}`, {
      method: "DELETE",
      headers: { authorization: `Bearer ${adminAuth.accessToken}` },
    });
    expect(taskDel.status).toBe(200);
    expect(inserts.some((i) => i.table === "task_logs")).toBe(true);
    expect(
      inserts.filter((i) => i.table === "audit_logs").map((i) => i.payload.action),
    ).toEqual([
      "enquiry.soft_deleted",
      "event.soft_deleted",
      "task.soft_deleted",
    ]);

    // Sanity check routers exist cleanly via direct constructors as well
    expect(
      createEnquiriesRouter({
        env: TEST_ENV,
        logger: createLogger("silent", "test"),
      }),
    ).toBeDefined();
    expect(
      createEventsRouter({
        env: TEST_ENV,
        logger: createLogger("silent", "test"),
      }),
    ).toBeDefined();
    expect(
      createTasksRouter({
        env: TEST_ENV,
        logger: createLogger("silent", "test"),
      }),
    ).toBeDefined();
  });

  it("pushes notification unread counts and status filters down to Postgres when .range() is supported", async () => {
    const actor = makeCoordinatorAuth();
    const seenEqs: Array<[string, unknown]> = [];
    const seenRanges: Array<[number, number]> = [];

    const mockUserSupabase = {
      from: (table: string) => {
        if (table !== "notifications") {
          return {
            select: () => ({
              in: () => ({
                is: () => Promise.resolve({ data: [], error: null }),
              }),
            }),
          };
        }
        let isHeadCount = false;
        const chain = {
          select: (_cols: string, opts?: { count?: string; head?: boolean }) => {
            isHeadCount = Boolean(opts?.head);
            return chain;
          },
          eq: (col: string, val: unknown) => {
            seenEqs.push([col, val]);
            return chain;
          },
          order: () => chain,
          range: (from: number, to: number) => {
            seenRanges.push([from, to]);
            return Promise.resolve({
              data: [
                {
                  id: "n1000000-0000-4000-8000-000000000001",
                  recipient_id: actor.userId,
                  actor_id: null,
                  category: "task_assigned",
                  title: "Unread Task",
                  body: "Review floral setup.",
                  target_type: null,
                  target_id: null,
                  target_code: null,
                  is_read: false,
                  read_at: null,
                  created_at: "2026-12-06T00:00:00Z",
                },
              ],
              count: 4,
              error: null,
            });
          },
          then: (
            resolve: (v: { data: unknown[]; count: number; error: null }) => void,
          ) => resolve({ data: [], count: isHeadCount ? 4 : 1, error: null }),
        };
        return chain;
      },
    } as unknown as TypedSupabaseClient;

    const svc = createSupabaseNotificationsService();
    const res = await svc.listNotifications({
      query: { page: 2, pageSize: 10, filter: "unread" },
      actor,
      userSupabase: mockUserSupabase,
    });

    expect(res.unreadCount).toBe(4);
    expect(res.meta.total).toBe(4);
    expect(res.meta.page).toBe(2);
    expect(seenEqs).toContainEqual(["is_read", false]);
    expect(seenRanges).toContainEqual([10, 19]);
  });

  it("pushes payment filtering, total counts, and currency aggregation into SQL fast path", async () => {
    const seenQueries: string[] = [];
    const dbConnection = makeSqlDb((sqlText) => {
      seenQueries.push(sqlText);
      if (sqlText.includes("GROUP BY p.currency")) {
        return [{ currency: "PKR", row_count: 1, net_total: "250000.00" }];
      }
      if (sqlText.includes("FROM public.payments p")) {
        return [
          {
            id: "p1000000-0000-4000-8000-000000000001",
            payment_code: "PAY-2041",
            receipt_code: "RCT-2041",
            booking_id: "b1000000-0000-4000-8000-000000000001",
            booking_code: "BK-2026-084",
            booking_title: "Walima Gala",
            event_id: null,
            event_code: null,
            event_title: null,
            client_id: "c1000000-0000-4000-8000-000000000001",
            client_name: "Zara Ahmed",
            payment_type: "deposit",
            currency: "PKR",
            amount: "250000.00",
            payment_date: "2026-12-01",
            payment_method: "bank_transfer",
            reference_number: "TX-8891",
            notes: null,
            recorded_by: "11111111-1111-4111-8111-111111111111",
            recorded_by_name: "Ayesha Khan",
            created_at: new Date("2026-12-01T10:00:00Z"),
            updated_at: new Date("2026-12-01T10:00:00Z"),
          },
        ];
      }
      if (sqlText.includes("FROM public.studio_settings")) {
        return [{ default_currency: "PKR" }];
      }
      return [];
    });

    const svc = createSupabasePaymentsService({
      env: TEST_ENV,
      logger: createLogger("silent", "test"),
      adminSupabase: {} as TypedSupabaseClient,
      dbConnection,
    });

    const res = await svc.listPayments({
      page: 1,
      pageSize: 20,
      paymentMethod: "bank_transfer",
      paymentType: "deposit",
      clientSearch: "Zara",
    });

    expect(res.meta.total).toBe(1);
    expect(res.filteredTotal).toBe("250000.00");
    expect(res.filteredTotalsByCurrency).toEqual({ PKR: "250000.00" });
    expect(res.items[0]?.paymentCode).toBe("PAY-2041");
    expect(seenQueries.some((q) => q.includes("c.full_name ILIKE"))).toBe(true);
  });

  it("exposes bearerAuth OpenAPI security scheme and Scalar /docs UI with compatible CSP", async () => {
    const app = createApp({
      env: makeEnv({ NODE_ENV: "development", ENABLE_OPENAPI_DOCS: "true" }),
      logger: createLogger("silent", "development"),
    });

    const specRes = await app.request("/openapi.json");
    expect(specRes.status).toBe(200);
    const spec = (await specRes.json()) as {
      components?: { securitySchemes?: Record<string, unknown> };
      security?: Array<Record<string, unknown>>;
      paths: Record<string, Record<string, unknown>>;
    };

    expect(spec.components?.securitySchemes?.bearerAuth).toMatchObject({
      type: "http",
      scheme: "bearer",
      bearerFormat: "JWT",
    });
    expect(spec.security).toEqual([{ bearerAuth: [] }]);
    expect(spec.paths["/api/audit-logs"]?.get).toBeDefined();
    expect(spec.paths["/api/enquiries/{id}"]?.delete).toBeDefined();
    expect(spec.paths["/api/events/{id}"]?.delete).toBeDefined();
    expect(spec.paths["/api/tasks/{id}"]?.delete).toBeDefined();

    const docsRes = await app.request("/docs");
    expect(docsRes.status).toBe(200);
    expect(docsRes.headers.get("content-type")).toContain("text/html");
    expect(docsRes.headers.get("Content-Security-Policy")).toContain(
      "https://cdn.jsdelivr.net",
    );
    const html = await docsRes.text();
    expect(html).toContain("@scalar/api-reference");
    expect(html).toContain("/openapi.json");
  });

  it("redacts email fields in production pino logs", () => {
    const prodPaths = getLoggerRedactPaths("production");
    expect(prodPaths).toContain("email");
    expect(prodPaths).toContain("contact_email");
    expect(prodPaths).toContain("contactEmail");
    expect(prodPaths).toContain("*.email");
    expect(prodPaths).toContain("*.contact_email");
    expect(prodPaths).toContain("*.contactEmail");
    expect(prodPaths).toContain("*.*.email");
    expect(prodPaths).toContain("*.*.contact_email");
    expect(prodPaths).toContain("*.*.contactEmail");
    expect(prodPaths).toContain("req.body.email");

    const devPaths = getLoggerRedactPaths("development");
    expect(devPaths).not.toContain("email");
    expect(devPaths).not.toContain("*.email");

    const chunks: string[] = [];
    const stream = new PassThrough();
    stream.on("data", (chunk: Buffer) => {
      chunks.push(chunk.toString("utf8"));
    });

    const prodLogger = createLogger("info", "production", stream);
    prodLogger.info(
      {
        email: "top@example.com",
        user: { email: "nested@example.com" },
        payload: { body: { email: "deep@example.com" } },
      },
      "audit test",
    );

    const parsed = JSON.parse(chunks.join("")) as {
      email: string;
      user: { email: string };
      payload: { body: { email: string } };
    };
    expect(parsed.email).toBe("[REDACTED]");
    expect(parsed.user.email).toBe("[REDACTED]");
    expect(parsed.payload.body.email).toBe("[REDACTED]");
  });

  it("uses Upstash/Redis REST store when RATE_LIMIT_REDIS_URL is configured", async () => {
    const limiter = createRateLimiterFromEnv(
      makeEnv({ RATE_LIMIT_REDIS_URL: "https://redis.upstash.invalid/token123" }),
    );
    expect(limiter).not.toBeInstanceOf(InMemoryRateLimiter);
    expect(limiter).toBeInstanceOf(UpstashRedisRateLimiter);

    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(
        new Response(JSON.stringify([{ result: 1 }, { result: -1 }]), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify([{ result: 1 }]), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify([{ result: 4 }, { result: 45_000 }]), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
      );

    try {
      const first = await limiter.consume("public_enquiry_email:a@b.com", 3, 60_000);
      expect(first.allowed).toBe(true);
      expect(first.remaining).toBe(2);

      const fourth = await limiter.consume("public_enquiry_email:a@b.com", 3, 60_000);
      expect(fourth.allowed).toBe(false);
      expect(fourth.remaining).toBe(0);
      expect(fourth.retryAfterSeconds).toBe(45);
      expect(fetchSpy).toHaveBeenCalledTimes(3);

      // Verify pttlEntry.error triggers fallback without logging raw email
      const warnMessages: Array<{ obj: unknown; msg: string }> = [];
      const mockLogger = {
        warn: (obj: unknown, msg: string) => {
          warnMessages.push({ obj, msg });
        },
      } as unknown as Logger;
      const limiterWithLogger = createRateLimiterFromEnv(
        makeEnv({ RATE_LIMIT_REDIS_URL: "https://redis.upstash.invalid/tok%2B123" }),
        mockLogger,
      );
      fetchSpy.mockResolvedValueOnce(
        new Response(
          JSON.stringify([{ result: 1 }, { error: "ERR pttl failure" }]),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
      );
      const fallbackRes = await limiterWithLogger.consume(
        "public_enquiry_email:secret@example.com",
        3,
        60_000,
      );
      expect(fallbackRes.allowed).toBe(true);
      expect(warnMessages).toHaveLength(1);
      expect(JSON.stringify(warnMessages[0])).not.toContain("secret@example.com");
      expect(warnMessages[0]?.obj).toMatchObject({
        policy: "public_enquiry_email",
      });
    } finally {
      fetchSpy.mockRestore();
    }
  });
});
