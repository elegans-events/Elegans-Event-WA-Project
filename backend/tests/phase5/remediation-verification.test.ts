import {
  DEFAULT_ADMIN_PERMISSIONS,
  ERROR_CODES,
  PERMISSIONS,
} from "@elegans/shared";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createApp } from "../../src/app.js";
import { createSupabaseStaffService } from "../../src/application/services/staff/staff.service.js";
import { parseEnv } from "../../src/env.js";
import { createClientsRouter } from "../../src/http/routes/clients.routes.js";
import {
  getDistributedStudioSettings,
  invalidateDistributedStudioSettingsCache,
  invalidateStudioSettingsCache,
  setDistributedStudioSettings,
} from "../../src/infrastructure/db/studio-cache.js";
import type { TypedSupabaseClient } from "../../src/infrastructure/db/supabase.js";
import { createLogger } from "../../src/infrastructure/observability/logger.js";
import { SupabaseIdempotencyStore } from "../../src/infrastructure/security/idempotency-store.js";
import { runDailyTaskReminders } from "../../src/jobs/daily-task-reminders.js";
import type { AppDependencies, AuthContext } from "../../src/types.js";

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
      defaultCurrency: "USD",
      timezone: "Asia/Karachi",
    },
    ...overrides,
  };
}

describe("Phase 4 Remediation Verification", () => {
  afterEach(() => {
    invalidateStudioSettingsCache();
    vi.restoreAllMocks();
  });

  it("handles concurrent 23505 races, expired key purge, and DB errors in SupabaseIdempotencyStore.acquire", async () => {
    // 1. Insert hits 23505 -> existing completed row with same hash -> replay
    const completedStore = new SupabaseIdempotencyStore({
      from: () => ({
        insert: () =>
          Promise.resolve({
            error: { code: "23505", message: "duplicate key" },
          }),
        select: () => ({
          eq: () => ({
            eq: () => ({
              eq: () => ({
                maybeSingle: () =>
                  Promise.resolve({
                    data: {
                      id: "idem-1",
                      request_hash: "hash-a",
                      status: "completed",
                      response_status: 201,
                      response_body: { id: "c-1" },
                      expires_at: new Date(Date.now() + 60_000).toISOString(),
                    },
                    error: null,
                  }),
              }),
            }),
          }),
        }),
      }),
    } as unknown as TypedSupabaseClient);

    const replay = await completedStore.acquire({
      key: "k-1",
      actorScope: "u-1",
      route: "POST /api/clients",
      requestHash: "hash-a",
    });
    expect(replay).toEqual({
      outcome: "replay",
      responseStatus: 201,
      responseBody: { id: "c-1" },
    });

    // 2. Different request_hash -> conflict
    const conflict = await completedStore.acquire({
      key: "k-1",
      actorScope: "u-1",
      route: "POST /api/clients",
      requestHash: "hash-b",
    });
    expect(conflict).toEqual({ outcome: "conflict" });

    // 3. Expired row triggers conditional purge and re-acquires on retry
    let insertAttempts = 0;
    let deletedWithLte = false;
    const expiredRetryStore = new SupabaseIdempotencyStore({
      from: () => ({
        insert: () => {
          insertAttempts += 1;
          if (insertAttempts === 1) {
            return Promise.resolve({
              error: { code: "23505", message: "duplicate key" },
            });
          }
          return Promise.resolve({ error: null });
        },
        select: () => ({
          eq: () => ({
            eq: () => ({
              eq: () => ({
                maybeSingle: () =>
                  Promise.resolve({
                    data: {
                      id: "idem-expired",
                      request_hash: "hash-a",
                      status: "completed",
                      response_status: 200,
                      response_body: { ok: true },
                      expires_at: new Date(Date.now() - 10_000).toISOString(),
                    },
                    error: null,
                  }),
              }),
            }),
          }),
        }),
        delete: () => ({
          eq: () => ({
            lte: () => {
              deletedWithLte = true;
              return Promise.resolve({ error: null });
            },
          }),
        }),
      }),
    } as unknown as TypedSupabaseClient);

    const reacquired = await expiredRetryStore.acquire({
      key: "k-exp",
      actorScope: "u-1",
      route: "POST /api/clients",
      requestHash: "hash-a",
    });
    expect(deletedWithLte).toBe(true);
    expect(insertAttempts).toBe(2);
    expect(reacquired).toEqual({ outcome: "acquired" });

    // 4. Non-23505 DB failure surfaces as 500 INTERNAL_ERROR (never masked as in_progress)
    const failingStore = new SupabaseIdempotencyStore({
      from: () => ({
        insert: () =>
          Promise.resolve({
            error: { code: "57014", message: "statement timeout" },
          }),
      }),
    } as unknown as TypedSupabaseClient);

    await expect(
      failingStore.acquire({
        key: "k-err",
        actorScope: "u-1",
        route: "POST /api/clients",
        requestHash: "hash-a",
      }),
    ).rejects.toMatchObject({
      code: ERROR_CODES.INTERNAL_ERROR,
      status: 500,
    });
  });

  it("propagates studio_settings cache reads, writes, and invalidations via Upstash REST", async () => {
    const upstashEnv = {
      ...TEST_ENV,
      UPSTASH_REDIS_REST_URL: "https://example.upstash.io",
      UPSTASH_REDIS_REST_TOKEN: "test-upstash-token",
    };

    const cachedPayload = {
      id: "studio-1",
      studioName: "Élégans Events",
      timezone: "Asia/Karachi",
    };

    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(
        new Response(JSON.stringify([{ result: "OK" }]), { status: 200 }),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify([{ result: JSON.stringify(cachedPayload) }]),
          { status: 200 },
        ),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify([{ result: 1 }]), { status: 200 }),
      );

    await setDistributedStudioSettings(
      "singleton",
      cachedPayload as never,
      upstashEnv,
    );
    // Clear L1 only so getDistributedStudioSettings reads from L2 Upstash
    invalidateStudioSettingsCache();

    const fromL2 = await getDistributedStudioSettings("singleton", upstashEnv);
    expect(fromL2).toEqual(cachedPayload);

    await invalidateDistributedStudioSettingsCache("singleton", upstashEnv);
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it("rejects invalid PATCH /api/clients/{id} payloads at the OpenAPI HTTP boundary", async () => {
    const updateClientSpy = vi.fn();
    const authCtx = makeAuth({
      roleTier: "admin",
      permissions: [PERMISSIONS.CLIENT_UPDATE_ALL],
    });
    const deps: AppDependencies = {
      env: TEST_ENV,
      logger: createLogger("silent", "test"),
      authService: {
        verifyAccessToken: () =>
          Promise.resolve({
            userId: authCtx.userId,
            email: authCtx.email,
            mfaEnabled: authCtx.mfaEnabled,
          }),
        loadAuthContext: () => Promise.resolve(authCtx),
        touchLastActive: () => Promise.resolve(),
      },
    };

    const app = createApp(deps);
    app.route(
      "/api/clients",
      createClientsRouter(deps, {
        listClients: vi.fn(),
        getClientDetail: vi.fn(),
        createClient: vi.fn(),
        updateClient: updateClientSpy,
        softDeleteClient: vi.fn(),
      }),
    );

    const res = await app.request(
      "/api/clients/11111111-1111-4111-8111-111111111111",
      {
        method: "PATCH",
        headers: {
          authorization: "Bearer valid-token",
          "content-type": "application/json",
        },
        body: JSON.stringify({
          email: "not-a-valid-email",
          fullName: "A",
        }),
      },
    );

    expect(res.status).toBe(422);
    expect(updateClientSpy).not.toHaveBeenCalled();
  });

  it("queries only a single staff profile by id in getStaffById without scanning tables", async () => {
    const queriedTables: string[] = [];
    const eqCalls: Array<[string, unknown]> = [];

    const mockAdmin = {
      from: (table: string) => {
        queriedTables.push(table);
        if (table === "staff_profiles") {
          const b = {
            select: () => b,
            eq: (col: string, val: unknown) => {
              eqCalls.push([col, val]);
              return b;
            },
            is: () => b,
            maybeSingle: () =>
              Promise.resolve({
                data: {
                  id: "staff-42",
                  staff_code: "STF-0042",
                  full_name: "Amina Tariq",
                  email: "amina@elegansevents.pk",
                  specialty_title: "Lead Coordinator",
                  phone: "+92 300 0000042",
                  avatar_url: null,
                  role_tier: "coordinator",
                  status: "active",
                  last_active_at: null,
                  joined_at: "2026-01-01T00:00:00Z",
                  updated_at: "2026-01-02T00:00:00Z",
                },
                error: null,
              }),
          };
          return b;
        }
        if (table === "staff_assignments") {
          const b = {
            select: () => b,
            eq: (col: string, val: unknown) => {
              eqCalls.push([col, val]);
              return b;
            },
            is: () => Promise.resolve({ count: 3, error: null }),
          };
          return b;
        }
        throw new Error(`Unexpected table scan: ${table}`);
      },
    } as unknown as TypedSupabaseClient;

    const service = createSupabaseStaffService({
      env: TEST_ENV,
      logger: createLogger("silent", "test"),
      adminSupabase: mockAdmin,
    });

    const staff = await service.getStaffById("staff-42");
    expect(staff).toMatchObject({
      id: "staff-42",
      recordType: "staff_profile",
      assignedEventsCount: 3,
    });
    expect(queriedTables).toEqual(["staff_profiles", "staff_assignments"]);
    expect(eqCalls).toEqual([
      ["id", "staff-42"],
      ["staff_id", "staff-42"],
    ]);
  });

  it("bounds daily task reminder queries by due_at and skips events lookup when empty", async () => {
    const taskLtBounds: Array<[string, unknown]> = [];
    let queriedEvents = false;

    const mockAdmin = {
      from: (table: string) => {
        if (table === "studio_settings") {
          const b = {
            select: () => b,
            eq: () => b,
            maybeSingle: () =>
              Promise.resolve({
                data: {
                  studio_name: "Élégans Events",
                  timezone: "Asia/Karachi",
                },
                error: null,
              }),
          };
          return b;
        }
        if (table === "staff_profiles") {
          const b = {
            select: () => b,
            eq: () => b,
            is: () =>
              Promise.resolve({
                data: [
                  {
                    id: "s-1",
                    email: "sana@elegansevents.pk",
                    full_name: "Sana",
                  },
                ],
                error: null,
              }),
          };
          return b;
        }
        if (table === "tasks") {
          const b = {
            select: () => b,
            neq: () => b,
            is: () => b,
            lt: (col: string, val: unknown) => {
              taskLtBounds.push([col, val]);
              return Promise.resolve({ data: [], error: null });
            },
          };
          return b;
        }
        if (table === "events") {
          queriedEvents = true;
          throw new Error("events query should be skipped when no tasks are due");
        }
        throw new Error(`Unexpected table: ${table}`);
      },
    } as unknown as TypedSupabaseClient;

    const sendTaskDigestEmail = vi.fn();
    const res = await runDailyTaskReminders(
      {
        env: TEST_ENV,
        logger: createLogger("silent", "test"),
        adminSupabase: mockAdmin,
        emailSender: {
          sendStaffInviteEmail: () => Promise.resolve(),
          sendTaskDigestEmail,
        },
      },
      new Date("2027-02-14T03:00:00Z"),
    );

    expect(res).toEqual({ processedStaff: 1, emailsSent: 0 });
    expect(queriedEvents).toBe(false);
    expect(taskLtBounds).toHaveLength(1);
    expect(taskLtBounds[0]?.[0]).toBe("due_at");
    // 2027-02-14 PKT -> tomorrow is 2027-02-15 -> exclusive upper bound is 2027-02-16 00:00:00 PKT = 2027-02-15T19:00:00.000Z
    expect(taskLtBounds[0]?.[1]).toBe("2027-02-15T19:00:00.000Z");
    expect(sendTaskDigestEmail).not.toHaveBeenCalled();
  });
});
