import {
  DEFAULT_ADMIN_PERMISSIONS,
  DEFAULT_COORDINATOR_PERMISSIONS,
  ERROR_CODES,
} from "@elegans/shared";
import { describe, expect, it, vi } from "vitest";
import { createApp } from "../../src/app.js";
import { parseEnv } from "../../src/env.js";
import { AppError } from "../../src/application/common/errors.js";
import {
  createSupabaseEventsService,
  type EventsService,
} from "../../src/application/services/operations/events.service.js";
import { type TasksService } from "../../src/application/services/operations/tasks.service.js";
import { createEventsRouter } from "../../src/http/routes/events.routes.js";
import { createTasksRouter } from "../../src/http/routes/tasks.routes.js";
import { translateDatabaseError } from "../../src/infrastructure/db/errors.js";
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
      defaultCurrency: "USD",
      timezone: "Asia/Karachi",
    },
    ...overrides,
  };
}

function buildAuthDeps() {
  const admin = makeAuth();
  const coordinator = makeAuth({
    userId: "22222222-2222-4222-8222-222222222222",
    accessToken: "coord-token",
    staffCode: "STF-002",
    email: "sana@elegansevents.pk",
    fullName: "Sana Ahmed",
    roleTier: "coordinator",
    permissions: [...DEFAULT_COORDINATOR_PERMISSIONS],
  });
  const tokens: Record<string, AuthContext> = {
    "admin-token": admin,
    "coord-token": coordinator,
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

  return { admin, coordinator, authService };
}

describe("Phase 3: Events, GiST Shift Overlap, and Tasks", () => {
  it("translates database 23P01 and P0001 conflict/authorization errors cleanly", () => {
    const gistErr = translateDatabaseError({
      code: "23P01",
      message: "conflicting key value violates exclusion constraint staff_assignments_no_overlap",
    });
    expect(gistErr?.status).toBe(409);
    expect(gistErr?.code).toBe(ERROR_CODES.STAFF_SHIFT_OVERLAP);

    const overlapRpcErr = translateDatabaseError({
      code: "P0001",
      message: "STAFF_SHIFT_OVERLAP: EVT-2026-002",
    });
    expect(overlapRpcErr?.status).toBe(409);
    expect(overlapRpcErr?.code).toBe(ERROR_CODES.STAFF_SHIFT_OVERLAP);

    const adminReqErr = translateDatabaseError({
      code: "42501",
      message: "ADMIN_AUTHORIZATION_REQUIRED",
    });
    expect(adminReqErr?.status).toBe(403);
    expect(adminReqErr?.code).toBe(ERROR_CODES.ADMIN_AUTHORIZATION_REQUIRED);
  });

  it("blocks coordinators from event creation/staff assignment while returning 409 on shift overlap", async () => {
    const { authService } = buildAuthDeps();
    const logger = createLogger("silent", "test");
    const app = createApp({ env: TEST_ENV, logger, authService });

    const assignStaffSpy = vi
      .fn()
      .mockRejectedValueOnce(
        new AppError({
          code: ERROR_CODES.STAFF_SHIFT_OVERLAP,
          status: 409,
          message: "Staff member is already booked during this time window.",
        }),
      )
      .mockResolvedValueOnce({
        ok: true as const,
        assignmentId: "99999999-9999-4999-8999-999999999999",
        eventId: "77777777-7777-4777-8777-777777777777",
        staffId: "22222222-2222-4222-8222-222222222222",
        shiftStart: "2027-03-15T14:00:00Z",
        shiftEnd: "2027-03-15T22:00:00Z",
      });

    const eventsService: EventsService = {
      listEvents: () =>
        Promise.resolve({
          items: [],
          meta: { total: 0, page: 1, pageSize: 20, totalPages: 1 },
          kpis: {
            totalEvents: 0,
            confirmed: 0,
            inPlanning: 0,
            completed: 0,
            upcomingThisMonth: 0,
          },
        }),
      createEventWizard: () =>
        Promise.resolve({
          ok: true as const,
          eventId: "77777777-7777-4777-8777-777777777777",
          eventCode: "EVT-2027-001",
        }),
      getEventWorkspace: () => Promise.resolve(null),
      updateEvent: ({ id, input }) =>
        Promise.resolve({
          id,
          eventCode: "EVT-2027-001",
          title: input.title ?? "Grand Baraat",
          eventType: input.eventType ?? "Wedding",
          clientId: "88888888-8888-4888-8888-888888888888",
          clientName: "Zainab & Tariq",
          bookingId: null,
          eventDate: "2027-03-15",
          startTime: "2027-03-15T14:00:00Z",
          endTime: "2027-03-15T22:00:00Z",
          teardownTime: input.teardownTime ?? null,
          area: input.area ?? null,
          vipCount: input.vipCount ?? null,
          description: input.description ?? null,
          venue: input.venue ?? "Pearl Continental",
          guestCount: input.guestCount ?? 450,
          status: input.status ?? "confirmed",
          myAccessTier: "assigned_lead",
          createdAt: "2026-12-01T10:00:00Z",
          updatedAt: "2026-12-01T10:00:00Z",
        }),
      assignStaff: assignStaffSpy,
      removeStaffAssignment: () => Promise.resolve(),
      linkEventVendor: () => Promise.reject(new Error("unused")),
      updateEventVendor: () => Promise.reject(new Error("unused")),
      unlinkEventVendor: () => Promise.resolve(),
      softDeleteEvent: () => Promise.resolve(),
    };

    app.route(
      "/test-events",
      createEventsRouter({ env: TEST_ENV, logger, authService }, eventsService),
    );

    const coordCreate = await app.request("/test-events", {
      method: "POST",
      headers: {
        Authorization: "Bearer coord-token",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        title: "Grand Baraat",
        eventType: "Wedding",
        clientId: "88888888-8888-4888-8888-888888888888",
        eventDate: "2027-03-15",
        startTime: "2027-03-15T14:00:00Z",
        endTime: "2027-03-15T22:00:00Z",
        venue: "Pearl Continental",
      }),
    });
    expect(coordCreate.status).toBe(403);

    const adminCreate = await app.request("/test-events", {
      method: "POST",
      headers: {
        Authorization: "Bearer admin-token",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        title: "Grand Baraat",
        eventType: "Wedding",
        clientId: "88888888-8888-4888-8888-888888888888",
        eventDate: "2027-03-15",
        startTime: "2027-03-15T14:00:00Z",
        endTime: "2027-03-15T22:00:00Z",
        venue: "Pearl Continental",
      }),
    });
    expect(adminCreate.status).toBe(201);

    const conflictAssign = await app.request(
      "/test-events/77777777-7777-4777-8777-777777777777/staff",
      {
        method: "POST",
        headers: {
          Authorization: "Bearer admin-token",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          staffId: "22222222-2222-4222-8222-222222222222",
          assignmentRole: "Lead Coordinator",
          accessTier: "assigned_lead",
          shiftStart: "2027-03-15T14:00:00Z",
          shiftEnd: "2027-03-15T22:00:00Z",
        }),
      },
    );
    expect(conflictAssign.status).toBe(409);

    const cleanAssign = await app.request(
      "/test-events/77777777-7777-4777-8777-777777777777/staff",
      {
        method: "POST",
        headers: {
          Authorization: "Bearer admin-token",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          staffId: "22222222-2222-4222-8222-222222222222",
          assignmentRole: "Lead Coordinator",
          accessTier: "assigned_lead",
        }),
      },
    );
    expect(cleanAssign.status).toBe(201);
  });

  it("gates task creation to admin and permits coordinators to update their own task status", async () => {
    const { authService } = buildAuthDeps();
    const logger = createLogger("silent", "test");
    const app = createApp({ env: TEST_ENV, logger, authService });

    const tasksService: TasksService = {
      listTasks: ({ query }) =>
        Promise.resolve({
          items: [],
          meta: { total: 0, page: 1, pageSize: 20, totalPages: 1 },
          kpis: {
            totalTasks: 0,
            pendingTasks: 0,
            inProgressTasks: 0,
            completedTasks: 0,
            overdueTasks: 0,
            dueSoonTasks: 0,
          },
          ...(query.view === "overview"
            ? {
                overviewBuckets: {
                  overdue: [],
                  dueSoon: [],
                  upcoming: [],
                },
              }
            : {}),
        }),
      createTask: ({ input }) =>
        Promise.resolve({
          id: "aaaaaaaa-1111-4111-8111-111111111111",
          taskCode: "TSK-0001",
          eventId: input.eventId,
          eventCode: "EVT-2027-001",
          eventTitle: "Grand Baraat",
          assignedTo: input.assignedTo,
          assignedToName: "Sana Ahmed",
          title: input.title,
          description: input.description ?? null,
          checklist: input.checklist,
          dueAt: input.dueAt,
          priority: input.priority,
          status: input.status,
          isOverdue: false,
          isDueSoon: true,
          completedAt: null,
          createdAt: "2026-12-01T10:00:00Z",
          updatedAt: "2026-12-01T10:00:00Z",
        }),
      getTaskDetail: () => Promise.resolve(null),
      updateTask: () => Promise.reject(new Error("unused")),
      updateTaskStatus: ({ id, input }) =>
        Promise.resolve({
          id,
          taskCode: "TSK-0001",
          eventId: "77777777-7777-4777-8777-777777777777",
          eventCode: "EVT-2027-001",
          eventTitle: "Grand Baraat",
          assignedTo: "22222222-2222-4222-8222-222222222222",
          assignedToName: "Sana Ahmed",
          title: "Confirm stage florals",
          description: null,
          checklist: input.checklist ?? [],
          dueAt: "2027-03-14T12:00:00Z",
          priority: "high",
          status: input.status,
          isOverdue: false,
          isDueSoon: false,
          completedAt:
            input.status === "completed" ? "2026-12-05T12:00:00Z" : null,
          createdAt: "2026-12-01T10:00:00Z",
          updatedAt: "2026-12-05T12:00:00Z",
        }),
      queryTask: () => Promise.resolve(),
      softDeleteTask: () => Promise.resolve(),
    };

    app.route(
      "/test-tasks",
      createTasksRouter({ env: TEST_ENV, logger, authService }, tasksService),
    );

    const coordCreateTask = await app.request("/test-tasks", {
      method: "POST",
      headers: {
        Authorization: "Bearer coord-token",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        title: "Confirm stage florals",
        eventId: "77777777-7777-4777-8777-777777777777",
        assignedTo: "22222222-2222-4222-8222-222222222222",
        dueAt: "2027-03-14T12:00:00Z",
      }),
    });
    expect(coordCreateTask.status).toBe(403);

    const coordOverview = await app.request("/test-tasks?view=overview", {
      headers: { Authorization: "Bearer coord-token" },
    });
    expect(coordOverview.status).toBe(200);
    const overviewBody = (await coordOverview.json()) as {
      overviewBuckets?: { overdue: unknown[] };
    };
    expect(overviewBody.overviewBuckets).toBeDefined();

    const coordStatusUpdate = await app.request(
      "/test-tasks/aaaaaaaa-1111-4111-8111-111111111111/status",
      {
        method: "PATCH",
        headers: {
          Authorization: "Bearer coord-token",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          status: "completed",
          note: "Florals confirmed with vendor.",
        }),
      },
    );
    expect(coordStatusUpdate.status).toBe(200);
    const updatedTask = (await coordStatusUpdate.json()) as {
      status: string;
      completedAt: string | null;
    };
    expect(updatedTask.status).toBe("completed");
    expect(updatedTask.completedAt).not.toBeNull();
  });

  it("rejects createEventWizard when booking belongs to a different client (422)", async () => {
    const mockAdmin = {
      from: (table: string) => {
        if (table === "clients") {
          return {
            select: () => ({
              eq: () => ({
                is: () => ({
                  maybeSingle: () =>
                    Promise.resolve({ data: { id: "11111111-1111-4111-8111-111111111111" }, error: null }),
                }),
              }),
            }),
          };
        }
        if (table === "bookings") {
          return {
            select: () => ({
              eq: () => ({
                is: () => ({
                  maybeSingle: () =>
                    Promise.resolve({
                      data: {
                        id: "22222222-2222-4222-8222-222222222222",
                        client_id: "99999999-9999-4999-8999-999999999999",
                      },
                      error: null,
                    }),
                }),
              }),
            }),
          };
        }
        return {};
      },
    } as unknown as TypedSupabaseClient;

    const svc = createSupabaseEventsService({
      env: TEST_ENV,
      logger: createLogger("silent", "test"),
      adminSupabase: mockAdmin,
    });

    await expect(
      svc.createEventWizard({
        input: {
          clientId: "11111111-1111-4111-8111-111111111111",
          bookingId: "22222222-2222-4222-8222-222222222222",
          title: "Mehndi Gala",
          eventType: "Wedding",
          eventDate: "2027-02-14",
          startTime: "2027-02-14T18:00:00+05:00",
          endTime: "2027-02-14T23:00:00+05:00",
          venue: "Pearl Continental",
          status: "in_planning",
          staffAssignments: [],
          vendorLinks: [],
          tasks: [],
        },
        actor: makeAuth(),
        requestMeta: { ip: "127.0.0.1", userAgent: null, requestId: "req-1" },
      }),
    ).rejects.toMatchObject({ status: 422, code: ERROR_CODES.VALIDATION_ERROR });
  });

  it("links and unlinks event vendors (Admin only) with 409 duplicate, 404 missing, and audit logs", async () => {
    const { authService } = buildAuthDeps();
    const logger = createLogger("silent", "test");
    const eventId = "77777777-7777-4777-8777-777777777777";
    const vendorId = "33333333-3333-4333-8333-333333333333";
    const missingVendorId = "44444444-4444-4444-8444-444444444444";
    const linkId = "55555555-5555-4555-8555-555555555555";

    const auditActions: string[] = [];
    let hasLink = false;
    let eventExists = true;
    let vendorExists = true;
    let forceDuplicateError = false;

    const mockAdmin = {
      from: (table: string) => {
        if (table === "events") {
          return {
            select: () => ({
              eq: () => ({
                is: () => ({
                  maybeSingle: () =>
                    Promise.resolve({
                      data: eventExists ? { id: eventId } : null,
                      error: null,
                    }),
                }),
              }),
            }),
          };
        }
        if (table === "vendors") {
          return {
            select: () => ({
              eq: () => ({
                is: () => ({
                  maybeSingle: () =>
                    Promise.resolve({
                      data: vendorExists ? { id: vendorId } : null,
                      error: null,
                    }),
                }),
              }),
            }),
          };
        }
        if (table === "event_vendors") {
          return {
            insert: (payload: { status?: string; notes?: string | null }) => ({
              select: () => ({
                single: () => {
                  if (forceDuplicateError) {
                    return Promise.resolve({
                      data: null,
                      error: { code: "23505", message: "duplicate key value" },
                    });
                  }
                  hasLink = true;
                  return Promise.resolve({
                    data: {
                      id: linkId,
                      event_id: eventId,
                      vendor_id: vendorId,
                      status: payload.status ?? "pending_quote",
                      notes: payload.notes ?? null,
                    },
                    error: null,
                  });
                },
              }),
            }),
            select: () => ({
              eq: () => ({
                eq: () => ({
                  maybeSingle: () =>
                    Promise.resolve({
                      data: hasLink
                        ? {
                            id: linkId,
                            event_id: eventId,
                            vendor_id: vendorId,
                            status: "pending_quote",
                            notes: null,
                          }
                        : null,
                      error: null,
                    }),
                }),
              }),
            }),
            delete: () => ({
              eq: () => {
                hasLink = false;
                return Promise.resolve({ error: null });
              },
            }),
          };
        }
        if (table === "audit_logs") {
          return {
            insert: (row: { action: string }) => {
              auditActions.push(row.action);
              return Promise.resolve({ error: null });
            },
          };
        }
        return {};
      },
    } as unknown as TypedSupabaseClient;

    const app = createApp({ env: TEST_ENV, logger, authService });
    app.route(
      "/test-events",
      createEventsRouter({
        env: TEST_ENV,
        logger,
        authService,
        adminSupabase: mockAdmin,
      }),
    );

    // Coordinator forbidden on POST & DELETE
    const coordLink = await app.request(`/test-events/${eventId}/vendors`, {
      method: "POST",
      headers: {
        Authorization: "Bearer coord-token",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ vendorId }),
    });
    expect(coordLink.status).toBe(403);

    const coordUnlink = await app.request(
      `/test-events/${eventId}/vendors/${vendorId}`,
      {
        method: "DELETE",
        headers: { Authorization: "Bearer coord-token" },
      },
    );
    expect(coordUnlink.status).toBe(403);

    // 404 when event does not exist
    eventExists = false;
    const missingEventLink = await app.request(`/test-events/${eventId}/vendors`, {
      method: "POST",
      headers: {
        Authorization: "Bearer admin-token",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ vendorId }),
    });
    expect(missingEventLink.status).toBe(404);
    eventExists = true;

    // 404 when vendor does not exist
    vendorExists = false;
    const missingVendorLink = await app.request(`/test-events/${eventId}/vendors`, {
      method: "POST",
      headers: {
        Authorization: "Bearer admin-token",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ vendorId: missingVendorId }),
    });
    expect(missingVendorLink.status).toBe(404);
    vendorExists = true;

    // 201 on valid link + audit log
    const created = await app.request(`/test-events/${eventId}/vendors`, {
      method: "POST",
      headers: {
        Authorization: "Bearer admin-token",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ vendorId, status: "confirmed", notes: "Stage decor" }),
    });
    expect(created.status).toBe(201);
    const createdBody = (await created.json()) as {
      linkId: string;
      eventId: string;
      vendorId: string;
      status: string;
      notes: string | null;
    };
    expect(createdBody).toEqual({
      linkId,
      eventId,
      vendorId,
      status: "confirmed",
      notes: "Stage decor",
    });
    expect(auditActions).toContain("event.vendor_linked");

    // 409 VENDOR_ALREADY_LINKED on duplicate (23505)
    forceDuplicateError = true;
    const duplicate = await app.request(`/test-events/${eventId}/vendors`, {
      method: "POST",
      headers: {
        Authorization: "Bearer admin-token",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ vendorId }),
    });
    expect(duplicate.status).toBe(409);
    const dupBody = (await duplicate.json()) as { error: { code: string } };
    expect(dupBody.error.code).toBe(ERROR_CODES.VENDOR_ALREADY_LINKED);
    forceDuplicateError = false;

    // 200 ActionSuccessResponseSchema on unlink + audit log
    const unlinked = await app.request(
      `/test-events/${eventId}/vendors/${vendorId}`,
      {
        method: "DELETE",
        headers: { Authorization: "Bearer admin-token" },
      },
    );
    expect(unlinked.status).toBe(200);
    const unlinkedBody = (await unlinked.json()) as { ok: boolean; message: string };
    expect(unlinkedBody.ok).toBe(true);
    expect(auditActions).toContain("event.vendor_unlinked");

    // 404 when link does not exist
    const missingLink = await app.request(
      `/test-events/${eventId}/vendors/${vendorId}`,
      {
        method: "DELETE",
        headers: { Authorization: "Bearer admin-token" },
      },
    );
    expect(missingLink.status).toBe(404);
  });

  it("rejects mismatched booking/client on PATCH /api/events/:id and normalizes empty vendor notes to null", async () => {
    const { authService } = buildAuthDeps();
    const logger = createLogger("silent", "test");
    const eventId = "77777777-7777-4777-8777-777777777777";
    const clientA = "11111111-1111-4111-8111-111111111111";
    const clientB = "22222222-2222-4222-8222-222222222222";
    const bookingId = "88888888-8888-4888-8888-888888888888";
    const vendorId = "33333333-3333-4333-8333-333333333333";
    const linkId = "55555555-5555-4555-8555-555555555555";
    let capturedNotes: string | null | undefined;

    const mockUser = {
      from: (table: string) => {
        if (table === "events") {
          return {
            select: () => ({
              eq: () => ({
                is: () => ({
                  maybeSingle: () =>
                    Promise.resolve({
                      data: {
                        id: eventId,
                        client_id: clientA,
                        booking_id: bookingId,
                        start_time: "2027-01-10T10:00:00Z",
                        end_time: "2027-01-10T18:00:00Z",
                        updated_at: "2026-12-01T00:00:00Z",
                      },
                      error: null,
                    }),
                }),
              }),
            }),
          };
        }
        if (table === "staff_assignments") {
          return {
            select: () => ({
              eq: () => ({
                eq: () => ({
                  is: () => ({
                    maybeSingle: () =>
                      Promise.resolve({ data: null, error: null }),
                  }),
                }),
              }),
            }),
          };
        }
        throw new Error(`Unexpected user table: ${table}`);
      },
    };

    const mockAdmin = {
      from: (table: string) => {
        if (table === "bookings") {
          return {
            select: () => ({
              eq: () => ({
                is: () => ({
                  maybeSingle: () =>
                    Promise.resolve({
                      data: { id: bookingId, client_id: clientA },
                      error: null,
                    }),
                }),
              }),
            }),
          };
        }
        if (table === "event_vendors") {
          return {
            select: () => ({
              eq: () => ({
                eq: () => ({
                  maybeSingle: () =>
                    Promise.resolve({
                      data: {
                        id: linkId,
                        event_id: eventId,
                        vendor_id: vendorId,
                        status: "pending_quote",
                        notes: "old",
                      },
                      error: null,
                    }),
                }),
              }),
            }),
            update: (payload: { notes?: string | null }) => {
              capturedNotes = payload.notes;
              return {
                eq: () => ({
                  select: () => ({
                    single: () =>
                      Promise.resolve({
                        data: {
                          id: linkId,
                          event_id: eventId,
                          vendor_id: vendorId,
                          status: "pending_quote",
                          notes: payload.notes ?? null,
                        },
                        error: null,
                      }),
                  }),
                }),
              };
            },
          };
        }
        if (table === "audit_logs") {
          return { insert: () => Promise.resolve({ error: null }) };
        }
        throw new Error(`Unexpected admin table: ${table}`);
      },
    };

    const service = createSupabaseEventsService({
      env: TEST_ENV,
      logger,
      authService,
      adminSupabase: mockAdmin as unknown as TypedSupabaseClient,
    });

    await expect(
      service.updateEvent({
        id: eventId,
        input: { clientId: clientB },
        actor: makeAuth(),
        userSupabase: mockUser as unknown as TypedSupabaseClient,
        requestMeta: { ip: "127.0.0.1", userAgent: null, requestId: "req-1" },
      }),
    ).rejects.toMatchObject({ status: 422, code: ERROR_CODES.VALIDATION_ERROR });

    const vendorResult = await service.updateEventVendor({
      id: eventId,
      vendorId,
      input: { notes: "   " },
      actor: makeAuth(),
      requestMeta: { ip: "127.0.0.1", userAgent: null, requestId: "req-1" },
    });
    expect(capturedNotes).toBeNull();
    expect(vendorResult.notes).toBeNull();
  });
});
