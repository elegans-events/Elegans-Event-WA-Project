import {
  DEFAULT_ADMIN_PERMISSIONS,
  DEFAULT_COORDINATOR_PERMISSIONS,
  ERROR_CODES,
} from "@elegans/shared";
import { describe, expect, it, vi } from "vitest";
import { createApp } from "../../src/app.js";
import { parseEnv } from "../../src/env.js";
import { AppError, translateDatabaseError } from "../../src/lib/errors.js";
import { createLogger } from "../../src/lib/logger.js";
import { createEventsRouter, type EventsService } from "../../src/routes/events.js";
import { createTasksRouter, type TasksService } from "../../src/routes/tasks.js";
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
      updateEventVendor: () => Promise.reject(new Error("unused")),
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
});
