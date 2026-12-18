import type { StaffInviteEmailPayload } from "../../../application/ports/email.port.js";
import { escapeHtml, formatRoleLabel, renderBrandedCard } from "./layout.js";

export function buildStaffInviteEmail(payload: StaffInviteEmailPayload): {
  subject: string;
  html: string;
  text: string;
} {
  const roleLabel = formatRoleLabel(payload.roleTier);
  const safeName = escapeHtml(payload.fullName);
  const safeInviter = escapeHtml(payload.invitedByName);
  const safeRole = escapeHtml(roleLabel);
  const safeUrl = escapeHtml(payload.inviteUrl);
  const safeExpiry = escapeHtml(payload.expiresAtIso);

  const html = renderBrandedCard({
    eyebrow: "ÉLÉGANS EVENTS STUDIO",
    heading: "You're invited to join Élégans Events",
    bodyHtml: `
      <p>Hello ${safeName},</p>
      <p><strong>${safeInviter}</strong> has invited you to the Élégans Events workspace as <strong>${safeRole}</strong>.</p>
      <p style="margin:24px 0;">
        <a href="${safeUrl}" style="display:inline-block; background:#D4A392; color:#181211; text-decoration:none; padding:12px 24px; border-radius:8px; font-weight:600;">
          Activate Your Account
        </a>
      </p>
      <p style="font-size:13px; color:#6F6562;">This invitation link expires on ${safeExpiry}. If you were not expecting this invitation, you can safely ignore this email.</p>
    `,
  });

  const text = [
    `Hello ${payload.fullName},`,
    `${payload.invitedByName} has invited you to the Élégans Events workspace as ${roleLabel}.`,
    `Activate your account: ${payload.inviteUrl}`,
    `This link expires on ${payload.expiresAtIso}.`,
  ].join("\n\n");

  return {
    subject: "Invitation to Élégans Events Workspace",
    html,
    text,
  };
}
