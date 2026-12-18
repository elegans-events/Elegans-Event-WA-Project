import {
  ActionSuccessResponseSchema,
  AvatarUploadUrlRequestSchema,
  AvatarUploadUrlResponseSchema,
  ChangePasswordRequestSchema,
  ErrorEnvelopeSchema,
  MySettingsResponseSchema,
  StudioSettingsResponseSchema,
  UpdateMyProfileSchema,
  UpdateStudioSettingsSchema,
} from "@elegans/shared";
import { createRoute, OpenAPIHono } from "@hono/zod-openapi";
import {
  createSupabaseSettingsService,
  type SettingsService,
} from "../../application/services/staff/settings.service.js";
import type { AppBindings, AppDependencies } from "../../types.js";
import { createAuthMiddleware } from "../middleware/auth.middleware.js";
import { extractClientIp } from "../middleware/rate-limit.middleware.js";
import { forMethods, requireAdmin } from "../middleware/rbac.middleware.js";
import { extractRequestMeta } from "../middleware/request-meta.js";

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
      requestMeta: extractRequestMeta(c),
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
      requestMeta: extractRequestMeta(c),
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
      requestMeta: extractRequestMeta(c),
    });
    return c.json(updated, 200);
  });

  return router;
}
