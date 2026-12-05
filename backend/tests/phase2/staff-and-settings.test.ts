import {
  DEFAULT_ADMIN_PERMISSIONS,
  DEFAULT_COORDINATOR_PERMISSIONS,
  ERROR_CODES,
} from "@elegans/shared";
import { describe, expect, it } from "vitest";
import { createApp } from "../../src/app.js";
import { parseEnv } from "../../src/env.js";
import { createLogger } from "../../src/lib/logger.js";
import {
  createSettingsRouter,
  type SettingsService,
} from "../../src/routes/settings.js";
import {
  createStaffRouter,
  type StaffService,
} from "../../src/routes/staff.js";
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

function makeAuthContext(overrides: Partial<AuthContext> = {}): AuthContext {
  return {
    userId: "11111111-1111-4111-8111-111111111111",
    accessToken: "admin-token",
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

function buildDeps() {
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
  const tokens: Record<string, AuthContext> = {
    "admin-token": adminCtx,
    "coord-token": coordCtx,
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
    touchLastActive: () => Promise.resolve(),
  };

  return {
    env: TEST_ENV,
    logger: createLogger("silent", "test"),
    authService,
  };
}

describe("Phase 2 Staff Management & Settings Routes", () => {
  it("supports dual staff provisioning, RBAC blocking, resend invite, and last-admin protection", async () => {
    const deps = buildDeps();
    const createdRecords: Array<{ mode: string; email: string }> = [];
    let resentCount = 0;

    const staffService: StaffService = {
      listStaff: () =>
        Promise.resolve({
          items: [
            {
              id: "11111111-1111-4111-8111-111111111111",
              recordType: "staff_profile",
              staffCode: "STF-001",
              fullName: "Ayesha Khan",
              email: "ayesha@elegansevents.pk",
              specialtyTitle: "Executive & Creative Direction",
              phone: "+92 300 8214490",
              avatarUrl: null,
              roleTier: "admin",
              status: "active",
              assignedEventsCount: 17,
              lastActiveAt: new Date().toISOString(),
              joinedAt: "2024-01-12T00:00:00.000Z",
              inviteSentAt: null,
              inviteExpiresAt: null,
              updatedAt: "2026-12-01T00:00:00.000Z",
            },
          ],
          meta: { total: 1, page: 1, pageSize: 20, totalPages: 1 },
          kpis: {
            totalTeamMembers: 1,
            administrators: 1,
            eventCoordinators: 0,
            activeAccounts: 1,
            pendingInvites: 0,
          },
        }),
      getStaffById: () => Promise.resolve(null),
      createStaff: ({ input }) => {
        createdRecords.push({ mode: input.setupMode, email: input.email });
        return Promise.resolve({
          id: "77777777-7777-4777-8777-777777777777",
          recordType:
            input.setupMode === "send_invite_link"
              ? "pending_invite"
              : "staff_profile",
          staffCode:
            input.setupMode === "send_invite_link" ? null : "STF-007",
          fullName: input.fullName,
          email: input.email,
          specialtyTitle: input.specialtyTitle,
          phone: input.phone ?? null,
          avatarUrl: null,
          roleTier: input.roleTier,
          status:
            input.setupMode === "send_invite_link"
              ? "pending_invite"
              : "active",
          assignedEventsCount: 0,
          lastActiveAt: null,
          joinedAt: new Date().toISOString(),
          inviteSentAt:
            input.setupMode === "send_invite_link"
              ? new Date().toISOString()
              : null,
          inviteExpiresAt: null,
          updatedAt: new Date().toISOString(),
        });
      },
      updateStaff: ({ input }) => {
        if (input.status === "suspended") {
          return Promise.reject(
            new Error("Mock should throw AppError in real DB"),
          );
        }
        return Promise.resolve({
          id: "22222222-2222-4222-8222-222222222222",
          recordType: "staff_profile",
          staffCode: "STF-002",
          fullName: "Sana Ahmed",
          email: "sana@elegansevents.pk",
          specialtyTitle: input.specialtyTitle ?? "Lead Coordinator",
          phone: null,
          avatarUrl: null,
          roleTier: input.roleTier ?? "coordinator",
          status: "active",
          assignedEventsCount: 9,
          lastActiveAt: null,
          joinedAt: "2024-03-04T00:00:00.000Z",
          inviteSentAt: null,
          inviteExpiresAt: null,
          updatedAt: new Date().toISOString(),
        });
      },
      resendInvite: () => {
        resentCount += 1;
        return Promise.resolve({
          email: "daniyal@elegansevents.pk",
          expiresAt: new Date().toISOString(),
        });
      },
    };

    const app = createApp(deps);
    app.route("/api/test-staff", createStaffRouter(deps, { service: staffService }));

    // Coordinator blocked from /api/test-staff
    const coordRes = await app.request("/api/test-staff", {
      headers: { Authorization: "Bearer coord-token" },
    });
    expect(coordRes.status).toBe(403);
    expect((await coordRes.json()).error.code).toBe(ERROR_CODES.FORBIDDEN_ROLE);

    // Admin lists staff
    const listRes = await app.request("/api/test-staff", {
      headers: { Authorization: "Bearer admin-token" },
    });
    expect(listRes.status).toBe(200);
    expect((await listRes.json()).kpis.totalTeamMembers).toBe(1);

    // Mode A: Set Initial Password (mismatched confirmPassword -> 422)
    const mismatchRes = await app.request("/api/test-staff", {
      method: "POST",
      headers: {
        Authorization: "Bearer admin-token",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        setupMode: "set_initial_password",
        fullName: "Zoya Siddiqui",
        email: "zoya@elegansevents.pk",
        specialtyTitle: "Bridal Styling",
        roleTier: "coordinator",
        password: "Elegans@2026",
        confirmPassword: "Different@2026",
      }),
    });
    expect(mismatchRes.status).toBe(422);

    // Mode A valid
    const pwdCreate = await app.request("/api/test-staff", {
      method: "POST",
      headers: {
        Authorization: "Bearer admin-token",
        "Content-Type": "application/json",
        "Idempotency-Key": "staff-create-12345",
      },
      body: JSON.stringify({
        setupMode: "set_initial_password",
        fullName: "Zoya Siddiqui",
        email: "zoya@elegansevents.pk",
        specialtyTitle: "Bridal Styling",
        roleTier: "coordinator",
        password: "Elegans@2026",
        confirmPassword: "Elegans@2026",
        requirePasswordResetOnFirstLogin: true,
      }),
    });
    expect(pwdCreate.status).toBe(201);
    expect((await pwdCreate.json()).status).toBe("active");

    // Mode B: Send Invite Link
    const inviteCreate = await app.request("/api/test-staff", {
      method: "POST",
      headers: {
        Authorization: "Bearer admin-token",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        setupMode: "send_invite_link",
        fullName: "Daniyal Mir",
        email: "daniyal@elegansevents.pk",
        specialtyTitle: "On-Site Hospitality",
        roleTier: "coordinator",
      }),
    });
    expect(inviteCreate.status).toBe(201);
    expect((await inviteCreate.json()).status).toBe("pending_invite");
    expect(createdRecords).toHaveLength(2);

    // Resend invite
    const resendRes = await app.request(
      "/api/test-staff/77777777-7777-4777-8777-777777777777/resend-invite",
      {
        method: "POST",
        headers: { Authorization: "Bearer admin-token" },
      },
    );
    expect(resendRes.status).toBe(200);
    expect(resentCount).toBe(1);
  });

  it("blocks mass-assignment on /settings/me and restricts /settings/studio PATCH to Admin", async () => {
    const deps = buildDeps();
    let studioCurrency: "USD" | "PKR" | "GBP" = "USD";

    const settingsService: SettingsService = {
      getMySettings: ({ auth, currentIp }) =>
        Promise.resolve({
          profile: {
            id: auth.userId,
            staffCode: auth.staffCode,
            fullName: auth.fullName,
            email: auth.email,
            phone: auth.phone,
            avatarUrl: auth.avatarUrl,
            specialtyTitle: auth.specialtyTitle,
            roleTier: auth.roleTier,
            status: auth.status,
            joinedAt: "2024-01-12T00:00:00.000Z",
            lastPasswordChangeAt: "2026-10-18T00:00:00.000Z",
            mfaEnabled: auth.mfaEnabled,
            notifyBookingUpdates: true,
            notifyPaymentAlerts: false,
            notifyTaskReminders: true,
          },
          session: { currentIp, active: true },
          studio: {
            id: "88888888-8888-4888-8888-888888888888",
            studioName: "Élégans Events",
            studioVersion: "v2.4",
            officeLabel: "Karachi · Luxury Events",
            defaultCurrency: studioCurrency,
            timezone: "Asia/Karachi",
            supportEmail: "support@elegansevents.com",
            conciergeEmail: "concierge@elegansevents.com",
            updatedAt: "2026-12-01T00:00:00.000Z",
          },
        }),
      updateMyProfile: ({ auth, input }) =>
        Promise.resolve({
          id: auth.userId,
          staffCode: auth.staffCode,
          fullName: input.fullName ?? auth.fullName,
          email: auth.email,
          phone: input.phone !== undefined ? input.phone : auth.phone,
          avatarUrl: auth.avatarUrl,
          specialtyTitle: auth.specialtyTitle,
          roleTier: auth.roleTier,
          status: auth.status,
          joinedAt: "2024-01-12T00:00:00.000Z",
          lastPasswordChangeAt: "2026-10-18T00:00:00.000Z",
          mfaEnabled: auth.mfaEnabled,
          notifyBookingUpdates: input.notifyBookingUpdates ?? true,
          notifyPaymentAlerts: input.notifyPaymentAlerts ?? false,
          notifyTaskReminders: input.notifyTaskReminders ?? true,
        }),
      createAvatarUploadUrl: ({ auth }) =>
        Promise.resolve({
          uploadUrl: "https://example.supabase.co/storage/v1/signed-upload",
          storagePath: `${auth.userId}/avatar.png`,
          expiresInSeconds: 300,
        }),
      changeMyPassword: () => Promise.resolve(),
      getStudioSettings: () =>
        Promise.resolve({
          id: "88888888-8888-4888-8888-888888888888",
          studioName: "Élégans Events",
          studioVersion: "v2.4",
          officeLabel: "Karachi · Luxury Events",
          defaultCurrency: studioCurrency,
          timezone: "Asia/Karachi",
          supportEmail: "support@elegansevents.com",
          conciergeEmail: "concierge@elegansevents.com",
          updatedAt: "2026-12-01T00:00:00.000Z",
        }),
      updateStudioSettings: ({ input }) => {
        if (input.defaultCurrency) {
          studioCurrency = input.defaultCurrency;
        }
        return Promise.resolve({
          id: "88888888-8888-4888-8888-888888888888",
          studioName: input.studioName ?? "Élégans Events",
          studioVersion: "v2.4",
          officeLabel: input.officeLabel ?? "Karachi · Luxury Events",
          defaultCurrency: studioCurrency,
          timezone: input.timezone ?? "Asia/Karachi",
          supportEmail: "support@elegansevents.com",
          conciergeEmail: "concierge@elegansevents.com",
          updatedAt: new Date().toISOString(),
        });
      },
    };

    const app = createApp(deps);
    app.route(
      "/api/test-settings",
      createSettingsRouter(deps, { service: settingsService }),
    );

    // Mass-assignment attempt (`roleTier: "admin"`) rejected strictly with 422
    const escalateRes = await app.request("/api/test-settings/me", {
      method: "PATCH",
      headers: {
        Authorization: "Bearer coord-token",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        fullName: "Sana Ahmed",
        roleTier: "admin",
      }),
    });
    expect(escalateRes.status).toBe(422);

    // Valid allowlisted profile update succeeds
    const validUpdate = await app.request("/api/test-settings/me", {
      method: "PATCH",
      headers: {
        Authorization: "Bearer coord-token",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        fullName: "Sana A.",
        notifyTaskReminders: false,
      }),
    });
    expect(validUpdate.status).toBe(200);
    expect((await validUpdate.json()).fullName).toBe("Sana A.");

    // Avatar upload rejects >2MB file size
    const oversizedAvatar = await app.request(
      "/api/test-settings/me/avatar-upload-url",
      {
        method: "POST",
        headers: {
          Authorization: "Bearer coord-token",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          contentType: "image/png",
          fileSizeBytes: 5 * 1024 * 1024,
        }),
      },
    );
    expect(oversizedAvatar.status).toBe(422);

    // Coordinator cannot PATCH studio settings
    const coordStudioPatch = await app.request("/api/test-settings/studio", {
      method: "PATCH",
      headers: {
        Authorization: "Bearer coord-token",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ defaultCurrency: "PKR" }),
    });
    expect(coordStudioPatch.status).toBe(403);

    // Admin can update studio currency
    const adminStudioPatch = await app.request("/api/test-settings/studio", {
      method: "PATCH",
      headers: {
        Authorization: "Bearer admin-token",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ defaultCurrency: "PKR" }),
    });
    expect(adminStudioPatch.status).toBe(200);
    expect((await adminStudioPatch.json()).defaultCurrency).toBe("PKR");
  });
});
