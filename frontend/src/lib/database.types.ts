// Standalone Supabase Database types for the Next.js frontend.
// Kept in sync with packages/shared/src/types/database.types.ts without runtime dependencies
// so Vercel builds inside frontend/ succeed independently of root monorepo workspaces.

export type SystemRoleTier = "admin" | "coordinator";
export type StaffAccountStatus =
  | "pending_invite"
  | "active"
  | "suspended"
  | "archived";
export type CurrencyCode = "USD" | "EUR" | "GBP";
export type BookingLifecycleStatus =
  | "new_enquiry"
  | "awaiting_response"
  | "proposal_sent"
  | "awaiting_deposit"
  | "confirmed"
  | "ready_for_setup"
  | "in_progress"
  | "completed"
  | "cancelled"
  | "refunded"
  | "archived";
export type EventStatus =
  | "in_planning"
  | "confirmed"
  | "in_progress"
  | "completed"
  | "cancelled";
export type VendorCategory =
  | "catering_food"
  | "floral_decor"
  | "lighting_sound"
  | "photography_video"
  | "venue_marquee"
  | "other";
export type EventVendorStatus = "pending_quote" | "confirmed" | "cancelled";
export type PaymentType = "deposit" | "additional_payment" | "refund";
export type PaymentMethod =
  | "bank_transfer"
  | "online_deposit"
  | "cheque"
  | "cash";
export type TaskPriority = "low" | "medium" | "high";
export type TaskStatus = "pending" | "in_progress" | "completed";
export type AssignmentAccessTier = "assigned_lead" | "co_lead" | "support";
export type NotificationCategory =
  | "new_enquiry"
  | "client_created"
  | "booking_updated"
  | "booking_status_changed"
  | "event_updated"
  | "task_assigned"
  | "task_updated"
  | "payment_recorded"
  | "staff_invited";
export type GalleryCategory =
  | "weddings"
  | "corporate"
  | "occasions"
  | "birthdays"
  | "anniversaries"
  | "fundraisers"
  | "galas"
  | "themed_parties";

export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[];

type TableDef<Row, Insert = Partial<Row>, Update = Partial<Row>> = {
  Row: Row;
  Insert: Insert;
  Update: Update;
  Relationships: [];
};

export interface Database {
  public: {
    Tables: {
      studio_settings: TableDef<{
        id: string;
        singleton_key: boolean;
        studio_name: string;
        studio_version: string;
        office_label: string;
        default_currency: CurrencyCode;
        timezone: string;
        support_email: string;
        concierge_email: string;
        created_at: string;
        updated_at: string;
      }>;
      staff_profiles: TableDef<{
        id: string;
        staff_code: string;
        email: string;
        full_name: string;
        specialty_title: string;
        phone: string | null;
        avatar_url: string | null;
        role_tier: SystemRoleTier;
        status: StaffAccountStatus;
        must_change_password: boolean;
        notify_booking_updates: boolean;
        notify_payment_alerts: boolean;
        notify_task_reminders: boolean;
        last_password_change_at: string;
        last_active_at: string | null;
        joined_at: string;
        deleted_at: string | null;
        created_at: string;
        updated_at: string;
      }>;
      customer_profiles: TableDef<{
        id: string;
        full_name: string;
        email: string;
        phone: string | null;
        avatar_url: string | null;
        created_at: string;
        updated_at: string;
      }>;
      spaces: TableDef<{
        id: string;
        name: string;
        price: string;
        currency: CurrencyCode;
        available_from: string;
        available_until: string;
        unavailable_dates: string[];
        is_active: boolean;
        created_by: string | null;
        created_at: string;
        updated_at: string;
      }>;
      space_booking_requests: TableDef<{
        id: string;
        client_id: string;
        space_id: string;
        requested_date: string;
        event_notes: string;
        status: "new" | "reviewing" | "approved" | "declined";
        created_at: string;
        updated_at: string;
      }>;
      enquiries: TableDef<{
        id: string;
        enquiry_code: string;
        source: "public_web" | "internal_portal";
        client_id: string | null;
        contact_name: string;
        contact_email: string;
        contact_phone: string;
        event_type: string;
        preferred_event_date: string | null;
        is_date_tbd: boolean;
        event_information: string;
        relevant_notes: string | null;
        status: BookingLifecycleStatus;
        assigned_coordinator_id: string | null;
        converted_booking_id: string | null;
        created_by: string | null;
        deleted_at: string | null;
        created_at: string;
        updated_at: string;
      }>;
      gallery_items: TableDef<{
        id: string;
        title: string;
        location_label: string;
        category: GalleryCategory;
        sub_tag: string | null;
        storage_path: string;
        is_featured: boolean;
        is_published: boolean;
        display_order: number;
        created_by: string | null;
        created_at: string;
        updated_at: string;
      }>;
    };
    Views: Record<string, never>;
    Functions: {
      current_staff_active: { Args: Record<never, never>; Returns: boolean };
      is_admin: { Args: Record<never, never>; Returns: boolean };
    };
    Enums: {
      system_role_tier: SystemRoleTier;
      staff_account_status: StaffAccountStatus;
      currency_code: CurrencyCode;
      booking_lifecycle_status: BookingLifecycleStatus;
      event_status: EventStatus;
      vendor_category: VendorCategory;
      event_vendor_status: EventVendorStatus;
      payment_type: PaymentType;
      payment_method: PaymentMethod;
      task_priority: TaskPriority;
      task_status: TaskStatus;
      assignment_access_tier: AssignmentAccessTier;
      notification_category: NotificationCategory;
      gallery_category: GalleryCategory;
    };
    CompositeTypes: Record<string, Record<string, unknown>>;
  };
}
