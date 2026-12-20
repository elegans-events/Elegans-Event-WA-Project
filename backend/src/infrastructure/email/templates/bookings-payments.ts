import type {
  BookingStatusEmailPayload,
  OwnerEnquiryAlertPayload,
  PaymentReceiptEmailPayload,
  PublicEnquiryAckPayload,
} from "../../../application/ports/email.port.js";
import { escapeHtml, renderBrandedCard } from "./layout.js";

export function buildPublicEnquiryAckEmail(payload: PublicEnquiryAckPayload): {
  subject: string;
  html: string;
  text: string;
} {
  const safeName = escapeHtml(payload.contactName);
  const safeCode = escapeHtml(payload.enquiryCode);
  const safeType = escapeHtml(payload.eventType);
  const safeDate = escapeHtml(payload.preferredEventDate ?? "To be determined");
  const safeStudio = escapeHtml(payload.studioName);
  const safeConcierge = escapeHtml(payload.conciergeEmail);

  const html = renderBrandedCard({
    eyebrow: payload.studioName,
    heading: "We received your event enquiry",
    bodyHtml: `
      <p>Dear ${safeName},</p>
      <p>Thank you for contacting <strong>${safeStudio}</strong>. Our concierge team has logged your <strong>${safeType}</strong> enquiry (${safeCode}) for <strong>${safeDate}</strong>.</p>
      <p>A dedicated event producer will review your brief and follow up within 24 business hours. For urgent updates, reply to <a href="mailto:${safeConcierge}" style="color:#9B5A45;">${safeConcierge}</a>.</p>
    `,
  });

  const text = [
    `Dear ${payload.contactName},`,
    `Thank you for contacting ${payload.studioName}. Your ${payload.eventType} enquiry (${payload.enquiryCode}) for ${payload.preferredEventDate ?? "To be determined"} has been received.`,
    `For urgent enquiries, contact ${payload.conciergeEmail}.`,
  ].join("\n\n");

  return {
    subject: `Enquiry Received (${payload.enquiryCode}) — ${payload.studioName}`,
    html,
    text,
  };
}

export function buildOwnerEnquiryAlertEmail(payload: OwnerEnquiryAlertPayload): {
  subject: string;
  html: string;
  text: string;
} {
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

  return {
    subject: `New Enquiry ${payload.enquiryCode} — ${payload.eventType}`,
    html,
    text,
  };
}

export function buildBookingStatusEmail(payload: BookingStatusEmailPayload): {
  subject: string;
  html: string;
  text: string;
} {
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

  const html = renderBrandedCard({
    eyebrow: "ÉLÉGANS EVENTS STUDIO",
    heading: `Booking Status Update: ${payload.bookingCode}`,
    bodyHtml: `
      <p>Hello ${safeRecipient},</p>
      <p>Your booking <strong>${safeTitle}</strong> (${safeCode}) has transitioned from <strong>${safeFrom}</strong> to <strong>${safeTo}</strong>.</p>
      ${noteHtml}
      <p style="margin-top:20px;"><a href="${safeUrl}" style="display:inline-block; background:#181211; color:#FBF8F3; padding:10px 18px; text-decoration:none; border-radius:6px; font-weight:600;">View Booking Details</a></p>
    `,
  });

  const text = [
    `Hello ${payload.recipientName},`,
    `Booking ${payload.bookingTitle} (${payload.bookingCode}) status changed from ${payload.fromStatus.replaceAll("_", " ")} to ${payload.toStatus.replaceAll("_", " ")}.`,
    ...(payload.note ? [`Note: ${payload.note}`] : []),
    `View Booking Details: ${payload.portalUrl}`,
  ].join("\n\n");

  return {
    subject: `Booking ${payload.bookingCode} — ${payload.toStatus.replaceAll("_", " ")}`,
    html,
    text,
  };
}

export function buildPaymentReceiptEmail(payload: PaymentReceiptEmailPayload): {
  subject: string;
  html: string;
  text: string;
} {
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
  const safeSupport = payload.supportEmail ? escapeHtml(payload.supportEmail) : null;

  const supportHtml = safeSupport
    ? `<p style="font-size:13px; color:#6F6562;">Questions about this receipt? Contact <a href="mailto:${safeSupport}" style="color:#9B5A45;">${safeSupport}</a>.</p>`
    : "";

  const html = renderBrandedCard({
    eyebrow: payload.studioName,
    heading: `Payment Receipt: ${payload.receiptCode}`,
    bodyHtml: `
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
    `,
  });

  const text = [
    `Dear ${payload.clientName},`,
    `Payment Receipt ${payload.receiptCode} (${payload.paymentCode}) for ${payload.bookingTitle} (${payload.bookingCode}).`,
    `Amount: ${payload.currency} ${payload.amount} (${payload.paymentType.replaceAll("_", " ")}) via ${payload.paymentMethod.replaceAll("_", " ")} on ${payload.paymentDate}.`,
    `Remaining Balance: ${payload.currency} ${payload.balanceAfter}.`,
    ...(payload.supportEmail ? [`Questions? Contact ${payload.supportEmail}.`] : []),
  ].join("\n\n");

  return {
    subject: `Payment Receipt ${payload.receiptCode} — ${payload.studioName}`,
    html,
    text,
  };
}
