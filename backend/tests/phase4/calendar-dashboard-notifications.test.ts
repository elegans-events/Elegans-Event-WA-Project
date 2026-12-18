import {
  DEFAULT_ADMIN_PERMISSIONS,
  DEFAULT_COORDINATOR_PERMISSIONS,
} from "@elegans/shared";
import { describe, expect, it } from "vitest";
import { createApp } from "../../src/app.js";
import { parseEnv } from "../../src/env.js";
import { type DashboardService } from "../../src/application/services/finance/dashboard.service.js";
import { type CalendarService } from "../../src/application/services/operations/calendar.service.js";
import { createSupabaseNotificationsService } from "../../src/application/services/platform/notifications.service.js";
import {
  formatDateInTimezone,
  getCalendarWindow,
  zonedWallClockToUtcIso,
} from "../../src/domain/time/timezone.js";
import { createCalendarRouter } from "../../src/http/routes/calendar.routes.js";
import { createDashboardRouter } from "../../src/http/routes/dashboard.routes.js";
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

describe("Phase 4: Calendar Timezone, Dashboards & Notifications", () => {
  it("converts PKT (UTC+5) and UTC midnight boundaries accurately without shifting dates", () => {
    // 23:30 PKT on 2027-02-14 is 18:30 UTC on 2027-02-14
    const pktLateNight = "2027-02-14T18:30:00.000Z";
    // 00:30 PKT on 2027-02-15 is 19:30 UTC on 2027-02-14 (different calendar day vs UTC!)
    const pktAfterMidnight = "2027-02-14T19:30:00.000Z";

    expect(formatDateInTimezone(pktLateNight, "Asia/Karachi")).toBe("2027-02-14");
    expect(formatDateInTimezone(pktAfterMidnight, "Asia/Karachi")).toBe(
      "2027-02-15",
    );
    expect(formatDateInTimezone(pktAfterMidnight, "UTC")).toBe("2027-02-14");

    const dayWin = getCalendarWindow("day", "2027-02-14", "Asia/Karachi");
    expect(dayWin.windowStartIso).toBe("2027-02-13T19:00:00.000Z");
    expect(dayWin.windowEndIso).toBe("2027-02-14T19:00:00.000Z");

    expect(zonedWallClockToUtcIso("2027-02-15", "Asia/Karachi", 0, 0, 0, 0)).toBe(
      "2027-02-14T19:00:00.000Z",
    );
  });

  it("blocks coordinators from /dashboard/admin while allowing /dashboard/coordinator and /calendar", async () => {
    const { authService } = buildAuthDeps();
    const logger = createLogger("silent", "test");
    const app = createApp({ env: TEST_ENV, logger, authService });

    const calendarService: CalendarService = {
      getCalendar: ({ query }) =>
        Promise.resolve({
          timezone: "Asia/Karachi",
          view: query.view,
          anchorDate: query.date ?? "2027-02-14",
          windowStartIso: "2027-02-13T19:00:00.000Z",
          windowEndIso: "2027-02-14T19:00:00.000Z",
          summary: {
            eventsThisMonth: 2,
            tasksThisMonth: 5,
            weeklyTaskDeadlines: 3,
            eventsCount: 1,
            tasksCount: 1,
          },
          events: [],
          tasks: [],
        }),
    };

    const dashboardService: DashboardService = {
      getAdminDashboard: () =>
        Promise.resolve({
          kpis: {
            totalClients: 12,
            totalEnquiries: 4,
            upcomingEvents: 5,
            confirmedBookings: 6,
            pendingPayments: 2,
            outstandingBalances: "18500.00",
            primaryCurrency: "USD",
          },
          currencyBreakdown: [],
          upcomingEvents: [],
          recentActivity: [],
          attentionTasks: [],
        }),
      getCoordinatorDashboard: () =>
        Promise.resolve({
          kpis: {
            assignedTasksTotal: 5,
            pendingCount: 2,
            inProgressCount: 2,
            completedCount: 1,
          },
          upcomingAssignedEvents: [],
          recentActivity: [],
          attentionTasks: [],
        }),
    };

    app.route(
      "/test-calendar",
      createCalendarRouter({ env: TEST_ENV, logger, authService }, calendarService),
    );
    app.route(
      "/test-dashboard",
      createDashboardRouter(
        { env: TEST_ENV, logger, authService },
        dashboardService,
      ),
    );

    const coordAdminDash = await app.request("/test-dashboard/admin", {
      headers: { Authorization: "Bearer coord-token" },
    });
    expect(coordAdminDash.status).toBe(403);

    const adminDash = await app.request("/test-dashboard/admin", {
      headers: { Authorization: "Bearer admin-token" },
    });
    expect(adminDash.status).toBe(200);

    const coordDash = await app.request("/test-dashboard/coordinator?tab=overdue", {
      headers: { Authorization: "Bearer coord-token" },
    });
    expect(coordDash.status).toBe(200);

    const calRes = await app.request(
      "/test-calendar?view=day&date=2027-02-14&include=all",
      {
        headers: { Authorization: "Bearer coord-token" },
      },
    );
    expect(calRes.status).toBe(200);
  });

  it("masks targetUrl and flags isRestrictedArchive when a notification points to an archived or unassigned record", async () => {
    const { coordinator } = buildAuthDeps();
    const accessibleEventId = "77777777-7777-4777-8777-777777777777";
    const archivedBookingId = "88888888-8888-4888-8888-888888888888";

    const notificationRows = [
      {
        id: "10000000-0000-4000-8000-000000000001",
        recipient_id: coordinator.userId,
        actor_id: null,
        category: "event_updated",
        title: "Assigned Event Updated",
        body: "Guest count updated.",
        target_type: "event",
        target_id: accessibleEventId,
        target_code: "EVT-2027-001",
        is_read: false,
        read_at: null,
        created_at: "2026-12-05T10:00:00Z",
      },
      {
        id: "10000000-0000-4000-8000-000000000002",
        recipient_id: coordinator.userId,
        actor_id: null,
        category: "booking_status_changed",
        title: "Booking Archived",
        body: "Booking moved to archive.",
        target_type: "booking",
        target_id: archivedBookingId,
        target_code: "BK-2026-009",
        is_read: true,
        read_at: "2026-12-05T09:00:00Z",
        created_at: "2026-12-05T08:00:00Z",
      },
    ];

    const makeBuilder = (table: string) => {
      const state: { data: unknown[] } = { data: [] };
      if (table === "notifications") state.data = notificationRows;
      if (table === "events") state.data = [{ id: accessibleEventId }];
      // bookings returns [] because archivedBookingId is excluded by RLS for coordinator
      const chain = {
        select: () => chain,
        eq: () => chain,
        in: () => chain,
        is: () => chain,
        order: () => Promise.resolve({ data: state.data, error: null }),
        then: (resolve: (val: { data: unknown[]; error: null }) => void) =>
          resolve({ data: state.data, error: null }),
      };
      return chain;
    };

    const mockUserSupabase = {
      from: (table: string) => makeBuilder(table),
    } as unknown as TypedSupabaseClient;

    const svc = createSupabaseNotificationsService();
    const feed = await svc.listNotifications({
      query: { page: 1, pageSize: 20, filter: "all" },
      actor: coordinator,
      userSupabase: mockUserSupabase,
    });

    expect(feed.unreadCount).toBe(1);
    expect(feed.items[0]?.targetUrl).toBe(`/events/${accessibleEventId}`);
    expect(feed.items[0]?.isRestrictedArchive).toBe(false);
    expect(feed.items[1]?.targetUrl).toBeNull();
    expect(feed.items[1]?.isRestrictedArchive).toBe(true);
  });
});
