import {
  DEFAULT_ADMIN_PERMISSIONS,
  DEFAULT_COORDINATOR_PERMISSIONS,
  ERROR_CODES,
  PERMISSIONS,
} from "@elegans/shared";
import { describe, expect, it, vi } from "vitest";
import { createApp } from "../../src/app.js";
import { parseEnv } from "../../src/env.js";
import {
  buildCsvContent,
  neutralizeCsvCell,
} from "../../src/jobs/async-export-job.js";
import { runDailyTaskReminders } from "../../src/jobs/daily-task-reminders.js";
import { runUpcomingShiftReminders } from "../../src/jobs/upcoming-shift-reminders.js";
import { createLogger } from "../../src/lib/logger.js";
import type { TypedSupabaseClient } from "../../src/lib/supabase.js";
import {
  createExportsRouter,
  createSupabaseExportsService,
  type ExportsService,
} from "../../src/routes/exports.js";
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
      defaultCurrency: "USD",
      timezone: "Asia/Karachi",
    },
    ...overrides,
  };
}

describe("Phase 4: Trigger.dev Jobs, Idempotency & Exports RBAC", () => {
  it("prevents CSV formula injection cleanly", () => {
    expect(neutralizeCsvCell("=cmd|' /C calc'!A0")).toBe(
      "'=cmd|' /C calc'!A0",
    );
    expect(neutralizeCsvCell('=1+1,"test"')).toBe(`"'=1+1,""test"""`);
    expect(neutralizeCsvCell("+SUM(A1:A2)")).toBe("'+SUM(A1:A2)");
    expect(neutralizeCsvCell("@IMPORTXML()")).toBe("'@IMPORTXML()");
    expect(neutralizeCsvCell("Clifton, Karachi")).toBe(`"Clifton, Karachi"`);

    const csv = buildCsvContent(
      ["Name", "Amount"],
      [["Amina", "5000.00"]],
    );
    expect(csv).toBe("Name,Amount\r\nAmina,5000.00\r\n");
  });

  it("ensures upcoming shift reminders run idempotently without double-emailing on replay", async () => {
    const logger = createLogger("silent", "test");
    let reminderSentAt: string | null = null;
    const notificationsInserted: unknown[] = [];

    const now = new Date("2027-02-14T10:00:00Z");
    const assignmentId = "aaaaaaaa-0000-4000-8000-000000000001";
    const eventId = "bbbbbbbb-0000-4000-8000-000000000001";
    const staffId = "cccccccc-0000-4000-8000-000000000001";

    const mockAdminSupabase = {
      from: (table: string) => {
        if (table === "studio_settings") {
          const b = {
            select: () => b,
            eq: () => b,
            maybeSingle: () =>
              Promise.resolve({
                data: { studio_name: "Élégans Events" },
                error: null,
              }),
          };
          return b;
        }
        if (table === "staff_assignments") {
          return {
            select: () => ({
              is: () => ({
                is: () => ({
                  gt: () => ({
                    lte: () =>
                      Promise.resolve({
                        data:
                          reminderSentAt === null
                            ? [
                                {
                                  id: assignmentId,
                                  event_id: eventId,
                                  staff_id: staffId,
                                  assignment_role: "Lead Coordinator",
                                  shift_start: "2027-02-15T06:00:00Z",
                                  shift_end: "2027-02-15T18:00:00Z",
                                },
                              ]
                            : [],
                        error: null,
                      }),
                  }),
                }),
              }),
            }),
            update: (payload: { reminder_24h_sent_at: string }) => ({
              eq: () => ({
                is: () => ({
                  select: () => ({
                    maybeSingle: () => {
                      if (reminderSentAt !== null) {
                        return Promise.resolve({ data: null, error: null });
                      }
                      reminderSentAt = payload.reminder_24h_sent_at;
                      return Promise.resolve({
                        data: { id: assignmentId },
                        error: null,
                      });
                    },
                  }),
                }),
              }),
            }),
          };
        }
        if (table === "events") {
          const b = {
            select: () => b,
            in: () => b,
            is: () =>
              Promise.resolve({
                data: [
                  {
                    id: eventId,
                    event_code: "EVT-2027-010",
                    title: "Clifton Walima",
                    venue: "Pearl Continental",
                    teardown_time: null,
                    status: "confirmed",
                    deleted_at: null,
                  },
                ],
                error: null,
              }),
          };
          return b;
        }
        if (table === "staff_profiles") {
          const b = {
            select: () => b,
            in: () => b,
            eq: () => b,
            is: () =>
              Promise.resolve({
                data: [
                  {
                    id: staffId,
                    email: "sana@elegansevents.pk",
                    full_name: "Sana Ahmed",
                    status: "active",
                    deleted_at: null,
                  },
                ],
                error: null,
              }),
          };
          return b;
        }
        if (table === "notifications") {
          return {
            insert: (row: unknown) => {
              notificationsInserted.push(row);
              return Promise.resolve({ data: null, error: null });
            },
          };
        }
        throw new Error(`Unexpected table: ${table}`);
      },
    } as unknown as TypedSupabaseClient;

    const sendShiftReminderEmail = vi.fn().mockResolvedValue(undefined);
    const deps = {
      env: TEST_ENV,
      logger,
      adminSupabase: mockAdminSupabase,
      emailSender: {
        sendStaffInviteEmail: () => Promise.resolve(),
        sendShiftReminderEmail,
      },
    };

    const firstSweep = await runUpcomingShiftReminders(deps, now);
    expect(firstSweep).toEqual({ scanned: 1, claimedAndSent: 1 });
    expect(sendShiftReminderEmail).toHaveBeenCalledTimes(1);
    expect(notificationsInserted).toHaveLength(1);

    const secondSweep = await runUpcomingShiftReminders(deps, now);
    expect(secondSweep).toEqual({ scanned: 0, claimedAndSent: 0 });
    expect(sendShiftReminderEmail).toHaveBeenCalledTimes(1);
  });

  it("compiles daily task reminder digests in studio timezone", async () => {
    const logger = createLogger("silent", "test");
    const now = new Date("2027-02-14T03:00:00Z"); // 08:00 PKT on 2027-02-14
    const staffId = "cccccccc-0000-4000-8000-000000000001";
    const eventId = "bbbbbbbb-0000-4000-8000-000000000001";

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
                    id: staffId,
                    email: "sana@elegansevents.pk",
                    full_name: "Sana Ahmed",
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
            is: () =>
              Promise.resolve({
                data: [
                  {
                    id: "t-1",
                    task_code: "TSK-0001",
                    title: "Overdue Stage Check",
                    event_id: eventId,
                    assigned_to: staffId,
                    due_at: "2027-02-13T12:00:00Z",
                    status: "pending",
                  },
                  {
                    id: "t-2",
                    task_code: "TSK-0002",
                    title: "Today Floral Delivery",
                    event_id: eventId,
                    assigned_to: staffId,
                    due_at: "2027-02-14T15:00:00Z",
                    status: "in_progress",
                  },
                ],
                error: null,
              }),
          };
          return b;
        }
        if (table === "events") {
          const b = {
            select: () => b,
            is: () =>
              Promise.resolve({
                data: [{ id: eventId, title: "Clifton Walima" }],
                error: null,
              }),
          };
          return b;
        }
        throw new Error(`Unexpected table: ${table}`);
      },
    } as unknown as TypedSupabaseClient;

    const sendTaskDigestEmail = vi.fn().mockResolvedValue(undefined);
    const res = await runDailyTaskReminders(
      {
        env: TEST_ENV,
        logger,
        adminSupabase: mockAdmin,
        emailSender: {
          sendStaffInviteEmail: () => Promise.resolve(),
          sendTaskDigestEmail,
        },
      },
      now,
    );

    expect(res).toEqual({ processedStaff: 1, emailsSent: 1 });
    expect(sendTaskDigestEmail).toHaveBeenCalledTimes(1);
    const firstArg = sendTaskDigestEmail.mock.calls[0]?.[0] as {
      tasks: Array<{ urgency: string }>;
    };
    expect(firstArg.tasks.map((t) => t.urgency)).toEqual([
      "overdue",
      "due_today",
    ]);
  });

  it("blocks coordinators from requesting payment exports (403) while allowing Admin exports", async () => {
    const admin = makeAuth();
    const coordDefault = makeAuth({
      userId: "22222222-2222-4222-8222-222222222222",
      accessToken: "coord-default-token",
      roleTier: "coordinator",
      permissions: [...DEFAULT_COORDINATOR_PERMISSIONS],
    });
    const coordWithExport = makeAuth({
      userId: "33333333-3333-4333-8333-333333333333",
      accessToken: "coord-export-token",
      roleTier: "coordinator",
      permissions: [
        ...DEFAULT_COORDINATOR_PERMISSIONS,
        PERMISSIONS.EXPORT_CREATE,
      ],
    });

    const tokens: Record<string, AuthContext> = {
      "admin-token": admin,
      "coord-default-token": coordDefault,
      "coord-export-token": coordWithExport,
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

    const exportsService: ExportsService = {
      requestExport: ({ module, actor }) => {
        if (module === "payments" && actor.roleTier !== "admin") {
          return Promise.reject(
            new Error("Should be blocked by RBAC or service guard"),
          );
        }
        return Promise.resolve({
          id: "eeeeeeee-0000-4000-8000-000000000001",
          exportCode: "EXP-2026-0100",
          requestedBy: actor.userId,
          module,
          format: "csv",
          status: "completed",
          storagePath: `${actor.userId}/EXP-2026-0100.csv`,
          rowCount: 14,
          errorMessage: null,
          downloadUrl: "https://example.supabase.co/storage/v1/object/sign/exports/test.csv?token=abc",
          expiresAt: "2026-12-05T16:00:00Z",
          createdAt: "2026-12-05T15:45:00Z",
          updatedAt: "2026-12-05T15:45:00Z",
        });
      },
      listExports: () =>
        Promise.resolve({
          items: [],
          meta: { total: 0, page: 1, pageSize: 20, totalPages: 1 },
        }),
      getExportJob: () => Promise.resolve(null),
    };

    app.route(
      "/test-exports",
      createExportsRouter({ env: TEST_ENV, logger, authService }, exportsService),
    );

    const coordNoPerm = await app.request("/test-exports/payments", {
      method: "POST",
      headers: {
        Authorization: "Bearer coord-default-token",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ format: "csv" }),
    });
    expect(coordNoPerm.status).toBe(403);
    const body1 = (await coordNoPerm.json()) as { error: { code: string } };
    expect(body1.error.code).toBe(ERROR_CODES.FORBIDDEN_ROLE);

    const realService = createSupabaseExportsService({ env: TEST_ENV, logger });
    await expect(
      realService.requestExport({
        module: "payments",
        input: { format: "csv" },
        actor: coordWithExport,
        requestMeta: { ip: "127.0.0.1", userAgent: "vitest", requestId: "r-1" },
      }),
    ).rejects.toMatchObject({
      code: ERROR_CODES.ADMIN_AUTHORIZATION_REQUIRED,
      status: 403,
    });

    const adminExport = await app.request("/test-exports/payments", {
      method: "POST",
      headers: {
        Authorization: "Bearer admin-token",
        "Content-Type": "application/json",
        "Idempotency-Key": "export-pay-0001",
      },
      body: JSON.stringify({ format: "csv" }),
    });
    expect(adminExport.status).toBe(201);
  });
});
