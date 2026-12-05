import { ERROR_CODES, ErrorEnvelopeSchema } from "@elegans/shared";
import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import { buildErrorEnvelope } from "../lib/errors.js";
import type { AppBindings, AppDependencies } from "../types.js";

const HealthResponseSchema = z
  .object({
    status: z.literal("ok"),
    service: z.literal("elegans-backend"),
    timestamp: z.string(),
  })
  .openapi("HealthResponse");

const ReadinessCheckSchema = z.object({
  ok: z.boolean(),
  latencyMs: z.number(),
  detail: z.string().optional(),
});

const ReadyResponseSchema = z
  .object({
    status: z.literal("ready"),
    service: z.literal("elegans-backend"),
    timestamp: z.string(),
    checks: z.object({
      database: ReadinessCheckSchema,
      supabase: ReadinessCheckSchema,
    }),
  })
  .openapi("ReadyResponse");

const healthRoute = createRoute({
  method: "get",
  path: "/health",
  tags: ["System"],
  summary: "Liveness probe",
  responses: {
    200: {
      description: "Service process is alive",
      content: {
        "application/json": {
          schema: HealthResponseSchema,
        },
      },
    },
  },
});

const readyRoute = createRoute({
  method: "get",
  path: "/ready",
  tags: ["System"],
  summary: "Readiness probe verifying Postgres pool and Supabase reachability",
  responses: {
    200: {
      description: "All downstream dependencies are reachable",
      content: {
        "application/json": {
          schema: ReadyResponseSchema,
        },
      },
    },
    503: {
      description: "One or more downstream dependencies are unavailable",
      content: {
        "application/json": {
          schema: ErrorEnvelopeSchema,
        },
      },
    },
  },
});

async function defaultCheckDb(deps: AppDependencies): Promise<{
  ok: boolean;
  latencyMs: number;
  detail?: string;
}> {
  if (!deps.dbConnection) {
    return { ok: false, latencyMs: 0, detail: "Database pool not initialized" };
  }
  const start = performance.now();
  try {
    await deps.dbConnection.sql`SELECT 1`;
    return {
      ok: true,
      latencyMs: Math.round((performance.now() - start) * 100) / 100,
    };
  } catch {
    return {
      ok: false,
      latencyMs: Math.round((performance.now() - start) * 100) / 100,
      detail: "Database connectivity check failed",
    };
  }
}

async function defaultCheckSupabase(deps: AppDependencies): Promise<{
  ok: boolean;
  latencyMs: number;
  detail?: string;
}> {
  const start = performance.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const res = await fetch(`${deps.env.SUPABASE_URL}/auth/v1/health`, {
      method: "GET",
      headers: { apikey: deps.env.SUPABASE_ANON_KEY },
      signal: controller.signal,
    });
    return {
      ok: res.ok,
      latencyMs: Math.round((performance.now() - start) * 100) / 100,
      ...(res.ok ? {} : { detail: `Supabase Auth returned HTTP ${res.status}` }),
    };
  } catch {
    return {
      ok: false,
      latencyMs: Math.round((performance.now() - start) * 100) / 100,
      detail: "Supabase reachability check failed",
    };
  } finally {
    clearTimeout(timer);
  }
}

export function createHealthRouter(deps: AppDependencies): OpenAPIHono<AppBindings> {
  const router = new OpenAPIHono<AppBindings>();

  router.openapi(healthRoute, (c) => {
    return c.json(
      {
        status: "ok" as const,
        service: "elegans-backend" as const,
        timestamp: new Date().toISOString(),
      },
      200,
    );
  });

  router.openapi(readyRoute, async (c) => {
    const checkDb = deps.checkDbHealth ?? (() => defaultCheckDb(deps));
    const checkSupabase =
      deps.checkSupabaseHealth ?? (() => defaultCheckSupabase(deps));

    const [database, supabase] = await Promise.all([checkDb(), checkSupabase()]);

    if (!database.ok || !supabase.ok) {
      const requestId = c.get("requestId") ?? "unknown";
      return c.json(
        buildErrorEnvelope({
          code: ERROR_CODES.SERVICE_UNAVAILABLE,
          message: "One or more critical backend dependencies are unavailable.",
          requestId,
          details: { database, supabase },
        }),
        503,
      );
    }

    return c.json(
      {
        status: "ready" as const,
        service: "elegans-backend" as const,
        timestamp: new Date().toISOString(),
        checks: { database, supabase },
      },
      200,
    );
  });

  return router;
}
