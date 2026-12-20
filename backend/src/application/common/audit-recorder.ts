import type { Json } from "@elegans/shared";
import type { Logger } from "pino";
import type { TypedSupabaseClient } from "../../infrastructure/db/supabase.js";
import type { RequestMeta } from "./request-meta.js";

export interface AuditLogInput {
  actorId: string | null;
  action: string;
  targetType: string;
  targetId?: string | null;
  metadata?: Record<string, Json | undefined>;
  ipAddress?: string | null;
  userAgent?: string | null;
  requestId?: string | null;
}

/** Appends an immutable audit_logs row without failing the parent operation on transient log errors. */
export async function writeAuditLog(
  adminClient: TypedSupabaseClient,
  logger: Logger,
  input: AuditLogInput,
): Promise<void> {
  const { error } = await adminClient.from("audit_logs").insert({
    actor_id: input.actorId,
    action: input.action,
    target_type: input.targetType,
    target_id: input.targetId ?? null,
    metadata: (input.metadata ?? {}) as Json,
    ip_address: input.ipAddress ?? null,
    user_agent: input.userAgent ?? null,
    request_id: input.requestId ?? null,
  });

  if (error) {
    logger.error(
      { err: error, action: input.action, requestId: input.requestId },
      "Failed to persist audit_logs entry",
    );
  }
}

/**
 * Concise audit helper for request-scoped application services.
 * ponytail: avoids repeating ipAddress/userAgent/requestId mapping at 40+ call sites.
 */
export async function recordAudit(
  adminClient: TypedSupabaseClient,
  logger: Logger,
  params: {
    actorId: string | null;
    requestMeta: RequestMeta;
    action: string;
    targetType: string;
    targetId?: string | null;
    metadata?: Record<string, Json | undefined>;
  },
): Promise<void> {
  await writeAuditLog(adminClient, logger, {
    actorId: params.actorId,
    action: params.action,
    targetType: params.targetType,
    targetId: params.targetId ?? null,
    ...(params.metadata !== undefined ? { metadata: params.metadata } : {}),
    ipAddress: params.requestMeta.ip,
    userAgent: params.requestMeta.userAgent,
    requestId: params.requestMeta.requestId,
  });
}
