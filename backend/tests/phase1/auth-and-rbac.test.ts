import {
  DEFAULT_ADMIN_PERMISSIONS,
  DEFAULT_COORDINATOR_PERMISSIONS,
  ERROR_CODES,
  PERMISSIONS,
} from "@elegans/shared";
import { OpenAPIHono } from "@hono/zod-openapi";
import { describe, expect, it } from "vitest";
import { createApp } from "../../src/app.js";
import { parseEnv } from "../../src/env.js";
import type {
  AuthOpsAdapter,
  InviteRecord,
} from "../../src/application/ports/auth.port.js";
import { createAuthMiddleware } from "../../src/http/middleware/auth.middleware.js";
import {
  createIdempotencyMiddleware,
} from "../../src/http/middleware/idempotency.middleware.js";
import { requireAdmin, requirePermission } from "../../src/http/middleware/rbac.middleware.js";
import { createAuthRouter } from "../../src/http/routes/auth.routes.js";
import { createLogger } from "../../src/infrastructure/observability/logger.js";
import { InMemoryIdempotencyStore } from "../../src/infrastructure/security/idempotency-store.js";
import { InMemoryRateLimiter } from "../../src/infrastructure/security/rate-limiter.js";
import { hashInviteToken } from "../../src/infrastructure/security/tokens.js";
import type {
  AppBindings,
  AuthContext,
  AuthServiceAdapter,
} from "../../src/types.js";

const TEST_ENV = parseEnv({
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

function makeAuthContext(overrides: Partial<AuthContext> = {}): AuthContext {
  return {
    userId: "11111111-1111-4111-8111-111111111111",
    accessToken: "valid-token",
    staffCode: "STF-001",
    email: "ayesha@elegansevents.pk",
    fullName: "Ayesha Khan",
    specialtyTitle: "Executive & Creative Direction",
    phone: "+92 300 8214490",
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

function buildAuthStub(usersByToken: Record<string, AuthContext>): AuthServiceAdapter {
  return {
    verifyAccessToken: (token) => {
      const ctx = usersByToken[token];
      if (!ctx) return Promise.resolve(null);
      return Promise.resolve({
        userId: ctx.userId,
        email: ctx.email,
        mfaEnabled: ctx.mfaEnabled,
      });
    },
    loadAuthContext: ({ accessToken }) => {
      return Promise.resolve(usersByToken[accessToken] ?? null);
    },
    touchLastActive: () => Promise.resolve(),
  };
}

describe("Phase 1 Auth Middleware, RBAC Guards, Invite Lifecycle & Idempotency", () => {
  it("enforces JWT authentication, active status, must_change_password gate, and RBAC boundaries", async () => {
    const adminCtx = makeAuthContext();
    const coordCtx = makeAuthContext({
      userId: "22222222-2222-4222-8222-222222222222",
      accessToken: "coord-token",
      staffCode: "STF-002",
      email: "sana@elegansevents.pk",
      fullName: "Sana Ahmed",
      roleTier: "coordinator",
      permissions: [...DEFAULT_COORDINATOR_PERMISSIONS],
    });
    const suspendedCtx = makeAuthContext({
      userId: "33333333-3333-4333-8333-333333333333",
      accessToken: "suspended-token",
      status: "suspended",
    });
    const firstLoginCtx = makeAuthContext({
      userId: "44444444-4444-4444-8444-444444444444",
      accessToken: "first-login-token",
      mustChangePassword: true,
    });

    const authService = buildAuthStub({
      "admin-token": adminCtx,
      "coord-token": coordCtx,
      "suspended-token": suspendedCtx,
      "first-login-token": firstLoginCtx,
    });

    const deps = {
      env: TEST_ENV,
      logger: createLogger("silent", "test"),
      authService,
    };

    const app = createApp(deps);

    const protectedRoutes = new OpenAPIHono<AppBindings>();
    protectedRoutes.use("*", createAuthMiddleware(deps));
    protectedRoutes.get("/admin-only", requireAdmin(), (c) =>
      c.json({ ok: true }, 200),
    );
    protectedRoutes.get(
      "/coord-tasks",
      requirePermission(PERMISSIONS.TASK_READ_OWN),
      (c) => c.json({ ok: true }, 200),
    );
    protectedRoutes.get(
      "/payments",
      requirePermission(PERMISSIONS.PAYMENT_RECORD),
      (c) => c.json({ ok: true }, 200),
    );
    app.route("/api/test-protected", protectedRoutes);

    // 1. Missing bearer token -> 401
    const unauth = await app.request("/api/auth/me");
    expect(unauth.status).toBe(401);
    expect((await unauth.json()).error.code).toBe(ERROR_CODES.UNAUTHENTICATED);

    // 2. Suspended user -> 403 ACCOUNT_INACTIVE
    const suspendedRes = await app.request("/api/auth/me", {
      headers: { Authorization: "Bearer suspended-token" },
    });
    expect(suspendedRes.status).toBe(403);
    expect((await suspendedRes.json()).error.code).toBe(
      ERROR_CODES.ACCOUNT_INACTIVE,
    );

    // 3. must_change_password user -> allowed on /api/auth/me, blocked on workspace routes
    const meFirst = await app.request("/api/auth/me", {
      headers: { Authorization: "Bearer first-login-token" },
    });
    expect(meFirst.status).toBe(200);
    expect((await meFirst.json()).mustChangePassword).toBe(true);

    const blockedFirst = await app.request("/api/test-protected/coord-tasks", {
      headers: { Authorization: "Bearer first-login-token" },
    });
    expect(blockedFirst.status).toBe(403);
    expect((await blockedFirst.json()).error.code).toBe(
      ERROR_CODES.PASSWORD_CHANGE_REQUIRED,
    );

    // 4. Coordinator vs Admin RBAC checks
    const coordForbidden = await app.request("/api/test-protected/admin-only", {
      headers: { Authorization: "Bearer coord-token" },
    });
    expect(coordForbidden.status).toBe(403);
    expect((await coordForbidden.json()).error.code).toBe(
      ERROR_CODES.FORBIDDEN_ROLE,
    );

    const coordPayments = await app.request("/api/test-protected/payments", {
      headers: { Authorization: "Bearer coord-token" },
    });
    expect(coordPayments.status).toBe(403);

    const coordTasks = await app.request("/api/test-protected/coord-tasks", {
      headers: { Authorization: "Bearer coord-token" },
    });
    expect(coordTasks.status).toBe(200);

    const adminAllowed = await app.request("/api/test-protected/admin-only", {
      headers: { Authorization: "Bearer admin-token" },
    });
    expect(adminAllowed.status).toBe(200);
  });

  it("handles invite token verification, expired/revoked/used states, acceptance, and forgot-password rate limiting", async () => {
    const validRaw = "valid_invite_token_with_plenty_of_entropy_1234";
    const expiredRaw = "expired_invite_token_with_plenty_of_entropy_12";
    const usedRaw = "used_invite_token_with_plenty_of_entropy_12345";
    const revokedRaw = "revoked_invite_token_with_plenty_of_entropy_12";

    const invites = new Map<string, InviteRecord>([
      [
        hashInviteToken(validRaw, TEST_ENV.INVITE_TOKEN_SECRET),
        {
          id: "inv-1",
          email: "daniyal.mir@elegansevents.pk",
          fullName: "Daniyal Mir",
          specialtyTitle: "On-Site Hospitality & Logistics",
          roleTier: "coordinator",
          staffProfileId: null,
          expiresAt: new Date(Date.now() + 3600_000).toISOString(),
          acceptedAt: null,
          revokedAt: null,
        },
      ],
      [
        hashInviteToken(expiredRaw, TEST_ENV.INVITE_TOKEN_SECRET),
        {
          id: "inv-2",
          email: "expired@elegansevents.pk",
          fullName: "Expired User",
          specialtyTitle: "Coordinator",
          roleTier: "coordinator",
          staffProfileId: null,
          expiresAt: new Date(Date.now() - 3600_000).toISOString(),
          acceptedAt: null,
          revokedAt: null,
        },
      ],
      [
        hashInviteToken(usedRaw, TEST_ENV.INVITE_TOKEN_SECRET),
        {
          id: "inv-3",
          email: "used@elegansevents.pk",
          fullName: "Used User",
          specialtyTitle: "Coordinator",
          roleTier: "coordinator",
          staffProfileId: "55555555-5555-4555-8555-555555555555",
          expiresAt: new Date(Date.now() + 3600_000).toISOString(),
          acceptedAt: new Date().toISOString(),
          revokedAt: null,
        },
      ],
      [
        hashInviteToken(revokedRaw, TEST_ENV.INVITE_TOKEN_SECRET),
        {
          id: "inv-4",
          email: "revoked@elegansevents.pk",
          fullName: "Revoked User",
          specialtyTitle: "Coordinator",
          roleTier: "coordinator",
          staffProfileId: null,
          expiresAt: new Date(Date.now() + 3600_000).toISOString(),
          acceptedAt: null,
          revokedAt: new Date().toISOString(),
        },
      ],
    ]);

    let completedFirstLoginUserId: string | null = null;
    const ops: AuthOpsAdapter = {
      findInviteByHash: (hash) => Promise.resolve(invites.get(hash) ?? null),
      completeFirstLogin: ({ userId }) => {
        completedFirstLoginUserId = userId;
        return Promise.resolve();
      },
      acceptInvite: ({ invite }) => {
        invite.acceptedAt = new Date().toISOString();
        return Promise.resolve({
          userId: "66666666-6666-4666-8666-666666666666",
        });
      },
      sendPasswordReset: () => Promise.resolve(),
      revokeSessions: () => Promise.resolve(),
    };

    const firstLoginCtx = makeAuthContext({
      userId: "44444444-4444-4444-8444-444444444444",
      accessToken: "first-login-token",
      mustChangePassword: true,
    });
    const deps = {
      env: TEST_ENV,
      logger: createLogger("silent", "test"),
      rateLimiter: new InMemoryRateLimiter(),
      authService: buildAuthStub({ "first-login-token": firstLoginCtx }),
    };

    const app = createApp(deps);
    app.route("/api/v2-auth", createAuthRouter(deps, { ops }));

    // 1. Valid invite preview masks email
    const validRes = await app.request(`/api/v2-auth/invite/${validRaw}`);
    expect(validRes.status).toBe(200);
    const validJson = await validRes.json();
    expect(validJson.emailMasked).toBe("da***@elegansevents.pk");
    expect(validJson.fullName).toBe("Daniyal Mir");

    // 2. Expired / Used / Revoked / Invalid
    expect((await app.request(`/api/v2-auth/invite/${expiredRaw}`)).status).toBe(410);
    expect((await app.request(`/api/v2-auth/invite/${usedRaw}`)).status).toBe(410);
    expect((await app.request(`/api/v2-auth/invite/${revokedRaw}`)).status).toBe(410);
    expect((await app.request("/api/v2-auth/invite/unknown_token_12345")).status).toBe(404);

    // 3. Accept invite enforces password policy -> 422 on weak password
    const weakAccept = await app.request("/api/v2-auth/accept-invite", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        token: validRaw,
        newPassword: "weak",
        confirmPassword: "weak",
      }),
    });
    expect(weakAccept.status).toBe(422);

    // 4. Accept invite succeeds -> 201, and replay returns 410 INVITE_ALREADY_USED
    const okAccept = await app.request("/api/v2-auth/accept-invite", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        token: validRaw,
        newPassword: "Elegans@2026",
        confirmPassword: "Elegans@2026",
      }),
    });
    expect(okAccept.status).toBe(201);

    const replayAccept = await app.request("/api/v2-auth/accept-invite", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        token: validRaw,
        newPassword: "Elegans@2026",
        confirmPassword: "Elegans@2026",
      }),
    });
    expect(replayAccept.status).toBe(410);
    expect((await replayAccept.json()).error.code).toBe(
      ERROR_CODES.INVITE_ALREADY_USED,
    );

    // 5. Complete first-login password change works for mustChangePassword users
    const completeRes = await app.request("/api/v2-auth/complete-first-login", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer first-login-token",
      },
      body: JSON.stringify({
        newPassword: "NewStrong@2026",
        confirmPassword: "NewStrong@2026",
      }),
    });
    expect(completeRes.status).toBe(200);
    expect(completedFirstLoginUserId).toBe(firstLoginCtx.userId);

    // 6. Forgot password anti-enumeration + burst rate limit (limit = 10 per IP)
    for (let i = 0; i < 10; i++) {
      const fpRes = await app.request("/api/v2-auth/forgot-password", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Forwarded-For": "203.0.113.5",
        },
        body: JSON.stringify({ email: `nobody${i}@example.com` }),
      });
      expect(fpRes.status).toBe(200);
    }

    const burst = await app.request("/api/v2-auth/forgot-password", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Forwarded-For": "203.0.113.5",
      },
      body: JSON.stringify({ email: "nobody@example.com" }),
    });
    expect(burst.status).toBe(429);
    expect(burst.headers.get("Retry-After")).toBeDefined();
  });

  it("replays identical Idempotency-Key responses and rejects payload conflicts with 409", async () => {
    const deps = {
      env: TEST_ENV,
      logger: createLogger("silent", "test"),
    };
    const app = createApp(deps);
    const store = new InMemoryIdempotencyStore();
    let executionCount = 0;

    app.use("/api/payments-test", createIdempotencyMiddleware(store, { required: true }));
    app.post("/api/payments-test", async (c) => {
      executionCount += 1;
      const body = await c.req.json();
      return c.json({ count: executionCount, body }, 201);
    });

    const missingKey = await app.request("/api/payments-test", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ amount: 500 }),
    });
    expect(missingKey.status).toBe(400);

    const first = await app.request("/api/payments-test", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Idempotency-Key": "pay-idem-12345678",
      },
      body: JSON.stringify({ amount: 500, method: "cash" }),
    });
    expect(first.status).toBe(201);
    expect((await first.json()).count).toBe(1);

    const replay = await app.request("/api/payments-test", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Idempotency-Key": "pay-idem-12345678",
      },
      body: JSON.stringify({ method: "cash", amount: 500 }),
    });
    expect(replay.status).toBe(201);
    expect(replay.headers.get("X-Idempotency-Replayed")).toBe("true");
    expect((await replay.json()).count).toBe(1);

    const conflict = await app.request("/api/payments-test", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Idempotency-Key": "pay-idem-12345678",
      },
      body: JSON.stringify({ amount: 900, method: "cash" }),
    });
    expect(conflict.status).toBe(409);
    expect((await conflict.json()).error.code).toBe(
      ERROR_CODES.IDEMPOTENCY_CONFLICT,
    );
  });
});
