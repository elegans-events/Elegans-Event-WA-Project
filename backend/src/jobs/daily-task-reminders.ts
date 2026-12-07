import { schedules } from "@trigger.dev/sdk/v3";
import type { TaskDigestEmailItem } from "../lib/resend.js";
import { addDaysToYmd, formatDateInTimezone } from "../lib/timezone.js";
import {
  createJobRuntimeDependencies,
  type JobRuntimeDependencies,
} from "./runtime.js";

const DEFAULT_STUDIO_TIMEZONE = "Asia/Karachi";

function resolveValidTimezone(rawTimezone: string | null | undefined): string {
  const candidate = rawTimezone?.trim() || DEFAULT_STUDIO_TIMEZONE;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: candidate });
    return candidate;
  } catch {
    return DEFAULT_STUDIO_TIMEZONE;
  }
}

export function getLocalHourInTimezone(date: Date, timeZone: string): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hour: "2-digit",
    hour12: false,
    hourCycle: "h23",
  }).formatToParts(date);
  const hourStr = parts.find((p) => p.type === "hour")?.value ?? "0";
  const parsed = Number.parseInt(hourStr, 10);
  return Number.isNaN(parsed) ? 0 : parsed === 24 ? 0 : parsed;
}

export async function runDailyTaskReminders(
  deps: Pick<
    JobRuntimeDependencies,
    "env" | "logger" | "adminSupabase" | "emailSender"
  >,
  now: Date = new Date(),
  options?: { respectStudioLocalHour8?: boolean },
): Promise<{ processedStaff: number; emailsSent: number }> {
  const { adminSupabase, emailSender, env, logger } = deps;

  const { data: studio } = await adminSupabase
    .from("studio_settings")
    .select("studio_name, timezone")
    .eq("singleton_key", true)
    .maybeSingle();

  const timezone = resolveValidTimezone(studio?.timezone);
  const studioName = studio?.studio_name ?? "Élégans Events";

  if (options?.respectStudioLocalHour8) {
    const localHour = getLocalHourInTimezone(now, timezone);
    if (localHour !== 8) {
      return { processedStaff: 0, emailsSent: 0 };
    }
  }

  const [{ data: staffRows }, { data: openTasks }, { data: events }] =
    await Promise.all([
      adminSupabase
        .from("staff_profiles")
        .select("id, email, full_name")
        .eq("status", "active")
        .eq("notify_task_reminders", true)
        .is("deleted_at", null),
      adminSupabase
        .from("tasks")
        .select("id, task_code, title, event_id, assigned_to, due_at, status")
        .neq("status", "completed")
        .is("deleted_at", null),
      adminSupabase
        .from("events")
        .select("id, title")
        .is("deleted_at", null),
    ]);
  const todayYmd = formatDateInTimezone(now, timezone);
  const tomorrowYmd = addDaysToYmd(todayYmd, 1);
  const nowMs = now.getTime();
  const primaryOrigin = env.FRONTEND_ORIGIN[0] ?? "http://localhost:3000";

  const eventTitleMap = new Map(
    (events ?? []).map((e) => [e.id, e.title]),
  );

  const tasksByStaff = new Map<string, TaskDigestEmailItem[]>();

  for (const t of openTasks ?? []) {
    const dueMs = Date.parse(t.due_at);
    const localDueYmd = formatDateInTimezone(t.due_at, timezone);

    let urgency: TaskDigestEmailItem["urgency"] | null = null;
    if (dueMs < nowMs) {
      urgency = "overdue";
    } else if (localDueYmd === todayYmd) {
      urgency = "due_today";
    } else if (localDueYmd === tomorrowYmd) {
      urgency = "due_tomorrow";
    }

    if (!urgency) continue;

    const list = tasksByStaff.get(t.assigned_to) ?? [];
    list.push({
      taskCode: t.task_code,
      title: t.title,
      eventTitle: eventTitleMap.get(t.event_id) ?? "Event",
      dueAtIso: t.due_at,
      urgency,
    });
    tasksByStaff.set(t.assigned_to, list);
  }

  let emailsSent = 0;
  const activeRecipients = staffRows ?? [];

  for (const staff of activeRecipients) {
    const items = tasksByStaff.get(staff.id);
    if (!items || items.length === 0) continue;

    try {
      await emailSender.sendTaskDigestEmail?.({
        to: staff.email,
        staffName: staff.full_name,
        studioName,
        timezone,
        tasks: items,
        portalUrl: `${primaryOrigin.replace(/\/+$/, "")}/tasks?view=my_tasks`,
      });
      emailsSent += 1;
    } catch (err) {
      logger.error(
        { err, staffId: staff.id },
        "Failed dispatching daily task digest email",
      );
    }
  }

  return {
    processedStaff: activeRecipients.length,
    emailsSent,
  };
}

export const dailyTaskRemindersTask = schedules.task({
  id: "daily-task-reminders",
  cron: {
    pattern: "0 * * * *",
    timezone: "UTC",
  },
  run: async () => {
    const deps = createJobRuntimeDependencies();
    return runDailyTaskReminders(deps, new Date(), {
      respectStudioLocalHour8: true,
    });
  },
});
