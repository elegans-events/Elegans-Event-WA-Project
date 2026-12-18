import { ERROR_CODES, type Json } from "@elegans/shared";
import type {
  IdempotencyRecord,
  IdempotencyStore,
} from "../../application/ports/idempotency.port.js";
import { AppError } from "../../application/common/errors.js";
import type { TypedSupabaseClient } from "../db/supabase.js";

const IDEMPOTENCY_TTL_MS = 24 * 60 * 60 * 1000;
const MAX_ACQUIRE_ATTEMPTS = 3;

export class InMemoryIdempotencyStore implements IdempotencyStore {
  private readonly records = new Map<
    string,
    IdempotencyRecord & { expiresAt: number }
  >();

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
    for (let attempt = 0; attempt < MAX_ACQUIRE_ATTEMPTS; attempt += 1) {
      const { error: insertError } = await this.adminSupabase
        .from("idempotency_keys")
        .insert({
          key: params.key,
          actor_scope: params.actorScope,
          route: params.route,
          request_hash: params.requestHash,
          status: "in_progress",
          expires_at: new Date(Date.now() + IDEMPOTENCY_TTL_MS).toISOString(),
        });

      if (!insertError) {
        return { outcome: "acquired" as const };
      }

      if (insertError.code !== "23505") {
        throw new AppError({
          code: ERROR_CODES.INTERNAL_ERROR,
          status: 500,
          message: "Failed to acquire idempotency key.",
          cause: insertError,
        });
      }

      const { data: existing, error: selectError } = await this.adminSupabase
        .from("idempotency_keys")
        .select(
          "id, request_hash, status, response_status, response_body, expires_at",
        )
        .eq("key", params.key)
        .eq("actor_scope", params.actorScope)
        .eq("route", params.route)
        .maybeSingle();

      if (selectError) {
        throw new AppError({
          code: ERROR_CODES.INTERNAL_ERROR,
          status: 500,
          message: "Failed to inspect existing idempotency key.",
          cause: selectError,
        });
      }

      if (!existing) {
        // Conflicting in-flight row was aborted/deleted concurrently; retry claim.
        continue;
      }

      const now = Date.now();
      if (Date.parse(existing.expires_at) <= now) {
        // Guard delete with expires_at <= now so we never evict a concurrent refresh.
        const { error: deleteError } = await this.adminSupabase
          .from("idempotency_keys")
          .delete()
          .eq("id", existing.id)
          .lte("expires_at", new Date(now).toISOString());

        if (deleteError) {
          throw new AppError({
            code: ERROR_CODES.INTERNAL_ERROR,
            status: 500,
            message: "Failed to purge expired idempotency key.",
            cause: deleteError,
          });
        }
        continue;
      }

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

    return { outcome: "in_progress" as const };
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
