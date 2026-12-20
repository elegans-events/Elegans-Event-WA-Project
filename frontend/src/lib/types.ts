export interface PageMeta {
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

export interface ListResponse<T> {
  items: T[];
  meta: PageMeta;
}

export interface StudioInfo {
  id?: string;
  studioName: string;
  studioVersion: string;
  officeLabel: string;
  defaultCurrency: string;
  timezone: string;
  supportEmail?: string;
  conciergeEmail?: string;
  updatedAt?: string;
}

export interface MeProfile {
  id: string;
  staffCode: string;
  email: string;
  fullName: string;
  specialtyTitle: string;
  phone: string | null;
  avatarUrl: string | null;
  roleTier: "admin" | "coordinator";
  status: string;
  mustChangePassword?: boolean;
  mfaEnabled?: boolean;
  permissions?: string[];
  joinedAt?: string;
  notifyBookingUpdates?: boolean;
  notifyPaymentAlerts?: boolean;
  notifyTaskReminders?: boolean;
  studio?: StudioInfo;
}

export interface SettingsMeResponse {
  profile: MeProfile;
  session: { currentIp: string; active: boolean };
  studio: StudioInfo;
}

export interface ClientItem {
  id: string;
  clientCode: string;
  fullName: string;
  email: string;
  phone: string;
  address: string | null;
  area: string | null;
  notes?: string | null;
  isVip: boolean;
  relatedBookingsCount: number;
  latestBookingTitle: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface FinancialOverview {
  currency: string;
  agreedAmount: string;
  totalPaid?: string;
  netPaid?: string;
  outstandingBalance?: string;
  remainingBalance?: string;
  paidPercentage: number;
}

export interface EnquiryItem {
  id: string;
  enquiryCode: string;
  source: string;
  clientId: string | null;
  contactName: string;
  contactEmail: string;
  contactPhone: string;
  eventType: string;
  preferredEventDate: string | null;
  isDateTbd: boolean;
  eventInformation: string;
  relevantNotes: string | null;
  status: string;
  assignedCoordinatorId: string | null;
  convertedBookingId: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface BookingItem {
  id: string;
  bookingCode: string;
  referenceId: string;
  clientId: string;
  clientName: string;
  assignedCoordinatorId: string | null;
  title: string;
  eventType: string;
  eventDate: string | null;
  venue: string | null;
  area: string | null;
  status: string;
  bookingPackage?: string | null;
  estimatedGuests?: number | null;
  cateringPartner?: string | null;
  setupDetails?: string | null;
  notes?: string | null;
  paymentTerm?: string | null;
  balanceDueDate?: string | null;
  readinessChecklist?: { id: string; label: string; done: boolean; dueLabel?: string }[];
  createdAt: string;
  updatedAt: string;
}

export interface EventItem {
  id: string;
  eventCode: string;
  title: string;
  eventType: string;
  clientId: string;
  clientName: string;
  bookingId: string | null;
  eventDate: string;
  startTime: string;
  endTime: string;
  venue: string;
  area?: string | null;
  guestCount: number | null;
  description?: string | null;
  status: string;
  createdAt: string;
  updatedAt: string;
}

export interface VendorItem {
  id: string;
  vendorCode: string;
  businessName: string;
  contactPerson: string;
  phone: string | null;
  email: string | null;
  serviceCategory: string;
  address: string | null;
  specialties: string | null;
  notes: string | null;
  status: string;
  createdAt: string;
  updatedAt: string;
}

export interface TaskChecklistItem {
  id: string;
  label: string;
  done: boolean;
}

export interface TaskItem {
  id: string;
  taskCode: string;
  eventId: string;
  eventCode: string;
  eventTitle: string;
  assignedTo: string;
  assignedToName: string;
  title: string;
  description: string | null;
  checklist: TaskChecklistItem[];
  dueAt: string;
  priority: string;
  status: string;
  isOverdue: boolean;
  isDueSoon: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface PaymentItem {
  id: string;
  paymentCode: string;
  receiptCode: string;
  bookingId: string;
  bookingCode: string;
  bookingTitle: string;
  eventId: string | null;
  eventTitle: string | null;
  clientId: string;
  clientName: string;
  paymentType: string;
  currency: string;
  amount: string;
  paymentDate: string;
  paymentMethod: string;
  referenceNumber: string | null;
  notes: string | null;
  recordedByName: string;
  createdAt: string;
  updatedAt: string;
}

export interface StaffItem {
  id: string;
  recordType: "staff_profile" | "pending_invite";
  staffCode: string | null;
  fullName: string;
  email: string;
  specialtyTitle: string;
  phone: string | null;
  avatarUrl: string | null;
  roleTier: "admin" | "coordinator";
  status: string;
  assignedEventsCount: number;
  lastActiveAt: string | null;
  joinedAt: string;
  updatedAt: string;
}

export interface NotificationItem {
  id: string;
  category: string;
  title: string;
  body: string;
  targetType: string | null;
  targetId: string | null;
  targetCode: string | null;
  isRestrictedArchive: boolean;
  isRead: boolean;
  createdAt: string;
}

export interface ExportJobItem {
  id: string;
  exportCode: string;
  module: string;
  format: string;
  status: string;
  rowCount: number | null;
  downloadUrl: string | null;
  createdAt: string;
}

export interface AuditLogItem {
  id: string;
  action: string;
  targetType: string;
  targetId: string | null;
  actorName: string | null;
  actorEmail: string | null;
  actorStaffCode: string | null;
  ipAddress: string | null;
  createdAt: string;
}

export interface GalleryRecord {
  id: string;
  title: string;
  locationLabel: string;
  category: string;
  subTag: string | null;
  publicUrl: string;
  isFeatured: boolean;
  isPublished: boolean;
  displayOrder: number;
}
