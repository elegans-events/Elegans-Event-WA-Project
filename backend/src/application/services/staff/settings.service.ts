import {
  type AvatarUploadUrlRequest,
  type ChangePasswordRequest,
  type CurrencyCode,
  ERROR_CODES,
  type UpdateMyProfileRequest,
  type UpdateStudioSettingsRequest,
} from "@elegans/shared";
import { recordAudit } from "../../../application/common/audit-recorder.js";
import { AppError } from "../../../application/common/errors.js";
import type { RequestMeta } from "../../../application/common/request-meta.js";
import { requireAdminSupabase } from "../../../application/common/supabase-context.js";
import type { AuthContext } from "../../../application/ports/auth.port.js";
import { translateDatabaseError } from "../../../infrastructure/db/errors.js";
import { invalidateDistributedStudioSettingsCache } from "../../../infrastructure/db/studio-cache.js";
import {
  createAnonSupabaseClient,
  type TypedSupabaseClient,
} from "../../../infrastructure/db/supabase.js";
import type { AppDependencies } from "../../../types.js";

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
  async function loadStudioRow(
    client: TypedSupabaseClient = requireAdminSupabase(deps),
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
      const admin = requireAdminSupabase(deps);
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

      await recordAudit(admin, deps.logger, {
        actorId: auth.userId,
        requestMeta,
        action: "settings.profile_updated",
        targetType: "staff_profiles",
        targetId: auth.userId,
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
      const admin = requireAdminSupabase(deps);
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

      await recordAudit(admin, deps.logger, {
        actorId: auth.userId,
        requestMeta,
        action: "settings.password_changed",
        targetType: "staff_profiles",
        targetId: auth.userId,
      });
    },

    getStudioSettings: () => loadStudioRow(),

    async updateStudioSettings({ actor, input, requestMeta }) {
      const admin = requireAdminSupabase(deps);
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

      await invalidateDistributedStudioSettingsCache(
        deps.env.SUPABASE_URL,
        deps.env,
        deps.logger,
      );

      await recordAudit(admin, deps.logger, {
        actorId: actor.userId,
        requestMeta,
        action: "studio_settings.updated",
        targetType: "studio_settings",
        targetId: updated.id,
        metadata: {
          defaultCurrency: updated.default_currency,
          timezone: updated.timezone,
        },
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
