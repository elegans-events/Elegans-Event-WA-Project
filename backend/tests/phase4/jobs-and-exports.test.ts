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
  createSupabaseExportsService,
  type ExportsService,
} from "../../src/application/services/platform/exports.service.js";
import { createExportsRouter } from "../../src/http/routes/exports.routes.js";
import type { TypedSupabaseClient } from "../../src/infrastructure/db/supabase.js";
import { createLogger } from "../../src/infrastructure/observability/logger.js";
import {
  buildCsvContent,
  neutralizeCsvCell,
  renderPrintablePdfBuffer,
  resolveCoordinatorExportScope,
  runAsyncExportJob,
} from "../../src/jobs/async-export-job.js";
import { runDailyTaskReminders } from "../../src/jobs/daily-task-reminders.js";
import { runUpcomingShiftReminders } from "../../src/jobs/upcoming-shift-reminders.js";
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
            is: () => b,
            lt: () =>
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
            in: () => b,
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

  function createExportMockDb(initial: {
    staffProfiles?: Array<Record<string, unknown>>;
    staffAssignments?: Array<Record<string, unknown>>;
    clients?: Array<Record<string, unknown>>;
    enquiries?: Array<Record<string, unknown>>;
    bookings?: Array<Record<string, unknown>>;
    events?: Array<Record<string, unknown>>;
    tasks?: Array<Record<string, unknown>>;
    payments?: Array<Record<string, unknown>>;
    exportJobs?: Array<Record<string, unknown>>;
    tableErrors?: Partial<Record<string, string>>;
  }) {
    const tables: Record<string, Array<Record<string, unknown>>> = {
      staff_profiles: [...(initial.staffProfiles ?? [])],
      staff_assignments: [...(initial.staffAssignments ?? [])],
      clients: [...(initial.clients ?? [])],
      enquiries: [...(initial.enquiries ?? [])],
      bookings: [...(initial.bookings ?? [])],
      events: [...(initial.events ?? [])],
      tasks: [...(initial.tasks ?? [])],
      payments: [...(initial.payments ?? [])],
      export_jobs: [...(initial.exportJobs ?? [])],
      audit_logs: [],
      notifications: [],
    };
    const uploads = new Map<string, string>();
    let jobCounter = (tables.export_jobs?.length ?? 0) + 1;

    const toSortKey = (v: unknown): string =>
      typeof v === "string" || typeof v === "number" || typeof v === "boolean"
        ? String(v)
        : "";

    const applyFilters = (
      rows: Array<Record<string, unknown>>,
      filters: Array<(row: Record<string, unknown>) => boolean>,
    ) => rows.filter((r) => filters.every((fn) => fn(r)));

    const client = {
      from: (table: string) => {
        const rows = tables[table] ?? [];
        const tableError = initial.tableErrors?.[table];

        const makeSelectChain = (
          filters: Array<(row: Record<string, unknown>) => boolean> = [],
        ) => {
          const run = () =>
            tableError
              ? Promise.resolve({
                  data: null,
                  error: { message: tableError },
                })
              : Promise.resolve({
                  data: applyFilters(rows, filters),
                  error: null,
                });
          const chain = {
            eq: (col: string, val: unknown) =>
              makeSelectChain([...filters, (r) => r[col] === val]),
            neq: (col: string, val: unknown) =>
              makeSelectChain([...filters, (r) => r[col] !== val]),
            is: (col: string, val: unknown) =>
              makeSelectChain([
                ...filters,
                (r) => (r[col] ?? null) === val,
              ]),
            in: (col: string, vals: unknown[]) => {
              if (vals.length === 0) {
                throw new Error(`Empty .in("${col}", []) is forbidden`);
              }
              return makeSelectChain([...filters, (r) => vals.includes(r[col])]);
            },
            gte: (col: string, val: string) =>
              makeSelectChain([
                ...filters,
                (r) => toSortKey(r[col]) >= val,
              ]),
            lte: (col: string, val: string) =>
              makeSelectChain([
                ...filters,
                (r) => toSortKey(r[col]) <= val,
              ]),
            order: (col: string, opts?: { ascending?: boolean }) => {
              if (tableError) {
                return Promise.resolve({
                  data: null,
                  error: { message: tableError },
                });
              }
              const asc = opts?.ascending ?? true;
              const sorted = [...applyFilters(rows, filters)].sort((a, b) => {
                const av = toSortKey(a[col]);
                const bv = toSortKey(b[col]);
                return asc ? av.localeCompare(bv) : bv.localeCompare(av);
              });
              return Promise.resolve({ data: sorted, error: null });
            },
            limit: () => run(),
            maybeSingle: () => {
              if (tableError) {
                return Promise.resolve({
                  data: null,
                  error: { message: tableError },
                });
              }
              const matched = applyFilters(rows, filters);
              return Promise.resolve({ data: matched[0] ?? null, error: null });
            },
            single: () => {
              if (tableError) {
                return Promise.resolve({
                  data: null,
                  error: { message: tableError },
                });
              }
              const matched = applyFilters(rows, filters);
              return Promise.resolve({
                data: matched[0] ?? null,
                error: matched[0] ? null : { message: "Not found" },
              });
            },
            then: (
              onFulfilled?: (val: {
                data: Array<Record<string, unknown>> | null;
                error: { message: string } | null;
              }) => unknown,
              onRejected?: (err: unknown) => unknown,
            ) => run().then(onFulfilled, onRejected),
          };
          return chain;
        };

        return {
          select: () => makeSelectChain(),
          insert: (payload: Record<string, unknown>) => {
            const nowIso = "2026-12-06T22:00:00Z";
            const created: Record<string, unknown> =
              table === "export_jobs"
                ? {
                    id: `exp-gen-${jobCounter}`,
                    export_code: `EXP-2026-${String(jobCounter++).padStart(4, "0")}`,
                    storage_path: null,
                    row_count: null,
                    error_message: null,
                    expires_at: null,
                    created_at: nowIso,
                    updated_at: nowIso,
                    ...payload,
                  }
                : { id: `${table}-${rows.length + 1}`, created_at: nowIso, ...payload };
            rows.push(created);
            const result = Promise.resolve({ data: created, error: null });
            return {
              select: () => ({
                single: () => result,
              }),
              then: (
                onFulfilled?: (v: { data: Record<string, unknown>; error: null }) => unknown,
                onRejected?: (e: unknown) => unknown,
              ) => result.then(onFulfilled, onRejected),
            };
          },
          update: (patch: Record<string, unknown>) => ({
            eq: (col: string, val: unknown) => {
              for (const r of rows) {
                if (r[col] === val) {
                  Object.assign(r, patch);
                }
              }
              return Promise.resolve({ error: null });
            },
          }),
        };
      },
      storage: {
        from: () => ({
          upload: (path: string, bytes: Uint8Array) => {
            uploads.set(path, new TextDecoder().decode(bytes));
            return Promise.resolve({ error: null });
          },
          createSignedUrl: (path: string) =>
            Promise.resolve({
              data: { signedUrl: `https://example.supabase.co/signed/${path}` },
              error: null,
            }),
        }),
      },
    } as unknown as TypedSupabaseClient;

    return { client, tables, uploads };
  }

  it("blocks coordinator event_summary export with FORBIDDEN_SCOPE outside assigned scope (including unassigned booking sibling events) in both requestExport and runAsyncExportJob", async () => {
    const coordId = "22222222-2222-4222-8222-222222222222";
    const allowedEventId = "eeeeeeee-0000-4000-8000-000000000001";
    const siblingBookingEventId = "eeeeeeee-0000-4000-8000-000000000002";
    const forbiddenEventId = "eeeeeeee-0000-4000-8000-000000000099";
    const bookingId = "bbbbbbbb-0000-4000-8000-000000000001";
    const clientId = "cccccccc-0000-4000-8000-000000000001";

    const { client, tables, uploads } = createExportMockDb({
      staffProfiles: [
        {
          id: coordId,
          role_tier: "coordinator",
          status: "active",
          deleted_at: null,
        },
      ],
      staffAssignments: [
        {
          id: "sa-1",
          event_id: allowedEventId,
          staff_id: coordId,
          deleted_at: null,
        },
      ],
      bookings: [
        {
          id: bookingId,
          booking_code: "BK-2026-001",
          reference_id: "ELG-001-2026",
          client_id: clientId,
          assigned_coordinator_id: coordId,
          title: "Scoped Booking",
          event_type: "Wedding",
          event_date: "2027-03-01",
          venue: "PC Karachi",
          status: "confirmed",
          currency: "USD",
          agreed_amount: "12000.00",
          created_at: "2026-12-01T00:00:00Z",
          deleted_at: null,
        },
      ],
      events: [
        {
          id: allowedEventId,
          event_code: "EVT-2027-001",
          booking_id: null,
          client_id: clientId,
          title: "Directly Assigned Event",
          event_type: "Mehndi",
          event_date: "2027-03-01",
          start_time: "2027-03-01T18:00:00Z",
          end_time: "2027-03-01T23:00:00Z",
          venue: "Mohatta Palace",
          guest_count: 250,
          status: "confirmed",
          description: null,
          deleted_at: null,
        },
        {
          id: siblingBookingEventId,
          event_code: "EVT-2027-002",
          booking_id: bookingId,
          client_id: clientId,
          title: "Unassigned Booking Sibling Event",
          event_type: "Walima",
          event_date: "2027-03-02",
          start_time: "2027-03-02T19:00:00Z",
          end_time: "2027-03-02T23:30:00Z",
          venue: "PC Karachi",
          guest_count: 350,
          status: "confirmed",
          description: null,
          deleted_at: null,
        },
        {
          id: forbiddenEventId,
          event_code: "EVT-2027-099",
          booking_id: null,
          client_id: "cccccccc-0000-4000-8000-000000000099",
          title: "Unassigned Secret Gala",
          event_type: "Gala",
          event_date: "2027-04-01",
          start_time: "2027-04-01T18:00:00Z",
          end_time: "2027-04-01T22:00:00Z",
          venue: "Private Estate",
          guest_count: 100,
          status: "confirmed",
          description: "Top secret",
          deleted_at: null,
        },
      ],
      exportJobs: [
        {
          id: "exp-forbidden",
          export_code: "EXP-2026-0901",
          requested_by: coordId,
          module: "event_summary",
          format: "html_pdf",
          filters: { recordId: forbiddenEventId },
          status: "queued",
        },
        {
          id: "exp-sibling",
          export_code: "EXP-2026-0902",
          requested_by: coordId,
          module: "event_summary",
          format: "html_pdf",
          filters: { recordId: siblingBookingEventId },
          status: "queued",
        },
      ],
    });

    const logger = createLogger("silent", "test");
    const coordActor = makeAuth({
      userId: coordId,
      roleTier: "coordinator",
      permissions: [...DEFAULT_COORDINATOR_PERMISSIONS, PERMISSIONS.EXPORT_CREATE],
    });
    const service = createSupabaseExportsService({
      env: TEST_ENV,
      logger,
      adminSupabase: client,
    });

    await expect(
      service.requestExport({
        module: "event_summary",
        input: { format: "html_pdf", recordId: forbiddenEventId },
        actor: coordActor,
        requestMeta: { ip: "127.0.0.1", userAgent: "vitest", requestId: "req-1" },
      }),
    ).rejects.toMatchObject({
      code: ERROR_CODES.FORBIDDEN_SCOPE,
      status: 403,
    });

    await expect(
      service.requestExport({
        module: "event_summary",
        input: { format: "html_pdf", recordId: siblingBookingEventId },
        actor: coordActor,
        requestMeta: { ip: "127.0.0.1", userAgent: "vitest", requestId: "req-2" },
      }),
    ).rejects.toMatchObject({
      code: ERROR_CODES.FORBIDDEN_SCOPE,
      status: 403,
    });
    expect(tables.export_jobs).toHaveLength(2);

    const jobFail = await runAsyncExportJob({
      exportJobId: "exp-forbidden",
      deps: { adminSupabase: client, logger },
    });
    expect(jobFail.status).toBe("failed");
    expect(jobFail.errorMessage).toContain("FORBIDDEN_SCOPE");

    const siblingJobFail = await runAsyncExportJob({
      exportJobId: "exp-sibling",
      deps: { adminSupabase: client, logger },
    });
    expect(siblingJobFail.status).toBe("failed");
    expect(siblingJobFail.errorMessage).toContain("FORBIDDEN_SCOPE");

    const allowedDirect = await service.requestExport({
      module: "event_summary",
      input: { format: "html_pdf", recordId: allowedEventId },
      actor: coordActor,
      requestMeta: { ip: "127.0.0.1", userAgent: "vitest", requestId: "req-3" },
    });
    expect(allowedDirect.status).toBe("completed");
    expect(allowedDirect.storagePath).toMatch(/\.pdf$/);
    expect(uploads.get(allowedDirect.storagePath!)?.startsWith("%PDF-")).toBe(
      true,
    );
  });

  it("scopes coordinator bulk exports (clients, bookings, events, enquiries) to assigned records and excludes archived bookings", async () => {
    const adminId = "11111111-1111-4111-8111-111111111111";
    const coordId = "22222222-2222-4222-8222-222222222222";
    const otherCoordId = "33333333-3333-4333-8333-333333333333";

    const cEventId = "c0000000-0000-4000-8000-000000000001";
    const cBookingId = "c0000000-0000-4000-8000-000000000002";
    const cEnquiryId = "c0000000-0000-4000-8000-000000000003";
    const cArchivedId = "c0000000-0000-4000-8000-000000000004";
    const cOtherId = "c0000000-0000-4000-8000-000000000099";

    const bDirectId = "b0000000-0000-4000-8000-000000000001";
    const bFromEventId = "b0000000-0000-4000-8000-000000000002";
    const bArchivedId = "b0000000-0000-4000-8000-000000000003";
    const bOtherId = "b0000000-0000-4000-8000-000000000099";

    const eAssignedId = "e0000000-0000-4000-8000-000000000001";
    const eLinkedToDirectBookingId = "e0000000-0000-4000-8000-000000000002";
    const eOtherId = "e0000000-0000-4000-8000-000000000099";

    const enqDirectId = "d0000000-0000-4000-8000-000000000001";
    const enqConvertedBookingId = "d0000000-0000-4000-8000-000000000002";
    const enqOtherId = "d0000000-0000-4000-8000-000000000099";

    const { client, uploads } = createExportMockDb({
      staffProfiles: [
        { id: adminId, role_tier: "admin", status: "active", deleted_at: null },
        { id: coordId, role_tier: "coordinator", status: "active", deleted_at: null },
      ],
      staffAssignments: [
        { id: "sa-1", event_id: eAssignedId, staff_id: coordId, deleted_at: null },
        { id: "sa-other", event_id: eOtherId, staff_id: otherCoordId, deleted_at: null },
      ],
      clients: [
        { id: cEventId, client_code: "CL-0001", full_name: "Scoped Event Client", email: "e@test.pk", phone: "111", area: "Clifton", is_vip: false, created_at: "2026-12-01T00:00:00Z", deleted_at: null },
        { id: cBookingId, client_code: "CL-0002", full_name: "Scoped Booking Client", email: "b@test.pk", phone: "222", area: "DHA", is_vip: true, created_at: "2026-12-02T00:00:00Z", deleted_at: null },
        { id: cEnquiryId, client_code: "CL-0003", full_name: "Scoped Enquiry Client", email: "q@test.pk", phone: "333", area: "Gulberg", is_vip: false, created_at: "2026-12-03T00:00:00Z", deleted_at: null },
        { id: cArchivedId, client_code: "CL-0004", full_name: "Archived Only Client", email: "a@test.pk", phone: "444", area: "Clifton", is_vip: false, created_at: "2026-12-04T00:00:00Z", deleted_at: null },
        { id: cOtherId, client_code: "CL-0099", full_name: "Unassigned Studio Client", email: "o@test.pk", phone: "999", area: "Secret", is_vip: true, created_at: "2026-12-05T00:00:00Z", deleted_at: null },
      ],
      bookings: [
        { id: bDirectId, booking_code: "BK-2026-001", reference_id: "ELG-001", client_id: cBookingId, assigned_coordinator_id: coordId, title: "Direct Coord Booking", event_type: "Wedding", event_date: "2027-05-01", venue: "Venue A", status: "confirmed", currency: "USD", agreed_amount: "9000.00", created_at: "2026-12-01T00:00:00Z", deleted_at: null },
        { id: bFromEventId, booking_code: "BK-2026-002", reference_id: "ELG-002", client_id: cEventId, assigned_coordinator_id: otherCoordId, title: "Booking Via Event Assignment", event_type: "Reception", event_date: "2027-05-02", venue: "Venue B", status: "in_progress", currency: "PKR", agreed_amount: "500000.00", created_at: "2026-12-02T00:00:00Z", deleted_at: null },
        { id: bArchivedId, booking_code: "BK-2026-003", reference_id: "ELG-003", client_id: cArchivedId, assigned_coordinator_id: coordId, title: "Archived Coord Booking", event_type: "Gala", event_date: "2027-05-03", venue: "Venue C", status: "archived", currency: "USD", agreed_amount: "3000.00", created_at: "2026-12-03T00:00:00Z", deleted_at: null },
        { id: bOtherId, booking_code: "BK-2026-099", reference_id: "ELG-099", client_id: cOtherId, assigned_coordinator_id: otherCoordId, title: "Unassigned Studio Booking", event_type: "Gala", event_date: "2027-05-04", venue: "Venue Z", status: "confirmed", currency: "USD", agreed_amount: "25000.00", created_at: "2026-12-04T00:00:00Z", deleted_at: null },
      ],
      events: [
        { id: eAssignedId, event_code: "EVT-2026-001", booking_id: bFromEventId, client_id: cEventId, title: "Assigned Event", event_type: "Reception", event_date: "2027-05-02", venue: "Venue B", guest_count: 200, status: "confirmed", deleted_at: null },
        { id: eLinkedToDirectBookingId, event_code: "EVT-2026-002", booking_id: bDirectId, client_id: cBookingId, title: "Event Linked To Direct Booking", event_type: "Wedding", event_date: "2027-05-01", venue: "Venue A", guest_count: 300, status: "in_planning", deleted_at: null },
        { id: eOtherId, event_code: "EVT-2026-099", booking_id: bOtherId, client_id: cOtherId, title: "Unassigned Studio Event", event_type: "Gala", event_date: "2027-05-04", venue: "Venue Z", guest_count: 150, status: "confirmed", deleted_at: null },
      ],
      enquiries: [
        { id: enqDirectId, enquiry_code: "ENQ-2026-001", source: "internal_portal", client_id: cEnquiryId, contact_name: "Direct Lead", contact_email: "lead1@test.pk", contact_phone: "333", event_type: "Nikkah", preferred_event_date: "2027-06-01", status: "proposal_sent", assigned_coordinator_id: coordId, converted_booking_id: null, created_at: "2026-12-01T00:00:00Z", deleted_at: null },
        { id: enqConvertedBookingId, enquiry_code: "ENQ-2026-002", source: "public_web", client_id: cBookingId, contact_name: "Converted Lead", contact_email: "lead2@test.pk", contact_phone: "222", event_type: "Wedding", preferred_event_date: "2027-05-01", status: "confirmed", assigned_coordinator_id: otherCoordId, converted_booking_id: bDirectId, created_at: "2026-12-02T00:00:00Z", deleted_at: null },
        { id: enqOtherId, enquiry_code: "ENQ-2026-099", source: "public_web", client_id: cOtherId, contact_name: "Unassigned Lead", contact_email: "lead99@test.pk", contact_phone: "999", event_type: "Gala", preferred_event_date: "2027-07-01", status: "new_enquiry", assigned_coordinator_id: otherCoordId, converted_booking_id: bOtherId, created_at: "2026-12-03T00:00:00Z", deleted_at: null },
      ],
      exportJobs: [
        { id: "job-clients", export_code: "EXP-C", requested_by: coordId, module: "clients", format: "csv", filters: {}, status: "queued" },
        { id: "job-bookings", export_code: "EXP-B", requested_by: coordId, module: "bookings", format: "csv", filters: {}, status: "queued" },
        { id: "job-events", export_code: "EXP-E", requested_by: coordId, module: "events", format: "csv", filters: {}, status: "queued" },
        { id: "job-enquiries", export_code: "EXP-Q", requested_by: coordId, module: "enquiries", format: "csv", filters: {}, status: "queued" },
        { id: "job-admin-clients", export_code: "EXP-AC", requested_by: adminId, module: "clients", format: "csv", filters: {}, status: "queued" },
      ],
    });

    const logger = createLogger("silent", "test");

    const clientsRes = await runAsyncExportJob({
      exportJobId: "job-clients",
      deps: { adminSupabase: client, logger },
    });
    expect(clientsRes.status).toBe("completed");
    expect(clientsRes.rowCount).toBe(3);
    const clientsCsv = uploads.get(clientsRes.storagePath!) ?? "";
    expect(clientsCsv).toContain("CL-0001");
    expect(clientsCsv).toContain("CL-0002");
    expect(clientsCsv).toContain("CL-0003");
    expect(clientsCsv).not.toContain("CL-0004");
    expect(clientsCsv).not.toContain("CL-0099");

    const bookingsRes = await runAsyncExportJob({
      exportJobId: "job-bookings",
      deps: { adminSupabase: client, logger },
    });
    expect(bookingsRes.status).toBe("completed");
    expect(bookingsRes.rowCount).toBe(2);
    const bookingsCsv = uploads.get(bookingsRes.storagePath!) ?? "";
    expect(bookingsCsv).toContain("BK-2026-001");
    expect(bookingsCsv).toContain("BK-2026-002");
    expect(bookingsCsv).toContain("REDACTED");
    expect(bookingsCsv).not.toContain("9000.00");
    expect(bookingsCsv).not.toContain("BK-2026-003");
    expect(bookingsCsv).not.toContain("BK-2026-099");

    const eventsRes = await runAsyncExportJob({
      exportJobId: "job-events",
      deps: { adminSupabase: client, logger },
    });
    expect(eventsRes.status).toBe("completed");
    expect(eventsRes.rowCount).toBe(1);
    const eventsCsv = uploads.get(eventsRes.storagePath!) ?? "";
    expect(eventsCsv).toContain("EVT-2026-001");
    expect(eventsCsv).not.toContain("EVT-2026-002");
    expect(eventsCsv).not.toContain("EVT-2026-099");

    const enquiriesRes = await runAsyncExportJob({
      exportJobId: "job-enquiries",
      deps: { adminSupabase: client, logger },
    });
    expect(enquiriesRes.status).toBe("completed");
    expect(enquiriesRes.rowCount).toBe(2);
    const enquiriesCsv = uploads.get(enquiriesRes.storagePath!) ?? "";
    expect(enquiriesCsv).toContain("ENQ-2026-001");
    expect(enquiriesCsv).toContain("ENQ-2026-002");
    expect(enquiriesCsv).not.toContain("ENQ-2026-099");

    const adminClientsRes = await runAsyncExportJob({
      exportJobId: "job-admin-clients",
      deps: { adminSupabase: client, logger },
    });
    expect(adminClientsRes.status).toBe("completed");
    expect(adminClientsRes.rowCount).toBe(5);
  });

  it("returns empty header-only CSV cleanly without passing empty .in() when coordinator scope is empty", async () => {
    const emptyCoordId = "44444444-4444-4444-8444-444444444444";
    const otherCoordId = "33333333-3333-4333-8333-333333333333";

    const { client, uploads } = createExportMockDb({
      staffProfiles: [
        { id: emptyCoordId, role_tier: "coordinator", status: "active", deleted_at: null },
      ],
      clients: [
        { id: "c-1", client_code: "CL-0099", full_name: "Other Client", email: "o@test.pk", phone: "999", area: null, is_vip: false, created_at: "2026-12-01T00:00:00Z", deleted_at: null },
      ],
      bookings: [
        { id: "b-1", booking_code: "BK-0099", reference_id: "ELG-099", client_id: "c-1", assigned_coordinator_id: otherCoordId, title: "Other", event_type: "Gala", event_date: "2027-05-01", venue: "Hall", status: "confirmed", currency: "USD", agreed_amount: "1000.00", created_at: "2026-12-01T00:00:00Z", deleted_at: null },
      ],
      events: [
        { id: "e-1", event_code: "EVT-0099", booking_id: "b-1", client_id: "c-1", title: "Other Event", event_type: "Gala", event_date: "2027-05-01", venue: "Hall", guest_count: 50, status: "confirmed", deleted_at: null },
      ],
      enquiries: [
        { id: "q-1", enquiry_code: "ENQ-0099", source: "public_web", client_id: "c-1", contact_name: "Other Lead", contact_email: "o@test.pk", contact_phone: "999", event_type: "Gala", preferred_event_date: null, status: "new_enquiry", assigned_coordinator_id: otherCoordId, converted_booking_id: null, created_at: "2026-12-01T00:00:00Z", deleted_at: null },
      ],
      exportJobs: [
        { id: "empty-clients", export_code: "EXP-EC", requested_by: emptyCoordId, module: "clients", format: "csv", filters: {}, status: "queued" },
        { id: "empty-bookings", export_code: "EXP-EB", requested_by: emptyCoordId, module: "bookings", format: "csv", filters: {}, status: "queued" },
        { id: "empty-events", export_code: "EXP-EE", requested_by: emptyCoordId, module: "events", format: "csv", filters: {}, status: "queued" },
        { id: "empty-enquiries", export_code: "EXP-EQ", requested_by: emptyCoordId, module: "enquiries", format: "csv", filters: {}, status: "queued" },
      ],
    });

    const logger = createLogger("silent", "test");

    for (const [jobId, expectedHeader] of [
      ["empty-clients", "Client Code,Full Name,Email,Phone,Area,VIP,Created At\r\n"],
      ["empty-bookings", "Booking Code,Reference ID,Title,Type,Date,Venue,Status,Currency,Agreed Amount,Created At\r\n"],
      ["empty-events", "Event Code,Title,Type,Event Date,Venue,Guest Count,Status\r\n"],
      ["empty-enquiries", "Code,Source,Name,Email,Phone,Event Type,Preferred Date,Status,Created At\r\n"],
    ] as const) {
      const res = await runAsyncExportJob({
        exportJobId: jobId,
        deps: { adminSupabase: client, logger },
      });
      expect(res.status).toBe("completed");
      expect(res.rowCount).toBe(0);
      expect(uploads.get(res.storagePath!)).toBe(expectedHeader);
    }
  });

  it("keeps payments, staff_audit, and receipt strictly Admin-only in requestExport and runAsyncExportJob", async () => {
    const coordId = "22222222-2222-4222-8222-222222222222";
    const { client } = createExportMockDb({
      staffProfiles: [
        { id: coordId, role_tier: "coordinator", status: "active", deleted_at: null },
      ],
      exportJobs: [
        { id: "adm-pay", export_code: "EXP-AP", requested_by: coordId, module: "payments", format: "csv", filters: {}, status: "queued" },
        { id: "adm-audit", export_code: "EXP-AA", requested_by: coordId, module: "staff_audit", format: "csv", filters: {}, status: "queued" },
        { id: "adm-receipt", export_code: "EXP-AR", requested_by: coordId, module: "receipt", format: "html_pdf", filters: { recordId: "pay-1" }, status: "queued" },
      ],
    });
    const logger = createLogger("silent", "test");
    const coordActor = makeAuth({
      userId: coordId,
      roleTier: "coordinator",
      permissions: [...DEFAULT_COORDINATOR_PERMISSIONS, PERMISSIONS.EXPORT_CREATE],
    });
    const service = createSupabaseExportsService({
      env: TEST_ENV,
      logger,
      adminSupabase: client,
    });

    for (const [module, recordId] of [
      ["payments", undefined],
      ["staff_audit", undefined],
      ["receipt", "99999999-9999-4999-8999-999999999999"],
    ] as const) {
      await expect(
        service.requestExport({
          module,
          input: recordId ? { format: "html_pdf", recordId } : { format: "csv" },
          actor: coordActor,
          requestMeta: { ip: "127.0.0.1", userAgent: "vitest", requestId: `r-${module}` },
        }),
      ).rejects.toMatchObject({
        code: ERROR_CODES.ADMIN_AUTHORIZATION_REQUIRED,
        status: 403,
      });
    }

    for (const jobId of ["adm-pay", "adm-audit", "adm-receipt"]) {
      const res = await runAsyncExportJob({
        exportJobId: jobId,
        deps: { adminSupabase: client, logger },
      });
      expect(res.status).toBe("failed");
      expect(res.errorMessage).toContain("ADMIN_AUTHORIZATION_REQUIRED");
    }
  });

  it("excludes archived or soft-deleted parent bookings (and their converted enquiries) reached via assignedEvents", async () => {
    const coordId = "22222222-2222-4222-8222-222222222222";
    const otherCoordId = "33333333-3333-4333-8333-333333333333";

    const cEventClientId = "c1000000-0000-4000-8000-000000000001";
    const cArchivedBookingOnlyClientId = "c1000000-0000-4000-8000-000000000002";
    const cDeletedBookingOnlyClientId = "c1000000-0000-4000-8000-000000000003";

    const bArchivedId = "b1000000-0000-4000-8000-000000000001";
    const bSoftDeletedId = "b1000000-0000-4000-8000-000000000002";

    const eArchivedParentId = "e1000000-0000-4000-8000-000000000001";
    const eDeletedParentId = "e1000000-0000-4000-8000-000000000002";

    const enqArchivedId = "d1000000-0000-4000-8000-000000000001";
    const enqDeletedId = "d1000000-0000-4000-8000-000000000002";

    const { client, uploads } = createExportMockDb({
      staffProfiles: [
        { id: coordId, role_tier: "coordinator", status: "active", deleted_at: null },
      ],
      staffAssignments: [
        { id: "sa-arch", event_id: eArchivedParentId, staff_id: coordId, deleted_at: null },
        { id: "sa-del", event_id: eDeletedParentId, staff_id: coordId, deleted_at: null },
      ],
      clients: [
        { id: cEventClientId, client_code: "CL-EVT", full_name: "Event Client", email: "ev@test.pk", phone: "111", area: "DHA", is_vip: false, created_at: "2026-12-01T00:00:00Z", deleted_at: null },
        { id: cArchivedBookingOnlyClientId, client_code: "CL-ARCH", full_name: "Archived Booking Client", email: "ar@test.pk", phone: "222", area: "DHA", is_vip: false, created_at: "2026-12-02T00:00:00Z", deleted_at: null },
        { id: cDeletedBookingOnlyClientId, client_code: "CL-DEL", full_name: "Deleted Booking Client", email: "dl@test.pk", phone: "333", area: "DHA", is_vip: false, created_at: "2026-12-03T00:00:00Z", deleted_at: null },
      ],
      bookings: [
        { id: bArchivedId, booking_code: "BK-ARCH", reference_id: "ELG-A1", client_id: cArchivedBookingOnlyClientId, assigned_coordinator_id: otherCoordId, title: "Archived Parent Booking", event_type: "Gala", event_date: "2027-05-01", venue: "Venue A", status: "archived", currency: "USD", agreed_amount: "5000.00", created_at: "2026-12-01T00:00:00Z", deleted_at: null },
        { id: bSoftDeletedId, booking_code: "BK-DEL", reference_id: "ELG-D1", client_id: cDeletedBookingOnlyClientId, assigned_coordinator_id: coordId, title: "Soft Deleted Parent Booking", event_type: "Gala", event_date: "2027-05-02", venue: "Venue B", status: "confirmed", currency: "USD", agreed_amount: "7000.00", created_at: "2026-12-02T00:00:00Z", deleted_at: "2026-12-05T00:00:00Z" },
      ],
      events: [
        { id: eArchivedParentId, event_code: "EVT-ARCH-PARENT", booking_id: bArchivedId, client_id: cEventClientId, title: "Event Under Archived Booking", event_type: "Gala", event_date: "2027-05-01", venue: "Venue A", guest_count: 100, status: "confirmed", deleted_at: null },
        { id: eDeletedParentId, event_code: "EVT-DEL-PARENT", booking_id: bSoftDeletedId, client_id: cEventClientId, title: "Event Under Deleted Booking", event_type: "Gala", event_date: "2027-05-02", venue: "Venue B", guest_count: 120, status: "confirmed", deleted_at: null },
      ],
      enquiries: [
        { id: enqArchivedId, enquiry_code: "ENQ-ARCH", source: "public_web", client_id: cArchivedBookingOnlyClientId, contact_name: "Archived Lead", contact_email: "arch@test.pk", contact_phone: "222", event_type: "Gala", preferred_event_date: "2027-05-01", status: "archived", assigned_coordinator_id: otherCoordId, converted_booking_id: bArchivedId, created_at: "2026-12-01T00:00:00Z", deleted_at: null },
        { id: enqDeletedId, enquiry_code: "ENQ-DEL", source: "public_web", client_id: cDeletedBookingOnlyClientId, contact_name: "Deleted Lead", contact_email: "del@test.pk", contact_phone: "333", event_type: "Gala", preferred_event_date: "2027-05-02", status: "confirmed", assigned_coordinator_id: otherCoordId, converted_booking_id: bSoftDeletedId, created_at: "2026-12-02T00:00:00Z", deleted_at: null },
      ],
      exportJobs: [
        { id: "arch-bookings", export_code: "EXP-AB", requested_by: coordId, module: "bookings", format: "csv", filters: {}, status: "queued" },
        { id: "arch-enquiries", export_code: "EXP-AQ", requested_by: coordId, module: "enquiries", format: "csv", filters: {}, status: "queued" },
        { id: "arch-clients", export_code: "EXP-AC", requested_by: coordId, module: "clients", format: "csv", filters: {}, status: "queued" },
      ],
    });

    const scope = await resolveCoordinatorExportScope(client, coordId);
    expect([...scope.eventIds].sort()).toEqual([eArchivedParentId, eDeletedParentId]);
    expect(scope.bookingIds).toEqual([]);
    expect(scope.enquiryIds).toEqual([]);
    expect(scope.clientIds).toEqual([cEventClientId]);

    const logger = createLogger("silent", "test");

    const bookingsRes = await runAsyncExportJob({
      exportJobId: "arch-bookings",
      deps: { adminSupabase: client, logger },
    });
    expect(bookingsRes.status).toBe("completed");
    expect(bookingsRes.rowCount).toBe(0);
    expect(uploads.get(bookingsRes.storagePath!)).not.toContain("BK-ARCH");
    expect(uploads.get(bookingsRes.storagePath!)).not.toContain("BK-DEL");

    const enquiriesRes = await runAsyncExportJob({
      exportJobId: "arch-enquiries",
      deps: { adminSupabase: client, logger },
    });
    expect(enquiriesRes.status).toBe("completed");
    expect(enquiriesRes.rowCount).toBe(0);
    expect(uploads.get(enquiriesRes.storagePath!)).not.toContain("ENQ-ARCH");
    expect(uploads.get(enquiriesRes.storagePath!)).not.toContain("ENQ-DEL");

    const clientsRes = await runAsyncExportJob({
      exportJobId: "arch-clients",
      deps: { adminSupabase: client, logger },
    });
    expect(clientsRes.status).toBe("completed");
    expect(clientsRes.rowCount).toBe(1);
    const clientsCsv = uploads.get(clientsRes.storagePath!) ?? "";
    expect(clientsCsv).toContain("CL-EVT");
    expect(clientsCsv).not.toContain("CL-ARCH");
    expect(clientsCsv).not.toContain("CL-DEL");
  });

  it("rejects soft-deleted event upfront with 403 FORBIDDEN_SCOPE in requestExport even when an active staff_assignments row exists", async () => {
    const coordId = "22222222-2222-4222-8222-222222222222";
    const otherCoordId = "33333333-3333-4333-8333-333333333333";
    const softDeletedEventId = "eeeeeeee-0000-4000-8000-000000000404";
    const hiddenBookingId = "bbbbbbbb-0000-4000-8000-000000000404";
    const hiddenClientId = "cccccccc-0000-4000-8000-000000000404";

    const { client, tables } = createExportMockDb({
      staffProfiles: [
        { id: coordId, role_tier: "coordinator", status: "active", deleted_at: null },
      ],
      staffAssignments: [
        { id: "sa-stale", event_id: softDeletedEventId, staff_id: coordId, deleted_at: null },
      ],
      clients: [
        { id: hiddenClientId, client_code: "CL-404", full_name: "Hidden Client", email: "h@test.pk", phone: "404", area: null, is_vip: false, created_at: "2026-12-01T00:00:00Z", deleted_at: null },
      ],
      bookings: [
        { id: hiddenBookingId, booking_code: "BK-404", reference_id: "ELG-404", client_id: hiddenClientId, assigned_coordinator_id: otherCoordId, title: "Hidden Booking", event_type: "Gala", event_date: "2027-06-01", venue: "Hall", status: "confirmed", currency: "USD", agreed_amount: "4000.00", created_at: "2026-12-01T00:00:00Z", deleted_at: null },
      ],
      events: [
        {
          id: softDeletedEventId,
          event_code: "EVT-404",
          booking_id: hiddenBookingId,
          client_id: hiddenClientId,
          title: "Soft Deleted Event",
          event_type: "Gala",
          event_date: "2027-06-01",
          start_time: "2027-06-01T18:00:00Z",
          end_time: "2027-06-01T22:00:00Z",
          venue: "Hall",
          guest_count: 50,
          status: "confirmed",
          description: null,
          deleted_at: "2026-12-05T00:00:00Z",
        },
      ],
      exportJobs: [
        {
          id: "job-soft-deleted-event",
          export_code: "EXP-404",
          requested_by: coordId,
          module: "event_summary",
          format: "html_pdf",
          filters: { recordId: softDeletedEventId },
          status: "queued",
        },
      ],
    });

    const scope = await resolveCoordinatorExportScope(client, coordId);
    expect(scope).toEqual({
      eventIds: [],
      bookingIds: [],
      enquiryIds: [],
      clientIds: [],
    });

    const logger = createLogger("silent", "test");
    const coordActor = makeAuth({
      userId: coordId,
      roleTier: "coordinator",
      permissions: [...DEFAULT_COORDINATOR_PERMISSIONS, PERMISSIONS.EXPORT_CREATE],
    });
    const service = createSupabaseExportsService({
      env: TEST_ENV,
      logger,
      adminSupabase: client,
    });

    await expect(
      service.requestExport({
        module: "event_summary",
        input: { format: "html_pdf", recordId: softDeletedEventId },
        actor: coordActor,
        requestMeta: { ip: "127.0.0.1", userAgent: "vitest", requestId: "req-soft-del" },
      }),
    ).rejects.toMatchObject({
      code: ERROR_CODES.FORBIDDEN_SCOPE,
      status: 403,
    });
    expect(tables.export_jobs).toHaveLength(1);

    const jobFail = await runAsyncExportJob({
      exportJobId: "job-soft-deleted-event",
      deps: { adminSupabase: client, logger },
    });
    expect(jobFail.status).toBe("failed");
    expect(jobFail.errorMessage).toContain("FORBIDDEN_SCOPE");
  });

  it("propagates database errors in resolveCoordinatorExportScope and executeScopedQuery (500 in requestExport and failed job status)", async () => {
    const coordId = "22222222-2222-4222-8222-222222222222";
    const allowedEventId = "eeeeeeee-0000-4000-8000-000000000001";
    const clientId = "cccccccc-0000-4000-8000-000000000001";
    const logger = createLogger("silent", "test");
    const coordActor = makeAuth({
      userId: coordId,
      roleTier: "coordinator",
      permissions: [...DEFAULT_COORDINATOR_PERMISSIONS, PERMISSIONS.EXPORT_CREATE],
    });

    // 1) Error during bookings query in resolveCoordinatorExportScope
    const bookingsErrDb = createExportMockDb({
      staffProfiles: [
        { id: coordId, role_tier: "coordinator", status: "active", deleted_at: null },
      ],
      staffAssignments: [
        { id: "sa-1", event_id: allowedEventId, staff_id: coordId, deleted_at: null },
      ],
      exportJobs: [
        { id: "job-db-err-bookings", export_code: "EXP-ERR1", requested_by: coordId, module: "clients", format: "csv", filters: {}, status: "queued" },
      ],
      tableErrors: { bookings: "bookings read timeout" },
    });

    const bookingsErrService = createSupabaseExportsService({
      env: TEST_ENV,
      logger,
      adminSupabase: bookingsErrDb.client,
    });

    await expect(
      bookingsErrService.requestExport({
        module: "event_summary",
        input: { format: "html_pdf", recordId: allowedEventId },
        actor: coordActor,
        requestMeta: { ip: "127.0.0.1", userAgent: "vitest", requestId: "req-err-1" },
      }),
    ).rejects.toMatchObject({
      code: ERROR_CODES.INTERNAL_ERROR,
      status: 500,
    });
    expect(bookingsErrDb.tables.export_jobs).toHaveLength(1);

    const bookingsJobRes = await runAsyncExportJob({
      exportJobId: "job-db-err-bookings",
      deps: { adminSupabase: bookingsErrDb.client, logger },
    });
    expect(bookingsJobRes).toMatchObject({
      exportJobId: "job-db-err-bookings",
      status: "failed",
      storagePath: null,
      downloadUrl: null,
      rowCount: 0,
    });
    expect(bookingsJobRes.errorMessage).toContain("bookings read timeout");
    expect(bookingsErrDb.tables.export_jobs[0]?.status).toBe("failed");

    // 2) Error during events query in resolveCoordinatorExportScope
    const eventsErrDb = createExportMockDb({
      staffProfiles: [
        { id: coordId, role_tier: "coordinator", status: "active", deleted_at: null },
      ],
      staffAssignments: [
        { id: "sa-1", event_id: allowedEventId, staff_id: coordId, deleted_at: null },
      ],
      exportJobs: [
        { id: "job-db-err-events", export_code: "EXP-ERR2", requested_by: coordId, module: "events", format: "csv", filters: {}, status: "queued" },
      ],
      tableErrors: { events: "events table unavailable" },
    });

    const eventsErrService = createSupabaseExportsService({
      env: TEST_ENV,
      logger,
      adminSupabase: eventsErrDb.client,
    });

    await expect(
      eventsErrService.requestExport({
        module: "event_summary",
        input: { format: "html_pdf", recordId: allowedEventId },
        actor: coordActor,
        requestMeta: { ip: "127.0.0.1", userAgent: "vitest", requestId: "req-err-2" },
      }),
    ).rejects.toMatchObject({
      code: ERROR_CODES.INTERNAL_ERROR,
      status: 500,
    });

    const eventsJobRes = await runAsyncExportJob({
      exportJobId: "job-db-err-events",
      deps: { adminSupabase: eventsErrDb.client, logger },
    });
    expect(eventsJobRes.status).toBe("failed");
    expect(eventsJobRes.errorMessage).toContain("events table unavailable");

    // 3) Error during clients query in executeScopedQuery
    const clientsErrDb = createExportMockDb({
      staffProfiles: [
        { id: coordId, role_tier: "coordinator", status: "active", deleted_at: null },
      ],
      staffAssignments: [
        { id: "sa-1", event_id: allowedEventId, staff_id: coordId, deleted_at: null },
      ],
      events: [
        { id: allowedEventId, event_code: "EVT-1", booking_id: null, client_id: clientId, title: "Event", event_type: "Gala", event_date: "2027-05-01", venue: "Hall", guest_count: 100, status: "confirmed", deleted_at: null },
      ],
      exportJobs: [
        { id: "job-db-err-clients", export_code: "EXP-ERR3", requested_by: coordId, module: "clients", format: "csv", filters: {}, status: "queued" },
      ],
      tableErrors: { clients: "clients query failed" },
    });

    const clientsJobRes = await runAsyncExportJob({
      exportJobId: "job-db-err-clients",
      deps: { adminSupabase: clientsErrDb.client, logger },
    });
    expect(clientsJobRes.status).toBe("failed");
    expect(clientsJobRes.rowCount).toBe(0);
    expect(clientsJobRes.errorMessage).toContain("clients query failed");
  });

  it("generates a real application/pdf document starting with %PDF- for receipt exports", async () => {
    const buf = await renderPrintablePdfBuffer({
      title: "Official Payment Receipt — RCP-2041",
      subtitle: "Payment PAY-2041 · Dated 2026-12-01",
      rows: [{ label: "Amount", value: "PKR 250000.00" }],
      sectionTitle: "Line Items",
      items: [{ col1: "1", col2: "Stage Decor", col3: "PKR 250000.00" }],
    });
    expect(Buffer.from(buf).subarray(0, 5).toString("ascii")).toBe("%PDF-");

    const logger = createLogger("silent", "test");
    const adminId = "11111111-1111-4111-8111-111111111111";
    const paymentId = "99999999-9999-4999-8999-999999999999";
    const uploadedMeta: Array<{
      path: string;
      bytes: Uint8Array;
      contentType?: string;
    }> = [];

    const mockSupabase = {
      from: (table: string) => {
        if (table === "export_jobs") {
          return {
            select: () => ({
              eq: () => ({
                maybeSingle: () =>
                  Promise.resolve({
                    data: {
                      id: "job-pdf-receipt",
                      export_code: "EXP-PDF1",
                      requested_by: adminId,
                      module: "receipt",
                      format: "html_pdf",
                      filters: { recordId: paymentId },
                      status: "queued",
                    },
                    error: null,
                  }),
              }),
            }),
            update: () => ({
              eq: () => Promise.resolve({ error: null }),
            }),
          };
        }
        if (table === "staff_profiles") {
          return {
            select: () => ({
              eq: () => ({
                maybeSingle: () =>
                  Promise.resolve({
                    data: {
                      id: adminId,
                      role_tier: "admin",
                      status: "active",
                      deleted_at: null,
                    },
                    error: null,
                  }),
              }),
            }),
          };
        }
        if (table === "payments") {
          return {
            select: () => ({
              eq: () => ({
                maybeSingle: () =>
                  Promise.resolve({
                    data: {
                      id: paymentId,
                      payment_code: "PAY-2041",
                      receipt_code: "RCP-2041",
                      payment_type: "deposit",
                      payment_method: "bank_transfer",
                      currency: "PKR",
                      amount: "250000.00",
                      payment_date: "2026-12-01",
                      reference_number: "TRX-991",
                      notes: "Initial deposit",
                    },
                    error: null,
                  }),
              }),
            }),
          };
        }
        if (table === "notifications") {
          return {
            insert: () => Promise.resolve({ error: null }),
          };
        }
        throw new Error(`Unexpected table: ${table}`);
      },
      storage: {
        from: () => ({
          upload: (
            path: string,
            bytes: Uint8Array,
            opts?: { contentType?: string },
          ) => {
            uploadedMeta.push({ path, bytes, contentType: opts?.contentType });
            return Promise.resolve({ error: null });
          },
          createSignedUrl: (path: string) =>
            Promise.resolve({
              data: { signedUrl: `https://example.supabase.co/signed/${path}` },
              error: null,
            }),
        }),
      },
    } as unknown as TypedSupabaseClient;

    const jobResult = await runAsyncExportJob({
      exportJobId: "job-pdf-receipt",
      deps: { adminSupabase: mockSupabase, logger },
    });

    expect(jobResult.status).toBe("completed");
    expect(jobResult.storagePath).toBe(`${adminId}/EXP-PDF1.pdf`);
    expect(uploadedMeta).toHaveLength(1);
    expect(uploadedMeta[0]?.contentType).toBe("application/pdf");
    expect(
      Buffer.from(uploadedMeta[0]!.bytes).subarray(0, 5).toString("ascii"),
    ).toBe("%PDF-");
  });

  it("gates daily task reminders to 08:00 in studio_settings.timezone and falls back on invalid timezone", async () => {
    const logger = createLogger("silent", "test");
    const staffId = "cccccccc-0000-4000-8000-000000000001";
    const eventId = "bbbbbbbb-0000-4000-8000-000000000001";

    const buildMockAdmin = (timezone: string | null) =>
      ({
        from: (table: string) => {
          if (table === "studio_settings") {
            const b = {
              select: () => b,
              eq: () => b,
              maybeSingle: () =>
                Promise.resolve({
                  data: {
                    studio_name: "Élégans Events",
                    timezone,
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
              is: () => b,
              lt: () =>
                Promise.resolve({
                  data: [
                    {
                      id: "t-1",
                      task_code: "TSK-0001",
                      title: "Today Floral Delivery",
                      event_id: eventId,
                      assigned_to: staffId,
                      due_at: "2027-02-14T15:00:00Z",
                      status: "pending",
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
              in: () => b,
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
      }) as unknown as TypedSupabaseClient;

    // 2027-02-14T03:00:00Z is 08:00 in Asia/Karachi, but 22:00 (previous day) in America/New_York
    const threeUtc = new Date("2027-02-14T03:00:00Z");

    const nySend = vi.fn().mockResolvedValue(undefined);
    const nySkipped = await runDailyTaskReminders(
      {
        env: TEST_ENV,
        logger,
        adminSupabase: buildMockAdmin("America/New_York"),
        emailSender: {
          sendStaffInviteEmail: () => Promise.resolve(),
          sendTaskDigestEmail: nySend,
        },
      },
      threeUtc,
      { respectStudioLocalHour8: true },
    );
    expect(nySkipped).toEqual({ processedStaff: 0, emailsSent: 0 });
    expect(nySend).not.toHaveBeenCalled();

    // 2027-02-14T13:00:00Z is 08:00 EST in America/New_York
    const thirteenUtc = new Date("2027-02-14T13:00:00Z");
    const nySent = await runDailyTaskReminders(
      {
        env: TEST_ENV,
        logger,
        adminSupabase: buildMockAdmin("America/New_York"),
        emailSender: {
          sendStaffInviteEmail: () => Promise.resolve(),
          sendTaskDigestEmail: nySend,
        },
      },
      thirteenUtc,
      { respectStudioLocalHour8: true },
    );
    expect(nySent).toEqual({ processedStaff: 1, emailsSent: 1 });
    expect(nySend).toHaveBeenCalledTimes(1);

    // Invalid timezone falls back cleanly to Asia/Karachi (where 03:00Z is 08:00 PKT)
    const fallbackSend = vi.fn().mockResolvedValue(undefined);
    const fallbackRes = await runDailyTaskReminders(
      {
        env: TEST_ENV,
        logger,
        adminSupabase: buildMockAdmin("Invalid/Timezone"),
        emailSender: {
          sendStaffInviteEmail: () => Promise.resolve(),
          sendTaskDigestEmail: fallbackSend,
        },
      },
      threeUtc,
      { respectStudioLocalHour8: true },
    );
    expect(fallbackRes).toEqual({ processedStaff: 1, emailsSent: 1 });
    expect(fallbackSend).toHaveBeenCalledTimes(1);
  });
});
