import type { Logger } from "pino";
import { Resend } from "resend";
import type { EmailSender } from "../../application/ports/email.port.js";
import type { AppEnv } from "../../env.js";
import { maskEmail } from "../observability/logger.js";
import { buildStaffInviteEmail } from "./templates/auth-staff.js";
import {
  buildBookingStatusEmail,
  buildOwnerEnquiryAlertEmail,
  buildPaymentReceiptEmail,
  buildPublicEnquiryAckEmail,
} from "./templates/bookings-payments.js";
import {
  buildShiftAssignmentEmail,
  buildShiftReminderEmail,
  buildTaskDigestEmail,
} from "./templates/operations.js";

/**
 * Resend email transport adapter.
 * ponytail: shared dispatch helper replaces 8 copy-pasted client/error checks.
 */
export function createResendEmailSender(
  env: Pick<AppEnv, "RESEND_API_KEY" | "RESEND_FROM_EMAIL" | "NODE_ENV">,
  logger: Logger,
): EmailSender {
  const client = env.RESEND_API_KEY ? new Resend(env.RESEND_API_KEY) : null;

  async function dispatch(params: {
    to: string | string[];
    build: () => { subject: string; html: string; text: string };
    skipLog: Record<string, unknown>;
    skipMessage: string;
    errorMessage: string;
    errorMeta?: Record<string, unknown>;
  }): Promise<void> {
    if (!client) {
      logger.info(params.skipLog, params.skipMessage);
      return;
    }

    const { subject, html, text } = params.build();
    const { error } = await client.emails.send({
      from: env.RESEND_FROM_EMAIL,
      to: params.to,
      subject,
      html,
      text,
    });

    if (error) {
      logger.error({ err: error, ...params.errorMeta }, params.errorMessage);
    }
  }

  return {
    sendStaffInviteEmail: (payload) =>
      dispatch({
        to: payload.to,
        build: () => buildStaffInviteEmail(payload),
        skipLog: {
          to: maskEmail(payload.to),
          roleTier: payload.roleTier,
          expiresAt: payload.expiresAtIso,
        },
        skipMessage:
          "RESEND_API_KEY not configured; skipping external staff invite email dispatch",
        errorMessage: "Failed to send staff invitation email via Resend",
        errorMeta: { to: maskEmail(payload.to) },
      }),

    sendPublicEnquiryAcknowledgement: (payload) =>
      dispatch({
        to: payload.to,
        build: () => buildPublicEnquiryAckEmail(payload),
        skipLog: { to: maskEmail(payload.to), enquiryCode: payload.enquiryCode },
        skipMessage:
          "RESEND_API_KEY not configured; skipping client enquiry acknowledgement email",
        errorMessage:
          "Failed to send public enquiry acknowledgement email via Resend",
        errorMeta: { to: maskEmail(payload.to), enquiryCode: payload.enquiryCode },
      }),

    sendOwnerNewEnquiryAlert: async (payload) => {
      if (payload.to.length === 0) return;
      await dispatch({
        to: payload.to,
        build: () => buildOwnerEnquiryAlertEmail(payload),
        skipLog: {
          recipientCount: payload.to.length,
          enquiryCode: payload.enquiryCode,
        },
        skipMessage:
          "RESEND_API_KEY not configured; skipping owner enquiry alert email",
        errorMessage: "Failed to send owner new enquiry alert via Resend",
        errorMeta: { enquiryCode: payload.enquiryCode },
      });
    },

    sendShiftAssignmentEmail: (payload) =>
      dispatch({
        to: payload.to,
        build: () => buildShiftAssignmentEmail(payload),
        skipLog: { to: maskEmail(payload.to), eventCode: payload.eventCode },
        skipMessage:
          "RESEND_API_KEY not configured; skipping shift assignment email",
        errorMessage: "Failed to send shift assignment email via Resend",
        errorMeta: { to: maskEmail(payload.to), eventCode: payload.eventCode },
      }),

    sendTaskDigestEmail: async (payload) => {
      if (payload.tasks.length === 0) return;
      await dispatch({
        to: payload.to,
        build: () => buildTaskDigestEmail(payload),
        skipLog: { to: maskEmail(payload.to), taskCount: payload.tasks.length },
        skipMessage:
          "RESEND_API_KEY not configured; skipping daily task digest email",
        errorMessage: "Failed to send daily task digest email via Resend",
        errorMeta: { to: maskEmail(payload.to) },
      });
    },

    sendShiftReminderEmail: (payload) =>
      dispatch({
        to: payload.to,
        build: () => buildShiftReminderEmail(payload),
        skipLog: { to: maskEmail(payload.to), eventCode: payload.eventCode },
        skipMessage:
          "RESEND_API_KEY not configured; skipping 24h shift reminder email",
        errorMessage: "Failed to send 24h shift reminder email via Resend",
        errorMeta: { to: maskEmail(payload.to), eventCode: payload.eventCode },
      }),

    sendBookingStatusEmail: async (payload) => {
      if (payload.to.length === 0) return;
      await dispatch({
        to: payload.to,
        build: () => buildBookingStatusEmail(payload),
        skipLog: {
          to: payload.to.map(maskEmail),
          bookingCode: payload.bookingCode,
          toStatus: payload.toStatus,
        },
        skipMessage:
          "RESEND_API_KEY not configured; skipping booking status email",
        errorMessage: "Failed to send booking status email via Resend",
        errorMeta: {
          to: payload.to.map(maskEmail),
          bookingCode: payload.bookingCode,
          toStatus: payload.toStatus,
        },
      });
    },

    sendPaymentReceiptEmail: (payload) =>
      dispatch({
        to: payload.to,
        build: () => buildPaymentReceiptEmail(payload),
        skipLog: {
          to: maskEmail(payload.to),
          receiptCode: payload.receiptCode,
          bookingCode: payload.bookingCode,
        },
        skipMessage:
          "RESEND_API_KEY not configured; skipping payment receipt email",
        errorMessage: "Failed to send payment receipt email via Resend",
        errorMeta: {
          to: maskEmail(payload.to),
          receiptCode: payload.receiptCode,
          bookingCode: payload.bookingCode,
        },
      }),
  };
}
