import type { SystemRoleTier } from "@elegans/shared";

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
