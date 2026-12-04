import type { Json } from "@elegans/shared";
import type { Logger } from "pino";
import type { TypedSupabaseClient } from "./supabase.js";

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
