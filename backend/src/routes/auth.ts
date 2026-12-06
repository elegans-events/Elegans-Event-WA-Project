import {
  AcceptInviteRequestSchema,
  ActionSuccessResponseSchema,
  AuthMeResponseSchema,
  CompleteFirstLoginRequestSchema,
  ERROR_CODES,
  ErrorEnvelopeSchema,
  ForgotPasswordRequestSchema,
  ForgotPasswordResponseSchema,
  InvitePreviewResponseSchema,
  type SystemRoleTier,
} from "@elegans/shared";
import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import { writeAuditLog } from "../lib/audit.js";
import { AppError } from "../lib/errors.js";
import { maskEmail } from "../lib/logger.js";
import {
  createRateLimitMiddleware,
  enforceEmailRateLimit,
  extractClientIp,
  InMemoryRateLimiter,
  RATE_LIMIT_POLICIES,
} from "../lib/rate-limit.js";
import { hashInviteToken } from "../lib/tokens.js";
import {
  createAuthMiddleware,
  createSupabaseAuthAdapter,
} from "../middleware/auth.js";
import type { AppBindings, AppDependencies } from "../types.js";

export interface InviteRecord {
  id: string;
  email: string;
  fullName: string;
  specialtyTitle: string;
  roleTier: SystemRoleTier;
  staffProfileId: string | null;
  expiresAt: string;
  acceptedAt: string | null;
  revokedAt: string | null;
}

export interface AuthOpsAdapter {
  findInviteByHash(tokenHash: string): Promise<InviteRecord | null>;
  completeFirstLogin(params: {
    userId: string;
    newPassword: string;
    requestMeta: { ip: string; userAgent: string | null; requestId: string };
  }): Promise<void>;
  acceptInvite(params: {
    invite: InviteRecord;
    newPassword: string;
    phone?: string;
    requestMeta: { ip: string; userAgent: string | null; requestId: string };
  }): Promise<{ userId: string }>;
  sendPasswordReset(email: string, redirectTo: string): Promise<void>;
  revokeSessions(params: {
    userId: string;
    requestMeta: { ip: string; userAgent: string | null; requestId: string };
  }): Promise<void>;
}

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
      if (!deps.adminSupabase) {
        throw new AppError({
          code: ERROR_CODES.SERVICE_UNAVAILABLE,
          status: 503,
          message: "Auth admin client is not configured.",
        });
      }

      const adapter =
        deps.authService ??
        createSupabaseAuthAdapter({
          env: deps.env,
          logger: deps.logger,
          adminSupabase: deps.adminSupabase,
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
      const { error: profileErr } = await deps.adminSupabase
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

      await writeAuditLog(deps.adminSupabase, deps.logger, {
        actorId: userId,
        action: "auth.complete_first_login",
        targetType: "staff_profiles",
        targetId: userId,
        ipAddress: requestMeta.ip,
        userAgent: requestMeta.userAgent,
        requestId: requestMeta.requestId,
      });
    },

    async acceptInvite({ invite, newPassword, phone, requestMeta }) {
      if (!deps.adminSupabase) {
        throw new AppError({
          code: ERROR_CODES.SERVICE_UNAVAILABLE,
          status: 503,
          message: "Auth admin client is not configured.",
        });
      }

      let targetUserId = invite.staffProfileId;

      if (targetUserId) {
        const { error: updErr } =
          await deps.adminSupabase.auth.admin.updateUserById(targetUserId, {
            password: newPassword,
            email_confirm: true,
          });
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
          await deps.adminSupabase.auth.admin.createUser({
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
      const { error: upsertErr } = await deps.adminSupabase
        .from("staff_profiles")
        .upsert(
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

      const { data: roleRow } = await deps.adminSupabase
        .from("roles")
        .select("id")
        .eq("slug", invite.roleTier)
        .maybeSingle();

      if (roleRow) {
        await deps.adminSupabase
          .from("staff_roles")
          .upsert(
            { staff_id: targetUserId, role_id: roleRow.id },
            { onConflict: "staff_id,role_id" },
          );
      }

      await deps.adminSupabase
        .from("staff_invitations")
        .update({
          accepted_at: nowIso,
          staff_profile_id: targetUserId,
        })
        .eq("id", invite.id);

      await writeAuditLog(deps.adminSupabase, deps.logger, {
        actorId: targetUserId,
        action: "staff.invite_accepted",
        targetType: "staff_invitations",
        targetId: invite.id,
        metadata: { roleTier: invite.roleTier },
        ipAddress: requestMeta.ip,
        userAgent: requestMeta.userAgent,
        requestId: requestMeta.requestId,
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
        await writeAuditLog(deps.adminSupabase, deps.logger, {
          actorId: userId,
          action: "auth.logout_all_sessions",
          targetType: "staff_profiles",
          targetId: userId,
          ipAddress: requestMeta.ip,
          userAgent: requestMeta.userAgent,
          requestId: requestMeta.requestId,
        });
      }
    },
  };
}

function assertInviteActive(invite: InviteRecord | null): InviteRecord {
  if (!invite) {
    throw new AppError({
      code: ERROR_CODES.RESOURCE_NOT_FOUND,
      status: 404,
      message: "Invitation link is invalid or could not be found.",
    });
  }
  if (invite.revokedAt) {
    throw new AppError({
      code: ERROR_CODES.INVITE_REVOKED,
      status: 410,
      message: "This invitation has been revoked by an Administrator.",
    });
  }
  if (invite.acceptedAt) {
    throw new AppError({
      code: ERROR_CODES.INVITE_ALREADY_USED,
      status: 410,
      message: "This invitation link has already been used.",
    });
  }
  if (Date.parse(invite.expiresAt) <= Date.now()) {
    throw new AppError({
      code: ERROR_CODES.INVITE_EXPIRED,
      status: 410,
      message: "This invitation or reset link has expired. Request a new link.",
    });
  }
  return invite;
}

const getMeRoute = createRoute({
  method: "get",
  path: "/me",
  tags: ["Auth"],
  summary: "Retrieve hydrated authenticated staff profile, permissions & studio settings",
  responses: {
    200: {
      description: "Authenticated user profile",
      content: { "application/json": { schema: AuthMeResponseSchema } },
    },
    401: {
      description: "Unauthenticated",
      content: { "application/json": { schema: ErrorEnvelopeSchema } },
    },
    403: {
      description: "Account suspended or archived",
      content: { "application/json": { schema: ErrorEnvelopeSchema } },
    },
  },
});

const forgotPasswordRoute = createRoute({
  method: "post",
  path: "/forgot-password",
  tags: ["Auth"],
  summary: "Request password reset instructions (anti-enumeration)",
  request: {
    body: {
      content: { "application/json": { schema: ForgotPasswordRequestSchema } },
    },
  },
  responses: {
    200: {
      description: "Generic confirmation regardless of whether email exists",
      content: { "application/json": { schema: ForgotPasswordResponseSchema } },
    },
    422: {
      description: "Validation error",
      content: { "application/json": { schema: ErrorEnvelopeSchema } },
    },
    429: {
      description: "Rate limited",
      content: { "application/json": { schema: ErrorEnvelopeSchema } },
    },
  },
});

const completeFirstLoginRoute = createRoute({
  method: "post",
  path: "/complete-first-login",
  tags: ["Auth"],
  summary: "Clear mandatory first-login password reset flag and set new password",
  request: {
    body: {
      content: {
        "application/json": { schema: CompleteFirstLoginRequestSchema },
      },
    },
  },
  responses: {
    200: {
      description: "Password updated and workspace unlocked",
      content: { "application/json": { schema: ActionSuccessResponseSchema } },
    },
    401: {
      description: "Unauthenticated",
      content: { "application/json": { schema: ErrorEnvelopeSchema } },
    },
    422: {
      description: "Password policy validation failed",
      content: { "application/json": { schema: ErrorEnvelopeSchema } },
    },
  },
});

const getInviteRoute = createRoute({
  method: "get",
  path: "/invite/{token}",
  tags: ["Auth"],
  summary: "Verify staff invitation token and return masked onboarding preview",
  request: {
    params: z.object({
      token: z.string().min(10).max(256),
    }),
  },
  responses: {
    200: {
      description: "Valid invitation preview",
      content: { "application/json": { schema: InvitePreviewResponseSchema } },
    },
    404: {
      description: "Invalid invitation token",
      content: { "application/json": { schema: ErrorEnvelopeSchema } },
    },
    410: {
      description: "Expired, revoked, or already accepted invitation",
      content: { "application/json": { schema: ErrorEnvelopeSchema } },
    },
  },
});

const acceptInviteRoute = createRoute({
  method: "post",
  path: "/accept-invite",
  tags: ["Auth"],
  summary: "Accept invitation token, set strong password, and activate staff account",
  request: {
    body: {
      content: { "application/json": { schema: AcceptInviteRequestSchema } },
    },
  },
  responses: {
    201: {
      description: "Account activated",
      content: { "application/json": { schema: ActionSuccessResponseSchema } },
    },
    404: {
      description: "Invalid invitation token",
      content: { "application/json": { schema: ErrorEnvelopeSchema } },
    },
    410: {
      description: "Expired, revoked, or already accepted invitation",
      content: { "application/json": { schema: ErrorEnvelopeSchema } },
    },
    422: {
      description: "Validation error",
      content: { "application/json": { schema: ErrorEnvelopeSchema } },
    },
  },
});

const logoutAllRoute = createRoute({
  method: "post",
  path: "/session/logout-all",
  tags: ["Auth"],
  summary: "Revoke all active browser sessions for the authenticated user",
  responses: {
    200: {
      description: "All sessions revoked",
      content: { "application/json": { schema: ActionSuccessResponseSchema } },
    },
    401: {
      description: "Unauthenticated",
      content: { "application/json": { schema: ErrorEnvelopeSchema } },
    },
  },
});

export interface AuthRouterOptions {
  ops?: AuthOpsAdapter;
}

export function createAuthRouter(
  deps: AppDependencies,
  options: AuthRouterOptions = {},
): OpenAPIHono<AppBindings> {
  const router = new OpenAPIHono<AppBindings>({
    defaultHook: (result, _c) => {
      if (!result.success) {
        throw result.error;
      }
      return undefined;
    },
  });

  const ops = options.ops ?? createSupabaseAuthOps(deps);
  const rateLimiter = deps.rateLimiter ?? new InMemoryRateLimiter();
  const sensitiveLimiter = createRateLimitMiddleware(
    rateLimiter,
    RATE_LIMIT_POLICIES.AUTH_SENSITIVE,
  );
  const authAllowFirstLogin = createAuthMiddleware(deps, {
    allowPasswordChangeRequired: true,
  });

  router.use("/me", authAllowFirstLogin);
  router.openapi(getMeRoute, (c) => {
    const auth = c.get("auth")!;
    return c.json(
      {
        id: auth.userId,
        staffCode: auth.staffCode,
        email: auth.email,
        fullName: auth.fullName,
        specialtyTitle: auth.specialtyTitle,
        phone: auth.phone,
        avatarUrl: auth.avatarUrl,
        roleTier: auth.roleTier,
        status: auth.status,
        mustChangePassword: auth.mustChangePassword,
        mfaEnabled: auth.mfaEnabled,
        permissions: auth.permissions,
        studio: auth.studio,
      },
      200,
    );
  });

  router.use("/forgot-password", sensitiveLimiter);
  router.openapi(forgotPasswordRoute, async (c) => {
    const { email } = c.req.valid("json");
    await enforceEmailRateLimit(
      rateLimiter,
      RATE_LIMIT_POLICIES.FORGOT_PASSWORD_EMAIL,
      email,
    );
    const primaryOrigin = deps.env.FRONTEND_ORIGIN[0] ?? "http://localhost:3000";
    const redirectTo = `${primaryOrigin.replace(/\/$/, "")}/reset-password`;
    try {
      await ops.sendPasswordReset(email, redirectTo);
    } catch (err) {
      deps.logger.warn(
        { err, requestId: c.get("requestId") },
        "Non-fatal error while dispatching password reset email",
      );
    }
    return c.json(
      {
        message:
          "If an account exists for that email address, password reset instructions have been sent.",
      },
      200,
    );
  });

  router.use("/complete-first-login", authAllowFirstLogin);
  router.openapi(completeFirstLoginRoute, async (c) => {
    const auth = c.get("auth")!;
    const { newPassword } = c.req.valid("json");
    await ops.completeFirstLogin({
      userId: auth.userId,
      newPassword,
      requestMeta: {
        ip: extractClientIp(c),
        userAgent: c.req.header("user-agent") ?? null,
        requestId: c.get("requestId"),
      },
    });
    return c.json(
      {
        ok: true as const,
        message: "Password updated successfully. Workspace access unlocked.",
      },
      200,
    );
  });

  router.use("/invite/*", sensitiveLimiter);
  router.openapi(getInviteRoute, async (c) => {
    const { token } = c.req.valid("param");
    const tokenHash = hashInviteToken(token, deps.env.INVITE_TOKEN_SECRET);
    const invite = assertInviteActive(await ops.findInviteByHash(tokenHash));

    return c.json(
      {
        emailMasked: maskEmail(invite.email),
        fullName: invite.fullName,
        specialtyTitle: invite.specialtyTitle,
        roleTier: invite.roleTier,
        expiresAt: invite.expiresAt,
      },
      200,
    );
  });

  router.use("/accept-invite", sensitiveLimiter);
  router.openapi(acceptInviteRoute, async (c) => {
    const body = c.req.valid("json");
    const tokenHash = hashInviteToken(body.token, deps.env.INVITE_TOKEN_SECRET);
    const invite = assertInviteActive(await ops.findInviteByHash(tokenHash));

    await ops.acceptInvite({
      invite,
      newPassword: body.newPassword,
      ...(body.phone ? { phone: body.phone } : {}),
      requestMeta: {
        ip: extractClientIp(c),
        userAgent: c.req.header("user-agent") ?? null,
        requestId: c.get("requestId"),
      },
    });

    return c.json(
      {
        ok: true as const,
        message: "Account activated successfully. You may now log in.",
      },
      201,
    );
  });

  router.use("/session/logout-all", authAllowFirstLogin);
  router.openapi(logoutAllRoute, async (c) => {
    const auth = c.get("auth")!;
    await ops.revokeSessions({
      userId: auth.userId,
      requestMeta: {
        ip: extractClientIp(c),
        userAgent: c.req.header("user-agent") ?? null,
        requestId: c.get("requestId"),
      },
    });
    return c.json(
      {
        ok: true as const,
        message: "All active sessions have been signed out.",
      },
      200,
    );
  });

  return router;
}
