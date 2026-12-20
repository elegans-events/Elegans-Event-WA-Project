import { type AssignStaffRequest, ERROR_CODES } from "@elegans/shared";
import type { z } from "zod";
import { recordAudit } from "../../../application/common/audit-recorder.js";
import { AppError } from "../../../application/common/errors.js";
import type { RequestMeta } from "../../../application/common/request-meta.js";
import { requireAdminSupabase } from "../../../application/common/supabase-context.js";
import type { AuthContext } from "../../../application/ports/auth.port.js";
import type { AssignStaffResponseSchema } from "../../../http/schemas/events.schemas.js";
import { translateDatabaseError } from "../../../infrastructure/db/errors.js";
import type { AppDependencies } from "../../../types.js";

export async function assignStaffToEvent(
  deps: AppDependencies,
  params: {
    id: string;
    input: AssignStaffRequest;
    actor: AuthContext;
    requestMeta: RequestMeta;
  },
): Promise<z.infer<typeof AssignStaffResponseSchema>> {
  const admin = requireAdminSupabase(deps);
  const { id, input, actor, requestMeta } = params;

  const { data, error } = await admin.rpc("assign_staff_to_event", {
    p_event_id: id,
    p_staff_id: input.staffId,
    p_assignment_role: input.assignmentRole,
    p_access_tier: input.accessTier,
    p_shift_start: input.shiftStart ?? null,
    p_shift_end: input.shiftEnd ?? null,
    p_actor_id: actor.userId,
  });

  if (error || !data || typeof data !== "object" || Array.isArray(data)) {
    throw (
      translateDatabaseError(error) ??
      new AppError({
        code: ERROR_CODES.INTERNAL_ERROR,
        status: 500,
        message: "Failed to assign staff to event.",
        cause: error,
      })
    );
  }

  const payload = data as {
    assignmentId?: string;
    eventId?: string;
    staffId?: string;
    shiftStart?: string;
    shiftEnd?: string;
  };

  const [{ data: staff }, { data: ev }] = await Promise.all([
    admin
      .from("staff_profiles")
      .select("full_name, email")
      .eq("id", input.staffId)
      .maybeSingle(),
    admin
      .from("events")
      .select("event_code, title, venue")
      .eq("id", id)
      .maybeSingle(),
  ]);

  if (staff && ev) {
    try {
      await deps.emailSender?.sendShiftAssignmentEmail?.({
        to: staff.email,
        staffName: staff.full_name,
        eventCode: ev.event_code,
        eventTitle: ev.title,
        venue: ev.venue,
        assignmentRole: input.assignmentRole,
        shiftStartIso: payload.shiftStart ?? input.shiftStart ?? "",
        shiftEndIso: payload.shiftEnd ?? input.shiftEnd ?? "",
      });
    } catch (emailErr) {
      deps.logger.error(
        { err: emailErr, eventId: id, staffId: input.staffId },
        "Failed to send shift assignment notification email",
      );
    }
  }

  await recordAudit(admin, deps.logger, {
    actorId: actor.userId,
    requestMeta,
    action: "event.staff_assignment_recorded",
    targetType: "staff_assignments",
    targetId: payload.assignmentId ?? id,
    metadata: { eventId: id, staffId: input.staffId },
  });

  return {
    ok: true,
    assignmentId: payload.assignmentId ?? "",
    eventId: payload.eventId ?? id,
    staffId: payload.staffId ?? input.staffId,
    shiftStart: payload.shiftStart ?? "",
    shiftEnd: payload.shiftEnd ?? "",
  };
}

export async function removeStaffAssignmentFromEvent(
  deps: AppDependencies,
  params: {
    id: string;
    staffId: string;
    actor: AuthContext;
    requestMeta: RequestMeta;
  },
): Promise<void> {
  const admin = requireAdminSupabase(deps);
  const { id, staffId, actor, requestMeta } = params;

  const { data: existing } = await admin
    .from("staff_assignments")
    .select("id")
    .eq("event_id", id)
    .eq("staff_id", staffId)
    .is("deleted_at", null)
    .maybeSingle();

  if (!existing) {
    throw new AppError({
      code: ERROR_CODES.RESOURCE_NOT_FOUND,
      status: 404,
      message: "Active staff assignment was not found on this event.",
    });
  }

  const { error } = await admin
    .from("staff_assignments")
    .update({ deleted_at: new Date().toISOString() })
    .eq("id", existing.id);

  if (error) {
    throw new AppError({
      code: ERROR_CODES.INTERNAL_ERROR,
      status: 500,
      message: "Failed to remove staff assignment.",
      cause: error,
    });
  }

  await recordAudit(admin, deps.logger, {
    actorId: actor.userId,
    requestMeta,
    action: "event.staff_unassigned",
    targetType: "staff_assignments",
    targetId: existing.id,
    metadata: { eventId: id, staffId },
  });
}
