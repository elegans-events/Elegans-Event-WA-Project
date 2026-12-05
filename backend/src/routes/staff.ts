import {
  ActionSuccessResponseSchema,
  CreateStaffRequestSchema,
  ERROR_CODES,
  ErrorEnvelopeSchema,
  StaffListQuerySchema,
  StaffListResponseSchema,
  StaffRecordSchema,
  UpdateStaffRequestSchema,
  type CreateStaffRequest,
  type StaffListQuery,
  type StaffListResponse,
  type StaffRecord,
  type UpdateStaffRequest,
} from "@elegans/shared";
import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import { writeAuditLog } from "../lib/audit.js";
import { AppError } from "../lib/errors.js";
import { buildPaginationMeta, slicePage } from "../lib/pagination.js";
import { extractClientIp } from "../lib/rate-limit.js";
import { createResendEmailSender } from "../lib/resend.js";
import { generateInviteToken, hashInviteToken } from "../lib/tokens.js";
import { createAuthMiddleware } from "../middleware/auth.js";
import {
  createIdempotencyMiddleware,
  InMemoryIdempotencyStore,
} from "../middleware/idempotency.js";
import { forMethods, requireAdmin } from "../middleware/rbac.js";
import type { AppBindings, AppDependencies, AuthContext } from "../types.js";

const INVITE_TTL_MS = 72 * 60 * 60 * 1000;

export interface RequestMeta {
  ip: string;
  userAgent: string | null;
  requestId: string;
}

export interface StaffService {
  listStaff(query: StaffListQuery): Promise<StaffListResponse>;
  getStaffById(id: string): Promise<StaffRecord | null>;
  createStaff(params: {
    input: CreateStaffRequest;
    actor: AuthContext;
    requestMeta: RequestMeta;
  }): Promise<StaffRecord>;
  updateStaff(params: {
    id: string;
    input: UpdateStaffRequest;
    actor: AuthContext;
    requestMeta: RequestMeta;
  }): Promise<StaffRecord>;
  resendInvite(params: {
    id: string;
    actor: AuthContext;
    requestMeta: RequestMeta;
  }): Promise<{ email: string; expiresAt: string }>;
}

export function createSupabaseStaffService(deps: AppDependencies): StaffService {
  const emailSender =
    deps.emailSender ?? createResendEmailSender(deps.env, deps.logger);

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

  function buildInviteUrl(rawToken: string): string {
    const base = deps.env.FRONTEND_ORIGIN[0] ?? "http://localhost:3000";
    return `${base.replace(/\/$/, "")}/accept-invite?token=${encodeURIComponent(rawToken)}`;
  }

  async function loadAllMergedRecords(): Promise<StaffRecord[]> {
    const admin = requireAdminClient();

    const [{ data: profiles, error: pErr }, { data: invites, error: iErr }, { data: assignments }] =
      await Promise.all([
        admin
          .from("staff_profiles")
          .select("*")
          .is("deleted_at", null)
          .order("joined_at", { ascending: true }),
        admin
          .from("staff_invitations")
          .select("*")
          .is("accepted_at", null)
          .is("revoked_at", null)
          .order("created_at", { ascending: false }),
        admin
          .from("staff_assignments")
          .select("staff_id")
          .is("deleted_at", null),
      ]);

    if (pErr) {
      throw new AppError({
        code: ERROR_CODES.INTERNAL_ERROR,
        status: 500,
        message: "Failed to load staff profiles.",
        cause: pErr,
      });
    }
    if (iErr) {
      throw new AppError({
        code: ERROR_CODES.INTERNAL_ERROR,
        status: 500,
        message: "Failed to load pending staff invitations.",
        cause: iErr,
      });
    }

    const eventCounts = new Map<string, number>();
    for (const row of assignments ?? []) {
      eventCounts.set(row.staff_id, (eventCounts.get(row.staff_id) ?? 0) + 1);
    }

    const activeEmails = new Set<string>();
    const records: StaffRecord[] = [];

    for (const p of profiles ?? []) {
      activeEmails.add(p.email.toLowerCase());
      records.push({
        id: p.id,
        recordType: "staff_profile",
        staffCode: p.staff_code,
        fullName: p.full_name,
        email: p.email,
        specialtyTitle: p.specialty_title,
        phone: p.phone,
        avatarUrl: p.avatar_url,
        roleTier: p.role_tier,
        status: p.status,
        assignedEventsCount: eventCounts.get(p.id) ?? 0,
        lastActiveAt: p.last_active_at,
        joinedAt: p.joined_at,
        inviteSentAt: null,
        inviteExpiresAt: null,
        updatedAt: p.updated_at,
      });
    }

    const seenInviteEmails = new Set<string>();
    for (const inv of invites ?? []) {
      const normalized = inv.email.toLowerCase();
      if (activeEmails.has(normalized) || seenInviteEmails.has(normalized)) {
        continue;
      }
      seenInviteEmails.add(normalized);
      records.push({
        id: inv.id,
        recordType: "pending_invite",
        staffCode: null,
        fullName: inv.full_name,
        email: inv.email,
        specialtyTitle: inv.specialty_title,
        phone: null,
        avatarUrl: null,
        roleTier: inv.role_tier,
        status: "pending_invite",
        assignedEventsCount: 0,
        lastActiveAt: null,
        joinedAt: inv.created_at,
        inviteSentAt: inv.created_at,
        inviteExpiresAt: inv.expires_at,
        updatedAt: inv.created_at,
      });
    }

    return records;
  }

  return {
    async listStaff(query) {
      const all = await loadAllMergedRecords();

      const kpis = {
        totalTeamMembers: all.filter((r) => r.status !== "archived").length,
        administrators: all.filter(
          (r) => r.roleTier === "admin" && r.status !== "archived",
        ).length,
        eventCoordinators: all.filter(
          (r) => r.roleTier === "coordinator" && r.status !== "archived",
        ).length,
        activeAccounts: all.filter((r) => r.status === "active").length,
        pendingInvites: all.filter((r) => r.status === "pending_invite").length,
      };

      const searchTerm = query.search?.trim().toLowerCase() ?? "";
      const filtered = all.filter((r) => {
        if (query.roleTier !== "all" && r.roleTier !== query.roleTier) {
          return false;
        }
        if (query.status !== "all" && r.status !== query.status) {
          return false;
        }
        if (searchTerm) {
          const hay = `${r.fullName} ${r.email} ${r.staffCode ?? ""} ${r.specialtyTitle}`.toLowerCase();
          if (!hay.includes(searchTerm)) return false;
        }
        return true;
      });

      const items = slicePage(filtered, query.page, query.pageSize);
      return {
        items,
        meta: buildPaginationMeta(filtered.length, query.page, query.pageSize),
        kpis,
      };
    },

    async getStaffById(id) {
      const all = await loadAllMergedRecords();
      return all.find((r) => r.id === id) ?? null;
    },

    async createStaff({ input, actor, requestMeta }) {
      const admin = requireAdminClient();
      const normalizedEmail = input.email.toLowerCase();

      const { data: existingProfile } = await admin
        .from("staff_profiles")
        .select("id, status, deleted_at")
        .ilike("email", normalizedEmail)
        .maybeSingle();

      if (existingProfile && !existingProfile.deleted_at) {
        throw new AppError({
          code: ERROR_CODES.STALE_RECORD,
          status: 409,
          message: "A staff account with this email address already exists.",
        });
      }

      if (input.setupMode === "set_initial_password") {
        const { data: createdAuth, error: authErr } =
          await admin.auth.admin.createUser({
            email: normalizedEmail,
            password: input.password,
            email_confirm: true,
            user_metadata: {
              full_name: input.fullName,
              role_tier: input.roleTier,
            },
          });

        if (authErr || !createdAuth.user) {
          throw new AppError({
            code: ERROR_CODES.STALE_RECORD,
            status: 409,
            message:
              "Unable to create staff account; email may already be registered.",
            cause: authErr,
          });
        }

        const userId = createdAuth.user.id;
        const nowIso = new Date().toISOString();

        const { data: insertedProfile, error: profErr } = await admin
          .from("staff_profiles")
          .insert({
            id: userId,
            email: normalizedEmail,
            full_name: input.fullName,
            specialty_title: input.specialtyTitle,
            phone: input.phone ?? null,
            role_tier: input.roleTier,
            status: "active",
            must_change_password: input.requirePasswordResetOnFirstLogin,
            last_password_change_at: nowIso,
            joined_at: nowIso,
          })
          .select("*")
          .single();

        if (profErr || !insertedProfile) {
          await admin.auth.admin.deleteUser(userId);
          throw new AppError({
            code: ERROR_CODES.INTERNAL_ERROR,
            status: 500,
            message: "Failed to persist new staff profile.",
            cause: profErr,
          });
        }

        const { data: roleRow } = await admin
          .from("roles")
          .select("id")
          .eq("slug", input.roleTier)
          .maybeSingle();

        if (roleRow) {
          await admin.from("staff_roles").upsert(
            {
              staff_id: userId,
              role_id: roleRow.id,
              assigned_by: actor.userId,
            },
            { onConflict: "staff_id,role_id" },
          );
        }

        await writeAuditLog(admin, deps.logger, {
          actorId: actor.userId,
          action: "staff.created_with_password",
          targetType: "staff_profiles",
          targetId: userId,
          metadata: {
            roleTier: input.roleTier,
            requirePasswordResetOnFirstLogin:
              input.requirePasswordResetOnFirstLogin,
          },
          ipAddress: requestMeta.ip,
          userAgent: requestMeta.userAgent,
          requestId: requestMeta.requestId,
        });

        return {
          id: insertedProfile.id,
          recordType: "staff_profile",
          staffCode: insertedProfile.staff_code,
          fullName: insertedProfile.full_name,
          email: insertedProfile.email,
          specialtyTitle: insertedProfile.specialty_title,
          phone: insertedProfile.phone,
          avatarUrl: insertedProfile.avatar_url,
          roleTier: insertedProfile.role_tier,
          status: insertedProfile.status,
          assignedEventsCount: 0,
          lastActiveAt: insertedProfile.last_active_at,
          joinedAt: insertedProfile.joined_at,
          inviteSentAt: null,
          inviteExpiresAt: null,
          updatedAt: insertedProfile.updated_at,
        };
      }

      // Mode B: send_invite_link
      const nowIso = new Date().toISOString();
      const { data: openInvites } = await admin
        .from("staff_invitations")
        .select("id")
        .ilike("email", normalizedEmail)
        .is("accepted_at", null)
        .is("revoked_at", null);

      for (const oldInv of openInvites ?? []) {
        await admin
          .from("staff_invitations")
          .update({ revoked_at: nowIso })
          .eq("id", oldInv.id);
      }

      const rawToken = generateInviteToken();
      const tokenHash = hashInviteToken(rawToken, deps.env.INVITE_TOKEN_SECRET);
      const expiresAtIso = new Date(Date.now() + INVITE_TTL_MS).toISOString();

      const { data: inviteRow, error: invErr } = await admin
        .from("staff_invitations")
        .insert({
          email: normalizedEmail,
          full_name: input.fullName,
          specialty_title: input.specialtyTitle,
          role_tier: input.roleTier,
          token_hash: tokenHash,
          invited_by: actor.userId,
          expires_at: expiresAtIso,
        })
        .select("*")
        .single();

      if (invErr || !inviteRow) {
        throw new AppError({
          code: ERROR_CODES.INTERNAL_ERROR,
          status: 500,
          message: "Failed to create staff invitation record.",
          cause: invErr,
        });
      }

      await emailSender.sendStaffInviteEmail({
        to: normalizedEmail,
        fullName: input.fullName,
        invitedByName: actor.fullName,
        roleTier: input.roleTier,
        inviteUrl: buildInviteUrl(rawToken),
        expiresAtIso,
      });

      await writeAuditLog(admin, deps.logger, {
        actorId: actor.userId,
        action: "staff.invitation_sent",
        targetType: "staff_invitations",
        targetId: inviteRow.id,
        metadata: { roleTier: input.roleTier },
        ipAddress: requestMeta.ip,
        userAgent: requestMeta.userAgent,
        requestId: requestMeta.requestId,
      });

      return {
        id: inviteRow.id,
        recordType: "pending_invite",
        staffCode: null,
        fullName: inviteRow.full_name,
        email: inviteRow.email,
        specialtyTitle: inviteRow.specialty_title,
        phone: null,
        avatarUrl: null,
        roleTier: inviteRow.role_tier,
        status: "pending_invite",
        assignedEventsCount: 0,
        lastActiveAt: null,
        joinedAt: inviteRow.created_at,
        inviteSentAt: inviteRow.created_at,
        inviteExpiresAt: inviteRow.expires_at,
        updatedAt: inviteRow.created_at,
      };
    },

    async updateStaff({ id, input, actor, requestMeta }) {
      const admin = requireAdminClient();

      const { data: current, error: fetchErr } = await admin
        .from("staff_profiles")
        .select("*")
        .eq("id", id)
        .is("deleted_at", null)
        .maybeSingle();

      if (fetchErr || !current) {
        throw new AppError({
          code: ERROR_CODES.RESOURCE_NOT_FOUND,
          status: 404,
          message: "Staff account was not found.",
        });
      }

      if (
        input.expected_updated_at &&
        current.updated_at !== input.expected_updated_at
      ) {
        throw new AppError({
          code: ERROR_CODES.STALE_RECORD,
          status: 409,
          message:
            "This staff record was modified by another administrator. Refresh and retry.",
        });
      }

      const nextRole = input.roleTier ?? current.role_tier;
      const nextStatus = input.status ?? current.status;

      const losingActiveAdmin =
        current.role_tier === "admin" &&
        current.status === "active" &&
        (nextRole !== "admin" || nextStatus !== "active");

      if (losingActiveAdmin) {
        const { data: otherAdmins } = await admin
          .from("staff_profiles")
          .select("id")
          .eq("role_tier", "admin")
          .eq("status", "active")
          .is("deleted_at", null)
          .neq("id", id);

        if (!otherAdmins || otherAdmins.length === 0) {
          throw new AppError({
            code: ERROR_CODES.LAST_ADMIN_PROTECTED,
            status: 409,
            message:
              "Cannot demote, suspend, or archive the last active Business Owner / Administrator.",
          });
        }
      }

      const updatePayload = {
        ...(input.fullName !== undefined ? { full_name: input.fullName } : {}),
        ...(input.specialtyTitle !== undefined
          ? { specialty_title: input.specialtyTitle }
          : {}),
        ...(input.phone !== undefined ? { phone: input.phone } : {}),
        ...(input.roleTier !== undefined ? { role_tier: input.roleTier } : {}),
        ...(input.status !== undefined ? { status: input.status } : {}),
        ...(input.status === "archived"
          ? { deleted_at: new Date().toISOString() }
          : {}),
      };

      const { data: updated, error: updErr } = await admin
        .from("staff_profiles")
        .update(updatePayload)
        .eq("id", id)
        .select("*")
        .single();

      if (updErr || !updated) {
        throw new AppError({
          code: ERROR_CODES.INTERNAL_ERROR,
          status: 500,
          message: "Failed to update staff account.",
          cause: updErr,
        });
      }

      if (input.roleTier && input.roleTier !== current.role_tier) {
        const { data: roleRow } = await admin
          .from("roles")
          .select("id")
          .eq("slug", input.roleTier)
          .maybeSingle();

        if (roleRow) {
          await admin.from("staff_roles").delete().eq("staff_id", id);
          await admin.from("staff_roles").insert({
            staff_id: id,
            role_id: roleRow.id,
            assigned_by: actor.userId,
          });
        }
      }

      if (
        input.status &&
        (input.status === "suspended" || input.status === "archived")
      ) {
        await admin.auth.admin.signOut(id, "global");
      }

      await writeAuditLog(admin, deps.logger, {
        actorId: actor.userId,
        action: "staff.updated",
        targetType: "staff_profiles",
        targetId: id,
        metadata: {
          previousRole: current.role_tier,
          nextRole: updated.role_tier,
          previousStatus: current.status,
          nextStatus: updated.status,
        },
        ipAddress: requestMeta.ip,
        userAgent: requestMeta.userAgent,
        requestId: requestMeta.requestId,
      });

      const refreshed = await this.getStaffById(id);
      if (refreshed) return refreshed;

      return {
        id: updated.id,
        recordType: "staff_profile",
        staffCode: updated.staff_code,
        fullName: updated.full_name,
        email: updated.email,
        specialtyTitle: updated.specialty_title,
        phone: updated.phone,
        avatarUrl: updated.avatar_url,
        roleTier: updated.role_tier,
        status: updated.status,
        assignedEventsCount: 0,
        lastActiveAt: updated.last_active_at,
        joinedAt: updated.joined_at,
        inviteSentAt: null,
        inviteExpiresAt: null,
        updatedAt: updated.updated_at,
      };
    },

    async resendInvite({ id, actor, requestMeta }) {
      const admin = requireAdminClient();

      const { data: existingInv } = await admin
        .from("staff_invitations")
        .select("*")
        .eq("id", id)
        .maybeSingle();

      if (!existingInv) {
        throw new AppError({
          code: ERROR_CODES.RESOURCE_NOT_FOUND,
          status: 404,
          message: "Pending invitation record was not found.",
        });
      }

      if (existingInv.accepted_at) {
        throw new AppError({
          code: ERROR_CODES.INVITE_ALREADY_USED,
          status: 409,
          message: "This invitation has already been accepted.",
        });
      }

      const nowIso = new Date().toISOString();
      await admin
        .from("staff_invitations")
        .update({ revoked_at: nowIso })
        .eq("id", existingInv.id);

      const rawToken = generateInviteToken();
      const tokenHash = hashInviteToken(rawToken, deps.env.INVITE_TOKEN_SECRET);
      const expiresAtIso = new Date(Date.now() + INVITE_TTL_MS).toISOString();

      const { data: nextInv, error: insErr } = await admin
        .from("staff_invitations")
        .insert({
          email: existingInv.email,
          full_name: existingInv.full_name,
          specialty_title: existingInv.specialty_title,
          role_tier: existingInv.role_tier,
          token_hash: tokenHash,
          invited_by: actor.userId,
          expires_at: expiresAtIso,
        })
        .select("*")
        .single();

      if (insErr || !nextInv) {
        throw new AppError({
          code: ERROR_CODES.INTERNAL_ERROR,
          status: 500,
          message: "Failed to regenerate staff invitation.",
          cause: insErr,
        });
      }

      await emailSender.sendStaffInviteEmail({
        to: nextInv.email,
        fullName: nextInv.full_name,
        invitedByName: actor.fullName,
        roleTier: nextInv.role_tier,
        inviteUrl: buildInviteUrl(rawToken),
        expiresAtIso,
      });

      await writeAuditLog(admin, deps.logger, {
        actorId: actor.userId,
        action: "staff.invitation_resent",
        targetType: "staff_invitations",
        targetId: nextInv.id,
        metadata: { supersededInviteId: existingInv.id },
        ipAddress: requestMeta.ip,
        userAgent: requestMeta.userAgent,
        requestId: requestMeta.requestId,
      });

      return { email: nextInv.email, expiresAt: expiresAtIso };
    },
  };
}

const listStaffRoute = createRoute({
  method: "get",
  path: "/",
  tags: ["Staff"],
  summary: "List staff directory, pending invites, and access-control KPIs",
  request: { query: StaffListQuerySchema },
  responses: {
    200: {
      description: "Paginated staff directory",
      content: { "application/json": { schema: StaffListResponseSchema } },
    },
    403: {
      description: "Administrator role required",
      content: { "application/json": { schema: ErrorEnvelopeSchema } },
    },
  },
});

const createStaffRoute = createRoute({
  method: "post",
  path: "/",
  tags: ["Staff"],
  summary:
    "Provision staff account via initial password or Resend invitation link",
  request: {
    body: {
      content: { "application/json": { schema: CreateStaffRequestSchema } },
    },
  },
  responses: {
    201: {
      description: "Staff member created or invited",
      content: { "application/json": { schema: StaffRecordSchema } },
    },
    409: {
      description: "Duplicate email or idempotency conflict",
      content: { "application/json": { schema: ErrorEnvelopeSchema } },
    },
    422: {
      description: "Validation error",
      content: { "application/json": { schema: ErrorEnvelopeSchema } },
    },
  },
});

const getStaffRoute = createRoute({
  method: "get",
  path: "/{id}",
  tags: ["Staff"],
  summary: "Inspect staff member or pending invite details",
  request: { params: z.object({ id: z.string().uuid() }) },
  responses: {
    200: {
      description: "Staff record",
      content: { "application/json": { schema: StaffRecordSchema } },
    },
    404: {
      description: "Not found",
      content: { "application/json": { schema: ErrorEnvelopeSchema } },
    },
  },
});

const updateStaffRoute = createRoute({
  method: "patch",
  path: "/{id}",
  tags: ["Staff"],
  summary: "Update staff role tier, specialty, phone, or active/suspended status",
  request: {
    params: z.object({ id: z.string().uuid() }),
    body: {
      content: { "application/json": { schema: UpdateStaffRequestSchema } },
    },
  },
  responses: {
    200: {
      description: "Updated staff profile",
      content: { "application/json": { schema: StaffRecordSchema } },
    },
    409: {
      description: "Last active admin protection or stale record conflict",
      content: { "application/json": { schema: ErrorEnvelopeSchema } },
    },
  },
});

const resendInviteRoute = createRoute({
  method: "post",
  path: "/{id}/resend-invite",
  tags: ["Staff"],
  summary: "Revoke previous invite token and dispatch fresh invitation email",
  request: { params: z.object({ id: z.string().uuid() }) },
  responses: {
    200: {
      description: "Invitation resent",
      content: { "application/json": { schema: ActionSuccessResponseSchema } },
    },
    404: {
      description: "Invitation not found",
      content: { "application/json": { schema: ErrorEnvelopeSchema } },
    },
    409: {
      description: "Already accepted",
      content: { "application/json": { schema: ErrorEnvelopeSchema } },
    },
  },
});

export function createStaffRouter(
  deps: AppDependencies,
  options: { service?: StaffService } = {},
): OpenAPIHono<AppBindings> {
  const router = new OpenAPIHono<AppBindings>({
    defaultHook: (result, _c) => {
      if (!result.success) throw result.error;
      return undefined;
    },
  });

  const service = options.service ?? createSupabaseStaffService(deps);
  const idempotencyStore =
    deps.idempotencyStore ?? new InMemoryIdempotencyStore();

  router.use("*", createAuthMiddleware(deps), requireAdmin());

  router.openapi(listStaffRoute, async (c) => {
    const query = c.req.valid("query");
    const result = await service.listStaff(query);
    return c.json(result, 200);
  });

  router.use("/", forMethods(["POST"], createIdempotencyMiddleware(idempotencyStore)));
  router.openapi(createStaffRoute, async (c) => {
    const auth = c.get("auth")!;
    const input = c.req.valid("json");
    const created = await service.createStaff({
      input,
      actor: auth,
      requestMeta: {
        ip: extractClientIp(c),
        userAgent: c.req.header("user-agent") ?? null,
        requestId: c.get("requestId"),
      },
    });
    return c.json(created, 201);
  });

  router.openapi(getStaffRoute, async (c) => {
    const { id } = c.req.valid("param");
    const record = await service.getStaffById(id);
    if (!record) {
      throw new AppError({
        code: ERROR_CODES.RESOURCE_NOT_FOUND,
        status: 404,
        message: "Staff account or invitation was not found.",
      });
    }
    return c.json(record, 200);
  });

  router.openapi(updateStaffRoute, async (c) => {
    const auth = c.get("auth")!;
    const { id } = c.req.valid("param");
    const input = c.req.valid("json");
    const updated = await service.updateStaff({
      id,
      input,
      actor: auth,
      requestMeta: {
        ip: extractClientIp(c),
        userAgent: c.req.header("user-agent") ?? null,
        requestId: c.get("requestId"),
      },
    });
    return c.json(updated, 200);
  });

  router.openapi(resendInviteRoute, async (c) => {
    const auth = c.get("auth")!;
    const { id } = c.req.valid("param");
    await service.resendInvite({
      id,
      actor: auth,
      requestMeta: {
        ip: extractClientIp(c),
        userAgent: c.req.header("user-agent") ?? null,
        requestId: c.get("requestId"),
      },
    });
    return c.json(
      {
        ok: true as const,
        message: "A fresh staff invitation email has been dispatched.",
      },
      200,
    );
  });

  return router;
}
