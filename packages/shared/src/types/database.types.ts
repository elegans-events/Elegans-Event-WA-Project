import type {
  AssignmentAccessTier,
  BookingLifecycleStatus,
  CurrencyCode,
  EventStatus,
  EventVendorStatus,
  GalleryCategory,
  NotificationCategory,
  PaymentMethod,
  PaymentType,
  StaffAccountStatus,
  SystemRoleTier,
  TaskPriority,
  TaskStatus,
  VendorCategory,
} from "../enums.js";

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
      roles: TableDef<{
        id: string;
        slug: string;
        name: string;
        role_tier: SystemRoleTier;
        description: string | null;
        created_at: string;
      }>;
      permissions: TableDef<{
        id: string;
        key: string;
        description: string;
        created_at: string;
      }>;
      role_permissions: TableDef<{
        role_id: string;
        permission_id: string;
        created_at: string;
      }>;
      staff_roles: TableDef<{
        staff_id: string;
        role_id: string;
        assigned_by: string | null;
        created_at: string;
      }>;
      staff_permissions: TableDef<{
        staff_id: string;
        permission_id: string;
        assigned_by: string | null;
        assigned_at: string;
      }>;
      staff_invitations: TableDef<{
        id: string;
        email: string;
        full_name: string;
        specialty_title: string;
        role_tier: SystemRoleTier;
        token_hash: string;
        invited_by: string;
        staff_profile_id: string | null;
        expires_at: string;
        accepted_at: string | null;
        revoked_at: string | null;
        created_at: string;
      }>;
      clients: TableDef<{
        id: string;
        client_code: string;
        full_name: string;
        email: string;
        phone: string;
        address: string | null;
        area: string | null;
        notes: string | null;
        is_vip: boolean;
        created_by: string | null;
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
      bookings: TableDef<{
        id: string;
        booking_code: string;
        reference_id: string;
        contract_code: string | null;
        enquiry_id: string | null;
        client_id: string;
        assigned_coordinator_id: string | null;
        title: string;
        event_type: string;
        booking_package: string | null;
        event_date: string | null;
        start_time: string | null;
        end_time: string | null;
        setup_window: string | null;
        venue: string | null;
        area: string | null;
        estimated_guests: number | null;
        catering_partner: string | null;
        floor_lead_summary: string | null;
        setup_details: string | null;
        notes: string | null;
        readiness_checklist: Json;
        status: BookingLifecycleStatus;
        currency: CurrencyCode;
        agreed_amount: string;
        payment_term: string | null;
        balance_due_date: string | null;
        created_by: string | null;
        deleted_at: string | null;
        created_at: string;
        updated_at: string;
      }>;
      booking_notes: TableDef<{
        id: string;
        booking_id: string;
        author_id: string | null;
        title: string;
        body: string;
        is_staff_note: boolean;
        created_at: string;
        updated_at: string;
      }>;
      booking_timeline: TableDef<{
        id: string;
        booking_id: string;
        actor_id: string | null;
        event_kind: string;
        title: string;
        description: string | null;
        from_status: BookingLifecycleStatus | null;
        to_status: BookingLifecycleStatus | null;
        created_at: string;
      }>;
      events: TableDef<{
        id: string;
        event_code: string;
        booking_id: string | null;
        client_id: string;
        title: string;
        event_type: string;
        event_date: string;
        start_time: string;
        end_time: string;
        teardown_time: string | null;
        venue: string;
        area: string | null;
        guest_count: number | null;
        vip_count: number | null;
        description: string | null;
        status: EventStatus;
        created_by: string | null;
        deleted_at: string | null;
        created_at: string;
        updated_at: string;
      }>;
      staff_assignments: TableDef<{
        id: string;
        event_id: string;
        staff_id: string;
        assignment_role: string;
        access_tier: AssignmentAccessTier;
        shift_start: string;
        shift_end: string;
        check_in_status: "scheduled" | "checked_in" | "completed";
        checked_in_at: string | null;
        reminder_24h_sent_at: string | null;
        assigned_by: string | null;
        deleted_at: string | null;
        created_at: string;
        updated_at: string;
      }>;
      vendors: TableDef<{
        id: string;
        vendor_code: string;
        business_name: string;
        contact_person: string;
        phone: string | null;
        email: string | null;
        service_category: VendorCategory;
        address: string | null;
        specialties: string | null;
        notes: string | null;
        status: "active" | "inactive";
        created_by: string | null;
        deleted_at: string | null;
        created_at: string;
        updated_at: string;
      }>;
      event_vendors: TableDef<{
        id: string;
        event_id: string;
        vendor_id: string;
        status: EventVendorStatus;
        notes: string | null;
        linked_by: string | null;
        created_at: string;
        updated_at: string;
      }>;
      payments: TableDef<{
        id: string;
        payment_code: string;
        receipt_code: string;
        booking_id: string;
        event_id: string | null;
        client_id: string;
        payment_type: PaymentType;
        currency: CurrencyCode;
        amount: string;
        payment_date: string;
        payment_method: PaymentMethod;
        reference_number: string | null;
        notes: string | null;
        recorded_by: string;
        created_at: string;
        updated_at: string;
      }>;
      tasks: TableDef<{
        id: string;
        task_code: string;
        event_id: string;
        assigned_to: string;
        assigned_by: string | null;
        title: string;
        description: string | null;
        checklist: Json;
        due_at: string;
        priority: TaskPriority;
        status: TaskStatus;
        completed_at: string | null;
        deleted_at: string | null;
        created_at: string;
        updated_at: string;
      }>;
      task_logs: TableDef<{
        id: string;
        task_id: string;
        actor_id: string | null;
        from_status: TaskStatus | null;
        to_status: TaskStatus | null;
        note: string | null;
        created_at: string;
      }>;
      notifications: TableDef<{
        id: string;
        recipient_id: string;
        actor_id: string | null;
        category: NotificationCategory;
        title: string;
        body: string;
        target_type: string | null;
        target_id: string | null;
        target_code: string | null;
        is_read: boolean;
        read_at: string | null;
        created_at: string;
      }>;
      audit_logs: TableDef<{
        id: string;
        actor_id: string | null;
        action: string;
        target_type: string;
        target_id: string | null;
        metadata: Json;
        ip_address: string | null;
        user_agent: string | null;
        request_id: string | null;
        created_at: string;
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
      idempotency_keys: TableDef<{
        id: string;
        key: string;
        actor_scope: string;
        route: string;
        request_hash: string;
        status: "in_progress" | "completed";
        response_status: number | null;
        response_body: Json | null;
        expires_at: string;
        created_at: string;
      }>;
      export_jobs: TableDef<{
        id: string;
        export_code: string;
        requested_by: string;
        module:
          | "clients"
          | "enquiries"
          | "bookings"
          | "payments"
          | "events"
          | "tasks"
          | "staff_audit"
          | "receipt"
          | "event_summary";
        format: "csv" | "html_pdf";
        filters: Json;
        status: "queued" | "processing" | "completed" | "failed";
        storage_path: string | null;
        row_count: number | null;
        error_message: string | null;
        expires_at: string | null;
        created_at: string;
        updated_at: string;
      }>;
    };
    Views: {
      booking_financial_summary: {
        Row: {
          booking_id: string;
          client_id: string;
          currency: CurrencyCode;
          agreed_amount: string;
          total_deposits: string;
          total_additional: string;
          total_refunded: string;
          net_paid: string;
          remaining_balance: string;
          paid_percentage: string;
          balance_due_date: string | null;
        };
        Relationships: [];
      };
    };
    Functions: {
      current_staff_active: { Args: Record<never, never>; Returns: boolean };
      is_admin: { Args: Record<never, never>; Returns: boolean };
      has_permission: { Args: { p_perm_key: string }; Returns: boolean };
      has_event_access: { Args: { p_event_id: string }; Returns: boolean };
      has_booking_access: { Args: { p_booking_id: string }; Returns: boolean };
      has_enquiry_access: { Args: { p_enquiry_id: string }; Returns: boolean };
      has_client_access: { Args: { p_client_id: string }; Returns: boolean };
      convert_enquiry_to_booking: {
        Args: {
          p_enquiry_id: string;
          p_actor_id: string;
          p_title: string;
          p_booking_package?: string | null;
          p_event_date?: string | null;
          p_start_time?: string | null;
          p_end_time?: string | null;
          p_venue?: string | null;
          p_area?: string | null;
          p_estimated_guests?: number | null;
          p_currency?: CurrencyCode;
          p_agreed_amount?: number;
          p_payment_term?: string | null;
          p_balance_due_date?: string | null;
          p_assigned_coordinator_id?: string | null;
          p_setup_details?: string | null;
          p_notes?: string | null;
        };
        Returns: Json;
      };
      update_booking_status: {
        Args: {
          p_booking_id: string;
          p_next_status: BookingLifecycleStatus;
          p_note?: string | null;
          p_actor_id?: string | null;
        };
        Returns: Json;
      };
      assign_staff_to_event: {
        Args: {
          p_event_id: string;
          p_staff_id: string;
          p_assignment_role?: string;
          p_access_tier?: AssignmentAccessTier;
          p_shift_start?: string | null;
          p_shift_end?: string | null;
          p_actor_id?: string | null;
        };
        Returns: Json;
      };
      create_event_with_links: {
        Args: {
          p_event: Json;
          p_staff?: Json;
          p_vendors?: Json;
          p_tasks?: Json;
          p_actor_id?: string | null;
        };
        Returns: Json;
      };
      record_manual_payment: {
        Args: {
          p_booking_id: string;
          p_event_id?: string | null;
          p_payment_type?: PaymentType;
          p_currency?: CurrencyCode;
          p_amount?: number;
          p_payment_date?: string;
          p_payment_method?: PaymentMethod;
          p_reference_number?: string | null;
          p_notes?: string | null;
          p_actor_id?: string | null;
        };
        Returns: Json;
      };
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
