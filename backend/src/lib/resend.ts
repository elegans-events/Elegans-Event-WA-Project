import type { SystemRoleTier } from "@elegans/shared";
import type { Logger } from "pino";
import { Resend } from "resend";
import type { AppEnv } from "../env.js";
import { maskEmail } from "./logger.js";

export interface StaffInviteEmailPayload {
  to: string;
  fullName: string;
  invitedByName: string;
  roleTier: SystemRoleTier;
  inviteUrl: string;
  expiresAtIso: string;
}

export interface EmailSender {
  sendStaffInviteEmail(payload: StaffInviteEmailPayload): Promise<void>;
}

function escapeHtml(raw: string): string {
  return raw
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function formatRoleLabel(roleTier: SystemRoleTier): string {
  return roleTier === "admin"
    ? "Administrator / Business Owner"
    : "Staff / Event Coordinator";
}

export function createResendEmailSender(
  env: Pick<AppEnv, "RESEND_API_KEY" | "RESEND_FROM_EMAIL" | "NODE_ENV">,
  logger: Logger,
): EmailSender {
  const client = env.RESEND_API_KEY ? new Resend(env.RESEND_API_KEY) : null;

  return {
    async sendStaffInviteEmail(payload: StaffInviteEmailPayload): Promise<void> {
      const roleLabel = formatRoleLabel(payload.roleTier);
      const safeName = escapeHtml(payload.fullName);
      const safeInviter = escapeHtml(payload.invitedByName);
      const safeRole = escapeHtml(roleLabel);
      const safeUrl = escapeHtml(payload.inviteUrl);
      const safeExpiry = escapeHtml(payload.expiresAtIso);

      if (!client) {
        logger.info(
          {
            to: maskEmail(payload.to),
            roleTier: payload.roleTier,
            expiresAt: payload.expiresAtIso,
          },
          "RESEND_API_KEY not configured; skipping external staff invite email dispatch",
        );
        return;
      }

      const html = `
        <div style="font-family: Georgia, serif; background:#FBF8F3; padding:32px; color:#181211;">
          <div style="max-width:560px; margin:0 auto; background:#FFFFFF; border:1px solid #EDE6DF; border-radius:12px; overflow:hidden;">
            <div style="background:#181211; color:#FBF8F3; padding:24px 32px;">
              <div style="font-size:11px; letter-spacing:2px; color:#D4A392; text-transform:uppercase;">ÉLÉGANS EVENTS STUDIO</div>
              <h1 style="margin:8px 0 0; font-size:22px; font-weight:600;">You're invited to join Élégans Events</h1>
            </div>
            <div style="padding:28px 32px; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; line-height:1.6; color:#332A27;">
              <p>Hello ${safeName},</p>
              <p><strong>${safeInviter}</strong> has invited you to the Élégans Events workspace as <strong>${safeRole}</strong>.</p>
              <p style="margin:24px 0;">
                <a href="${safeUrl}" style="display:inline-block; background:#D4A392; color:#181211; text-decoration:none; padding:12px 24px; border-radius:8px; font-weight:600;">
                  Activate Your Account
                </a>
              </p>
              <p style="font-size:13px; color:#6F6562;">This invitation link expires on ${safeExpiry}. If you were not expecting this invitation, you can safely ignore this email.</p>
            </div>
          </div>
        </div>
      `;

      const text = [
        `Hello ${payload.fullName},`,
        `${payload.invitedByName} has invited you to the Élégans Events workspace as ${roleLabel}.`,
        `Activate your account: ${payload.inviteUrl}`,
        `This link expires on ${payload.expiresAtIso}.`,
      ].join("\n\n");

      const { error } = await client.emails.send({
        from: env.RESEND_FROM_EMAIL,
        to: payload.to,
        subject: "Invitation to Élégans Events Workspace",
        html,
        text,
      });

      if (error) {
        logger.error(
          { err: error, to: maskEmail(payload.to) },
          "Failed to send staff invitation email via Resend",
        );
      }
    },
  };
}
