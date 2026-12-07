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

export interface PublicEnquiryAckPayload {
  to: string;
  contactName: string;
  enquiryCode: string;
  eventType: string;
  preferredEventDate: string | null;
  studioName: string;
  conciergeEmail: string;
}

export interface OwnerEnquiryAlertPayload {
  to: string[];
  enquiryCode: string;
  contactName: string;
  contactEmail: string;
  contactPhone: string;
  eventType: string;
  preferredEventDate: string | null;
  portalUrl: string;
}

export interface ShiftAssignmentEmailPayload {
  to: string;
  staffName: string;
  eventCode: string;
  eventTitle: string;
  venue: string;
  assignmentRole: string;
  shiftStartIso: string;
  shiftEndIso: string;
}

export interface TaskDigestEmailItem {
  taskCode: string;
  title: string;
  eventTitle: string;
  dueAtIso: string;
  urgency: "overdue" | "due_today" | "due_tomorrow";
}

export interface TaskDigestEmailPayload {
  to: string;
  staffName: string;
  studioName: string;
  timezone: string;
  tasks: TaskDigestEmailItem[];
  portalUrl: string;
}

export interface ShiftReminderEmailPayload {
  to: string;
  staffName: string;
  studioName: string;
  eventCode: string;
  eventTitle: string;
  venue: string;
  assignmentRole: string;
  shiftStartIso: string;
  shiftEndIso: string;
  teardownTimeIso: string | null;
  portalUrl: string;
}

export interface BookingStatusEmailPayload {
  to: string[];
  recipientName: string;
  bookingCode: string;
  bookingTitle: string;
  fromStatus: string;
  toStatus: string;
  note: string | null;
  portalUrl: string;
}

export interface PaymentReceiptEmailPayload {
  to: string;
  clientName: string;
  receiptCode: string;
  paymentCode: string;
  bookingCode: string;
  bookingTitle: string;
  paymentType: string;
  currency: string;
  amount: string;
  paymentDate: string;
  paymentMethod: string;
  balanceAfter: string;
  studioName: string;
  supportEmail?: string | null;
}

export interface EmailSender {
  sendStaffInviteEmail(payload: StaffInviteEmailPayload): Promise<void>;
  sendPublicEnquiryAcknowledgement?(
    payload: PublicEnquiryAckPayload,
  ): Promise<void>;
  sendOwnerNewEnquiryAlert?(payload: OwnerEnquiryAlertPayload): Promise<void>;
  sendShiftAssignmentEmail?(
    payload: ShiftAssignmentEmailPayload,
  ): Promise<void>;
  sendTaskDigestEmail?(payload: TaskDigestEmailPayload): Promise<void>;
  sendShiftReminderEmail?(payload: ShiftReminderEmailPayload): Promise<void>;
  sendBookingStatusEmail?(payload: BookingStatusEmailPayload): Promise<void>;
  sendPaymentReceiptEmail?(payload: PaymentReceiptEmailPayload): Promise<void>;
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

    async sendPublicEnquiryAcknowledgement(
      payload: PublicEnquiryAckPayload,
    ): Promise<void> {
      if (!client) {
        logger.info(
          {
            to: maskEmail(payload.to),
            enquiryCode: payload.enquiryCode,
          },
          "RESEND_API_KEY not configured; skipping client enquiry acknowledgement email",
        );
        return;
      }

      const safeName = escapeHtml(payload.contactName);
      const safeCode = escapeHtml(payload.enquiryCode);
      const safeType = escapeHtml(payload.eventType);
      const safeDate = escapeHtml(payload.preferredEventDate ?? "To be determined");
      const safeStudio = escapeHtml(payload.studioName);
      const safeConcierge = escapeHtml(payload.conciergeEmail);

      const html = `
        <div style="font-family: Georgia, serif; background:#FBF8F3; padding:32px; color:#181211;">
          <div style="max-width:560px; margin:0 auto; background:#FFFFFF; border:1px solid #EDE6DF; border-radius:12px; overflow:hidden;">
            <div style="background:#181211; color:#FBF8F3; padding:24px 32px;">
              <div style="font-size:11px; letter-spacing:2px; color:#D4A392; text-transform:uppercase;">${safeStudio}</div>
              <h1 style="margin:8px 0 0; font-size:22px; font-weight:600;">We received your event enquiry</h1>
            </div>
            <div style="padding:28px 32px; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; line-height:1.6; color:#332A27;">
              <p>Dear ${safeName},</p>
              <p>Thank you for contacting <strong>${safeStudio}</strong>. Our concierge team has logged your <strong>${safeType}</strong> enquiry (${safeCode}) for <strong>${safeDate}</strong>.</p>
              <p>A dedicated event producer will review your brief and follow up within 24 business hours. For urgent updates, reply to <a href="mailto:${safeConcierge}" style="color:#9B5A45;">${safeConcierge}</a>.</p>
            </div>
          </div>
        </div>
      `;

      const text = [
        `Dear ${payload.contactName},`,
        `Thank you for contacting ${payload.studioName}. Your ${payload.eventType} enquiry (${payload.enquiryCode}) for ${payload.preferredEventDate ?? "To be determined"} has been received.`,
        `For urgent enquiries, contact ${payload.conciergeEmail}.`,
      ].join("\n\n");

      const { error } = await client.emails.send({
        from: env.RESEND_FROM_EMAIL,
        to: payload.to,
        subject: `Enquiry Received (${payload.enquiryCode}) — ${payload.studioName}`,
        html,
        text,
      });

      if (error) {
        logger.error(
          { err: error, to: maskEmail(payload.to), enquiryCode: payload.enquiryCode },
          "Failed to send public enquiry acknowledgement email via Resend",
        );
      }
    },

    async sendOwnerNewEnquiryAlert(
      payload: OwnerEnquiryAlertPayload,
    ): Promise<void> {
      if (payload.to.length === 0) return;

      if (!client) {
        logger.info(
          {
            recipientCount: payload.to.length,
            enquiryCode: payload.enquiryCode,
          },
          "RESEND_API_KEY not configured; skipping owner enquiry alert email",
        );
        return;
      }

      const safeCode = escapeHtml(payload.enquiryCode);
      const safeName = escapeHtml(payload.contactName);
      const safeEmail = escapeHtml(payload.contactEmail);
      const safePhone = escapeHtml(payload.contactPhone);
      const safeType = escapeHtml(payload.eventType);
      const safeDate = escapeHtml(payload.preferredEventDate ?? "TBD");
      const safeUrl = escapeHtml(payload.portalUrl);

      const html = `
        <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; padding:24px; color:#181211;">
          <h2 style="margin:0 0 12px;">New Client Enquiry: ${safeCode}</h2>
          <p style="margin:0 0 8px;"><strong>Client:</strong> ${safeName} (${safeEmail} / ${safePhone})</p>
          <p style="margin:0 0 8px;"><strong>Event Type:</strong> ${safeType}</p>
          <p style="margin:0 0 16px;"><strong>Preferred Date:</strong> ${safeDate}</p>
          <a href="${safeUrl}" style="display:inline-block; background:#181211; color:#FBF8F3; text-decoration:none; padding:10px 18px; border-radius:6px; font-weight:600;">Open Enquiries Inbox</a>
        </div>
      `;

      const text = [
        `New Client Enquiry: ${payload.enquiryCode}`,
        `Client: ${payload.contactName} (${payload.contactEmail} / ${payload.contactPhone})`,
        `Event Type: ${payload.eventType}`,
        `Preferred Date: ${payload.preferredEventDate ?? "TBD"}`,
        `Open Enquiries Inbox: ${payload.portalUrl}`,
      ].join("\n");

      const { error } = await client.emails.send({
        from: env.RESEND_FROM_EMAIL,
        to: payload.to,
        subject: `New Enquiry ${payload.enquiryCode} — ${payload.eventType}`,
        html,
        text,
      });

      if (error) {
        logger.error(
          { err: error, enquiryCode: payload.enquiryCode },
          "Failed to send owner new enquiry alert via Resend",
        );
      }
    },

    async sendShiftAssignmentEmail(
      payload: ShiftAssignmentEmailPayload,
    ): Promise<void> {
      if (!client) {
        logger.info(
          {
            to: maskEmail(payload.to),
            eventCode: payload.eventCode,
          },
          "RESEND_API_KEY not configured; skipping shift assignment email",
        );
        return;
      }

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

      const { error } = await client.emails.send({
        from: env.RESEND_FROM_EMAIL,
        to: payload.to,
        subject: `Event Shift Assigned: ${payload.eventTitle} (${payload.eventCode})`,
        html,
        text,
      });

      if (error) {
        logger.error(
          { err: error, to: maskEmail(payload.to), eventCode: payload.eventCode },
          "Failed to send shift assignment email via Resend",
        );
      }
    },

    async sendTaskDigestEmail(payload: TaskDigestEmailPayload): Promise<void> {
      if (payload.tasks.length === 0) return;

      if (!client) {
        logger.info(
          {
            to: maskEmail(payload.to),
            taskCount: payload.tasks.length,
          },
          "RESEND_API_KEY not configured; skipping daily task digest email",
        );
        return;
      }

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

      const { error } = await client.emails.send({
        from: env.RESEND_FROM_EMAIL,
        to: payload.to,
        subject: `Daily Task Reminder (${payload.tasks.length}) — ${payload.studioName}`,
        html,
        text,
      });

      if (error) {
        logger.error(
          { err: error, to: maskEmail(payload.to) },
          "Failed to send daily task digest email via Resend",
        );
      }
    },

    async sendShiftReminderEmail(
      payload: ShiftReminderEmailPayload,
    ): Promise<void> {
      if (!client) {
        logger.info(
          {
            to: maskEmail(payload.to),
            eventCode: payload.eventCode,
          },
          "RESEND_API_KEY not configured; skipping 24h shift reminder email",
        );
        return;
      }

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

      const { error } = await client.emails.send({
        from: env.RESEND_FROM_EMAIL,
        to: payload.to,
        subject: `24h Shift Reminder: ${payload.eventTitle} (${payload.eventCode})`,
        html,
        text,
      });

      if (error) {
        logger.error(
          { err: error, to: maskEmail(payload.to), eventCode: payload.eventCode },
          "Failed to send 24h shift reminder email via Resend",
        );
      }
    },

    async sendBookingStatusEmail(
      payload: BookingStatusEmailPayload,
    ): Promise<void> {
      if (payload.to.length === 0) return;

      if (!client) {
        logger.info(
          {
            to: payload.to.map(maskEmail),
            bookingCode: payload.bookingCode,
            toStatus: payload.toStatus,
          },
          "RESEND_API_KEY not configured; skipping booking status email",
        );
        return;
      }

      const safeRecipient = escapeHtml(payload.recipientName);
      const safeCode = escapeHtml(payload.bookingCode);
      const safeTitle = escapeHtml(payload.bookingTitle);
      const safeFrom = escapeHtml(payload.fromStatus.replaceAll("_", " "));
      const safeTo = escapeHtml(payload.toStatus.replaceAll("_", " "));
      const safeNote = payload.note ? escapeHtml(payload.note) : null;
      const safeUrl = escapeHtml(payload.portalUrl);

      const noteHtml = safeNote
        ? `<p style="margin:12px 0; padding:12px 16px; background:#FBF8F3; border-left:3px solid #D4A392;"><strong>Note:</strong> ${safeNote}</p>`
        : "";

      const html = `
        <div style="font-family: Georgia, serif; background:#FBF8F3; padding:32px; color:#181211;">
          <div style="max-width:560px; margin:0 auto; background:#FFFFFF; border:1px solid #EDE6DF; border-radius:12px; overflow:hidden;">
            <div style="background:#181211; color:#FBF8F3; padding:24px 32px;">
              <div style="font-size:11px; letter-spacing:2px; color:#D4A392; text-transform:uppercase;">ÉLÉGANS EVENTS STUDIO</div>
              <h1 style="margin:8px 0 0; font-size:22px; font-weight:600;">Booking Status Update: ${safeCode}</h1>
            </div>
            <div style="padding:28px 32px; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; line-height:1.6; color:#332A27;">
              <p>Hello ${safeRecipient},</p>
              <p>Your booking <strong>${safeTitle}</strong> (${safeCode}) has transitioned from <strong>${safeFrom}</strong> to <strong>${safeTo}</strong>.</p>
              ${noteHtml}
              <p style="margin-top:20px;"><a href="${safeUrl}" style="display:inline-block; background:#181211; color:#FBF8F3; padding:10px 18px; text-decoration:none; border-radius:6px; font-weight:600;">View Booking Details</a></p>
            </div>
          </div>
        </div>
      `;

      const text = [
        `Hello ${payload.recipientName},`,
        `Booking ${payload.bookingTitle} (${payload.bookingCode}) status changed from ${payload.fromStatus.replaceAll("_", " ")} to ${payload.toStatus.replaceAll("_", " ")}.`,
        ...(payload.note ? [`Note: ${payload.note}`] : []),
        `View Booking Details: ${payload.portalUrl}`,
      ].join("\n\n");

      const { error } = await client.emails.send({
        from: env.RESEND_FROM_EMAIL,
        to: payload.to,
        subject: `Booking ${payload.bookingCode} — ${payload.toStatus.replaceAll("_", " ")}`,
        html,
        text,
      });

      if (error) {
        logger.error(
          {
            err: error,
            to: payload.to.map(maskEmail),
            bookingCode: payload.bookingCode,
            toStatus: payload.toStatus,
          },
          "Failed to send booking status email via Resend",
        );
      }
    },

    async sendPaymentReceiptEmail(
      payload: PaymentReceiptEmailPayload,
    ): Promise<void> {
      if (!client) {
        logger.info(
          {
            to: maskEmail(payload.to),
            receiptCode: payload.receiptCode,
            bookingCode: payload.bookingCode,
          },
          "RESEND_API_KEY not configured; skipping payment receipt email",
        );
        return;
      }

      const safeClient = escapeHtml(payload.clientName);
      const safeReceipt = escapeHtml(payload.receiptCode);
      const safePaymentCode = escapeHtml(payload.paymentCode);
      const safeBookingCode = escapeHtml(payload.bookingCode);
      const safeBookingTitle = escapeHtml(payload.bookingTitle);
      const safeType = escapeHtml(payload.paymentType.replaceAll("_", " "));
      const safeMethod = escapeHtml(payload.paymentMethod.replaceAll("_", " "));
      const safeCurrency = escapeHtml(payload.currency);
      const safeAmount = escapeHtml(payload.amount);
      const safeDate = escapeHtml(payload.paymentDate);
      const safeBalance = escapeHtml(payload.balanceAfter);
      const safeStudio = escapeHtml(payload.studioName);
      const safeSupport = payload.supportEmail
        ? escapeHtml(payload.supportEmail)
        : null;

      const supportHtml = safeSupport
        ? `<p style="font-size:13px; color:#6F6562;">Questions about this receipt? Contact <a href="mailto:${safeSupport}" style="color:#9B5A45;">${safeSupport}</a>.</p>`
        : "";

      const html = `
        <div style="font-family: Georgia, serif; background:#FBF8F3; padding:32px; color:#181211;">
          <div style="max-width:560px; margin:0 auto; background:#FFFFFF; border:1px solid #EDE6DF; border-radius:12px; overflow:hidden;">
            <div style="background:#181211; color:#FBF8F3; padding:24px 32px;">
              <div style="font-size:11px; letter-spacing:2px; color:#D4A392; text-transform:uppercase;">${safeStudio}</div>
              <h1 style="margin:8px 0 0; font-size:22px; font-weight:600;">Payment Receipt: ${safeReceipt}</h1>
            </div>
            <div style="padding:28px 32px; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; line-height:1.6; color:#332A27;">
              <p>Dear ${safeClient},</p>
              <p>Thank you. We have recorded your <strong>${safeType}</strong> for booking <strong>${safeBookingTitle}</strong> (${safeBookingCode}).</p>
              <table style="width:100%; border-collapse:collapse; margin:20px 0; font-size:14px;">
                <tr><td style="padding:6px 0; color:#6F6562;">Receipt Code</td><td style="padding:6px 0; text-align:right; font-weight:600;">${safeReceipt}</td></tr>
                <tr><td style="padding:6px 0; color:#6F6562;">Payment Reference</td><td style="padding:6px 0; text-align:right;">${safePaymentCode}</td></tr>
                <tr><td style="padding:6px 0; color:#6F6562;">Payment Date</td><td style="padding:6px 0; text-align:right;">${safeDate}</td></tr>
                <tr><td style="padding:6px 0; color:#6F6562;">Method</td><td style="padding:6px 0; text-align:right; text-transform:capitalize;">${safeMethod}</td></tr>
                <tr><td style="padding:6px 0; color:#6F6562;">Amount</td><td style="padding:6px 0; text-align:right; font-weight:600;">${safeCurrency} ${safeAmount}</td></tr>
                <tr><td style="padding:6px 0; border-top:1px solid #EDE6DF; color:#6F6562;">Remaining Balance</td><td style="padding:6px 0; border-top:1px solid #EDE6DF; text-align:right; font-weight:600;">${safeCurrency} ${safeBalance}</td></tr>
              </table>
              ${supportHtml}
            </div>
          </div>
        </div>
      `;

      const text = [
        `Dear ${payload.clientName},`,
        `Payment Receipt ${payload.receiptCode} (${payload.paymentCode}) for ${payload.bookingTitle} (${payload.bookingCode}).`,
        `Amount: ${payload.currency} ${payload.amount} (${payload.paymentType.replaceAll("_", " ")}) via ${payload.paymentMethod.replaceAll("_", " ")} on ${payload.paymentDate}.`,
        `Remaining Balance: ${payload.currency} ${payload.balanceAfter}.`,
        ...(payload.supportEmail ? [`Questions? Contact ${payload.supportEmail}.`] : []),
      ].join("\n\n");

      const { error } = await client.emails.send({
        from: env.RESEND_FROM_EMAIL,
        to: payload.to,
        subject: `Payment Receipt ${payload.receiptCode} — ${payload.studioName}`,
        html,
        text,
      });

      if (error) {
        logger.error(
          {
            err: error,
            to: maskEmail(payload.to),
            receiptCode: payload.receiptCode,
            bookingCode: payload.bookingCode,
          },
          "Failed to send payment receipt email via Resend",
        );
      }
    },
  };
}
