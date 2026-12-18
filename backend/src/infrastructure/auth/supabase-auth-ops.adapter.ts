import { ERROR_CODES } from "@elegans/shared";
import { recordAudit } from "../../application/common/audit-recorder.js";
import { AppError } from "../../application/common/errors.js";
import { requireAdminSupabase } from "../../application/common/supabase-context.js";
import type {
  AuthOpsAdapter,
  InviteRecord,
} from "../../application/ports/auth.port.js";
import type { AppDependencies } from "../../types.js";
import { createSupabaseAuthAdapter } from "./supabase-auth.adapter.js";

export function createSupabaseAuthOps(deps: AppDependencies): AuthOpsAdapter {
  return {
    async findInviteByHash(tokenHash: string): Promise<InviteRecord | null> {
      if (!deps.adminSupabase) return null;
      const { data, error } = await deps.adminSupabase
        .from("staff_invitations")
        .select(
          "id, email, full_name, specialty_title, role_tier, staff_profile_id, expires_at, accepted_at, revoked_at",
        )
        .eq("token_hash", tokenHash)
        .maybeSingle();

      if (error || !data) return null;
      return {
        id: data.id,
        email: data.email,
        fullName: data.full_name,
        specialtyTitle: data.specialty_title,
        roleTier: data.role_tier,
        staffProfileId: data.staff_profile_id,
        expiresAt: data.expires_at,
        acceptedAt: data.accepted_at,
        revokedAt: data.revoked_at,
      };
    },

    async completeFirstLogin({ userId, newPassword, requestMeta }) {
      const admin = requireAdminSupabase(deps);

      const adapter =
        deps.authService ??
        createSupabaseAuthAdapter({
          env: deps.env,
          logger: deps.logger,
          adminSupabase: admin,
        });

      if (!adapter.updateUserPassword) {
        throw new AppError({
          code: ERROR_CODES.SERVICE_UNAVAILABLE,
          status: 503,
          message: "Password update adapter is unavailable.",
        });
      }

      await adapter.updateUserPassword(userId, newPassword);

      const nowIso = new Date().toISOString();
      const { error: profileErr } = await admin
        .from("staff_profiles")
        .update({
          must_change_password: false,
          last_password_change_at: nowIso,
        })
        .eq("id", userId);

      if (profileErr) {
        throw new AppError({
          code: ERROR_CODES.INTERNAL_ERROR,
          status: 500,
          message: "Failed to finalize first-login password flag.",
          cause: profileErr,
        });
      }

      await recordAudit(admin, deps.logger, {
        actorId: userId,
        requestMeta,
        action: "auth.complete_first_login",
        targetType: "staff_profiles",
        targetId: userId,
      });
    },

    async acceptInvite({ invite, newPassword, phone, requestMeta }) {
      const admin = requireAdminSupabase(deps);

      let targetUserId = invite.staffProfileId;

      if (targetUserId) {
        const { error: updErr } = await admin.auth.admin.updateUserById(
          targetUserId,
          {
            password: newPassword,
            email_confirm: true,
          },
        );
        if (updErr) {
          throw new AppError({
            code: ERROR_CODES.INTERNAL_ERROR,
            status: 500,
            message: "Unable to activate invited account credentials.",
            cause: updErr,
          });
        }
      } else {
        const { data: created, error: createErr } =
          await admin.auth.admin.createUser({
            email: invite.email,
            password: newPassword,
            email_confirm: true,
            user_metadata: {
              full_name: invite.fullName,
              role_tier: invite.roleTier,
            },
          });

        if (createErr || !created.user) {
          throw new AppError({
            code: ERROR_CODES.STALE_RECORD,
            status: 409,
            message:
              "An account with this email address already exists or could not be provisioned.",
            cause: createErr,
          });
        }
        targetUserId = created.user.id;
      }

      const nowIso = new Date().toISOString();
      const { error: upsertErr } = await admin.from("staff_profiles").upsert(
        {
          id: targetUserId,
          email: invite.email,
          full_name: invite.fullName,
          specialty_title: invite.specialtyTitle,
          phone: phone ?? null,
          role_tier: invite.roleTier,
          status: "active",
          must_change_password: false,
          last_password_change_at: nowIso,
          joined_at: nowIso,
        },
        { onConflict: "id" },
      );

      if (upsertErr) {
        throw new AppError({
          code: ERROR_CODES.INTERNAL_ERROR,
          status: 500,
          message: "Failed to activate staff profile for invitation.",
          cause: upsertErr,
        });
      }

      const { data: roleRow } = await admin
        .from("roles")
        .select("id")
        .eq("slug", invite.roleTier)
        .maybeSingle();

      if (roleRow) {
        await admin
          .from("staff_roles")
          .upsert(
            { staff_id: targetUserId, role_id: roleRow.id },
            { onConflict: "staff_id,role_id" },
          );
      }

      await admin
        .from("staff_invitations")
        .update({
          accepted_at: nowIso,
          staff_profile_id: targetUserId,
        })
        .eq("id", invite.id);

      await recordAudit(admin, deps.logger, {
        actorId: targetUserId,
        requestMeta,
        action: "staff.invite_accepted",
        targetType: "staff_invitations",
        targetId: invite.id,
        metadata: { roleTier: invite.roleTier },
      });

      return { userId: targetUserId };
    },

    async sendPasswordReset(email: string, redirectTo: string) {
      if (deps.authService?.sendPasswordResetEmail) {
        await deps.authService.sendPasswordResetEmail(email, redirectTo);
        return;
      }
      if (!deps.adminSupabase) return;
      const adapter = createSupabaseAuthAdapter({
        env: deps.env,
        logger: deps.logger,
        adminSupabase: deps.adminSupabase,
      });
      await adapter.sendPasswordResetEmail?.(email, redirectTo);
    },

    async revokeSessions({ userId, requestMeta }) {
      if (deps.authService?.revokeGlobalSessions) {
        await deps.authService.revokeGlobalSessions(userId);
      } else if (deps.adminSupabase) {
        const adapter = createSupabaseAuthAdapter({
          env: deps.env,
          logger: deps.logger,
          adminSupabase: deps.adminSupabase,
        });
        await adapter.revokeGlobalSessions?.(userId);
      }

      if (deps.adminSupabase) {
        await recordAudit(deps.adminSupabase, deps.logger, {
          actorId: userId,
          requestMeta,
          action: "auth.logout_all_sessions",
          targetType: "staff_profiles",
          targetId: userId,
        });
      }
    },
  };
}
