import {
  DEFAULT_ADMIN_PERMISSIONS,
  DEFAULT_COORDINATOR_PERMISSIONS,
  ERROR_CODES,
} from "@elegans/shared";
import { describe, expect, it } from "vitest";
import { createApp } from "../../src/app.js";
import { parseEnv } from "../../src/env.js";
import { createSupabaseClientsService } from "../../src/application/services/crm/clients.service.js";
import { createSupabaseEventsService } from "../../src/application/services/operations/events.service.js";
import { createSupabaseTasksService } from "../../src/application/services/operations/tasks.service.js";
import type { TypedSupabaseClient } from "../../src/infrastructure/db/supabase.js";
import { createLogger } from "../../src/infrastructure/observability/logger.js";
import type { AuthContext, AuthServiceAdapter } from "../../src/types.js";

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

function makeAuth(overrides: Partial<AuthContext> = {}): AuthContext {
  return {
    userId: "11111111-1111-4111-8111-111111111111",
    accessToken: "admin-token",
    staffCode: "STF-001",
    email: "ayesha@elegansevents.pk",
    fullName: "Ayesha Khan",
    specialtyTitle: "Business Owner",
    phone: null,
    avatarUrl: null,
    roleTier: "admin",
    status: "active",
    mustChangePassword: false,
    mfaEnabled: true,
    permissions: [...DEFAULT_ADMIN_PERMISSIONS],
    lastActiveAt: null,
    studio: {
      studioName: "Élégans Events",
      studioVersion: "v2.4",
      officeLabel: "Karachi · Luxury Events",
      defaultCurrency: "PKR",
      timezone: "Asia/Karachi",
    },
    ...overrides,
  };
}

function buildSecurityHarness() {
  const admin = makeAuth();
  const coordA = makeAuth({
    userId: "22222222-2222-4222-8222-222222222222",
    accessToken: "coord-a-token",
    staffCode: "STF-002",
    email: "sana@elegansevents.pk",
    fullName: "Sana Ahmed",
    roleTier: "coordinator",
    permissions: [...DEFAULT_COORDINATOR_PERMISSIONS],
  });
  const mustResetUser = makeAuth({
    userId: "33333333-3333-4333-8333-333333333333",
    accessToken: "reset-required-token",
    staffCode: "STF-003",
    email: "bilal@elegansevents.pk",
    fullName: "Bilal Sheikh",
    roleTier: "coordinator",
    mustChangePassword: true,
    permissions: [...DEFAULT_COORDINATOR_PERMISSIONS],
  });
  const suspendedUser = makeAuth({
    userId: "44444444-4444-4444-8444-444444444444",
    accessToken: "suspended-token",
    staffCode: "STF-005",
    email: "mahnoor@elegansevents.pk",
    fullName: "Mahnoor Raza",
    roleTier: "coordinator",
    status: "suspended",
    permissions: [...DEFAULT_COORDINATOR_PERMISSIONS],
  });

  const tokens: Record<string, AuthContext> = {
    "admin-token": admin,
    "coord-a-token": coordA,
    "reset-required-token": mustResetUser,
    "suspended-token": suspendedUser,
  };

  const authService: AuthServiceAdapter = {
    verifyAccessToken: (token) => {
      const ctx = tokens[token];
      return Promise.resolve(
        ctx
          ? { userId: ctx.userId, email: ctx.email, mfaEnabled: ctx.mfaEnabled }
          : null,
      );
    },
    loadAuthContext: ({ accessToken }) =>
      Promise.resolve(tokens[accessToken] ?? null),
  };

  const logger = createLogger("silent", "test");
  const app = createApp({ env: TEST_ENV, logger, authService });

  return { app, logger, admin, coordA, mustResetUser, suspendedUser };
}

describe("Phase 5 Security: Vertical RBAC Matrix, Account Lifecycle & IDOR Isolation", () => {
  it("blocks tampered, missing, suspended, and forced-password-reset JWT sessions", async () => {
    const { app } = buildSecurityHarness();

    const unauth = await app.request("/api/events");
    expect(unauth.status).toBe(401);

    const badToken = await app.request("/api/events", {
      headers: { Authorization: "Bearer forged-invalid-jwt" },
    });
    expect(badToken.status).toBe(401);
    const badBody = (await badToken.json()) as { error: { code: string } };
    expect(badBody.error.code).toBe(ERROR_CODES.UNAUTHENTICATED);

    const suspended = await app.request("/api/events", {
      headers: { Authorization: "Bearer suspended-token" },
    });
    expect(suspended.status).toBe(403);
    const suspBody = (await suspended.json()) as { error: { code: string } };
    expect(suspBody.error.code).toBe(ERROR_CODES.ACCOUNT_INACTIVE);

    const mustChange = await app.request("/api/events", {
      headers: { Authorization: "Bearer reset-required-token" },
    });
    expect(mustChange.status).toBe(403);
    const resetBody = (await mustChange.json()) as { error: { code: string } };
    expect(resetBody.error.code).toBe(ERROR_CODES.PASSWORD_CHANGE_REQUIRED);

    // /api/auth/me remains accessible so the user can see mustChangePassword=true and remediate.
    const me = await app.request("/api/auth/me", {
      headers: { Authorization: "Bearer reset-required-token" },
    });
    expect(me.status).toBe(200);
  });

  it("blocks Coordinator vertical escalation across every Admin-only endpoint on the live router graph", async () => {
    const { app } = buildSecurityHarness();
    const targetId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
    const staffId = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

    const adminOnlyRequests: Array<{
      method: string;
      path: string;
      body?: Record<string, unknown>;
    }> = [
      { method: "GET", path: "/api/staff" },
      {
        method: "POST",
        path: "/api/staff",
        body: {
          setupMode: "send_invite_link",
          fullName: "Rogue Admin",
          email: "rogue@elegansevents.pk",
          roleTier: "admin",
        },
      },
      {
        method: "PATCH",
        path: `/api/staff/${staffId}`,
        body: { roleTier: "admin" },
      },
      {
        method: "PATCH",
        path: "/api/settings/studio",
        body: { defaultCurrency: "USD" },
      },
      {
        method: "POST",
        path: "/api/gallery",
        body: {
          title: "Unauthorized Image",
          locationLabel: "Karachi",
          category: "weddings",
          storagePath: "gallery/weddings/unauth.jpg",
        },
      },
      {
        method: "POST",
        path: "/api/enquiries",
        body: {
          clientId: targetId,
          eventType: "Wedding",
          eventInformation: "Direct enquiry test payload",
        },
      },
      {
        method: "POST",
        path: `/api/enquiries/${targetId}/convert`,
        body: { title: "Unauthorized Convert" },
      },
      {
        method: "PATCH",
        path: `/api/bookings/${targetId}`,
        body: { agreedAmount: 100 },
      },
      {
        method: "POST",
        path: "/api/events",
        body: {
          title: "Unauthorized Event",
          eventType: "Gala",
          clientId: targetId,
          eventDate: "2027-04-01",
          startTime: "2027-04-01T14:00:00Z",
          endTime: "2027-04-01T18:00:00Z",
          venue: "Test Hall",
        },
      },
      {
        method: "POST",
        path: `/api/events/${targetId}/staff`,
        body: { staffId },
      },
      { method: "DELETE", path: `/api/events/${targetId}/staff/${staffId}` },
      {
        method: "POST",
        path: "/api/tasks",
        body: {
          title: "Unauthorized Task",
          eventId: targetId,
          assignedTo: staffId,
          dueAt: "2027-04-01T12:00:00Z",
        },
      },
      { method: "GET", path: "/api/payments/summary" },
      { method: "GET", path: "/api/payments" },
      {
        method: "POST",
        path: "/api/payments",
        body: {
          bookingId: targetId,
          paymentType: "deposit",
          currency: "PKR",
          amount: 5000,
          paymentDate: "2026-12-05",
          paymentMethod: "cash",
        },
      },
      { method: "GET", path: `/api/payments/${targetId}/receipt` },
      { method: "GET", path: "/api/dashboard/admin" },
      {
        method: "POST",
        path: "/api/exports/payments",
        body: { format: "csv" },
      },
    ];

    for (const req of adminOnlyRequests) {
      const res = await app.request(req.path, {
        method: req.method,
        headers: {
          Authorization: "Bearer coord-a-token",
          ...(req.body ? { "Content-Type": "application/json" } : {}),
        },
        ...(req.body ? { body: JSON.stringify(req.body) } : {}),
      });
      expect(res.status, `Expected 403 on ${req.method} ${req.path}`).toBe(403);
    }
  });

  it("blocks privilege-escalation fields on self-settings and Coordinator IDOR cross-user access", async () => {
    const { app, logger, coordA } = buildSecurityHarness();

    // Coordinator tries injecting roleTier="admin" into PATCH /api/settings/me (.strict() schema rejects)
    const escalateRes = await app.request("/api/settings/me", {
      method: "PATCH",
      headers: {
        Authorization: "Bearer coord-a-token",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        fullName: "Sana Ahmed",
        roleTier: "admin",
        status: "active",
      }),
    });
    expect(escalateRes.status).toBe(422);

    // IDOR: RLS-filtered userSupabase returning null hides Coordinator B's exclusive Client & Event (404/null)
    const emptyRlsClient = {
      from: () => {
        const chain = {
          select: () => chain,
          eq: () => chain,
          is: () => chain,
          order: () => Promise.resolve({ data: [], error: null }),
          maybeSingle: () => Promise.resolve({ data: null, error: null }),
        };
        return chain;
      },
    } as unknown as TypedSupabaseClient;

    const clientsService = createSupabaseClientsService({ env: TEST_ENV, logger });
    const clientDetail = await clientsService.getClientDetail({
      id: "99999999-9999-4999-8999-999999999999",
      actor: coordA,
      userSupabase: emptyRlsClient,
    });
    expect(clientDetail).toBeNull();

    const eventsService = createSupabaseEventsService({ env: TEST_ENV, logger });
    const eventWorkspace = await eventsService.getEventWorkspace({
      id: "99999999-9999-4999-8999-999999999999",
      actor: coordA,
      userSupabase: emptyRlsClient,
    });
    expect(eventWorkspace).toBeNull();

    // Coordinator A cannot update task status on a task assigned exclusively to Coordinator B
    const taskOwnedByCoordB = {
      id: "aaaaaaaa-aaaa-4aaa-8aaa-bbbbbbbbbbbb",
      task_code: "TSK-1046",
      event_id: "77777777-7777-4777-8777-777777777777",
      assigned_to: "33333333-3333-4333-8333-333333333333",
      assigned_by: "11111111-1111-4111-8111-111111111111",
      title: "Coord B Exclusive Task",
      description: null,
      checklist: [],
      due_at: "2027-02-20T12:00:00Z",
      priority: "high",
      status: "pending",
      completed_at: null,
      deleted_at: null,
      created_at: "2026-12-01T00:00:00Z",
      updated_at: "2026-12-01T00:00:00Z",
    };

    const taskSupabase = {
      from: () => {
        const chain = {
          select: () => chain,
          eq: () => chain,
          is: () => chain,
          maybeSingle: () =>
            Promise.resolve({ data: taskOwnedByCoordB, error: null }),
        };
        return chain;
      },
    } as unknown as TypedSupabaseClient;

    const tasksService = createSupabaseTasksService({
      env: TEST_ENV,
      logger,
      adminSupabase: taskSupabase,
    });

    await expect(
      tasksService.updateTaskStatus({
        id: taskOwnedByCoordB.id,
        input: { status: "completed" },
        actor: coordA,
        userSupabase: taskSupabase,
        requestMeta: { ip: "127.0.0.1", userAgent: "vitest", requestId: "req" },
      }),
    ).rejects.toMatchObject({
      code: ERROR_CODES.FORBIDDEN_SCOPE,
      status: 403,
    });
  });
});
