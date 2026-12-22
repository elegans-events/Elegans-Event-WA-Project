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
} from "@elegans/shared";
import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import { AppError } from "../../application/common/errors.js";
import type {
  AuthOpsAdapter,
  InviteRecord,
} from "../../application/ports/auth.port.js";
import { createSupabaseAuthOps } from "../../infrastructure/auth/supabase-auth-ops.adapter.js";
import { maskEmail } from "../../infrastructure/observability/logger.js";
import { InMemoryRateLimiter } from "../../infrastructure/security/rate-limiter.js";
import { hashInviteToken } from "../../infrastructure/security/tokens.js";
import { verifyTurnstileToken } from "../../infrastructure/security/turnstile.js";
import type { AppBindings, AppDependencies } from "../../types.js";
import { createAuthMiddleware } from "../middleware/auth.middleware.js";
import {
  createRateLimitMiddleware,
  enforceEmailRateLimit,
  extractClientIp,
  RATE_LIMIT_POLICIES,
} from "../middleware/rate-limit.middleware.js";
import { extractRequestMeta } from "../middleware/request-meta.js";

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
  summary:
    "Retrieve hydrated authenticated staff profile, permissions & studio settings",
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
  summary:
    "Clear mandatory first-login password reset flag and set new password",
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
  summary:
    "Verify staff invitation token and return masked onboarding preview",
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
  summary:
    "Accept invitation token, set strong password, and activate staff account",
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
    const { email, turnstileToken } = c.req.valid("json");
    if (deps.env.TURNSTILE_SECRET_KEY) {
      await verifyTurnstileToken(
        deps.env.TURNSTILE_SECRET_KEY,
        turnstileToken,
        extractClientIp(c),
      );
    }
    await enforceEmailRateLimit(
      rateLimiter,
      RATE_LIMIT_POLICIES.FORGOT_PASSWORD_EMAIL,
      email,
    );
    const primaryOrigin = deps.env.FRONTEND_ORIGIN[0] ?? "http://localhost:3000";
    const redirectTo = `${primaryOrigin.replace(/\/$/, "")}/confirm-password`;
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
      requestMeta: extractRequestMeta(c),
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
      requestMeta: extractRequestMeta(c),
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
      requestMeta: extractRequestMeta(c),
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
