import type {
  ShiftAssignmentEmailPayload,
  ShiftReminderEmailPayload,
  TaskDigestEmailPayload,
} from "../../../application/ports/email.port.js";
import { escapeHtml } from "./layout.js";

export function buildShiftAssignmentEmail(payload: ShiftAssignmentEmailPayload): {
  subject: string;
  html: string;
  text: string;
} {
  const safeStaff = escapeHtml(payload.staffName);
  const safeTitle = escapeHtml(payload.eventTitle);
  const safeCode = escapeHtml(payload.eventCode);
  const safeVenue = escapeHtml(payload.venue);
  const safeRole = escapeHtml(payload.assignmentRole);
  const safeStart = escapeHtml(payload.shiftStartIso);
  const safeEnd = escapeHtml(payload.shiftEndIso);

  const html = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; padding:24px; color:#181211;">
      <h2 style="margin:0 0 12px;">Event Assignment: ${safeTitle} (${safeCode})</h2>
      <p>Hello ${safeStaff}, you have been scheduled as <strong>${safeRole}</strong>.</p>
      <p><strong>Venue:</strong> ${safeVenue}</p>
      <p><strong>Shift Window:</strong> ${safeStart} — ${safeEnd}</p>
    </div>
  `;

  const text = [
    `Event Assignment: ${payload.eventTitle} (${payload.eventCode})`,
    `Role: ${payload.assignmentRole}`,
    `Venue: ${payload.venue}`,
    `Shift Window: ${payload.shiftStartIso} - ${payload.shiftEndIso}`,
  ].join("\n");

  return {
    subject: `Event Shift Assigned: ${payload.eventTitle} (${payload.eventCode})`,
    html,
    text,
  };
}

export function buildTaskDigestEmail(payload: TaskDigestEmailPayload): {
  subject: string;
  html: string;
  text: string;
} {
  const safeStaff = escapeHtml(payload.staffName);
  const safeStudio = escapeHtml(payload.studioName);
  const safeUrl = escapeHtml(payload.portalUrl);

  const rowsHtml = payload.tasks
    .map((t) => {
      const label =
        t.urgency === "overdue"
          ? "OVERDUE"
          : t.urgency === "due_today"
            ? "DUE TODAY"
            : "DUE TOMORROW";
      return `<li style="margin:6px 0;"><strong>[${label}] ${escapeHtml(t.taskCode)}</strong> — ${escapeHtml(t.title)} (${escapeHtml(t.eventTitle)}, due ${escapeHtml(t.dueAtIso)})</li>`;
    })
    .join("");

  const html = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; padding:24px; color:#181211;">
      <h2 style="margin:0 0 12px;">${safeStudio} — Daily Task Digest</h2>
      <p>Hello ${safeStaff}, here are your upcoming and overdue event tasks (${escapeHtml(payload.timezone)}):</p>
      <ul>${rowsHtml}</ul>
      <p style="margin-top:16px;"><a href="${safeUrl}" style="display:inline-block; background:#181211; color:#FBF8F3; padding:10px 18px; text-decoration:none; border-radius:6px; font-weight:600;">Open My Tasks</a></p>
    </div>
  `;

  const text = [
    `${payload.studioName} — Daily Task Digest (${payload.timezone})`,
    `Hello ${payload.staffName},`,
    ...payload.tasks.map(
      (t) =>
        `- [${t.urgency.toUpperCase()}] ${t.taskCode}: ${t.title} (${t.eventTitle}) due ${t.dueAtIso}`,
    ),
    `Open My Tasks: ${payload.portalUrl}`,
  ].join("\n");

  return {
    subject: `Daily Task Reminder (${payload.tasks.length}) — ${payload.studioName}`,
    html,
    text,
  };
}

export function buildShiftReminderEmail(payload: ShiftReminderEmailPayload): {
  subject: string;
  html: string;
  text: string;
} {
  const safeStaff = escapeHtml(payload.staffName);
  const safeStudio = escapeHtml(payload.studioName);
  const safeTitle = escapeHtml(payload.eventTitle);
  const safeCode = escapeHtml(payload.eventCode);
  const safeVenue = escapeHtml(payload.venue);
  const safeRole = escapeHtml(payload.assignmentRole);
  const safeStart = escapeHtml(payload.shiftStartIso);
  const safeEnd = escapeHtml(payload.shiftEndIso);
  const safeTeardown = escapeHtml(payload.teardownTimeIso ?? "As scheduled");
  const safeUrl = escapeHtml(payload.portalUrl);

  const html = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; padding:24px; color:#181211;">
      <h2 style="margin:0 0 12px;">24h Shift Briefing: ${safeTitle} (${safeCode})</h2>
      <p>Hello ${safeStaff}, this is your 24-hour briefing from <strong>${safeStudio}</strong>.</p>
      <p><strong>Role:</strong> ${safeRole}<br/>
      <strong>Venue:</strong> ${safeVenue}<br/>
      <strong>Shift Window:</strong> ${safeStart} — ${safeEnd}<br/>
      <strong>Teardown:</strong> ${safeTeardown}</p>
      <p style="margin-top:16px;"><a href="${safeUrl}" style="display:inline-block; background:#181211; color:#FBF8F3; padding:10px 18px; text-decoration:none; border-radius:6px; font-weight:600;">Open Event Workspace</a></p>
    </div>
  `;

  const text = [
    `24h Shift Briefing: ${payload.eventTitle} (${payload.eventCode})`,
    `Role: ${payload.assignmentRole}`,
    `Venue: ${payload.venue}`,
    `Shift Window: ${payload.shiftStartIso} - ${payload.shiftEndIso}`,
    `Teardown: ${payload.teardownTimeIso ?? "As scheduled"}`,
    `Workspace: ${payload.portalUrl}`,
  ].join("\n");

  return {
    subject: `24h Shift Reminder: ${payload.eventTitle} (${payload.eventCode})`,
    html,
    text,
  };
}
