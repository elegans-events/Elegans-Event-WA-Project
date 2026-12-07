# Élégans Events — Unified Backend Architecture & Implementation Plan

> **Aligned Specification:** Based on `Elegans Event Web Application (1).pdf` (87 pages / 56 UI screens), `Elegans_Event_Backend_Architecture_Plan.docx`, and all architectural decisions finalized during the `/grill-me` planning review.  
> **UI Reference Companion:** [ELEGANS_UI_REFERENCE.md](./ELEGANS_UI_REFERENCE.md)

---

## 1. Confirmed Architectural Decisions & Scope

| Decision Area | Locked Specification |
| :--- | :--- |
| **Application Scope** | **Full application backend** covering Public Website (`P13–P19`), Auth (`P20–P22`), Business Owner Desktop (11 modules + Notifications), and Event Coordinator / Staff Portal (8 scoped modules). |
| **Monorepo Structure** | Workspace monorepo (`npm`/`pnpm` workspaces): `frontend/` (Next.js 16 App Router), `backend/` (standalone Hono + TypeScript REST API), `supabase/` (migrations, RLS, RPCs, Edge Functions), and `packages/shared/` (shared Zod schemas, enums, DTOs, generated OpenAPI client). |
| **Backend Runtime** | **Hono + TypeScript** REST API inside `backend/` with Zod OpenAPI routes (`@hono/zod-openapi`), Supabase JWT verification middleware, CORS/rate-limiting, and Sentry error monitoring. |
| **Database & Data Access** | **Hybrid PostgreSQL Layer:** Typed `@supabase/supabase-js` initialized per-request with the caller's JWT for **RLS-enforced** reads/writes + **PostgreSQL Stored Procedures (RPCs)** for atomic multi-table mutations + Drizzle ORM schema/migrations via Supabase Transaction Pooler where direct privileged Postgres access is required (strictly guarded by Hono RBAC). |
| **Currency & Studio Settings** | Canonical `studio_settings` table (default currency, studio offices/locale) + explicit `currency` enum (`USD`, `PKR`, `GBP`) on `bookings` and `payments` to resolve USD/PKR mixing across screens. |
| **Pipeline Model** | Separate `enquiries` and `bookings` tables (`ENQ-` provenance converts cleanly 1:1 into `BK-`), and `1 Booking -> Many Events` (`events.booking_id` nullable/many-to-one). Public enquiries can be submitted without an existing `client` record. |
| **Coordinator Financial Policy** | Tiered read-only status summary by default (`Deposit Received · 50% Cleared · Due Date`) with exact monetary figures and payment ledgers hidden unless a staff member's role/user explicitly carries `payment:read_summary`. |
| **Coordinator Scope (RLS)** | Hybrid assignment scoping: `events` via `staff_assignments`; `enquiries` & `bookings` via `assigned_coordinator_id` or linked Event assignment; `clients` automatically derived from authorized Bookings/Events. |
| **Onboarding & Auth** | Supports BOTH `Send Invite Link` (Resend + hashed token in `staff_invitations`) AND `Set Initial Password` (`must_change_password` flag via Supabase Admin API), plus optional TOTP 2FA (Supabase MFA) and `last_active_at` presence tracking. |
| **Shift Overlap Policy** | **Strict hard-reject always** in PostgreSQL RPC: two assignments for the same staff member cannot overlap on `shift_start`–`shift_end` (defaulting to event `start_time`–`end_time`), even for Administrators. |
| **Public Website Backend** | Rate-limited `POST /api/public/enquiries` (Resend emails + in-app admin notification) + lightweight `gallery_items` table & Supabase Storage bucket `public-gallery`. |
| **Background Jobs & Email** | **Trigger.dev (v3/v4) + Resend** for scheduled daily `Task Reminders`, shift reminders, overdue notifications, and async CSV/PDF exports. |
| **Payments Integrity** | Immutable append-friendly ledger: `record_payment` RPC rejects payments exceeding `remaining_balance` (unless Admin edits `agreed_amount` first), models refunds as explicit `refund` ledger entries rather than deleting historical receipts, and returns structured receipt data (`RCP-...`). |
| **State Machines** | Canonical Task status (`pending`, `in_progress`, `completed`) with `is_overdue` computed dynamically; canonical 11-stage Booking lifecycle with Coordinator transitions limited to `ready_for_setup` & `in_progress`. |

---

## 2. Monorepo Directory Structure

```text
Elegans-Event-WA-Project/
├── package.json                    # Workspace root (workspaces: ["frontend", "backend", "packages/*"])
├── docs/
│   ├── ELEGANS_UI_REFERENCE.md     # 87-page Figma PDF screen & field reference
│   └── BACKEND_ARCHITECTURE_PLAN.md# This backend engineering specification
├── packages/
│   └── shared/                     # Single source of truth imported by frontend/ & backend/
│       ├── src/
│       │   ├── enums.ts            # Roles, booking statuses, task statuses, currencies, methods
│       │   ├── schemas/            # Zod request/response schemas per module
│       │   ├── permissions.ts      # Permission keys & role matrix constants
│       │   └── types/              # Re-exported DTOs & generated database.types.ts
├── backend/                        # Standalone Hono + TypeScript REST API
│   ├── package.json
│   ├── tsconfig.json
│   ├── drizzle.config.ts
│   └── src/
│       ├── index.ts                # Hono app entry, OpenAPI docs, health check, Sentry
│       ├── env.ts                  # Zod-validated environment configuration
│       ├── lib/
│       │   ├── supabase.ts         # Per-request JWT Supabase client & Admin service client
│       │   ├── db.ts               # Drizzle client via Supabase Transaction Pooler
│       │   ├── resend.ts           # Resend transactional email client & templates
│       │   └── rate-limit.ts       # Auth / public enquiry rate limiting (UpstashRedisRateLimiter via RATE_LIMIT_REDIS_URL + in-memory fallback)
│       ├── middleware/
│       │   ├── auth.ts             # JWT verification, staff_profile hydration, must_change_password gate
│       │   └── rbac.ts             # requireRole() / requirePermission() / coordinator scope guards
│       ├── routes/                 # Modular Hono OpenAPI route groups
│       │   ├── public.ts           # Public enquiry submission & gallery feed
│       │   ├── auth.ts             # Invite verification, onboarding, password policy, session log
│       │   ├── dashboard.ts        # Owner & Coordinator KPIs & attention feeds
│       │   ├── calendar.ts         # Daily / Weekly / Monthly unified events + tasks feed
│       │   ├── clients.ts          # Client directory, CRUD, financial/pipeline details
│       │   ├── enquiries.ts        # Enquiries triage & conversion to bookings
│       │   ├── bookings.ts         # Booking CRUD, lifecycle transitions, readiness checklist, notes
│       │   ├── events.ts           # Event wizard, staff assignment RPC, vendor linking
│       │   ├── vendors.ts          # Vendor directory, CRUD, event association
│       │   ├── payments.ts         # Manual ledger, record_payment RPC, receipts, refunds
│       │   ├── tasks.ts            # Task directory, CRUD, status updates, progress logs
│       │   ├── staff.ts            # Staff directory, invite/password provisioning, role updates
│       │   ├── notifications.ts    # Activity & unread feed, mark read/unread
│       │   └── settings.ts         # Profile, notification preferences, studio settings, sessions
│       └── jobs/                   # Trigger.dev tasks (task reminders, shift reminders, CSV exports)
├── supabase/
│   ├── config.toml
│   ├── migrations/                 # Version-controlled PostgreSQL DDL, enums, RLS, RPCs, indexes
│   ├── seed.sql                    # Realistic Karachi/London studio seed data (roles, 50+ records)
│   └── functions/                  # Lightweight Supabase Edge Functions (webhooks if needed)
└── frontend/                       # Next.js 16 App Router UI (owned by Frontend Engineer)
```

---

## 3. PostgreSQL Schema, Custom Enums & State Machines

### 3.1 PostgreSQL Enums
- `system_role_tier`: `'admin' | 'coordinator'`
- `staff_account_status`: `'pending_invite' | 'active' | 'suspended' | 'archived'`
- `currency_code`: `'USD' | 'PKR' | 'GBP'`
- `booking_lifecycle_status`:
  - `'new_enquiry' | 'awaiting_response' | 'proposal_sent' | 'awaiting_deposit' | 'confirmed' | 'ready_for_setup' | 'in_progress' | 'completed' | 'cancelled' | 'refunded' | 'archived'`
- `event_status`: `'in_planning' | 'confirmed' | 'in_progress' | 'completed' | 'cancelled'`
- `vendor_category`: `'catering_food' | 'floral_decor' | 'lighting_sound' | 'photography_video' | 'venue_marquee' | 'other'`
- `event_vendor_status`: `'pending_quote' | 'confirmed' | 'cancelled'`
- `payment_type`: `'deposit' | 'additional_payment' | 'refund'`
- `payment_method`: `'bank_transfer' | 'online_deposit' | 'cheque' | 'cash'`
- `task_priority`: `'low' | 'medium' | 'high'`
- `task_status`: `'pending' | 'in_progress' | 'completed'` *(Overdue is computed dynamically as `due_at < now() AND status <> 'completed'`)*
- `notification_category`: `'new_enquiry' | 'client_created' | 'booking_updated' | 'booking_status_changed' | 'event_updated' | 'task_assigned' | 'task_updated' | 'payment_recorded' | 'staff_invited'`

> **Critical Supabase Data-Layer Rule:** When performing Supabase `update` or `delete` mutations, **NEVER** pass PostgreSQL enum columns inside `.match()`. Always resolve the row's UUID primary key first and execute mutations using `.eq('id', targetUuid)`.

### 3.2 Core Relational Tables (16 Tables)

1. **`studio_settings`**
   - `id (uuid PK)`, `studio_name`, `office_label` (e.g. `Karachi · Luxury Events`), `default_currency (currency_code)`, `timezone` (`Asia/Karachi`), `support_email`, `updated_at`.
2. **`staff_profiles`** *(linked 1:1 to `auth.users.id`)*
   - `id (uuid PK FK auth.users)`, `staff_code (text UNIQUE e.g. STF-001)`, `email (text UNIQUE)`, `full_name`, `specialty_title`, `phone`, `avatar_url`, `role_tier (system_role_tier)`, `status (staff_account_status)`, `must_change_password (bool)`, `notify_booking_updates (bool)`, `notify_payment_alerts (bool)`, `notify_task_reminders (bool)`, `last_active_at (timestamptz)`, `joined_at`, `deleted_at`, `created_at`, `updated_at`.
3. **`roles`, `permissions`, `role_permissions`, `staff_roles`**
   - Seeded tiers: `Administrator / Business Owner` (`*` all permissions) and `Staff / Event Coordinator` (granular keys: `client:read_scoped`, `client:update_notes`, `enquiry:read_scoped`, `booking:read_scoped`, `booking:update_notes`, `booking:update_setup_status`, `event:read_scoped`, `event:update_permitted`, `task:read_own`, `task:update_own_status`, `vendor:read_scoped`, `payment:read_summary` optional).
4. **`staff_invitations`**
   - `id (uuid PK)`, `email`, `full_name`, `specialty_title`, `role_tier (system_role_tier)`, `token_hash (text UNIQUE)`, `invited_by (FK staff_profiles)`, `expires_at`, `accepted_at`, `revoked_at`, `created_at`.
5. **`clients`**
   - `id (uuid PK)`, `client_code (text UNIQUE e.g. CL-1001)`, `full_name`, `email`, `phone`, `address`, `notes (varchar 400)`, `is_vip (bool)`, `created_by (FK staff_profiles)`, `deleted_at`, `created_at`, `updated_at`.
6. **`enquiries`**
   - `id (uuid PK)`, `enquiry_code (text UNIQUE e.g. ENQ-2026-419)`, `source (text: 'public_web' | 'internal_portal')`, `client_id (uuid NULLABLE FK clients)`, `contact_name`, `contact_email`, `contact_phone`, `event_type`, `preferred_event_date (date NULLABLE)`, `is_date_tbd (bool)`, `event_information`, `relevant_notes (varchar 400)`, `status (booking_lifecycle_status DEFAULT 'new_enquiry')`, `assigned_coordinator_id (uuid NULLABLE FK staff_profiles)`, `converted_booking_id (uuid NULLABLE)`, `created_by`, `deleted_at`, `created_at`, `updated_at`.
7. **`bookings`**
   - `id (uuid PK)`, `booking_code (text UNIQUE e.g. BK-2026-084)`, `reference_id (text UNIQUE e.g. ELG-84-2026)`, `contract_code`, `enquiry_id (uuid NULLABLE FK enquiries)`, `client_id (uuid NOT NULL FK clients)`, `assigned_coordinator_id (uuid NULLABLE FK staff_profiles)`, `title`, `event_type`, `booking_package`, `event_date (date NULLABLE)`, `start_time (time)`, `end_time (time)`, `setup_window`, `venue`, `estimated_guests (int)`, `catering_partner`, `floor_lead_summary`, `setup_details`, `notes`, `readiness_checklist (jsonb)`, `status (booking_lifecycle_status)`, `currency (currency_code)`, `agreed_amount (numeric(12,2))`, `payment_term`, `balance_due_date (date)`, `created_by`, `deleted_at`, `created_at`, `updated_at`.
   - *(Note: `total_paid` and `remaining_balance` are computed reliably via SQL view/aggregation over `payments` so cached balances never drift.)*
8. **`booking_notes` & `booking_timeline`**
   - `booking_notes`: `id`, `booking_id`, `author_id`, `title`, `body`, `is_staff_note`, `created_at`, `updated_at`.
   - `booking_timeline`: `id`, `booking_id`, `actor_id`, `event_kind`, `title`, `description`, `from_status`, `to_status`, `created_at`.
9. **`events`**
   - `id (uuid PK)`, `event_code (text UNIQUE e.g. EVT-2026-084)`, `booking_id (uuid NULLABLE FK bookings)` *(1 Booking -> Many Events)*, `client_id (uuid NOT NULL FK clients)`, `title`, `event_type`, `event_date (date NOT NULL)`, `start_time (timestamptz NOT NULL)`, `end_time (timestamptz NOT NULL)`, `teardown_time (timestamptz NULLABLE)`, `venue`, `guest_count (int)`, `vip_count (int)`, `description`, `status (event_status)`, `created_by`, `deleted_at`, `created_at`, `updated_at`.
   - *(Includes B-tree indexes on `event_date`, `status`, `client_id`, `booking_id`, and GIN trigram indexes for search.)*
10. **`staff_assignments`** *(Links staff members to events with non-overlapping shift windows)*
    - `id (uuid PK)`, `event_id (uuid FK events)`, `staff_id (uuid FK staff_profiles)`, `assignment_role` (e.g. `Lead Event Coordinator`, `Permitted Co-Lead`, `Floor & Vendor Operations`), `access_tier ('assigned_lead' | 'co_lead' | 'support')`, `shift_start (timestamptz NOT NULL)`, `shift_end (timestamptz NOT NULL)`, `check_in_status ('scheduled' | 'checked_in' | 'completed')`, `checked_in_at`, `created_at`.
    - **Exclusion Constraint (Database Guarantee):** `EXCLUDE USING gist (staff_id WITH =, tstzrange(shift_start, shift_end, '[)') WITH &&)` — guarantees zero double-booking even under concurrent requests!
11. **`vendors` & `event_vendors`**
    - `vendors`: `id`, `vendor_code (VND-2026-014)`, `business_name`, `contact_person`, `phone`, `email`, `service_category (vendor_category)`, `address`, `specialties`, `notes`, `status ('active' | 'inactive')`, `deleted_at`, `created_at`, `updated_at`.
    - `event_vendors`: `id`, `event_id`, `vendor_id`, `status (event_vendor_status)`, `notes`, `created_at` (`UNIQUE(event_id, vendor_id)`).
12. **`payments`** *(Immutable Manual Ledger)*
    - `id (uuid PK)`, `payment_code (text UNIQUE e.g. PAY-2041)`, `receipt_code (text UNIQUE e.g. RCP-809)`, `booking_id (uuid NOT NULL FK bookings)`, `event_id (uuid NULLABLE FK events)`, `client_id (uuid NOT NULL FK clients)`, `payment_type (payment_type)`, `currency (currency_code)`, `amount (numeric(12,2) CHECK (amount > 0))`, `payment_date (date NOT NULL)`, `payment_method (payment_method)`, `reference_number`, `notes`, `recorded_by (uuid FK staff_profiles)`, `created_at`.
    - *(No hard deletes; corrections or refunds are recorded as explicit `refund` entries referencing the original booking.)*
13. **`tasks` & `task_logs`**
    - `tasks`: `id`, `task_code (TSK-1042)`, `event_id (uuid FK events)`, `assigned_to (uuid FK staff_profiles)`, `assigned_by (uuid FK staff_profiles)`, `title`, `description`, `checklist (jsonb)`, `due_at (timestamptz NOT NULL)`, `priority (task_priority)`, `status (task_status)`, `completed_at`, `deleted_at`, `created_at`, `updated_at`.
    - `task_logs`: `id`, `task_id`, `actor_id`, `from_status`, `to_status`, `note`, `created_at`.
14. **`notifications`**
    - `id (uuid PK)`, `recipient_id (uuid FK staff_profiles)`, `actor_id (uuid NULLABLE FK staff_profiles)`, `category (notification_category)`, `title`, `body`, `target_type`, `target_id (uuid)`, `target_code`, `is_read (bool DEFAULT false)`, `read_at`, `created_at`.
15. **`audit_logs`** *(Immutable Compliance Trail)*
    - `id (uuid PK)`, `actor_id (uuid NULLABLE FK staff_profiles)`, `action`, `target_type`, `target_id`, `metadata (jsonb)`, `ip_address`, `user_agent`, `created_at`.
16. **`gallery_items`** *(Public Portfolio Feed)*
    - `id (uuid PK)`, `title`, `location_label`, `category ('weddings' | 'corporate' | 'occasions' | 'birthdays' | 'anniversaries' | 'fundraisers' | 'galas' | 'themed_parties')`, `sub_tag`, `storage_path`, `is_featured (bool)`, `is_published (bool)`, `display_order (int)`, `created_at`.

---

## 4. PostgreSQL Stored Procedures (RPCs) & RLS Security Model

### 4.1 Transactional PostgreSQL RPCs
1. **`assign_staff_to_event(p_event_id, p_staff_id, p_assignment_role, p_access_tier, p_shift_start, p_shift_end, p_actor_id)`**
   - Defaults `p_shift_start`/`p_shift_end` to the event's `start_time`/`end_time` if null.
   - Locks `staff_profiles` row `FOR UPDATE`, checks overlapping `staff_assignments` (and relies on GiST exclusion constraint), inserts assignment, creates `notifications` + `audit_logs` rows atomically. Raises `409 Conflict` (`STAFF_SHIFT_OVERLAP`) on overlap.
2. **`convert_enquiry_to_booking(p_enquiry_id, p_actor_id, p_booking_payload)`**
   - Creates `clients` row if `enquiry.client_id` is null, creates `bookings` row (`BK-YYYY-NNN`), links `enquiry.converted_booking_id`, inserts `booking_timeline` + `audit_logs` atomically.
3. **`create_event_with_links(p_event_payload, p_staff_list, p_vendor_list, p_tasks_list, p_actor_id)`**
   - Powers the `Create Event` wizard (`P52`): atomically creates the `events` row, assigns all staff (aborting whole transaction on any overlap), links all vendors, creates default/custom milestone tasks, and logs audit & notifications.
4. **`record_manual_payment(p_booking_id, p_event_id, p_payment_type, p_amount, p_payment_date, p_method, p_ref, p_notes, p_actor_id)`**
   - Locks `bookings` row `FOR UPDATE`, computes current `paid_total` (deposits + additional - refunds), rejects `deposit`/`additional_payment` if `p_amount > remaining_balance`, rejects `refund` if `p_amount > net_paid`, generates sequential `PAY-` & `RCP-` codes, inserts `payments`, inserts `booking_timeline`, `notifications`, and `audit_logs`.
5. **`update_booking_status(p_booking_id, p_next_status, p_note, p_actor_id)`**
   - Verifies role-specific allowed state transitions (`coordinator` only allowed `ready_for_setup` / `in_progress` on assigned bookings; `admin` allowed full lifecycle), updates status, appends `booking_timeline`, and fires notifications.

### 4.2 Row Level Security (RLS) Policy Summary
- **Every table in `public` has RLS enabled (`ALTER TABLE ... ENABLE ROW LEVEL SECURITY`).**
- Helper SQL functions (`SECURITY DEFINER STABLE`):
  - `public.is_admin()` -> checks `staff_profiles.role_tier = 'admin' AND status = 'active'`.
  - `public.has_event_access(evt_id uuid)` -> `is_admin()` OR exists active `staff_assignments` for `auth.uid()`.
  - `public.has_booking_access(bkg_id uuid)` -> `is_admin()` OR `bookings.assigned_coordinator_id = auth.uid()` OR exists linked event where `has_event_access(events.id)`.
  - `public.has_client_access(clt_id uuid)` -> `is_admin()` OR exists booking/enquiry/event accessible to `auth.uid()`.
- **Strict Table Protections:**
  - `payments`, `audit_logs`, `staff_invitations`, `roles`, `permissions`: **ZERO direct client writes**; `payments` readable by `admin` only (Coordinators receive sanitized status summary fields from `backend/` APIs or guarded RPC/view based on `payment:read_summary`).
  - `staff_profiles`: Users can update only their own `full_name`, `phone`, `avatar_url`, and notification preferences; `role_tier` and `status` changes require `is_admin()`.

---

## 5. Hono API Surface (`backend/src/routes/`)

All routes are documented automatically via `@hono/zod-openapi`, validated via `packages/shared` Zod schemas, and protected by `authMiddleware` + `rbacMiddleware`:

| Domain | Endpoints | Access Control |
| :--- | :--- | :--- |
| **Public & Gallery** | `POST /api/public/enquiries` (rate-limited + Turnstile), `GET /api/public/gallery`, `POST /api/gallery`, `POST /api/gallery/upload-url`, `PATCH /api/gallery/:id`, `DELETE /api/gallery/:id` | Public (Anon + Rate Limiter) / **Admin only** for gallery mutations |
| **Auth / Onboarding** | `GET /api/auth/invite/:token`, `POST /api/auth/accept-invite`, `POST /api/auth/complete-first-login`, `POST /api/auth/session-ping` | Public token / Authenticated |
| **Dashboard** | `GET /api/dashboard/admin`, `GET /api/dashboard/coordinator` | Admin / Coordinator |
| **Calendar** | `GET /api/calendar?view=day\|week\|month&date=...` | Role-scoped events + tasks |
| **Clients** | `GET /api/clients`, `POST /api/clients`, `GET /api/clients/:id`, `PATCH /api/clients/:id`, `DELETE /api/clients/:id` | Admin full; Coordinator scoped read + `notes` edit |
| **Enquiries** | `GET /api/enquiries`, `POST /api/enquiries`, `PATCH /api/enquiries/:id`, `DELETE /api/enquiries/:id`, `POST /api/enquiries/:id/convert` | Admin full (`DELETE` Admin only); Coordinator scoped |
| **Bookings** | `GET /api/bookings`, `GET /api/bookings/:id`, `PATCH /api/bookings/:id`, `PATCH /api/bookings/:id/status` (dispatches `sendBookingStatusEmail`), `POST /api/bookings/:id/notes`, `PATCH /api/bookings/:id/readiness` | Admin full; Coordinator scoped operational edits |
| **Events** | `GET /api/events`, `POST /api/events`, `GET /api/events/:id`, `PATCH /api/events/:id`, `DELETE /api/events/:id`, `POST /api/events/:id/staff`, `DELETE /api/events/:id/staff/:staffId`, `POST /api/events/:id/vendors`, `PATCH /api/events/:id/vendors/:vendorId`, `DELETE /api/events/:id/vendors/:vendorId` | Admin full (`DELETE` & vendor links Admin only); Coordinator scoped read + permitted edits |
| **Vendors** | `GET /api/vendors`, `POST /api/vendors`, `GET /api/vendors/:id`, `PATCH /api/vendors/:id`, `POST /api/vendors/:id/events` | Admin full; Coordinator read on assigned event vendors |
| **Payments** | `GET /api/payments/summary`, `GET /api/payments`, `POST /api/payments` (optional `sendReceipt` email), `GET /api/payments/:id`, `GET /api/payments/:id/receipt` | **Admin only** (Coordinator gets status-only summary on Booking/Client) |
| **Tasks** | `GET /api/tasks`, `POST /api/tasks`, `GET /api/tasks/:id`, `PATCH /api/tasks/:id`, `DELETE /api/tasks/:id`, `PATCH /api/tasks/:id/status` | Admin full (`DELETE` Admin only); Coordinator assigned tasks + status/note update |
| **Staff & Roles** | `GET /api/staff`, `POST /api/staff` (`Set Initial Password` or `Send Invite Link`), `GET /api/staff/:id`, `PATCH /api/staff/:id`, `POST /api/staff/:id/resend-invite` | **Admin only** |
| **Notifications** | `GET /api/notifications`, `PATCH /api/notifications/:id/read`, `POST /api/notifications/read-all` | User-scoped (filtered for archived/restricted records) |
| **Settings, Audit & Exports** | `GET /api/settings/me`, `PATCH /api/settings/me`, `GET /api/settings/studio`, `PATCH /api/settings/studio`, `GET /api/audit-logs`, `POST /api/exports/:module` | Self / **Admin only** for studio, audit logs & bulk exports |

---

## 6. Trigger.dev Background Jobs & Resend Email Workflows

1. **Transactional Emails (Resend):**
   - `send-staff-invite`: Branded invitation link (`expires_at` 72h, hashed token).
   - `send-public-enquiry-receipt`: Auto-acknowledgement to prospective client + alert to Business Owner.
   - `send-shift-assignment`: Email to staff when assigned to an Event (with date, time, venue, role).
   - `send-booking-status-email`: Notification to client/coordinator on confirmation or major status updates.
   - `send-payment-receipt`: Receipt summary email triggered optionally after manual payment entry.
2. **Scheduled & Async Jobs (Trigger.dev v3/v4):**
   - `daily-task-reminders` (Hourly UTC cron gated on `08:00` in `studio_settings.timezone`): Emails staff who opted into `notify_task_reminders` with tasks due today/tomorrow or overdue.
   - `upcoming-shift-reminders` (Cron / delayed run 24h before event `start_time`): Dispatches event-day briefing reminder to assigned staff.
   - `async-csv-pdf-export`: Generates large client, payment ledger, or staff activity CSV or binary `pdfkit` PDF exports to a private signed Supabase Storage URL and emits a notification when ready.

---

## 7. Phased Backend Implementation Roadmap

1. **Milestone 1 — Monorepo, Supabase Schema & Auth Foundation:**
   - Initialize `package.json` workspaces (`packages/shared`, `backend`, `supabase`).
   - Author initial SQL migrations (16 tables, enums, GiST shift-overlap constraint, RLS helpers & policies, RPC skeletons) and generate `database.types.ts`.
   - Set up Hono API server, Supabase JWT middleware, `must_change_password` enforcement, RBAC guards, Sentry, and OpenAPI schema generation.
   - **Verify:** Login, password reset, TOTP MFA compatibility, `403 Forbidden` boundary tests on Coordinator vs Admin routes.
2. **Milestone 2 — Staff Management, Invitations, Clients & Vendors:**
   - Build Staff Directory + `Add Staff` dual onboarding (`Set Initial Password` + `Send Invite Link` via Resend).
   - Build Clients CRUD + Coordinator scoped views + Vendors CRUD & event association.
   - Seed realistic Karachi/London studio dataset (`50+` records across clients, vendors, events, tasks, staff).
   - **Verify:** Live paginated APIs, invite acceptance flow, RLS isolation tests for Coordinators.
3. **Milestone 3 — Public Enquiries, Bookings Pipeline, Events & Shift Overlap RPC:**
   - Implement `POST /api/public/enquiries` with rate-limiting + Resend emails + `gallery_items`.
   - Implement `enquiries` -> `bookings` conversion RPC, booking timeline & readiness checklist, `Create/Edit Event` wizard RPC with strict hard-reject overlap check, and Tasks module.
   - **Verify:** Concurrent double-booking assignment request fails atomically with `409 Conflict`; public enquiry converts cleanly to booking & event.
4. **Milestone 4 — Manual Payments Ledger, Notifications, Trigger.dev Jobs & Hardening:**
   - Implement `record_manual_payment` RPC, refund entries, receipt payload generator, and tiered financial redaction for Coordinators.
   - Implement `notifications` + Supabase Realtime publication + Trigger.dev daily task reminders, shift reminders, and async CSV export jobs.
   - Run automated permission-boundary & RLS penetration suite across all 56 screen contracts.
