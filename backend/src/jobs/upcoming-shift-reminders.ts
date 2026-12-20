import { schedules } from "@trigger.dev/sdk/v3";
import {
  createJobRuntimeDependencies,
  type JobRuntimeDependencies,
} from "./runtime.js";

const SHIFT_REMINDER_BATCH_CONCURRENCY = 10;

export async function runUpcomingShiftReminders(
  deps: Pick<
    JobRuntimeDependencies,
    "env" | "logger" | "adminSupabase" | "emailSender"
  >,
  now: Date = new Date(),
): Promise<{ scanned: number; claimedAndSent: number }> {
  const { adminSupabase, emailSender, env, logger } = deps;

  const windowStartIso = now.toISOString();
  const windowEndIso = new Date(
    now.getTime() + 24 * 60 * 60 * 1000,
  ).toISOString();
  const primaryOrigin = env.FRONTEND_ORIGIN[0] ?? "http://localhost:3000";

  const [{ data: studio }, { data: candidates }] = await Promise.all([
    adminSupabase
      .from("studio_settings")
      .select("studio_name")
      .eq("singleton_key", true)
      .maybeSingle(),
    adminSupabase
      .from("staff_assignments")
      .select("id, event_id, staff_id, assignment_role, shift_start, shift_end")
      .is("deleted_at", null)
      .is("reminder_24h_sent_at", null)
      .gt("shift_start", windowStartIso)
      .lte("shift_start", windowEndIso),
  ]);

  const rows = candidates ?? [];
  if (rows.length === 0) {
    return { scanned: 0, claimedAndSent: 0 };
  }

  const studioName = studio?.studio_name ?? "Élégans Events";
  const eventIds = [...new Set(rows.map((r) => r.event_id))];
  const staffIds = [...new Set(rows.map((r) => r.staff_id))];

  const [{ data: events }, { data: staffProfiles }] = await Promise.all([
    adminSupabase
      .from("events")
      .select("id, event_code, title, venue, teardown_time, status, deleted_at")
      .in("id", eventIds)
      .is("deleted_at", null),
    adminSupabase
      .from("staff_profiles")
      .select("id, email, full_name, status, deleted_at")
      .in("id", staffIds)
      .eq("status", "active")
      .is("deleted_at", null),
  ]);

  const eventMap = new Map((events ?? []).map((e) => [e.id, e]));
  const staffMap = new Map((staffProfiles ?? []).map((s) => [s.id, s]));

  let claimedAndSent = 0;
  const eligibleAssignments = rows
    .map((assignment) => ({
      assignment,
      ev: eventMap.get(assignment.event_id),
      staff: staffMap.get(assignment.staff_id),
    }))
    .filter(
      (
        entry,
      ): entry is {
        assignment: (typeof rows)[number];
        ev: NonNullable<ReturnType<typeof eventMap.get>>;
        staff: NonNullable<ReturnType<typeof staffMap.get>>;
      } => Boolean(entry.ev && entry.ev.status !== "cancelled" && entry.staff),
    );

  for (
    let i = 0;
    i < eligibleAssignments.length;
    i += SHIFT_REMINDER_BATCH_CONCURRENCY
  ) {
    const batch = eligibleAssignments.slice(
      i,
      i + SHIFT_REMINDER_BATCH_CONCURRENCY,
    );
    const results = await Promise.allSettled(
      batch.map(async ({ assignment, ev, staff }) => {
        // Atomic idempotency claim prevents duplicate reminder emails under concurrent sweeps.
        const { data: claimed } = await adminSupabase
          .from("staff_assignments")
          .update({ reminder_24h_sent_at: now.toISOString() })
          .eq("id", assignment.id)
          .is("reminder_24h_sent_at", null)
          .select("id")
          .maybeSingle();

        if (!claimed) return false;

        await emailSender.sendShiftReminderEmail?.({
          to: staff.email,
          staffName: staff.full_name,
          studioName,
          eventCode: ev.event_code,
          eventTitle: ev.title,
          venue: ev.venue,
          assignmentRole: assignment.assignment_role,
          shiftStartIso: assignment.shift_start,
          shiftEndIso: assignment.shift_end,
          teardownTimeIso: ev.teardown_time,
          portalUrl: `${primaryOrigin.replace(/\/+$/, "")}/events/${ev.id}`,
        });

        await adminSupabase.from("notifications").insert({
          recipient_id: staff.id,
          actor_id: null,
          category: "event_updated",
          title: `24h Shift Reminder: ${ev.event_code}`,
          body: `Shift for "${ev.title}" at ${ev.venue} begins within 24 hours (${assignment.assignment_role}).`,
          target_type: "event",
          target_id: ev.id,
          target_code: ev.event_code,
        });

        return true;
      }),
    );

    results.forEach((result, idx) => {
      if (result.status === "fulfilled") {
        if (result.value) {
          claimedAndSent += 1;
        }
      } else {
        const assignmentId = batch[idx]?.assignment.id;
        logger.error(
          { err: result.reason, assignmentId },
          "Failed dispatching 24h shift reminder email",
        );
      }
    });
  }

  return {
    scanned: rows.length,
    claimedAndSent,
  };
}

export const upcomingShiftRemindersTask = schedules.task({
  id: "upcoming-shift-reminders",
  cron: "0 * * * *",
  run: async () => {
    const deps = createJobRuntimeDependencies();
    return runUpcomingShiftReminders(deps);
  },
});
