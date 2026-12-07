import {
  ActionSuccessResponseSchema,
  AvatarUploadUrlRequestSchema,
  AvatarUploadUrlResponseSchema,
  ChangePasswordRequestSchema,
  ERROR_CODES,
  ErrorEnvelopeSchema,
  MySettingsResponseSchema,
  StudioSettingsResponseSchema,
  UpdateMyProfileSchema,
  UpdateStudioSettingsSchema,
  type AvatarUploadUrlRequest,
  type ChangePasswordRequest,
  type CurrencyCode,
  type UpdateMyProfileRequest,
  type UpdateStudioSettingsRequest,
} from "@elegans/shared";
import { createRoute, OpenAPIHono } from "@hono/zod-openapi";
import { writeAuditLog } from "../lib/audit.js";
import { AppError, translateDatabaseError } from "../lib/errors.js";
import { extractClientIp } from "../lib/rate-limit.js";
import { invalidateStudioSettingsCache } from "../lib/studio-cache.js";
import {
  createAnonSupabaseClient,
  type TypedSupabaseClient,
} from "../lib/supabase.js";
import { createAuthMiddleware } from "../middleware/auth.js";
import { forMethods, requireAdmin } from "../middleware/rbac.js";
import type { AppBindings, AppDependencies, AuthContext } from "../types.js";
import type { RequestMeta } from "./staff.js";

export interface MySettingsData {
  profile: {
    id: string;
    staffCode: string;
    fullName: string;
    email: string;
    phone: string | null;
    avatarUrl: string | null;
    specialtyTitle: string;
    roleTier: "admin" | "coordinator";
    status: "pending_invite" | "active" | "suspended" | "archived";
    joinedAt: string;
    lastPasswordChangeAt: string;
    mfaEnabled: boolean;
    notifyBookingUpdates: boolean;
    notifyPaymentAlerts: boolean;
    notifyTaskReminders: boolean;
  };
  session: {
    currentIp: string;
    active: true;
  };
  studio: StudioSettingsData;
}

export interface StudioSettingsData {
  id: string;
  studioName: string;
  studioVersion: string;
  officeLabel: string;
  defaultCurrency: CurrencyCode;
  timezone: string;
  supportEmail: string;
  conciergeEmail: string;
  updatedAt: string;
}

export interface SettingsService {
  getMySettings(params: {
    auth: AuthContext;
    userSupabase: TypedSupabaseClient;
    currentIp: string;
  }): Promise<MySettingsData>;
  updateMyProfile(params: {
    auth: AuthContext;
    userSupabase: TypedSupabaseClient;
    input: UpdateMyProfileRequest;
    requestMeta: RequestMeta;
  }): Promise<MySettingsData["profile"]>;
  createAvatarUploadUrl(params: {
    auth: AuthContext;
    userSupabase: TypedSupabaseClient;
    input: AvatarUploadUrlRequest;
  }): Promise<{
    uploadUrl: string;
    storagePath: string;
    expiresInSeconds: number;
  }>;
  changeMyPassword(params: {
    auth: AuthContext;
    input: ChangePasswordRequest;
    requestMeta: RequestMeta;
  }): Promise<void>;
  getStudioSettings(): Promise<StudioSettingsData>;
  updateStudioSettings(params: {
    actor: AuthContext;
    input: UpdateStudioSettingsRequest;
    requestMeta: RequestMeta;
  }): Promise<StudioSettingsData>;
}

const MIME_TO_EXT: Record<AvatarUploadUrlRequest["contentType"], string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};

function parseStorageStatus(value: unknown): number | null {
  if (typeof value === "number" && Number.isInteger(value)) {
    return value;
  }
  if (typeof value === "string" && /^\d{3}$/.test(value.trim())) {
    return Number.parseInt(value.trim(), 10);
  }
  return null;
}

function translateStorageUploadError(error: unknown): AppError {
  if (error && typeof error === "object") {
    const err = error as { status?: unknown; statusCode?: unknown };
    const statusCode =
      parseStorageStatus(err.statusCode) ?? parseStorageStatus(err.status);

    if (statusCode === 403) {
      return new AppError({
        code: ERROR_CODES.FORBIDDEN_SCOPE,
        status: 403,
        message: "You do not have permission to upload this avatar.",
        cause: error,
      });
    }
    if (statusCode === 401) {
      return new AppError({
        code: ERROR_CODES.UNAUTHENTICATED,
        status: 401,
        message: "Authentication is required to upload avatars.",
        cause: error,
      });
    }
    if (statusCode === 400 || statusCode === 422) {
      return new AppError({
        code: ERROR_CODES.VALIDATION_ERROR,
        status: 422,
        message: "Invalid avatar upload request.",
        cause: error,
      });
    }
  }

  return new AppError({
    code: ERROR_CODES.INTERNAL_ERROR,
    status: 500,
    message: "Unable to generate signed avatar upload URL.",
    cause: error,
  });
}

export function createSupabaseSettingsService(
  deps: AppDependencies,
): SettingsService {
  function requireAdminClient() {
    if (!deps.adminSupabase) {
      throw new AppError({
        code: ERROR_CODES.SERVICE_UNAVAILABLE,
        status: 503,
        message: "Supabase admin client is not configured.",
      });
    }
    return deps.adminSupabase;
  }

  async function loadStudioRow(
    client: TypedSupabaseClient = requireAdminClient(),
  ): Promise<StudioSettingsData> {
    const { data, error } = await client
      .from("studio_settings")
      .select("*")
      .eq("singleton_key", true)
      .single();

    if (error || !data) {
      throw (
        translateDatabaseError(error) ??
        new AppError({
          code: ERROR_CODES.INTERNAL_ERROR,
          status: 500,
          message: "Studio settings record was not found.",
          cause: error,
        })
      );
    }

    return {
      id: data.id,
      studioName: data.studio_name,
      studioVersion: data.studio_version,
      officeLabel: data.office_label,
      defaultCurrency: data.default_currency,
      timezone: data.timezone,
      supportEmail: data.support_email,
      conciergeEmail: data.concierge_email,
      updatedAt: data.updated_at,
    };
  }

  function mapProfileRow(
    row: {
      id: string;
      staff_code: string;
      full_name: string;
      email: string;
      phone: string | null;
      avatar_url: string | null;
      specialty_title: string;
      role_tier: "admin" | "coordinator";
      status: "pending_invite" | "active" | "suspended" | "archived";
      joined_at: string;
      last_password_change_at: string;
      notify_booking_updates: boolean;
      notify_payment_alerts: boolean;
      notify_task_reminders: boolean;
    },
    mfaEnabled: boolean,
  ): MySettingsData["profile"] {
    return {
      id: row.id,
      staffCode: row.staff_code,
      fullName: row.full_name,
      email: row.email,
      phone: row.phone,
      avatarUrl: row.avatar_url,
      specialtyTitle: row.specialty_title,
      roleTier: row.role_tier,
      status: row.status,
      joinedAt: row.joined_at,
      lastPasswordChangeAt: row.last_password_change_at,
      mfaEnabled,
      notifyBookingUpdates: row.notify_booking_updates,
      notifyPaymentAlerts: row.notify_payment_alerts,
      notifyTaskReminders: row.notify_task_reminders,
    };
  }

  return {
    async getMySettings({ auth, userSupabase, currentIp }) {
      const [{ data: row, error }, studio] = await Promise.all([
        userSupabase
          .from("staff_profiles")
          .select("*")
          .eq("id", auth.userId)
          .single(),
        loadStudioRow(userSupabase),
      ]);

      if (error || !row) {
        throw (
          translateDatabaseError(error) ??
          new AppError({
            code: ERROR_CODES.RESOURCE_NOT_FOUND,
            status: 404,
            message: "Staff profile was not found.",
            cause: error,
          })
        );
      }

      return {
        profile: mapProfileRow(row, auth.mfaEnabled),
        session: { currentIp, active: true },
        studio,
      };
    },

    async updateMyProfile({ auth, userSupabase, input, requestMeta }) {
      const admin = requireAdminClient();
      const updatePayload = {
        ...(input.fullName !== undefined ? { full_name: input.fullName } : {}),
        ...(input.phone !== undefined ? { phone: input.phone } : {}),
        ...(input.notifyBookingUpdates !== undefined
          ? { notify_booking_updates: input.notifyBookingUpdates }
          : {}),
        ...(input.notifyPaymentAlerts !== undefined
          ? { notify_payment_alerts: input.notifyPaymentAlerts }
          : {}),
        ...(input.notifyTaskReminders !== undefined
          ? { notify_task_reminders: input.notifyTaskReminders }
          : {}),
      };

      const { data: updated, error } = await userSupabase
        .from("staff_profiles")
        .update(updatePayload)
        .eq("id", auth.userId)
        .select("*")
        .single();

      if (error || !updated) {
        throw (
          translateDatabaseError(error) ??
          new AppError({
            code: ERROR_CODES.INTERNAL_ERROR,
            status: 500,
            message: "Unable to update profile settings.",
            cause: error,
          })
        );
      }

      await writeAuditLog(admin, deps.logger, {
        actorId: auth.userId,
        action: "settings.profile_updated",
        targetType: "staff_profiles",
        targetId: auth.userId,
        ipAddress: requestMeta.ip,
        userAgent: requestMeta.userAgent,
        requestId: requestMeta.requestId,
      });

      return mapProfileRow(updated, auth.mfaEnabled);
    },

    async createAvatarUploadUrl({ auth, userSupabase, input }) {
      const ext = MIME_TO_EXT[input.contentType];
      const storagePath = `${auth.userId}/avatar.${ext}`;

      const { data, error } = await userSupabase.storage
        .from("avatars")
        .createSignedUploadUrl(storagePath, { upsert: true });

      if (error || !data) {
        throw translateStorageUploadError(error);
      }

      const { error: profileError } = await userSupabase
        .from("staff_profiles")
        .update({ avatar_url: storagePath })
        .eq("id", auth.userId);

      if (profileError) {
        throw (
          translateDatabaseError(profileError) ??
          new AppError({
            code: ERROR_CODES.INTERNAL_ERROR,
            status: 500,
            message: "Unable to update avatar URL on staff profile.",
            cause: profileError,
          })
        );
      }

      return {
        uploadUrl: data.signedUrl,
        storagePath,
        expiresInSeconds: 300,
      };
    },

    async changeMyPassword({ auth, input, requestMeta }) {
      const admin = requireAdminClient();
      const anon = createAnonSupabaseClient(deps.env);

      const { error: verifyErr } = await anon.auth.signInWithPassword({
        email: auth.email,
        password: input.currentPassword,
      });

      if (verifyErr) {
        throw new AppError({
          code: ERROR_CODES.INVALID_CREDENTIALS,
          status: 401,
          message: "Current password is incorrect.",
        });
      }

      const { error: updErr } = await admin.auth.admin.updateUserById(
        auth.userId,
        { password: input.newPassword },
      );

      if (updErr) {
        throw new AppError({
          code: ERROR_CODES.INTERNAL_ERROR,
          status: 500,
          message: "Unable to update password.",
          cause: updErr,
        });
      }

      await admin
        .from("staff_profiles")
        .update({
          last_password_change_at: new Date().toISOString(),
          must_change_password: false,
        })
        .eq("id", auth.userId);

      await writeAuditLog(admin, deps.logger, {
        actorId: auth.userId,
        action: "settings.password_changed",
        targetType: "staff_profiles",
        targetId: auth.userId,
        ipAddress: requestMeta.ip,
        userAgent: requestMeta.userAgent,
        requestId: requestMeta.requestId,
      });
    },

    getStudioSettings: () => loadStudioRow(),

    async updateStudioSettings({ actor, input, requestMeta }) {
      const admin = requireAdminClient();
      const current = await loadStudioRow(admin);

      const updatePayload = {
        ...(input.studioName !== undefined
          ? { studio_name: input.studioName }
          : {}),
        ...(input.officeLabel !== undefined
          ? { office_label: input.officeLabel }
          : {}),
        ...(input.defaultCurrency !== undefined
          ? { default_currency: input.defaultCurrency }
          : {}),
        ...(input.timezone !== undefined ? { timezone: input.timezone } : {}),
        ...(input.supportEmail !== undefined
          ? { support_email: input.supportEmail }
          : {}),
        ...(input.conciergeEmail !== undefined
          ? { concierge_email: input.conciergeEmail }
          : {}),
      };

      const { data: updated, error } = await admin
        .from("studio_settings")
        .update(updatePayload)
        .eq("id", current.id)
        .select("*")
        .single();

      if (error || !updated) {
        throw new AppError({
          code: ERROR_CODES.INTERNAL_ERROR,
          status: 500,
          message: "Failed to update studio settings.",
          cause: error,
        });
      }

      invalidateStudioSettingsCache(deps.env.SUPABASE_URL);

      await writeAuditLog(admin, deps.logger, {
        actorId: actor.userId,
        action: "studio_settings.updated",
        targetType: "studio_settings",
        targetId: updated.id,
        metadata: {
          defaultCurrency: updated.default_currency,
          timezone: updated.timezone,
        },
        ipAddress: requestMeta.ip,
        userAgent: requestMeta.userAgent,
        requestId: requestMeta.requestId,
      });

      return {
        id: updated.id,
        studioName: updated.studio_name,
        studioVersion: updated.studio_version,
        officeLabel: updated.office_label,
        defaultCurrency: updated.default_currency,
        timezone: updated.timezone,
        supportEmail: updated.support_email,
        conciergeEmail: updated.concierge_email,
        updatedAt: updated.updated_at,
      };
    },
  };
}

const getMySettingsRoute = createRoute({
  method: "get",
  path: "/me",
  tags: ["Settings"],
  summary: "Fetch personal profile, security metadata, and studio settings",
  responses: {
    200: {
      description: "Personal and studio settings",
      content: { "application/json": { schema: MySettingsResponseSchema } },
    },
  },
});

const patchMySettingsRoute = createRoute({
  method: "patch",
  path: "/me",
  tags: ["Settings"],
  summary:
    "Update allowlisted profile fields and email notification preferences",
  request: {
    body: {
      content: { "application/json": { schema: UpdateMyProfileSchema } },
    },
  },
  responses: {
    200: {
      description: "Updated profile settings",
      content: {
        "application/json": {
          schema: MySettingsResponseSchema.shape.profile,
        },
      },
    },
    422: {
      description: "Strict schema rejected protected or invalid fields",
      content: { "application/json": { schema: ErrorEnvelopeSchema } },
    },
  },
});

const avatarUploadRoute = createRoute({
  method: "post",
  path: "/me/avatar-upload-url",
  tags: ["Settings"],
  summary: "Generate signed Supabase Storage URL for personal avatar upload",
  request: {
    body: {
      content: { "application/json": { schema: AvatarUploadUrlRequestSchema } },
    },
  },
  responses: {
    200: {
      description: "Signed upload URL",
      content: { "application/json": { schema: AvatarUploadUrlResponseSchema } },
    },
  },
});

const changePasswordRoute = createRoute({
  method: "post",
  path: "/me/change-password",
  tags: ["Settings"],
  summary: "Verify current password and update account password",
  request: {
    body: {
      content: { "application/json": { schema: ChangePasswordRequestSchema } },
    },
  },
  responses: {
    200: {
      description: "Password updated",
      content: { "application/json": { schema: ActionSuccessResponseSchema } },
    },
    401: {
      description: "Current password invalid",
      content: { "application/json": { schema: ErrorEnvelopeSchema } },
    },
  },
});

const getStudioSettingsRoute = createRoute({
  method: "get",
  path: "/studio",
  tags: ["Settings"],
  summary: "Read canonical studio settings (currency, timezone, office label)",
  responses: {
    200: {
      description: "Studio settings",
      content: { "application/json": { schema: StudioSettingsResponseSchema } },
    },
  },
});

const patchStudioSettingsRoute = createRoute({
  method: "patch",
  path: "/studio",
  tags: ["Settings"],
  summary: "Update studio settings (Business Owner / Administrator only)",
  request: {
    body: {
      content: { "application/json": { schema: UpdateStudioSettingsSchema } },
    },
  },
  responses: {
    200: {
      description: "Updated studio settings",
      content: { "application/json": { schema: StudioSettingsResponseSchema } },
    },
    403: {
      description: "Administrator role required",
      content: { "application/json": { schema: ErrorEnvelopeSchema } },
    },
  },
});

export function createSettingsRouter(
  deps: AppDependencies,
  options: { service?: SettingsService } = {},
): OpenAPIHono<AppBindings> {
  const router = new OpenAPIHono<AppBindings>({
    defaultHook: (result, _c) => {
      if (!result.success) throw result.error;
      return undefined;
    },
  });

  const service = options.service ?? createSupabaseSettingsService(deps);

  router.use("*", createAuthMiddleware(deps));

  router.openapi(getMySettingsRoute, async (c) => {
    const auth = c.get("auth")!;
    const userSupabase = c.get("userSupabase")!;
    const data = await service.getMySettings({
      auth,
      userSupabase,
      currentIp: extractClientIp(c),
    });
    return c.json(data, 200);
  });

  router.openapi(patchMySettingsRoute, async (c) => {
    const auth = c.get("auth")!;
    const userSupabase = c.get("userSupabase")!;
    const input = c.req.valid("json");
    const updated = await service.updateMyProfile({
      auth,
      userSupabase,
      input,
      requestMeta: {
        ip: extractClientIp(c),
        userAgent: c.req.header("user-agent") ?? null,
        requestId: c.get("requestId"),
      },
    });
    return c.json(updated, 200);
  });

  router.openapi(avatarUploadRoute, async (c) => {
    const auth = c.get("auth")!;
    const userSupabase = c.get("userSupabase")!;
    const input = c.req.valid("json");
    const res = await service.createAvatarUploadUrl({
      auth,
      userSupabase,
      input,
    });
    return c.json(res, 200);
  });

  router.openapi(changePasswordRoute, async (c) => {
    const auth = c.get("auth")!;
    const input = c.req.valid("json");
    await service.changeMyPassword({
      auth,
      input,
      requestMeta: {
        ip: extractClientIp(c),
        userAgent: c.req.header("user-agent") ?? null,
        requestId: c.get("requestId"),
      },
    });
    return c.json(
      { ok: true as const, message: "Password updated successfully." },
      200,
    );
  });

  router.openapi(getStudioSettingsRoute, async (c) => {
    const studio = await service.getStudioSettings();
    return c.json(studio, 200);
  });

  router.use("/studio", forMethods(["PATCH"], requireAdmin()));
  router.openapi(patchStudioSettingsRoute, async (c) => {
    const auth = c.get("auth")!;
    const input = c.req.valid("json");
    const updated = await service.updateStudioSettings({
      actor: auth,
      input,
      requestMeta: {
        ip: extractClientIp(c),
        userAgent: c.req.header("user-agent") ?? null,
        requestId: c.get("requestId"),
      },
    });
    return c.json(updated, 200);
  });

  return router;
}
