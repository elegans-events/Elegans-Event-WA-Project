import {
  type AuditLogItemSchema,
  type AuditLogsListQuery,
  AuditLogsListQuerySchema,
  type AuditLogsListResponse,
  AuditLogsListResponseSchema,
  ERROR_CODES,
  ErrorEnvelopeSchema,
} from "@elegans/shared";
import { createRoute, OpenAPIHono, type z } from "@hono/zod-openapi";
import { AppError } from "../lib/errors.js";
import { buildPaginationMeta } from "../lib/pagination.js";
import { createAuthMiddleware } from "../middleware/auth.js";
import { requireAdmin } from "../middleware/rbac.js";
import type { AppBindings, AppDependencies } from "../types.js";

export type AuditLogItem = z.infer<typeof AuditLogItemSchema>;

export interface AuditLogsService {
  listAuditLogs(query: AuditLogsListQuery): Promise<AuditLogsListResponse>;
}

function toIsoString(val: Date | string): string {
  return val instanceof Date ? val.toISOString() : val;
}

function normalizeMetadata(raw: unknown): Record<string, unknown> {
  if (typeof raw === "string") {
    try {
      const parsed: unknown = JSON.parse(raw);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        return parsed as Record<string, unknown>;
      }
    } catch {
      return {};
    }
  }
  if (raw && typeof raw === "object" && !Array.isArray(raw)) {
    return raw as Record<string, unknown>;
  }
  return {};
}

export function createSupabaseAuditLogsService(
  deps: AppDependencies,
): AuditLogsService {
  return {
    async listAuditLogs(query) {
      const offset = (query.page - 1) * query.pageSize;

      if (deps.dbConnection) {
        const sql = deps.dbConnection.sql;
        const conditions = [sql`TRUE`];

        if (query.actorId) {
          conditions.push(sql`al.actor_id = ${query.actorId}::uuid`);
        }
        if (query.action) {
          conditions.push(sql`al.action = ${query.action}`);
        }
        if (query.targetType) {
          conditions.push(sql`al.target_type = ${query.targetType}`);
        }
        if (query.targetId) {
          conditions.push(sql`al.target_id = ${query.targetId}::uuid`);
        }
        if (query.dateFrom) {
          conditions.push(
            sql`al.created_at >= ${`${query.dateFrom}T00:00:00.000Z`}::timestamptz`,
          );
        }
        if (query.dateTo) {
          conditions.push(
            sql`al.created_at <= ${`${query.dateTo}T23:59:59.999Z`}::timestamptz`,
          );
        }

        const searchTerm = query.search?.trim() ?? "";
        const hasSearch = searchTerm.length > 0;
        if (hasSearch) {
          const escaped = searchTerm.replace(/[\\%_]/g, "\\$&");
          const pattern = `%${escaped}%`;
          conditions.push(sql`(
            al.action ILIKE ${pattern} ESCAPE '\\'
            OR al.target_type ILIKE ${pattern} ESCAPE '\\'
            OR COALESCE(al.request_id, '') ILIKE ${pattern} ESCAPE '\\'
            OR COALESCE(sp.full_name, '') ILIKE ${pattern} ESCAPE '\\'
            OR COALESCE(sp.email, '') ILIKE ${pattern} ESCAPE '\\'
            OR COALESCE(sp.staff_code, '') ILIKE ${pattern} ESCAPE '\\'
          )`);
        }

        const whereClause = conditions.reduce(
          (acc, cond) => sql`${acc} AND ${cond}`,
        );

        const countPromise = hasSearch
          ? sql<Array<{ total: number }>>`
              SELECT COUNT(*)::int AS total
              FROM public.audit_logs al
              LEFT JOIN public.staff_profiles sp ON sp.id = al.actor_id
              WHERE ${whereClause}
            `
          : sql<Array<{ total: number }>>`
              SELECT COUNT(*)::int AS total
              FROM public.audit_logs al
              WHERE ${whereClause}
            `;

        const rowsPromise = sql<
          Array<{
            id: string;
            actor_id: string | null;
            actor_name: string | null;
            actor_email: string | null;
            actor_staff_code: string | null;
            action: string;
            target_type: string;
            target_id: string | null;
            metadata: unknown;
            ip_address: string | null;
            user_agent: string | null;
            request_id: string | null;
            created_at: Date | string;
          }>
        >`
          SELECT
            al.id,
            al.actor_id,
            sp.full_name AS actor_name,
            sp.email AS actor_email,
            sp.staff_code AS actor_staff_code,
            al.action,
            al.target_type,
            al.target_id,
            al.metadata,
            al.ip_address,
            al.user_agent,
            al.request_id,
            al.created_at
          FROM public.audit_logs al
          LEFT JOIN public.staff_profiles sp ON sp.id = al.actor_id
          WHERE ${whereClause}
          ORDER BY al.created_at DESC, al.id DESC
          LIMIT ${query.pageSize}
          OFFSET ${offset}
        `;

        const [countRows, rows] = await Promise.all([countPromise, rowsPromise]);
        const total = countRows[0]?.total ?? 0;

        return {
          items: rows.map((row) => ({
            id: row.id,
            actorId: row.actor_id,
            actorName: row.actor_name,
            actorEmail: row.actor_email,
            actorStaffCode: row.actor_staff_code,
            action: row.action,
            targetType: row.target_type,
            targetId: row.target_id,
            metadata: normalizeMetadata(row.metadata),
            ipAddress: row.ip_address,
            userAgent: row.user_agent,
            requestId: row.request_id,
            createdAt: toIsoString(row.created_at),
          })),
          meta: buildPaginationMeta(total, query.page, query.pageSize),
        };
      }

      if (!deps.adminSupabase) {
        throw new AppError({
          code: ERROR_CODES.SERVICE_UNAVAILABLE,
          status: 503,
          message: "Supabase admin client is not configured.",
        });
      }

      const admin = deps.adminSupabase;
      let req = admin.from("audit_logs").select("*", { count: "exact" });

      if (query.actorId) req = req.eq("actor_id", query.actorId);
      if (query.action) req = req.eq("action", query.action);
      if (query.targetType) req = req.eq("target_type", query.targetType);
      if (query.targetId) req = req.eq("target_id", query.targetId);
      if (query.dateFrom) {
        req = req.gte("created_at", `${query.dateFrom}T00:00:00.000Z`);
      }
      if (query.dateTo) {
        req = req.lte("created_at", `${query.dateTo}T23:59:59.999Z`);
      }
      if (query.search && query.search.trim().length > 0) {
        const safeTerm = query.search.trim().replace(/[,()%_\\]/g, "");
        if (safeTerm.length > 0) {
          req = req.or(
            `action.ilike.%${safeTerm}%,target_type.ilike.%${safeTerm}%,request_id.ilike.%${safeTerm}%`,
          );
        }
      }

      const { data: rows, count, error } = await req
        .order("created_at", { ascending: false })
        .range(offset, offset + query.pageSize - 1);

      if (error) {
        throw new AppError({
          code: ERROR_CODES.INTERNAL_ERROR,
          status: 500,
          message: "Failed to query audit logs.",
          cause: error,
        });
      }

      const logRows = rows ?? [];
      const actorIds = [
        ...new Set(
          logRows
            .map((r) => r.actor_id)
            .filter((id): id is string => typeof id === "string" && id.length > 0),
        ),
      ];

      const actorMap = new Map<
        string,
        { fullName: string; email: string; staffCode: string }
      >();
      if (actorIds.length > 0) {
        const { data: actors } = await admin
          .from("staff_profiles")
          .select("id, full_name, email, staff_code")
          .in("id", actorIds);
        for (const actor of actors ?? []) {
          actorMap.set(actor.id, {
            fullName: actor.full_name,
            email: actor.email,
            staffCode: actor.staff_code,
          });
        }
      }

      const total = count ?? logRows.length;

      return {
        items: logRows.map((row) => {
          const actor = row.actor_id ? actorMap.get(row.actor_id) : undefined;
          return {
            id: row.id,
            actorId: row.actor_id,
            actorName: actor?.fullName ?? null,
            actorEmail: actor?.email ?? null,
            actorStaffCode: actor?.staffCode ?? null,
            action: row.action,
            targetType: row.target_type,
            targetId: row.target_id,
            metadata: normalizeMetadata(row.metadata),
            ipAddress: row.ip_address,
            userAgent: row.user_agent,
            requestId: row.request_id,
            createdAt: row.created_at,
          };
        }),
        meta: buildPaginationMeta(total, query.page, query.pageSize),
      };
    },
  };
}

const listAuditLogsRoute = createRoute({
  method: "get",
  path: "/",
  tags: ["Audit Logs"],
  summary:
    "Query immutable studio audit trail logs with actor metadata and filters (Admin only)",
  request: { query: AuditLogsListQuerySchema },
  responses: {
    200: {
      description: "Paginated audit trail records",
      content: {
        "application/json": { schema: AuditLogsListResponseSchema },
      },
    },
    401: {
      description: "Authentication required",
      content: { "application/json": { schema: ErrorEnvelopeSchema } },
    },
    403: {
      description: "Admin access required",
      content: { "application/json": { schema: ErrorEnvelopeSchema } },
    },
  },
});

export function createAuditLogsRouter(
  deps: AppDependencies,
  service: AuditLogsService = createSupabaseAuditLogsService(deps),
) {
  const router = new OpenAPIHono<AppBindings>();

  router.use("*", createAuthMiddleware(deps));
  router.use("*", requireAdmin());

  router.openapi(listAuditLogsRoute, async (c) => {
    const query = c.req.valid("query");
    const result = await service.listAuditLogs(query);
    return c.json(result, 200);
  });

  return router;
}
