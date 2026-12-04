import { ERROR_CODES, type Json } from "@elegans/shared";
import type { MiddlewareHandler } from "hono";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import { AppError } from "../lib/errors.js";
import { extractClientIp } from "../lib/rate-limit.js";
import type { TypedSupabaseClient } from "../lib/supabase.js";
import { canonicalRequestHash } from "../lib/tokens.js";
import type {
  AppBindings,
  IdempotencyRecord,
  IdempotencyStore,
} from "../types.js";

const IDEMPOTENCY_KEY_RE = /^[A-Za-z0-9._:-]{8,128}$/;

export class InMemoryIdempotencyStore implements IdempotencyStore {
  private readonly records = new Map<string, IdempotencyRecord & { expiresAt: number }>();

  private makeKey(key: string, actorScope: string, route: string): string {
    return `${actorScope}::${route}::${key}`;
  }

  public acquire(params: {
    key: string;
    actorScope: string;
    route: string;
    requestHash: string;
  }) {
    const mapKey = this.makeKey(params.key, params.actorScope, params.route);
    const existing = this.records.get(mapKey);

    if (existing && existing.expiresAt > Date.now()) {
      if (existing.requestHash !== params.requestHash) {
        return Promise.resolve({ outcome: "conflict" as const });
      }
      if (
        existing.status === "completed" &&
        existing.responseStatus !== null
      ) {
        return Promise.resolve({
          outcome: "replay" as const,
          responseStatus: existing.responseStatus,
          responseBody: existing.responseBody,
        });
      }
      return Promise.resolve({ outcome: "in_progress" as const });
    }

    this.records.set(mapKey, {
      requestHash: params.requestHash,
      status: "in_progress",
      responseStatus: null,
      responseBody: null,
      expiresAt: Date.now() + 24 * 60 * 60 * 1000,
    });

    return Promise.resolve({ outcome: "acquired" as const });
  }

  public complete(params: {
    key: string;
    actorScope: string;
    route: string;
    responseStatus: number;
    responseBody: unknown;
  }): Promise<void> {
    const mapKey = this.makeKey(params.key, params.actorScope, params.route);
    const existing = this.records.get(mapKey);
    if (existing) {
      this.records.set(mapKey, {
        ...existing,
        status: "completed",
        responseStatus: params.responseStatus,
        responseBody: params.responseBody,
      });
    }
    return Promise.resolve();
  }

  public abort(params: {
    key: string;
    actorScope: string;
    route: string;
  }): Promise<void> {
    const mapKey = this.makeKey(params.key, params.actorScope, params.route);
    this.records.delete(mapKey);
    return Promise.resolve();
  }
}

export class SupabaseIdempotencyStore implements IdempotencyStore {
  constructor(private readonly adminSupabase: TypedSupabaseClient) {}

  public async acquire(params: {
    key: string;
    actorScope: string;
    route: string;
    requestHash: string;
  }) {
    const { data: existing } = await this.adminSupabase
      .from("idempotency_keys")
      .select("id, request_hash, status, response_status, response_body, expires_at")
      .eq("key", params.key)
      .eq("actor_scope", params.actorScope)
      .eq("route", params.route)
      .maybeSingle();

    if (existing && Date.parse(existing.expires_at) > Date.now()) {
      if (existing.request_hash !== params.requestHash) {
        return { outcome: "conflict" as const };
      }
      if (
        existing.status === "completed" &&
        existing.response_status !== null
      ) {
        return {
          outcome: "replay" as const,
          responseStatus: existing.response_status,
          responseBody: existing.response_body,
        };
      }
      return { outcome: "in_progress" as const };
    }

    if (existing) {
      await this.adminSupabase
        .from("idempotency_keys")
        .delete()
        .eq("id", existing.id);
    }

    const { error } = await this.adminSupabase.from("idempotency_keys").insert({
      key: params.key,
      actor_scope: params.actorScope,
      route: params.route,
      request_hash: params.requestHash,
      status: "in_progress",
      expires_at: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
    });

    if (error) {
      return { outcome: "in_progress" as const };
    }

    return { outcome: "acquired" as const };
  }

  public async complete(params: {
    key: string;
    actorScope: string;
    route: string;
    responseStatus: number;
    responseBody: unknown;
  }): Promise<void> {
    const { data: existing } = await this.adminSupabase
      .from("idempotency_keys")
      .select("id")
      .eq("key", params.key)
      .eq("actor_scope", params.actorScope)
      .eq("route", params.route)
      .maybeSingle();

    if (!existing) return;

    await this.adminSupabase
      .from("idempotency_keys")
      .update({
        status: "completed",
        response_status: params.responseStatus,
        response_body: params.responseBody as Json,
      })
      .eq("id", existing.id);
  }

  public async abort(params: {
    key: string;
    actorScope: string;
    route: string;
  }): Promise<void> {
    const { data: existing } = await this.adminSupabase
      .from("idempotency_keys")
      .select("id")
      .eq("key", params.key)
      .eq("actor_scope", params.actorScope)
      .eq("route", params.route)
      .maybeSingle();

    if (!existing) return;

    await this.adminSupabase
      .from("idempotency_keys")
      .delete()
      .eq("id", existing.id);
  }
}

export function createIdempotencyMiddleware(
  store: IdempotencyStore,
  options: { required?: boolean } = {},
): MiddlewareHandler<AppBindings> {
  return async (c, next) => {
    const key = c.req.header("Idempotency-Key")?.trim();
    if (!key) {
      if (options.required) {
        throw new AppError({
          code: ERROR_CODES.INVALID_IDEMPOTENCY_KEY,
          status: 400,
          message: "Idempotency-Key header is required for this operation.",
        });
      }
      await next();
      return;
    }

    if (!IDEMPOTENCY_KEY_RE.test(key)) {
      throw new AppError({
        code: ERROR_CODES.INVALID_IDEMPOTENCY_KEY,
        status: 400,
        message:
          "Idempotency-Key must be 8–128 alphanumeric, '.', '_', ':', or '-' characters.",
      });
    }

    const rawText = await c.req.raw.clone().text();
    let parsedBody: unknown = rawText;
    if (rawText.trim().length > 0) {
      try {
        parsedBody = JSON.parse(rawText);
      } catch {
        parsedBody = rawText;
      }
    }

    const requestHash = canonicalRequestHash({
      method: c.req.method,
      path: c.req.path,
      body: parsedBody,
    });
    const actorScope = c.get("userId") ?? `ip:${extractClientIp(c)}`;
    const route = `${c.req.method}:${c.req.path}`;

    const acquired = await store.acquire({
      key,
      actorScope,
      route,
      requestHash,
    });

    if (acquired.outcome === "conflict") {
      throw new AppError({
        code: ERROR_CODES.IDEMPOTENCY_CONFLICT,
        status: 409,
        message:
          "Idempotency-Key was already used with a different request payload.",
      });
    }

    if (acquired.outcome === "in_progress") {
      throw new AppError({
        code: ERROR_CODES.IDEMPOTENCY_CONFLICT,
        status: 409,
        message: "A request with this Idempotency-Key is currently in progress.",
      });
    }

    if (acquired.outcome === "replay") {
      c.header("X-Idempotency-Replayed", "true");
      return c.json(
        acquired.responseBody,
        acquired.responseStatus as ContentfulStatusCode,
      );
    }

    try {
      await next();
      if (c.res.status >= 200 && c.res.status < 500) {
        let responseBody: unknown = null;
        try {
          responseBody = await c.res.clone().json();
        } catch {
          responseBody = null;
        }
        await store.complete({
          key,
          actorScope,
          route,
          responseStatus: c.res.status,
          responseBody,
        });
      } else {
        await store.abort({ key, actorScope, route });
      }
    } catch (err) {
      await store.abort({ key, actorScope, route });
      throw err;
    }

    return undefined;
  };
}
