import {
  DEFAULT_ADMIN_PERMISSIONS,
  DEFAULT_COORDINATOR_PERMISSIONS,
  ERROR_CODES,
  type CurrencyCode,
  type StaffAccountStatus,
  type SystemRoleTier,
} from "@elegans/shared";
import type { MiddlewareHandler } from "hono";
import { AppError } from "../lib/errors.js";
import {
  getCachedStudioSettings,
  setCachedStudioSettings,
  type CachedStudioSettings,
} from "../lib/studio-cache.js";
import {
  createUserSupabaseClient,
  type TypedSupabaseClient,
} from "../lib/supabase.js";
import type {
  AppBindings,
  AppDependencies,
  AuthServiceAdapter,
} from "../types.js";

const LAST_ACTIVE_TOUCH_INTERVAL_MS = 120_000;

export function createSupabaseAuthAdapter(
  deps: Pick<AppDependencies, "env" | "logger" | "dbConnection"> & {
    adminSupabase: TypedSupabaseClient;
  },
): AuthServiceAdapter {
  const DEFAULT_STUDIO: CachedStudioSettings = {
    studioName: "Élégans Events",
    studioVersion: "v2.4",
    officeLabel: "Karachi · Luxury Events",
    defaultCurrency: "USD",
    timezone: "Asia/Karachi",
  };

  async function resolveStudioSettings(): Promise<CachedStudioSettings> {
    if (deps.env.NODE_ENV !== "test") {
      const cached = getCachedStudioSettings(deps.env.SUPABASE_URL);
      if (cached) return cached;
    }

    let resolved: CachedStudioSettings = DEFAULT_STUDIO;
    if (deps.dbConnection) {
      const rows = await deps.dbConnection.sql<
        Array<{
          studio_name: string;
          studio_version: string;
          office_label: string;
          default_currency: CurrencyCode;
          timezone: string;
        }>
      >`
        SELECT studio_name, studio_version, office_label, default_currency, timezone
        FROM public.studio_settings
        WHERE singleton_key = true
        LIMIT 1
      `;
      const row = rows[0];
      if (row) {
        resolved = {
          studioName: row.studio_name,
          studioVersion: row.studio_version,
          officeLabel: row.office_label,
          defaultCurrency: row.default_currency,
          timezone: row.timezone,
        };
      }
    } else {
      const { data: studioRow } = await deps.adminSupabase
        .from("studio_settings")
        .select(
          "studio_name, studio_version, office_label, default_currency, timezone",
        )
        .eq("singleton_key", true)
        .maybeSingle();

      if (studioRow) {
        resolved = {
          studioName: studioRow.studio_name,
          studioVersion: studioRow.studio_version,
          officeLabel: studioRow.office_label,
          defaultCurrency: studioRow.default_currency,
          timezone: studioRow.timezone,
        };
      }
    }

    if (deps.env.NODE_ENV !== "test") {
      setCachedStudioSettings(deps.env.SUPABASE_URL, resolved);
    }
    return resolved;
  }

  return {
    async verifyAccessToken(token: string) {
      const { data, error } = await deps.adminSupabase.auth.getUser(token);
      if (error || !data.user) {
        return null;
      }

      const factors = data.user.factors ?? [];
      const mfaEnabled = factors.some(
        (f) => f.factor_type === "totp" && f.status === "verified",
      );

      return {
        userId: data.user.id,
        email: data.user.email ?? "",
        mfaEnabled,
      };
    },

    async loadAuthContext({ userId, accessToken, mfaEnabled }) {
      if (deps.dbConnection) {
        const [rows, studio] = await Promise.all([
          deps.dbConnection.sql<
            Array<{
              id: string;
              staff_code: string;
              email: string;
              full_name: string;
              specialty_title: string;
              phone: string | null;
              avatar_url: string | null;
              role_tier: SystemRoleTier;
              status: StaffAccountStatus;
              must_change_password: boolean;
              last_active_at: Date | string | null;
              permission_keys: string[] | null;
            }>
          >`
            SELECT
              sp.id,
              sp.staff_code,
              sp.email,
              sp.full_name,
              sp.specialty_title,
              sp.phone,
              sp.avatar_url,
              sp.role_tier,
              sp.status,
              sp.must_change_password,
              sp.last_active_at,
              COALESCE(
                ARRAY_AGG(DISTINCT p.key) FILTER (WHERE p.key IS NOT NULL),
                ARRAY[]::text[]
              ) AS permission_keys
            FROM public.staff_profiles sp
            LEFT JOIN public.staff_roles sr ON sr.staff_id = sp.id
            LEFT JOIN public.role_permissions rp ON rp.role_id = sr.role_id
            LEFT JOIN public.permissions p ON p.id = rp.permission_id
            WHERE sp.id = ${userId}::uuid
              AND sp.deleted_at IS NULL
            GROUP BY sp.id
          `,
          resolveStudioSettings(),
        ]);

        const profile = rows[0];
        if (!profile) return null;

        const permissions =
          profile.permission_keys && profile.permission_keys.length > 0
            ? profile.permission_keys
            : profile.role_tier === "admin"
              ? [...DEFAULT_ADMIN_PERMISSIONS]
              : [...DEFAULT_COORDINATOR_PERMISSIONS];

        return {
          userId: profile.id,
          accessToken,
          staffCode: profile.staff_code,
          email: profile.email,
          fullName: profile.full_name,
          specialtyTitle: profile.specialty_title,
          phone: profile.phone,
          avatarUrl: profile.avatar_url,
          roleTier: profile.role_tier,
          status: profile.status,
          mustChangePassword: profile.must_change_password,
          mfaEnabled,
          permissions,
          lastActiveAt:
            profile.last_active_at instanceof Date
              ? profile.last_active_at.toISOString()
              : profile.last_active_at,
          studio,
        };
      }

      const [{ data: profile, error: profileError }, { data: roleRows }, studio] =
        await Promise.all([
          deps.adminSupabase
            .from("staff_profiles")
            .select("*")
            .eq("id", userId)
            .is("deleted_at", null)
            .maybeSingle(),
          deps.adminSupabase
            .from("staff_roles")
            .select("role_id")
            .eq("staff_id", userId),
          resolveStudioSettings(),
        ]);

      if (profileError || !profile) {
        return null;
      }

      const resolvedPermissions = new Set<string>(
        profile.role_tier === "admin"
          ? DEFAULT_ADMIN_PERMISSIONS
          : DEFAULT_COORDINATOR_PERMISSIONS,
      );

      const roleIds = (roleRows ?? []).map((r) => r.role_id);
      if (roleIds.length > 0) {
        const { data: rpRows } = await deps.adminSupabase
          .from("role_permissions")
          .select("permission_id")
          .in("role_id", roleIds);

        const permIds = (rpRows ?? []).map((rp) => rp.permission_id);
        if (permIds.length > 0) {
          const { data: permRows } = await deps.adminSupabase
            .from("permissions")
            .select("key")
            .in("id", permIds);

          if (permRows && permRows.length > 0) {
            resolvedPermissions.clear();
            for (const row of permRows) {
              resolvedPermissions.add(row.key);
            }
          }
        }
      }

      return {
        userId: profile.id,
        accessToken,
        staffCode: profile.staff_code,
        email: profile.email,
        fullName: profile.full_name,
        specialtyTitle: profile.specialty_title,
        phone: profile.phone,
        avatarUrl: profile.avatar_url,
        roleTier: profile.role_tier,
        status: profile.status,
        mustChangePassword: profile.must_change_password,
        mfaEnabled,
        permissions: [...resolvedPermissions],
        lastActiveAt: profile.last_active_at,
        studio,
      };
    },

    async touchLastActive(userId: string) {
      const { error } = await deps.adminSupabase
        .from("staff_profiles")
        .update({ last_active_at: new Date().toISOString() })
        .eq("id", userId);

      if (error) {
        deps.logger.warn(
          { err: error, userId },
          "Failed to update staff last_active_at",
        );
      }
    },

    async sendPasswordResetEmail(email: string, redirectTo: string) {
      const { error } = await deps.adminSupabase.auth.resetPasswordForEmail(
        email,
        { redirectTo },
      );
      if (error) {
        deps.logger.warn(
          { err: error },
          "Supabase resetPasswordForEmail reported an error",
        );
      }
    },

    async updateUserPassword(userId: string, newPassword: string) {
      const { error } =
        await deps.adminSupabase.auth.admin.updateUserById(userId, {
          password: newPassword,
        });
      if (error) {
        throw new AppError({
          code: ERROR_CODES.INTERNAL_ERROR,
          status: 500,
          message: "Unable to update account password.",
          cause: error,
        });
      }
    },

    async revokeGlobalSessions(userId: string) {
      const { error } = await deps.adminSupabase.auth.admin.signOut(
        userId,
        "global",
      );
      if (error) {
        deps.logger.warn(
          { err: error, userId },
          "Supabase admin global signOut returned an error",
        );
      }
    },
  };
}

export interface AuthMiddlewareOptions {
  allowPasswordChangeRequired?: boolean;
}

export function createAuthMiddleware(
  deps: AppDependencies,
  options: AuthMiddlewareOptions = {},
): MiddlewareHandler<AppBindings> {
  return async (c, next) => {
    const authHeader = c.req.header("authorization");
    if (!authHeader || !authHeader.startsWith("Bearer ")) {
      throw new AppError({
        code: ERROR_CODES.UNAUTHENTICATED,
        status: 401,
        message: "Missing or malformed Authorization Bearer token.",
      });
    }

    const token = authHeader.slice("Bearer ".length).trim();
    if (!token) {
      throw new AppError({
        code: ERROR_CODES.UNAUTHENTICATED,
        status: 401,
        message: "Bearer token cannot be empty.",
      });
    }

    const adapter =
      deps.authService ??
      (deps.adminSupabase
        ? createSupabaseAuthAdapter({
            env: deps.env,
            logger: deps.logger,
            adminSupabase: deps.adminSupabase,
            ...(deps.dbConnection ? { dbConnection: deps.dbConnection } : {}),
          })
        : null);

    if (!adapter) {
      throw new AppError({
        code: ERROR_CODES.SERVICE_UNAVAILABLE,
        status: 503,
        message: "Authentication service is not configured.",
      });
    }

    const verified = await adapter.verifyAccessToken(token);
    if (!verified) {
      throw new AppError({
        code: ERROR_CODES.UNAUTHENTICATED,
        status: 401,
        message: "Authentication token is invalid or has expired.",
      });
    }

    const authContext = await adapter.loadAuthContext({
      userId: verified.userId,
      accessToken: token,
      mfaEnabled: verified.mfaEnabled,
    });

    if (!authContext) {
      throw new AppError({
        code: ERROR_CODES.ACCOUNT_INACTIVE,
        status: 403,
        message: "Staff profile was not found or has been deactivated.",
      });
    }

    if (authContext.status !== "active") {
      throw new AppError({
        code: ERROR_CODES.ACCOUNT_INACTIVE,
        status: 403,
        message: `Your account is currently ${authContext.status.replace("_", " ")}. Contact an Administrator.`,
      });
    }

    if (
      authContext.mustChangePassword &&
      !options.allowPasswordChangeRequired
    ) {
      throw new AppError({
        code: ERROR_CODES.PASSWORD_CHANGE_REQUIRED,
        status: 403,
        message:
          "You must update your initial password before accessing the workspace.",
      });
    }

    c.set("userId", authContext.userId);
    c.set("auth", authContext);
    c.set("userSupabase", createUserSupabaseClient(deps.env, token));

    const lastActiveMs = authContext.lastActiveAt
      ? Date.parse(authContext.lastActiveAt)
      : 0;
    if (
      adapter.touchLastActive &&
      (Number.isNaN(lastActiveMs) ||
        Date.now() - lastActiveMs > LAST_ACTIVE_TOUCH_INTERVAL_MS)
    ) {
      void adapter.touchLastActive(authContext.userId);
    }

    await next();
  };
}
