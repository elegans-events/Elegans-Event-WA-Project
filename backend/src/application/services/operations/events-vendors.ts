import {
  type Database,
  ERROR_CODES,
  type LinkEventVendorRequest,
} from "@elegans/shared";
import type { z } from "zod";
import { recordAudit } from "../../../application/common/audit-recorder.js";
import { AppError } from "../../../application/common/errors.js";
import type { RequestMeta } from "../../../application/common/request-meta.js";
import { requireAdminSupabase } from "../../../application/common/supabase-context.js";
import type { AuthContext } from "../../../application/ports/auth.port.js";
import type {
  EventVendorLinkResponseSchema,
  UpdateEventVendorRequestSchema,
} from "../../../http/schemas/events.schemas.js";
import type { AppDependencies } from "../../../types.js";

export async function linkVendorToEvent(
  deps: AppDependencies,
  params: {
    id: string;
    input: LinkEventVendorRequest;
    actor: AuthContext;
    requestMeta: RequestMeta;
  },
): Promise<z.infer<typeof EventVendorLinkResponseSchema>> {
  const admin = requireAdminSupabase(deps);
  const { id, input, actor, requestMeta } = params;

  const [{ data: event }, { data: vendor }] = await Promise.all([
    admin
      .from("events")
      .select("id")
      .eq("id", id)
      .is("deleted_at", null)
      .maybeSingle(),
    admin
      .from("vendors")
      .select("id")
      .eq("id", input.vendorId)
      .is("deleted_at", null)
      .maybeSingle(),
  ]);

  if (!event) {
    throw new AppError({
      code: ERROR_CODES.RESOURCE_NOT_FOUND,
      status: 404,
      message: "Event was not found.",
    });
  }
  if (!vendor) {
    throw new AppError({
      code: ERROR_CODES.RESOURCE_NOT_FOUND,
      status: 404,
      message: "Vendor was not found.",
    });
  }

  const { data: created, error } = await admin
    .from("event_vendors")
    .insert({
      event_id: id,
      vendor_id: input.vendorId,
      status: input.status,
      notes: input.notes?.trim() || null,
      linked_by: actor.userId,
    })
    .select("*")
    .single();

  if (error?.code === "23505") {
    throw new AppError({
      code: ERROR_CODES.VENDOR_ALREADY_LINKED,
      status: 409,
      message: "This vendor is already linked to the event.",
      cause: error,
    });
  }

  if (error || !created) {
    throw new AppError({
      code: ERROR_CODES.INTERNAL_ERROR,
      status: 500,
      message: "Failed to link vendor to event.",
      cause: error,
    });
  }

  await recordAudit(admin, deps.logger, {
    actorId: actor.userId,
    requestMeta,
    action: "event.vendor_linked",
    targetType: "event_vendors",
    targetId: created.id,
    metadata: {
      eventId: id,
      vendorId: input.vendorId,
      status: created.status,
    },
  });

  return {
    linkId: created.id,
    eventId: created.event_id,
    vendorId: created.vendor_id,
    status: created.status,
    notes: created.notes,
  };
}

export async function updateVendorOnEvent(
  deps: AppDependencies,
  params: {
    id: string;
    vendorId: string;
    input: z.infer<typeof UpdateEventVendorRequestSchema>;
    actor: AuthContext;
    requestMeta: RequestMeta;
  },
): Promise<z.infer<typeof EventVendorLinkResponseSchema>> {
  const admin = requireAdminSupabase(deps);
  const { id, vendorId, input, actor, requestMeta } = params;

  const { data: existing } = await admin
    .from("event_vendors")
    .select("*")
    .eq("event_id", id)
    .eq("vendor_id", vendorId)
    .maybeSingle();

  if (!existing) {
    throw new AppError({
      code: ERROR_CODES.RESOURCE_NOT_FOUND,
      status: 404,
      message: "Vendor link was not found for this event.",
    });
  }

  const updatePayload: Database["public"]["Tables"]["event_vendors"]["Update"] =
    {};
  if (input.status !== undefined) updatePayload.status = input.status;
  if (input.notes !== undefined) {
    updatePayload.notes = input.notes?.trim() || null;
  }

  const { data: updated, error } = await admin
    .from("event_vendors")
    .update(updatePayload)
    .eq("id", existing.id)
    .select("*")
    .single();

  if (error || !updated) {
    throw new AppError({
      code: ERROR_CODES.INTERNAL_ERROR,
      status: 500,
      message: "Failed to update event vendor status.",
      cause: error,
    });
  }

  await recordAudit(admin, deps.logger, {
    actorId: actor.userId,
    requestMeta,
    action: "event.vendor_updated",
    targetType: "event_vendors",
    targetId: updated.id,
    metadata: { eventId: id, vendorId, status: updated.status },
  });

  return {
    linkId: updated.id,
    eventId: updated.event_id,
    vendorId: updated.vendor_id,
    status: updated.status,
    notes: updated.notes,
  };
}

export async function unlinkVendorFromEvent(
  deps: AppDependencies,
  params: {
    id: string;
    vendorId: string;
    actor: AuthContext;
    requestMeta: RequestMeta;
  },
): Promise<void> {
  const admin = requireAdminSupabase(deps);
  const { id, vendorId, actor, requestMeta } = params;

  const { data: existing } = await admin
    .from("event_vendors")
    .select("id")
    .eq("event_id", id)
    .eq("vendor_id", vendorId)
    .maybeSingle();

  if (!existing) {
    throw new AppError({
      code: ERROR_CODES.RESOURCE_NOT_FOUND,
      status: 404,
      message: "Vendor link was not found for this event.",
    });
  }

  const { error } = await admin
    .from("event_vendors")
    .delete()
    .eq("id", existing.id);

  if (error) {
    throw new AppError({
      code: ERROR_CODES.INTERNAL_ERROR,
      status: 500,
      message: "Failed to unlink vendor from event.",
      cause: error,
    });
  }

  await recordAudit(admin, deps.logger, {
    actorId: actor.userId,
    requestMeta,
    action: "event.vendor_unlinked",
    targetType: "event_vendors",
    targetId: existing.id,
    metadata: { eventId: id, vendorId },
  });
}
