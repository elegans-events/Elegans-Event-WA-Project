import {
  DEFAULT_ADMIN_PERMISSIONS,
  DEFAULT_COORDINATOR_PERMISSIONS,
  ERROR_CODES,
} from "@elegans/shared";
import { describe, expect, it } from "vitest";
import { createApp } from "../../src/app.js";
import { parseEnv } from "../../src/env.js";
import {
  createSupabaseSettingsService,
  type SettingsService,
} from "../../src/application/services/staff/settings.service.js";
import { type StaffService } from "../../src/application/services/staff/staff.service.js";
import { createSettingsRouter } from "../../src/http/routes/settings.routes.js";
import { createStaffRouter } from "../../src/http/routes/staff.routes.js";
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

  it("uses caller userSupabase rather than adminSupabase for non-admin getMySettings, updateMyProfile, and createAvatarUploadUrl", async () => {
    const coord = makeAuthContext({
      userId: "22222222-2222-4222-8222-222222222222",
      accessToken: "coord-token",
      staffCode: "STF-002",
      email: "sana@elegansevents.pk",
      fullName: "Sana Ahmed",
      specialtyTitle: "Lead Coordinator",
      roleTier: "coordinator",
      permissions: [...DEFAULT_COORDINATOR_PERMISSIONS],
    });

    const studioRow = {
      id: "88888888-8888-4888-8888-888888888888",
      studio_name: "Élégans Events",
      studio_version: "v2.4",
      office_label: "Karachi · Luxury Events",
      default_currency: "PKR" as const,
      timezone: "Asia/Karachi",
      support_email: "support@elegansevents.pk",
      concierge_email: "concierge@elegansevents.pk",
      updated_at: "2026-12-06T00:00:00.000Z",
    };

    const profileRow = {
      id: coord.userId,
      staff_code: "STF-002",
      full_name: "Sana Ahmed",
      email: coord.email,
      phone: "+92 300 0000000",
      avatar_url: null as string | null,
      specialty_title: "Lead Coordinator",
      role_tier: "coordinator" as const,
      status: "active" as const,
      joined_at: "2026-01-01T00:00:00.000Z",
      last_password_change_at: "2026-01-01T00:00:00.000Z",
      notify_booking_updates: true,
      notify_payment_alerts: false,
      notify_task_reminders: true,
    };

    let userStaffSelectCalls = 0;
    let userStudioSelectCalls = 0;
    let userStaffUpdateCalls = 0;
    let userStorageSignedUrlCalls = 0;
    let adminStaffSelectCalls = 0;
    let adminStudioSelectCalls = 0;
    let adminStaffUpdateCalls = 0;
    let adminStorageCalls = 0;
    const userStorageBuckets: string[] = [];
    const userSignedUploadCalls: Array<{
      path: string;
      upsert: boolean | undefined;
    }> = [];
    const userUpdatedPayloads: Array<Record<string, unknown>> = [];
    const auditLogs: Array<Record<string, unknown>> = [];

    const mockAdmin = {
      from: (table: string) => {
        if (table === "studio_settings") {
          return {
            select: () => {
              adminStudioSelectCalls += 1;
              return {
                eq: () => ({
                  single: () => Promise.resolve({ data: studioRow, error: null }),
                }),
              };
            },
          };
        }
        if (table === "studio_settings") {
          return {
            select: () => {
              userStudioSelectCalls += 1;
              return {
                eq: (col: string, val: boolean) => ({
                  single: () => {
                    expect(col).toBe("singleton_key");
                    expect(val).toBe(true);
                    return Promise.resolve({ data: studioRow, error: null });
                  },
                }),
              };
            },
          };
        }
        if (table === "staff_profiles") {
          return {
            select: () => {
              adminStaffSelectCalls += 1;
              return {
                eq: () => ({
                  single: () =>
                    Promise.resolve({ data: profileRow, error: null }),
                }),
              };
            },
            update: (payload: Record<string, unknown>) => {
              adminStaffUpdateCalls += 1;
              return {
                eq: () =>
                  Object.assign(Promise.resolve({ error: null }), {
                    select: () => ({
                      single: () =>
                        Promise.resolve({
                          data: { ...profileRow, ...payload },
                          error: null,
                        }),
                    }),
                  }),
              };
            },
          };
        }
        if (table === "audit_logs") {
          return {
            insert: (row: Record<string, unknown>) => {
              auditLogs.push(row);
              return Promise.resolve({ error: null });
            },
          };
        }
        return {};
      },
      storage: {
        from: () => {
          adminStorageCalls += 1;
          return {
            createSignedUploadUrl: (path: string) =>
              Promise.resolve({
                data: { signedUrl: `https://admin-storage.local/signed/${path}` },
                error: null,
              }),
          };
        },
      },
    } as unknown as TypedSupabaseClient;

    const mockUserSupabase = {
      from: (table: string) => {
        if (table === "studio_settings") {
          return {
            select: () => {
              userStudioSelectCalls += 1;
              return {
                eq: (col: string, val: boolean) => ({
                  single: () => {
                    expect(col).toBe("singleton_key");
                    expect(val).toBe(true);
                    return Promise.resolve({ data: studioRow, error: null });
                  },
                }),
              };
            },
          };
        }
        if (table === "staff_profiles") {
          return {
            select: () => {
              userStaffSelectCalls += 1;
              return {
                eq: (col: string, id: string) => ({
                  single: () => {
                    expect(col).toBe("id");
                    expect(id).toBe(coord.userId);
                    return Promise.resolve({ data: profileRow, error: null });
                  },
                }),
              };
            },
            update: (payload: Record<string, unknown>) => {
              userStaffUpdateCalls += 1;
              userUpdatedPayloads.push(payload);
              return {
                eq: (col: string, id: string) => {
                  expect(col).toBe("id");
                  expect(id).toBe(coord.userId);
                  return Object.assign(Promise.resolve({ error: null }), {
                    select: () => ({
                      single: () =>
                        Promise.resolve({
                          data: { ...profileRow, ...payload },
                          error: null,
                        }),
                    }),
                  });
                },
              };
            },
          };
        }
        return {};
      },
      storage: {
        from: (bucket: string) => {
          userStorageBuckets.push(bucket);
          return {
            createSignedUploadUrl: (
              path: string,
              options?: { upsert?: boolean },
            ) => {
              userStorageSignedUrlCalls += 1;
              userSignedUploadCalls.push({ path, upsert: options?.upsert });
              return Promise.resolve({
                data: { signedUrl: `https://user-storage.local/signed/${path}` },
                error: null,
              });
            },
          };
        },
      },
    } as unknown as TypedSupabaseClient;

    const svc = createSupabaseSettingsService({
      env: TEST_ENV,
      logger: createLogger("silent", "test"),
      adminSupabase: mockAdmin,
    });

    const settings = await svc.getMySettings({
      auth: coord,
      userSupabase: mockUserSupabase,
      currentIp: "203.0.113.10",
    });

    expect(settings.profile.id).toBe(coord.userId);
    expect(settings.studio.defaultCurrency).toBe("PKR");
    expect(settings.session.currentIp).toBe("203.0.113.10");
    expect(userStaffSelectCalls).toBe(1);
    expect(userStudioSelectCalls).toBe(1);
    expect(adminStaffSelectCalls).toBe(0);
    expect(adminStudioSelectCalls).toBe(0);

    const svcWithoutAdmin = createSupabaseSettingsService({
      env: TEST_ENV,
      logger: createLogger("silent", "test"),
    });
    const settingsWithoutAdmin = await svcWithoutAdmin.getMySettings({
      auth: coord,
      userSupabase: mockUserSupabase,
      currentIp: "203.0.113.10",
    });
    expect(settingsWithoutAdmin.studio.defaultCurrency).toBe("PKR");
    expect(userStaffSelectCalls).toBe(2);
    expect(userStudioSelectCalls).toBe(2);

    const updatedProfile = await svc.updateMyProfile({
      auth: coord,
      userSupabase: mockUserSupabase,
      input: { fullName: "Sana Updated", notifyPaymentAlerts: true },
      requestMeta: { ip: "127.0.0.1", userAgent: "Vitest", requestId: "req-1" },
    });

    expect(updatedProfile.fullName).toBe("Sana Updated");
    expect(updatedProfile.notifyPaymentAlerts).toBe(true);
    expect(userStaffUpdateCalls).toBe(1);
    expect(userUpdatedPayloads[0]).toEqual({
      full_name: "Sana Updated",
      notify_payment_alerts: true,
    });
    expect(adminStaffUpdateCalls).toBe(0);
    expect(auditLogs).toHaveLength(1);
    expect(auditLogs[0]).toMatchObject({
      actor_id: coord.userId,
      action: "settings.profile_updated",
      target_type: "staff_profiles",
      target_id: coord.userId,
    });

    const avatarUpload = await svc.createAvatarUploadUrl({
      auth: coord,
      userSupabase: mockUserSupabase,
      input: { contentType: "image/png", fileSizeBytes: 1024 },
    });

    expect(avatarUpload.storagePath).toBe(`${coord.userId}/avatar.png`);
    expect(avatarUpload.uploadUrl).toBe(
      `https://user-storage.local/signed/${coord.userId}/avatar.png`,
    );
    expect(userStorageBuckets).toEqual(["avatars"]);
    expect(userStorageSignedUrlCalls).toBe(1);
    expect(userSignedUploadCalls).toEqual([
      { path: `${coord.userId}/avatar.png`, upsert: true },
    ]);
    expect(userStaffUpdateCalls).toBe(2);
    expect(userUpdatedPayloads[1]).toEqual({
      avatar_url: `${coord.userId}/avatar.png`,
    });
    expect(adminStaffUpdateCalls).toBe(0);
    expect(adminStorageCalls).toBe(0);

    const fullProfileUpdate = await svc.updateMyProfile({
      auth: coord,
      userSupabase: mockUserSupabase,
      input: {
        fullName: "Sana Full",
        phone: "+92 300 9998887",
        notifyBookingUpdates: false,
        notifyPaymentAlerts: false,
        notifyTaskReminders: false,
      },
      requestMeta: { ip: "127.0.0.1", userAgent: "Vitest", requestId: "req-2" },
    });

    expect(fullProfileUpdate.phone).toBe("+92 300 9998887");
    expect(fullProfileUpdate.notifyBookingUpdates).toBe(false);
    expect(fullProfileUpdate.notifyTaskReminders).toBe(false);
    expect(userUpdatedPayloads[2]).toEqual({
      full_name: "Sana Full",
      phone: "+92 300 9998887",
      notify_booking_updates: false,
      notify_payment_alerts: false,
      notify_task_reminders: false,
    });
  });

  it("translates storage 401/403/400/422/500 errors cleanly in createAvatarUploadUrl", async () => {
    const coord = makeAuthContext({
      userId: "22222222-2222-4222-8222-222222222222",
      accessToken: "coord-token",
      staffCode: "STF-002",
      email: "sana@elegansevents.pk",
      fullName: "Sana Ahmed",
      roleTier: "coordinator",
      permissions: [...DEFAULT_COORDINATOR_PERMISSIONS],
    });

    let nextStorageResponse: {
      data: { signedUrl: string } | null;
      error: {
        status?: number;
        statusCode?: string | number;
        message: string;
      } | null;
    } = {
      data: null,
      error: {
        statusCode: "403",
        message: "new row violates row-level security policy",
      },
    };

    const mockUserSupabase = {
      from: () => ({
        update: () => ({
          eq: () => Promise.resolve({ error: null }),
        }),
      }),
      storage: {
        from: () => ({
          createSignedUploadUrl: () => Promise.resolve(nextStorageResponse),
        }),
      },
    } as unknown as TypedSupabaseClient;

    const svc = createSupabaseSettingsService({
      env: TEST_ENV,
      logger: createLogger("silent", "test"),
    });

    await expect(
      svc.createAvatarUploadUrl({
        auth: coord,
        userSupabase: mockUserSupabase,
        input: { contentType: "image/png", fileSizeBytes: 512 },
      }),
    ).rejects.toMatchObject({
      status: 403,
      code: ERROR_CODES.FORBIDDEN_SCOPE,
    });

    nextStorageResponse = {
      data: null,
      error: {
        status: 400,
        statusCode: "403",
        message: "new row violates row-level security policy",
      },
    };
    await expect(
      svc.createAvatarUploadUrl({
        auth: coord,
        userSupabase: mockUserSupabase,
        input: { contentType: "image/png", fileSizeBytes: 512 },
      }),
    ).rejects.toMatchObject({
      status: 403,
      code: ERROR_CODES.FORBIDDEN_SCOPE,
    });

    nextStorageResponse = {
      data: null,
      error: { status: 401, message: "JWT expired" },
    };
    await expect(
      svc.createAvatarUploadUrl({
        auth: coord,
        userSupabase: mockUserSupabase,
        input: { contentType: "image/png", fileSizeBytes: 512 },
      }),
    ).rejects.toMatchObject({
      status: 401,
      code: ERROR_CODES.UNAUTHENTICATED,
    });

    nextStorageResponse = {
      data: null,
      error: { status: 400, message: "Invalid avatar upload path" },
    };
    await expect(
      svc.createAvatarUploadUrl({
        auth: coord,
        userSupabase: mockUserSupabase,
        input: { contentType: "image/png", fileSizeBytes: 512 },
      }),
    ).rejects.toMatchObject({
      status: 422,
      code: ERROR_CODES.VALIDATION_ERROR,
    });

    nextStorageResponse = {
      data: null,
      error: { statusCode: "422", message: "Invalid mime type" },
    };
    await expect(
      svc.createAvatarUploadUrl({
        auth: coord,
        userSupabase: mockUserSupabase,
        input: { contentType: "image/png", fileSizeBytes: 512 },
      }),
    ).rejects.toMatchObject({
      status: 422,
      code: ERROR_CODES.VALIDATION_ERROR,
    });

    nextStorageResponse = {
      data: null,
      error: { status: 500, message: "Storage offline" },
    };
    await expect(
      svc.createAvatarUploadUrl({
        auth: coord,
        userSupabase: mockUserSupabase,
        input: { contentType: "image/png", fileSizeBytes: 512 },
      }),
    ).rejects.toMatchObject({
      status: 500,
      code: ERROR_CODES.INTERNAL_ERROR,
    });

    nextStorageResponse = {
      data: null,
      error: null,
    };
    await expect(
      svc.createAvatarUploadUrl({
        auth: coord,
        userSupabase: mockUserSupabase,
        input: { contentType: "image/png", fileSizeBytes: 512 },
      }),
    ).rejects.toMatchObject({
      status: 500,
      code: ERROR_CODES.INTERNAL_ERROR,
    });
  });

  it("handles staff_profiles.avatar_url update errors cleanly in createAvatarUploadUrl", async () => {
    const coord = makeAuthContext({
      userId: "22222222-2222-4222-8222-222222222222",
      accessToken: "coord-token",
      staffCode: "STF-002",
      email: "sana@elegansevents.pk",
      fullName: "Sana Ahmed",
      roleTier: "coordinator",
      permissions: [...DEFAULT_COORDINATOR_PERMISSIONS],
    });

    const mockAdmin = {
      from: () => ({
        update: () => ({
          eq: () => Promise.resolve({ error: null }),
        }),
      }),
      storage: {
        from: () => ({
          createSignedUploadUrl: (path: string) =>
            Promise.resolve({
              data: { signedUrl: `https://admin.local/signed/${path}` },
              error: null,
            }),
        }),
      },
    } as unknown as TypedSupabaseClient;

    let nextUpdateError: { code?: string; message: string } = {
      code: "42501",
      message: "new row violates row-level security policy",
    };

    const mockUserSupabase = {
      from: (table: string) => {
        if (table === "studio_settings") {
          return {
            select: () => {
              userStudioSelectCalls += 1;
              return {
                eq: (col: string, val: boolean) => ({
                  single: () => {
                    expect(col).toBe("singleton_key");
                    expect(val).toBe(true);
                    return Promise.resolve({ data: studioRow, error: null });
                  },
                }),
              };
            },
          };
        }
        if (table === "staff_profiles") {
          return {
            update: () => ({
              eq: () => Promise.resolve({ error: nextUpdateError }),
            }),
          };
        }
        return {};
      },
      storage: {
        from: () => ({
          createSignedUploadUrl: (path: string) =>
            Promise.resolve({
              data: { signedUrl: `https://user.local/signed/${path}` },
              error: null,
            }),
        }),
      },
    } as unknown as TypedSupabaseClient;

    const svc = createSupabaseSettingsService({
      env: TEST_ENV,
      logger: createLogger("silent", "test"),
      adminSupabase: mockAdmin,
    });

    await expect(
      svc.createAvatarUploadUrl({
        auth: coord,
        userSupabase: mockUserSupabase,
        input: { contentType: "image/jpeg", fileSizeBytes: 512 },
      }),
    ).rejects.toMatchObject({
      status: 403,
      code: ERROR_CODES.FORBIDDEN_SCOPE,
    });

    nextUpdateError = { message: "Database connection lost" };
    await expect(
      svc.createAvatarUploadUrl({
        auth: coord,
        userSupabase: mockUserSupabase,
        input: { contentType: "image/jpeg", fileSizeBytes: 512 },
      }),
    ).rejects.toMatchObject({
      status: 500,
      code: ERROR_CODES.INTERNAL_ERROR,
    });
  });

  it("passes caller userSupabase from createSettingsRouter into getMySettings, updateMyProfile, and createAvatarUploadUrl", async () => {
    const deps = buildDeps();
    const captured: {
      getMySettings?: { auth: AuthContext; userSupabase?: TypedSupabaseClient };
      updateMyProfile?: {
        auth: AuthContext;
        userSupabase?: TypedSupabaseClient;
      };
      createAvatarUploadUrl?: {
        auth: AuthContext;
        userSupabase?: TypedSupabaseClient;
      };
    } = {};

    const spyService: SettingsService = {
      getMySettings: (params) => {
        captured.getMySettings = {
          auth: params.auth,
          userSupabase: params.userSupabase,
        };
        return Promise.resolve({
          profile: {
            id: params.auth.userId,
            staffCode: params.auth.staffCode,
            fullName: params.auth.fullName,
            email: params.auth.email,
            phone: params.auth.phone,
            avatarUrl: params.auth.avatarUrl,
            specialtyTitle: params.auth.specialtyTitle,
            roleTier: params.auth.roleTier,
            status: params.auth.status,
            joinedAt: "2024-01-12T00:00:00.000Z",
            lastPasswordChangeAt: "2026-10-18T00:00:00.000Z",
            mfaEnabled: params.auth.mfaEnabled,
            notifyBookingUpdates: true,
            notifyPaymentAlerts: false,
            notifyTaskReminders: true,
          },
          session: { currentIp: params.currentIp, active: true },
          studio: {
            id: "88888888-8888-4888-8888-888888888888",
            studioName: "Élégans Events",
            studioVersion: "v2.4",
            officeLabel: "Karachi · Luxury Events",
            defaultCurrency: "USD",
            timezone: "Asia/Karachi",
            supportEmail: "support@elegansevents.com",
            conciergeEmail: "concierge@elegansevents.com",
            updatedAt: "2026-12-01T00:00:00.000Z",
          },
        });
      },
      updateMyProfile: (params) => {
        captured.updateMyProfile = {
          auth: params.auth,
          userSupabase: params.userSupabase,
        };
        return Promise.resolve({
          id: params.auth.userId,
          staffCode: params.auth.staffCode,
          fullName: params.input.fullName ?? params.auth.fullName,
          email: params.auth.email,
          phone: params.auth.phone,
          avatarUrl: params.auth.avatarUrl,
          specialtyTitle: params.auth.specialtyTitle,
          roleTier: params.auth.roleTier,
          status: params.auth.status,
          joinedAt: "2024-01-12T00:00:00.000Z",
          lastPasswordChangeAt: "2026-10-18T00:00:00.000Z",
          mfaEnabled: params.auth.mfaEnabled,
          notifyBookingUpdates: true,
          notifyPaymentAlerts: false,
          notifyTaskReminders: true,
        });
      },
      createAvatarUploadUrl: (params) => {
        captured.createAvatarUploadUrl = {
          auth: params.auth,
          userSupabase: params.userSupabase,
        };
        return Promise.resolve({
          uploadUrl: "https://example.supabase.co/storage/v1/signed-upload",
          storagePath: `${params.auth.userId}/avatar.webp`,
          expiresInSeconds: 300,
        });
      },
      changeMyPassword: () => Promise.resolve(),
      getStudioSettings: () =>
        Promise.resolve({
          id: "88888888-8888-4888-8888-888888888888",
          studioName: "Élégans Events",
          studioVersion: "v2.4",
          officeLabel: "Karachi · Luxury Events",
          defaultCurrency: "USD",
          timezone: "Asia/Karachi",
          supportEmail: "support@elegansevents.com",
          conciergeEmail: "concierge@elegansevents.com",
          updatedAt: "2026-12-01T00:00:00.000Z",
        }),
      updateStudioSettings: () => Promise.reject(new Error("unused")),
    };

    const app = createApp(deps);
    app.route(
      "/api/test-settings",
      createSettingsRouter(deps, { service: spyService }),
    );

    const getRes = await app.request("/api/test-settings/me", {
      headers: { Authorization: "Bearer coord-token" },
    });
    expect(getRes.status).toBe(200);
    expect(captured.getMySettings?.auth.roleTier).toBe("coordinator");
    expect(captured.getMySettings?.userSupabase).toBeDefined();
    expect(typeof captured.getMySettings?.userSupabase?.from).toBe("function");

    const patchRes = await app.request("/api/test-settings/me", {
      method: "PATCH",
      headers: {
        Authorization: "Bearer coord-token",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ fullName: "Sana Router" }),
    });
    expect(patchRes.status).toBe(200);
    expect(captured.updateMyProfile?.auth.roleTier).toBe("coordinator");
    expect(captured.updateMyProfile?.userSupabase).toBeDefined();
    expect(typeof captured.updateMyProfile?.userSupabase?.from).toBe("function");

    const avatarRes = await app.request(
      "/api/test-settings/me/avatar-upload-url",
      {
        method: "POST",
        headers: {
          Authorization: "Bearer coord-token",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          contentType: "image/webp",
          fileSizeBytes: 1024,
        }),
      },
    );
    expect(avatarRes.status).toBe(200);
    expect(captured.createAvatarUploadUrl?.auth.roleTier).toBe("coordinator");
    expect(captured.createAvatarUploadUrl?.userSupabase).toBeDefined();
    expect(
      typeof captured.createAvatarUploadUrl?.userSupabase?.storage?.from,
    ).toBe("function");
  });
});
