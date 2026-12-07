# Élégans Events — Standalone Phased Backend Implementation Blueprint (Start-to-Finish)

> **Document Purpose:** End-to-end, execution-ready backend engineering plan covering every phase, milestone, deliverable, security control, UX contract, database artifact, API route, background job, and verification gate from Day 0 bootstrap to Production Go-Live.  
> **UI Reference:** [ELEGANS_UI_REFERENCE.md](./ELEGANS_UI_REFERENCE.md) (56 UI screens across 87 Figma PDF pages; Figma Dev Mode file `DOx0cpDtGjdOPb24VA3iq7`)  
> **Architecture Baseline:** [BACKEND_ARCHITECTURE_PLAN.md](./BACKEND_ARCHITECTURE_PLAN.md) & `Elegans_Event_Backend_Architecture_Plan.docx`  
> **Stack:** Monorepo (`frontend/` Next.js 16 + `backend/` Hono TypeScript REST API + `packages/shared/` Zod/DTOs + `supabase/` PostgreSQL/Auth/RLS/RPCs/Storage) · Drizzle ORM / Typed `@supabase/supabase-js` · Trigger.dev v3/v4 · Resend · Sentry

---

## 1. Principal Engineering Principles (Security-First & UX-Obsessed)

Every phase and milestone in this blueprint enforces two non-negotiable engineering pillars:

### 1.1 Security-First Non-Negotiables
1. **Zero-Trust Auth Verification:** Every protected endpoint validates the caller's Supabase JWT authoritatively, hydrates the caller's `staff_profiles` row, and **immediately rejects** `suspended`, `archived`, or `pending_invite` accounts (`403 ACCOUNT_INACTIVE`) as well as accounts with `must_change_password = true` (`403 PASSWORD_CHANGE_REQUIRED` on all non-password-change routes).
2. **Database-Enforced Authorization (RLS Everywhere):** Every table in `public` enables Row Level Security (`ALTER TABLE ... ENABLE ROW LEVEL SECURITY`). Backend routes default to a **per-request JWT-scoped `@supabase/supabase-js` client** so PostgreSQL itself blocks unauthorized Coordinator reads/writes even if application logic has a bug. Privileged `service_role` / Drizzle pooler queries are isolated behind explicit `requireRole('admin')` or `requirePermission(...)` guards and never exposed to user-controlled filters.
3. **Never Trust `.match()` on PostgreSQL Enum Columns:** PostgREST silently fails / returns `404` on composite `.match()` filters involving custom PostgreSQL enums. **Rule:** Always resolve the row's UUID primary key first and execute mutations via `.eq('id', uuid)`.
4. **Physical Financial Redaction (Server-Side Projection):** Event Coordinators without explicit `payment:read_summary` permission never receive monetary totals or ledger records in API JSON. With `payment:read_summary`, serializers project **only** status/percentage summaries (`deposit_status`, `paid_percentage`, `balance_due_date`) — raw amounts and ledger lines remain strictly `Administrator / Business Owner` only.
5. **Cryptographic Token & Input Hygiene:**
   - Invite tokens (`staff_invitations`): 256-bit `crypto.randomBytes(32)`, stored **only as SHA-256 `token_hash`**, single-use, 72h TTL, invalidated on resend.
   - Public endpoints (`POST /api/public/enquiries`, `/auth/*`): multi-tier sliding-window rate limits, honeypot / bot-challenge verification hook, strict Zod size caps, and zero user/email enumeration on password reset or invite lookup.
6. **Immutable Compliance & Financial Ledgers:** `payments` and `audit_logs` block `DELETE` and destructive `UPDATE` at the PostgreSQL trigger/rule level. Refunds are append-only `refund` entries; every privileged write emits an `audit_logs` record with `actor_id`, `request_id`, `ip_address`, `user_agent`, and JSONB diff metadata.
7. **Concurrency & Double-Booking Prevention:** Atomic PostgreSQL Stored Procedures (RPCs) with `SELECT ... FOR UPDATE` row locks plus a PostgreSQL **GiST exclusion constraint** (`EXCLUDE USING gist`) guarantee zero race-condition double-bookings and zero overpayments.

### 1.2 User-Experience (UX) Backend Contracts
1. **Deterministic Error Envelope:** Every non-2xx response returns `{ error: { code, message, requestId, fieldErrors?: Record<string, string[]> } }`, binding 1:1 to React Hook Form inputs on `Add Client` (`P36`), `Create Enquiry` (`P45`), `Record Payment` (`P74`), `Add Staff` (`P83`), and `Reset Password` (`P22` expired-link banner).
2. **Zero-Waterfall Composite Payloads:** High-density screens (`Admin Dashboard`, `Coordinator Dashboard`, `Client Profile`, `Booking Details`, `Event Workspace`) load via single-roundtrip endpoints returning pre-aggregated KPIs, facet counts, and child lists.
3. **Optimistic Concurrency Control (`expected_updated_at`):** Editable records (`clients`, `bookings`, `events`, `vendors`, `tasks`) accept `expected_updated_at` (or `If-Unmodified-Since`) and return `409 STALE_RECORD` if modified concurrently by another team member, protecting unsaved form edits.
4. **Idempotent Retries (`Idempotency-Key`):** `POST` endpoints that trigger side effects (`public/enquiries`, `payments`, `events`, `enquiries/:id/convert`) deduplicate retries over a 24h window so unstable venue Wi-Fi never double-charges or duplicates records.
5. **Guaranteed Non-Null Collection & Summary Shapes:** Every list/dashboard API returns consistent zero-value structures (`items: []`, `meta: { total: 0, page, pageSize, totalPages }`, `facets: { ... }`) so Loading, Empty, and Error UI preview states (`P24`, `P35`, `P39`, `P63`, `P87`) behave predictably.
6. **Exact Studio Timezone Calendar Engine:** All database timestamps store UTC (`timestamptz`), while `/api/calendar` buckets daily (`09:00–22:00`), weekly, and monthly views in `studio_settings.timezone` (`Asia/Karachi` default) so day boundaries never shift in client browsers.

---

## 2. Phase Overview & Dependency Map

```text
Phase 0: Workspace, Tooling, Environments & Observability Bootstrap
   │
   ▼
Phase 1: Core Database Schema, Security RLS, Auth & RBAC Foundation
   │
   ├──────────────────────────────────┐
   ▼                                  ▼
Phase 2: Staff Provisioning,      Phase 3: Public Enquiries, Gallery,
Settings, Clients & Vendors       Bookings Pipeline, Events & Tasks
   │                                  │
   └──────────────┬───────────────────┘
                  ▼
Phase 4: Manual Payments Ledger, Calendar, Notifications, Trigger.dev & Exports
                  │
                  ▼
Phase 5: Security Hardening, Penetration/Load Testing & Production Cutover
```

---

## 3. Detailed Phase-by-Phase Execution Plan

---

### PHASE 0: Workspace, Tooling, Security Baseline & Observability Bootstrap
**Objective:** Establish a reproducible monorepo foundation, environment contract, CI quality gates, and local Supabase + Hono developer workflow before writing any feature code.

#### Milestone 0.1 — Monorepo & Package Workspace Setup
- **Deliverables:**
  - Root `package.json` configuring workspaces (`"workspaces": ["frontend", "backend", "packages/*"]`), Node.js `>= 22 LTS`, TypeScript `5.x` strict mode (`noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, `strict: true`).
  - `packages/shared/` initialized with `tsup`/ESM+CJS build config, exporting `@elegans/shared` (`enums`, `schemas`, `permissions`, `errors`, `types`).
  - `backend/` initialized with **Hono**, `@hono/zod-openapi`, `@hono/node-server`, `@supabase/supabase-js`, `drizzle-orm`, `postgres` (Transaction Pooler driver), `resend`, `@trigger.dev/sdk`, `@sentry/node`, `pino`, `vitest`.
  - `supabase/` initialized via `supabase init` (`config.toml` configured for local Postgres 15/16, Auth, Storage, Studio, Inbucket local email testing).
  - Root ESLint / Prettier / Typecheck / Commitlint configuration + `.env.example` templates for `backend/`, `supabase/`, and root.
- **Verification Gate:**
  - `npm run typecheck` and `npm run lint` pass across `packages/shared` and `backend`.
  - `supabase start` spins up local Postgres, Auth, and Storage cleanly.

#### Milestone 0.2 — Hono Server Skeleton, Env Validation, Logging & Sentry
- **Deliverables:**
  - `backend/src/env.ts`: Fail-fast Zod validation on boot for `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `DATABASE_URL` (Transaction Pooler `:6543`), `DIRECT_DATABASE_URL` (Session mode `:5432` for migrations only), `RESEND_API_KEY`, `TRIGGER_SECRET_KEY`, `SENTRY_DSN`, `FRONTEND_ORIGIN`, `RATE_LIMIT_REDIS_URL` (optional in local dev), `INVITE_TOKEN_SECRET`.
  - `backend/src/index.ts`:
    - Correlation `requestId` middleware (`X-Request-Id` propagation).
    - Structured Pino JSON logger with **strict PII redaction** (`req.headers.authorization`, `*.password`, `*.token`, `*.token_hash`, `*.email` masked in prod).
    - Strict CORS (`origin: [env.FRONTEND_ORIGIN]`, `credentials: true`, explicit allowed methods/headers).
    - Security headers middleware (`nosniff`, `DENY`, `no-referrer` / `strict-origin-when-cross-origin`).
    - Global error handler translating `ZodError`, PostgreSQL error codes (`23P01` GiST overlap -> `409`, `23505` unique -> `409`, `42501` RLS violation -> `403`, custom `P0001` business rule codes), and unexpected exceptions (reported to Sentry with `requestId` & user ID, never leaking stack traces in prod).
    - `GET /health` (liveness) and `GET /ready` (Postgres pool + Supabase reachability check).
    - `GET /openapi.json` + Swagger/Scalar UI (disabled or basic-auth protected in production).
- **Verification Gate:**
  - Server boots and fails fast if required env vars are missing.
  - `/ready` returns `200 OK` against local Supabase; forced thrown error reports sanitized event to Sentry and returns `{ error: { code: "INTERNAL_ERROR", requestId } }`.

---

### PHASE 1: Core Database Schema, Security RLS, Auth & RBAC Foundation
**Objective:** Implement the complete PostgreSQL data model, custom enums, indexes, GiST constraints, RLS policies, immutable audit triggers, and authentication/RBAC middleware.

#### Milestone 1.1 — Core Enums, Extensions & 16-Table PostgreSQL Migrations
- **Deliverables (`supabase/migrations/0001_extensions_and_enums.sql` & `0002_core_tables.sql`):**
  - Extensions: `pgcrypto`, `pg_trgm` (fast search across client/event/vendor/task names), `btree_gist` (required for `EXCLUDE USING gist (staff_id WITH =, tstzrange(...) WITH &&)`).
  - Canonical PostgreSQL Enums:
    - `system_role_tier`: `'admin' | 'coordinator'`
    - `staff_account_status`: `'pending_invite' | 'active' | 'suspended' | 'archived'`
    - `currency_code`: `'USD' | 'PKR' | 'GBP'`
    - `booking_lifecycle_status`: `'new_enquiry' | 'awaiting_response' | 'proposal_sent' | 'awaiting_deposit' | 'confirmed' | 'ready_for_setup' | 'in_progress' | 'completed' | 'cancelled' | 'refunded' | 'archived'`
    - `event_status`: `'in_planning' | 'confirmed' | 'in_progress' | 'completed' | 'cancelled'`
    - `vendor_category`: `'catering_food' | 'floral_decor' | 'lighting_sound' | 'photography_video' | 'venue_marquee' | 'other'`
    - `event_vendor_status`: `'pending_quote' | 'confirmed' | 'cancelled'`
    - `payment_type`: `'deposit' | 'additional_payment' | 'refund'`
    - `payment_method`: `'bank_transfer' | 'online_deposit' | 'cheque' | 'cash'`
    - `task_priority`: `'low' | 'medium' | 'high'`
    - `task_status`: `'pending' | 'in_progress' | 'completed'`
    - `assignment_access_tier`: `'assigned_lead' | 'co_lead' | 'support'`
    - `notification_category`: `'new_enquiry' | 'client_created' | 'booking_updated' | 'booking_status_changed' | 'event_updated' | 'task_assigned' | 'task_updated' | 'payment_recorded' | 'staff_invited'`
  - All 16 core tables + supporting operational tables:
    1. `studio_settings`
    2. `staff_profiles`
    3. `roles`, `permissions`, `role_permissions`, `staff_roles`
    4. `staff_invitations`
    5. `clients`
    6. `enquiries`
    7. `bookings`
    8. `booking_notes` & `booking_timeline`
    9. `events`
    10. `staff_assignments` *(with `EXCLUDE USING gist (staff_id WITH =, tstzrange(shift_start, shift_end, '[)') WITH &&)`)*
    11. `vendors` & `event_vendors`
    12. `payments` *(append-only ledger with `CHECK (amount > 0)`)*
    13. `tasks` & `task_logs`
    14. `notifications`
    15. `audit_logs`
    16. `gallery_items`
    17. `idempotency_keys` (`key`, `actor_id`, `route`, `request_hash`, `response_status`, `response_body`, `expires_at`)
  - Sequence/code generators (`STF-NNN`, `CL-NNNN`, `ENQ-YYYY-NNN`, `BK-YYYY-NNN`, `EVT-YYYY-NNN`, `VND-YYYY-NNN`, `PAY-NNNN`, `RCP-NNN`, `TSK-NNNN`) using PostgreSQL `SEQUENCE` objects so concurrent inserts never collide.
  - `updated_at` auto-touch triggers + B-tree & GIN `pg_trgm` indexes on every filter/search column seen in the Figma tables (`clients.full_name/email/phone`, `enquiries.status`, `bookings.status/event_date`, `events.event_date/status`, `tasks.due_at/status/assigned_to`, `vendors.business_name/contact_person/service_category`, `notifications.recipient_id/is_read`).
  - `booking_financial_summary` SQL view computing `total_deposits`, `total_additional`, `total_refunded`, `net_paid`, `remaining_balance`, `paid_percentage` dynamically from `payments`.
  - Drizzle schema (`backend/src/db/schema.ts`) mirrored 1:1 + `supabase gen types typescript` output placed in `packages/shared/src/types/database.types.ts`.
- **Verification Gate:**
  - Migration applies cleanly from zero (`supabase db reset`).
  - `idempotency_keys` and sequence generators tested under concurrent parallel `INSERT`s.
  - Overlapping `staff_assignments` direct `INSERT` raises PostgreSQL `23P01` (`exclusion_violation`).

#### Milestone 1.2 — Row Level Security (RLS), Helper Functions & Audit Immutability
- **Deliverables (`supabase/migrations/0003_rls_and_audit.sql`):**
  - Enable RLS on all tables in `public` + default-deny policy posture (`REVOKE ALL ON ALL TABLES IN SCHEMA public FROM anon, authenticated` followed by explicit `GRANT`s + RLS policies).
  - Security helper functions (`SECURITY DEFINER STABLE SET search_path = public`):
    - `current_staff_active()` -> verifies user has `status = 'active'` and `deleted_at IS NULL`.
    - `is_admin()` -> `current_staff_active() AND role_tier = 'admin'`.
    - `has_permission(perm_key text)` -> checks `staff_roles` / `role_permissions` / user overrides.
    - `has_event_access(evt_id uuid)` -> `is_admin()` OR exists active `staff_assignments` for `auth.uid()`.
    - `has_booking_access(bkg_id uuid)` -> `is_admin()` OR `bookings.assigned_coordinator_id = auth.uid()` OR exists linked event with `has_event_access(events.id)`.
    - `has_enquiry_access(enq_id uuid)` -> `is_admin()` OR `enquiries.assigned_coordinator_id = auth.uid()` OR (`converted_booking_id IS NOT NULL` AND `has_booking_access(converted_booking_id)`).
    - `has_client_access(clt_id uuid)` -> `is_admin()` OR exists accessible `bookings`/`enquiries`/`events` for `clt_id`.
  - Explicit RLS policies per table:
    - `payments`, `audit_logs`, `staff_invitations`, `roles`, `permissions`, `role_permissions`: `SELECT` limited appropriately (`admin` only for `payments`/`audit_logs`/`staff_invitations`), **zero direct `INSERT`/`UPDATE`/`DELETE` via PostgREST**.
    - `BEFORE UPDATE OR DELETE` PostgreSQL trigger on `audit_logs` and `payments` raising `insufficient_privilege` to prevent accidental deletion even by misconfigured admin queries.
    - `staff_profiles`: self-read + self-update restricted via column-level/trigger guard preventing changes to `role_tier`, `status`, `staff_code`, `must_change_password`.
- **Verification Gate:**
  - Automated SQL/Vitest RLS test suite authenticating as:
    1. Anonymous user (`anon`) -> blocked from all internal tables (`0` rows / `42501`).
    2. Coordinator (`Sana`) -> reads ONLY assigned events (`EVT-2026-084`), assigned bookings (`BK-2026-084`), authorized clients, own tasks; **cannot** read unassigned events, **cannot** read `payments`, **cannot** escalate own `role_tier`.
    3. Suspended Coordinator -> blocked from all tables.
    4. Business Owner (`Ayesha`) -> full access.

#### Milestone 1.3 — Auth Middleware, RBAC Guards, Password Policy & Auth Routes
- **Deliverables:**
  - `packages/shared/src/schemas/auth.ts`: Login, Forgot Password, Reset Password (enforcing `>=8` chars, `1` uppercase, `1` digit/special char, matching confirm password matching `P22`), Complete First Login, Accept Invite, MFA Enrollment/Verify schemas.
  - `backend/src/middleware/auth.ts`:
    - Verifies Supabase Bearer JWT (`supabase.auth.getUser(token)`), attaches per-request scoped Supabase client (`createUserSupabaseClient(token)`).
    - Hydrates `staff_profiles` + resolved permission set (`permissions[]`).
    - Updates `last_active_at` throttled (e.g., max once per 2 minutes) to power `Online now` / `14 mins ago` in `P82` without DB write amplification.
    - Blocks `suspended`/`archived` (`403 ACCOUNT_SUSPENDED`) and enforces `must_change_password` gate (`403 PASSWORD_CHANGE_REQUIRED`).
  - `backend/src/middleware/rbac.ts`: `requireAdmin()`, `requirePermission(key)`, `idempotencyMiddleware()`, `rateLimitMiddleware()`.
  - `backend/src/routes/auth.ts`:
    - `GET /api/auth/me` -> returns hydrated profile, `role_tier`, `permissions[]`, `must_change_password`, `mfa_enabled`, `studio_settings` (canonical currency/timezone).
    - `POST /api/auth/forgot-password` -> rate-limited, always returns generic `200` (anti-enumeration), triggers Supabase/Resend reset email.
    - `POST /api/auth/complete-first-login` -> updates password for users created via `Set Initial Password`, clears `must_change_password = false`, writes `audit_logs`.
    - `GET /api/auth/invite/:token` -> hashes token (`SHA-256`), validates non-expired/non-revoked/unaccepted, returns masked email & role preview (or `410 INVITE_EXPIRED` / `404 INVITE_INVALID` matching `P22` `PREVIEW EXPIRED LINK`).
    - `POST /api/auth/accept-invite` -> validates token + password policy, creates/activates `auth.users` via Admin API, activates `staff_profiles`, marks `staff_invitations.accepted_at`, logs audit event.
    - `POST /api/auth/session/logout-all` -> revokes sessions via Admin `signOut(userId, 'global')`.
- **Verification Gate:**
  - Integration tests verifying expired invite returns `410`, already-used invite returns `410`, weak password returns `422` with exact field errors, `must_change_password = true` blocks `/api/clients` with `403 PASSWORD_CHANGE_REQUIRED` until `/complete-first-login` succeeds.

---

### PHASE 2: Staff Management, Settings, Clients & Vendors Modules
**Objective:** Unblock core directory management, dual staff onboarding, personal/studio settings, client profiles, and vendor partner records.

#### Milestone 2.1 — Staff Management & Dual Onboarding (`P82`, `P83`)
- **Deliverables (`backend/src/routes/staff.ts` & `backend/src/lib/resend.ts`):**
  - `GET /api/staff`: Server-side search (`full_name`, `email`, `staff_code`), role tier filter (`All Roles | admin | coordinator`), status filter, pagination, live KPI counts (`total_team_members`, `administrators`, `event_coordinators`, `active_accounts`, `pending_invites`), and per-staff active assigned event count (`17 Events`, `9 Events`).
  - `POST /api/staff` (`Admin only`, `Idempotency-Key`):
    - Mode A (`setup_mode: 'set_initial_password'`): validates strong password, provisions user in Supabase Auth via Admin API (`email_confirm: true`), sets `must_change_password`, inserts `staff_profiles` + `staff_roles`, writes `audit_logs`.
    - Mode B (`setup_mode: 'send_invite_link'`): generates 256-bit token, stores `token_hash` in `staff_invitations`, inserts `pending_invite` stub or invitation row, dispatches branded Resend invite email, writes `audit_logs`.
  - `GET /api/staff/:id`: Returns full staff profile, role, permissions, active workload summary, and recent activity.
  - `PATCH /api/staff/:id`: Updates specialty title, phone, role tier, or account status (`active` <-> `suspended` <-> `archived`). Prevents last active Business Owner from suspending/demoting themselves (`409 LAST_ADMIN_PROTECTED`). On suspension, immediately revokes Supabase sessions (`signOut(..., 'global')`).
  - `POST /api/staff/:id/resend-invite`: Revokes prior open `staff_invitations` for that email, issues fresh 72h token hash, resends email via Resend.
- **Verification Gate:**
  - Coordinator receives `403` on all `/api/staff*` routes.
  - End-to-end tests for both Mode A (create -> forced first password change -> access granted) and Mode B (invite -> resend invalidates old token -> new token activates account).

#### Milestone 2.2 — Account & Studio Settings (`P70`, `P85`) + Avatar Storage
- **Deliverables (`backend/src/routes/settings.ts`):**
  - Supabase Storage bucket `avatars` (private/signed or public-read with owner-only write path `{userId}/avatar.*`, max `2MB`, allowed MIME `image/jpeg|png|webp`).
  - `GET /api/settings/me`: Profile details, `staff_code`, `joined_at`, `last_password_change_at`, current request IP/session info, TOTP MFA factor status, and email preferences (`notify_booking_updates`, `notify_payment_alerts`, `notify_task_reminders`).
  - `PATCH /api/settings/me`: Explicit Zod allowlist (`full_name`, `phone`, `notify_*`) — silently or explicitly rejects any attempt to submit `role_tier`/`status`.
  - `POST /api/settings/me/avatar-upload-url`: Returns signed Supabase Storage upload URL + validates mime/size constraints.
  - `POST /api/settings/me/change-password`: Re-authenticates `current_password` before updating password + updates `last_password_change_at` + writes `audit_logs`.
  - `GET /api/settings/studio` & `PATCH /api/settings/studio` (`Admin only`): Manages `studio_name`, `office_label`, `default_currency`, `timezone`, `support_email`.
- **Verification Gate:**
  - Mass-assignment security test: `PATCH /api/settings/me` with `{ role_tier: 'admin' }` never escalates role.
  - Wrong `current_password` returns `401 INVALID_CREDENTIALS`.

#### Milestone 2.3 — Clients Module & Tiered Financial Projection (`P35–P40`)
- **Deliverables (`backend/src/routes/clients.ts`):**
  - `GET /api/clients`:
    - Supports `search`, `search_field` (`all|name|email|phone`), `booking_filter` (`all|with_bookings|no_bookings|vip`), `area`, `sort`, pagination.
    - Returns Admin KPIs (`total_clients`, `active_booking_clients`, `repeat_vip_clients`) or Coordinator-scoped authorized count (`Showing 6 of 6 authorized clients`).
  - `POST /api/clients` (`Admin only` or explicit `client:create`): Zod validates required fields + `notes` (`<= 400` chars), optimistic/duplicate email warning check, writes `audit_logs` + Admin notification (`New Client Created`).
  - `GET /api/clients/:id`: Single-roundtrip composite response matching `P38` (Admin) and `P40` (Coordinator):
    - `client` metadata + `related_enquiries[]` + `related_bookings[]` + `related_events[]`.
    - **Admin:** Full `financial_overview` (`agreed_amount`, `total_paid`, `outstanding_balance`, `paid_percentage`), deterministic `financialOverviewByCurrency[]` (sorted by `currency` for multi-currency clients), + `payment_history[]` (`RCP-...`).
    - **Coordinator:** `payment_history` omitted; `financial_overview` omitted unless `payment:read_summary` permission is granted (in which case only `deposit_status`, `paid_percentage`, `balance_due_date` are returned — zero raw currency figures).
  - `PATCH /api/clients/:id`:
    - Checks `expected_updated_at` (`409 STALE_RECORD` on conflict).
    - **Admin:** Updates all fields.
    - **Coordinator:** Restricted strictly to `notes` (`Coordination Notes` on `P40`, checked against `client:update_notes` + `has_client_access`).
  - `DELETE /api/clients/:id` (`Admin only`): Soft delete (`deleted_at = now()`) blocked with `409 CLIENT_HAS_ACTIVE_BOOKINGS` if non-completed/non-cancelled bookings exist.
- **Verification Gate:**
  - Coordinator querying an unassigned client receives `403`/`404` via RLS.
  - Coordinator attempting to edit client email/phone receives `403`.
  - Financial projection test confirms zero dollar/rupee amounts appear in Coordinator JSON payloads.

#### Milestone 2.4 — Vendors Directory & Event Association (`P64–P67`)
- **Deliverables (`backend/src/routes/vendors.ts`):**
  - `GET /api/vendors`: Search by `vendor_name`, `contact_person`, filter by `service_category`, pagination. (Admin sees full directory; Coordinator can query only vendors linked to their assigned events if needed).
  - `POST /api/vendors` (`Admin only`): `business_name`, `contact_person *`, `phone`, `email`, `service_category`, `address`, `specialties`, `notes`.
  - `GET /api/vendors/:id`: Vendor profile + `associated_events[]` + notes.
  - `PATCH /api/vendors/:id` (`Admin only`): Update fields + notes with `expected_updated_at` check.
  - `POST /api/vendors/:id/events` (`Admin only`): Associates vendor with an event (`event_vendors`) with initial `pending_quote` or `confirmed` status; handles duplicate gracefully (`409 VENDOR_ALREADY_LINKED`).
  - `DELETE /api/vendors/:id` (`Admin only`): Soft delete (`deleted_at`).
- **Verification Gate:**
  - Filter, search, edit reflection across linked events, and duplicate event-vendor link rejection tested.

---

### PHASE 3: Public Website, Enquiries/Bookings Pipeline, Events & Tasks
**Objective:** Build the public lead-capture pipeline, internal enquiry triage & booking conversion, multi-entity event creation wizard with atomic double-booking protection, and task execution workflow.

#### Milestone 3.1 — Public Website Endpoints (`P13–P19`)
- **Deliverables (`backend/src/routes/public.ts`):**
  - `POST /api/public/enquiries`:
    - Public rate limit (`5 req / 15 min / IP`, plus per-email throttle) + honeypot field check + optional Cloudflare Turnstile verification hook.
    - Validates `full_name`, `email`, `phone`, `event_type`, `event_date` (optional), `message` (`10–2000` chars).
    - Deduplicates via optional `Idempotency-Key` / short-window content hash.
    - Inserts `enquiries` (`source = 'public_web'`, `status = 'new_enquiry'`, `ENQ-YYYY-NNN`), notifies active Business Owners in `notifications`, dispatches Resend confirmation email to enquirer + lead alert email to owner, writes `audit_logs`.
  - `GET /api/public/gallery`:
    - Queries published `gallery_items` (`is_published = true`) filterable by `category` (`all|weddings|corporate|occasions|birthdays|anniversaries|fundraisers|galas|themed_parties`) with public Supabase Storage CDN URLs.
  - Admin gallery management endpoints (`POST /api/gallery`, `POST /api/gallery/upload-url`, `PATCH /api/gallery/:id`, `DELETE /api/gallery/:id` — `Admin only`, bucket `public-gallery`).
- **Verification Gate:**
  - Burst test triggers `429 Too Many Requests`; honeypot submission silently drops without DB write; legitimate submission creates `ENQ-` row and fires both Resend templates in test sandbox.

#### Milestone 3.2 — Enquiries Triage & Bookings Lifecycle (`P41`, `P44–P46`, `P55`, `P60`)
- **Deliverables (`backend/src/routes/enquiries.ts`, `backend/src/routes/bookings.ts`, `supabase/migrations/0004_booking_rpcs.sql`):**
  - **Enquiries Endpoints:**
    - `GET /api/enquiries`: Unified or filtered enquiry list + lifecycle status counts (`All`, `New Enquiry`, `Awaiting Response`, `Proposal Sent`, etc.).
    - `POST /api/enquiries`: Internal creation linked to existing `client_id` (`P45`), supporting `is_date_tbd = true` and `relevant_notes` (`<= 400` chars).
    - `PATCH /api/enquiries/:id`: Assign coordinator (`assigned_coordinator_id`), update status/notes.
    - `POST /api/enquiries/:id/convert` (`Admin only`, `Idempotency-Key`): Calls PostgreSQL RPC `convert_enquiry_to_booking` — creates `clients` row if `client_id` is null (public enquiry!), creates `bookings` (`BK-YYYY-NNN`, `ELG-NN-YYYY`), sets `agreed_amount`, `currency`, `payment_term`, `balance_due_date`, links `converted_booking_id`, appends `booking_timeline` + `audit_logs`.
  - **Bookings Endpoints:**
    - `GET /api/bookings`: Combined/scoped register with status pills (`All` + all 11 lifecycle stages with live counts), search by client/booking code/title, area/date filters, KPIs (`total`, `open_enquiries`, `confirmed_active`, `awaiting_deposit`).
    - `GET /api/bookings/:id`: Composite response matching `P46` (Admin) and `P55` (Coordinator): client card, event scope, `booking_notes[]`, `readiness_checklist`, `booking_timeline[]`, linked `events[]`, and role-projected payment summary.
    - `PATCH /api/bookings/:id` (`Admin only` for package/valuation/client/date changes matching `P60`, with `expected_updated_at` check).
    - `PATCH /api/bookings/:id/status`: Calls `update_booking_status` RPC:
      - **Enforced Transition Matrix:**
        - **Coordinator** (`has_booking_access`): Can advance `confirmed -> ready_for_setup -> in_progress` only! Attempting `cancelled`, `refunded`, `archived`, or `confirmed` returns `403 ADMIN_AUTHORIZATION_REQUIRED` (matching `P55` policy notice).
        - **Admin**: Full lifecycle transitions with validation (e.g., cannot jump to `refunded` if `net_paid == 0`).
      - Appends `booking_timeline`, `notifications`, `audit_logs`, and dispatches `sendBookingStatusEmail` (Resend) for client/coordinator status updates.
    - `POST /api/bookings/:id/notes` & `PATCH /api/bookings/:id/readiness`: Allows Admin & assigned Coordinators to log operational notes (`is_staff_note = true`) and toggle `COORDINATOR READINESS` items (`Venue layout approved`, `Florist vendor assigned`, `Final guest seating chart` on `P55`).
- **Verification Gate:**
  - Public enquiry converts atomically to Client + Booking without duplicating client if email already exists (or links cleanly).
  - Coordinator attempting to mark a booking `cancelled` or `refunded` fails at **both** Hono guard and Postgres RPC with `403`.

#### Milestone 3.3 — Events Creation Wizard, Staff Shift-Overlap RPC & Workspace (`P47–P48`, `P51–P54`)
- **Deliverables (`backend/src/routes/events.ts`, `supabase/migrations/0005_event_and_assignment_rpcs.sql`):**
  - `GET /api/events`:
    - **Admin:** Full business events (`P51`) + KPIs (`total`, `confirmed`, `in_planning`, `completed`), filter by event name, client, event type, date.
    - **Coordinator:** Scoped events (`P47`) with `access_scope` filter (`all_authorized | directly_assigned | co_lead`) + `assigned_lead` / `co_lead` badge metadata.
  - `POST /api/events` (`Admin only`, `Idempotency-Key`):
    - Calls `create_event_with_links` PostgreSQL RPC (`P52` wizard):
      1. Validates `end_time > start_time` and `booking_id` (if provided) belongs to `client_id`.
      2. Inserts `events` (`EVT-YYYY-NNN`).
      3. Loops `staff_list[]`, locks each `staff_profiles` row `FOR UPDATE`, defaults `shift_start`/`shift_end` to event `start_time`/`end_time`, and inserts `staff_assignments` (**strict hard-reject on any overlap**, aborting the entire transaction with `409 STAFF_SHIFT_OVERLAP` and returning conflicting event code/window!).
      4. Inserts `event_vendors[]` (`pending_quote`/`confirmed`).
      5. Inserts default/custom `tasks[]` (`TSK-NNNN`).
      6. Inserts `notifications` (for assigned staff) + `audit_logs` + dispatches Resend shift assignment emails after commit.
  - `GET /api/events/:id`: Single-roundtrip composite view (`P54` Admin / `P48` Coordinator Workspace) with event details, client card, booking status, assigned staff (`Lead` / `Floor Ops` roles), linked vendors, related tasks, and role-projected payment summary/records.
  - `PATCH /api/events/:id`:
    - Checks `expected_updated_at`.
    - **Admin:** Updates all fields + status.
    - **Coordinator** (`has_event_access` + `assigned_lead`/`co_lead`): Permitted edits only (operational description, guest/VIP notes, timing notes — blocked from changing `booking_id`, `client_id`, or `status = 'cancelled'`).
  - `POST /api/events/:id/staff` & `DELETE /api/events/:id/staff/:staffId` (`Admin only`): Calls `assign_staff_to_event` RPC with strict hard-reject overlap check + triggers Resend shift email.
  - `POST /api/events/:id/vendors`, `PATCH /api/events/:id/vendors/:vendorId`, `DELETE /api/events/:id/vendors/:vendorId` (`Admin only`): Link vendor (`409 VENDOR_ALREADY_LINKED` on duplicate), update vendor status (`pending_quote` -> `confirmed`) / normalized `notes`, or unlink vendor from the event.
  - `DELETE /api/enquiries/:id`, `DELETE /api/events/:id`, `DELETE /api/tasks/:id` (`Admin only`): Soft delete (`deleted_at = now()`) with `audit_logs`.
- **Verification Gate:**
  - **Concurrency Race Test:** Fire 5 parallel `POST /api/events/:id/staff` requests assigning `Sana Ahmed` to two overlapping events (`19 Dec 18:30–23:30` and `19 Dec 20:00–22:00`). Exactly 1 succeeds (`201`) and overlapping assignment fails atomically with `409 STAFF_SHIFT_OVERLAP` containing the conflicting event code.

#### Milestone 3.4 — Tasks Directory, Coordinator My Tasks & Progress Logs (`P58–P59`, `P76–P80`)
- **Deliverables (`backend/src/routes/tasks.ts`):**
  - `GET /api/tasks`:
    - Supports `view=overview|list|my_tasks`, `urgency=all|overdue|due_soon|completed`, `status` (`pending|in_progress|completed`), `priority` (`low|medium|high`), `assigned_to`, `due_date`, `search`.
    - Computes `is_overdue = (due_at < now() && status !== 'completed')` and `is_due_soon = (due_at >= now() && due_at <= now() + 48h/72h && status !== 'completed')` dynamically in SQL!
    - Returns live KPI counts (`total`, `pending`, `in_progress`, `completed`, `overdue`, `due_soon`) + grouped sections for `P76` (`overdue_tasks`, `due_soon_tasks`, `upcoming_tasks`).
    - Coordinators see **only** tasks where `assigned_to = auth.uid()` (or co-managed event tasks if permitted, strictly read-only for others).
  - `POST /api/tasks` (`Admin only`): Creates task linked to `event_id` & `assigned_to`, optional checklist JSONB, logs `task_logs`, creates `Task Assigned` notification + optional Resend notification.
  - `GET /api/tasks/:id`: Task details (`P59` / `P80`), linked event + venue, assignee workload (`active_task_count`), checklist, and chronological `task_logs[]`.
  - `PATCH /api/tasks/:id` (`Admin only`): Edit title, description, due date, priority, reassign staff, status.
  - `PATCH /api/tasks/:id/status` (Admin or assigned Coordinator): Updates `status` (`pending` / `in_progress` / `completed`), sets `completed_at`, optionally updates checklist item states, appends `task_logs` (`note` + `from_status -> to_status`), notifies Admin/Coordinator, writes `audit_logs`. Coordinators **cannot** alter `priority`, `due_at`, or `assigned_to`.
- **Verification Gate:**
  - Coordinator attempting to edit another coordinator's task or change `priority` receives `403`.
  - Overdue count updates automatically at midnight/past `due_at` without relying on cron lag.

---

### PHASE 4: Manual Payments Ledger, Calendar, Notifications, Trigger.dev & Exports
**Objective:** Deliver zero-drift financial accounting, unified calendar aggregation, live Realtime notifications, and reliable background automation.

#### Milestone 4.1 — Immutable Manual Payments Ledger & Receipt Engine (`P71–P74`, `P38`, `P54`)
- **Deliverables (`backend/src/routes/payments.ts`, `supabase/migrations/0006_payment_rpc.sql`):**
  - Strictly `Admin only` (`403` for all Coordinators on `/api/payments*`).
  - `GET /api/payments/summary` (`P71`): Aggregates `total_agreed_amount`, `total_amount_paid`, `outstanding_balance`, `deposits_received`, `additional_payments_received`, `pending_balances`, `collected_percentage`, `clients_with_balance_count`, `payments_due_count` in studio canonical currency (plus multi-currency breakdown if mixed).
  - `GET /api/payments` (`P72`): Filter by `client_search`, `event_search`, `payment_date`, `payment_method`, `payment_type` (`all|deposit|additional_payment|refund`), pagination, returning `filtered_total` (`Filtered Total: $28,000`) and ledger rows.
  - `POST /api/payments` (`Admin only`, `Idempotency-Key`): Calls `record_manual_payment` RPC:
    1. Locks `bookings` row `FOR UPDATE`.
    2. Computes `net_paid` and `remaining_balance = agreed_amount - net_paid`.
    3. If `payment_type IN ('deposit', 'additional_payment')` and `amount > remaining_balance`, aborts with `422 PAYMENT_EXCEEDS_BALANCE` (message includes exact remaining balance).
    4. If `payment_type = 'refund'` and `amount > net_paid`, aborts with `422 REFUND_EXCEEDS_PAID`.
    5. Validates currency matches booking currency (or converts/rejects mismatch with clear error).
    6. Inserts immutable `payments` row (`PAY-NNNN`, `RCP-NNN`), appends `booking_timeline`, notifies Business Owner, writes `audit_logs`, and optionally dispatches a Resend payment receipt email when `sendReceipt = true`.
  - `GET /api/payments/:id` & `GET /api/payments/:id/receipt`: Full payment breakdown (`P73`) + printable structured receipt payload (`RCP-...`, studio info, client, booking, payment ref, balance before/after).
  - `PATCH /api/payments/:id/notes` (`Admin only`): Allows updating *only* descriptive `notes` / `reference_number` with audit trail diff — `amount`, `payment_type`, `booking_id`, and `payment_date` remain immutable once posted (corrections use `refund` + new entry).
- **Verification Gate:**
  - Concurrent payment race test: Two simultaneous `$6,000` payments against a `$10,000` remaining balance -> first succeeds, second fails atomically with `422 PAYMENT_EXCEEDS_BALANCE`.
  - Direct SQL `DELETE FROM payments` fails via immutability trigger.

#### Milestone 4.2 — Unified Calendar API (`P28–P32`) & Dashboards (`P24–P25`)
- **Deliverables (`backend/src/routes/calendar.ts`, `backend/src/routes/dashboard.ts`):**
  - `GET /api/calendar?view=day|week|month&date=YYYY-MM-DD&include=events,tasks`:
    - Converts date window boundaries using `studio_settings.timezone`.
    - Returns role-scoped `events[]` and `tasks[]` within the window, pre-bucketed summary cards (`Assigned Events This Month`, `Scheduled Tasks This Month`, `Weekly Task Deadlines`), and counts (`Events (N)`, `Tasks (N)`).
  - `GET /api/dashboard/admin` (`Admin only`, `P24`): Single-call payload returning all 6 KPIs (`total_clients`, `total_enquiries`, `upcoming_events`, `confirmed_bookings`, `pending_payments`, `outstanding_balances`), `upcoming_events[]`, `recent_activity[]`, and `attention_tasks[]`.
  - `GET /api/dashboard/coordinator` (`P25`): Single-call payload returning `assigned_tasks_total`, `pending_count`, `in_progress_count`, `completed_count`, `upcoming_assigned_events[]` (with coordinator role label), `recent_activity[]`, and `attention_tasks[]` filtered by tab state.
- **Verification Gate:**
  - Timezone boundary test (`23:30 PKT` vs UTC midnight) renders on the exact local calendar date.
  - Dashboard endpoints execute in `< 150ms` on seeded dataset via indexed SQL/views (zero N+1 queries).

#### Milestone 4.3 — Notifications, Supabase Realtime & Trigger.dev Automation (`P63`, `P87`)
- **Deliverables (`backend/src/routes/notifications.ts`, `backend/src/jobs/`):**
  - Enable Supabase Realtime publication (`ALTER PUBLICATION supabase_realtime ADD TABLE notifications`) with RLS policy `recipient_id = auth.uid()` so connected clients receive live badges (`My Tasks [5]`, `3 Unread`) without polling.
  - `GET /api/notifications`: Filter (`all|unread|read`), returns `unread_count` + paginated items; for Coordinators, automatically masks/locks `target_url` (`is_restricted_archive = true`) if linked booking/event was archived or unassigned (`P63` Card #6!).
  - `PATCH /api/notifications/:id/read` (toggle read/unread) & `POST /api/notifications/read-all`.
  - **Trigger.dev v3/v4 Jobs (`backend/src/jobs/`):**
    1. `daily-task-reminders.ts`: Runs on an hourly UTC cron gated by `studio_settings.timezone` (`08:00` local hour); queries staff with `notify_task_reminders = true` and `status = 'active'`, compiles overdue + due-today + due-tomorrow tasks, sends digest via Resend.
    2. `upcoming-shift-reminders.ts`: Scheduled hourly sweep checking `staff_assignments` starting in `24h` (idempotently marked `reminder_24h_sent_at`), sends Resend event briefing email (venue, arrival/teardown time, role, vendor leads).
    3. `async-export-job.ts` (`POST /api/exports/:module`): Generates CSV (Clients, Enquiries/Bookings, Payments Ledger, Tasks, Staff Audit Report) or binary `pdfkit` PDF Receipt/Event Summary (`P54` Print Details), uploads to private `exports` Supabase Storage bucket, returns short-lived signed URL (`15 min`), and emits an in-app notification when complete. Coordinator exports are strictly scoped to authorized records.
- **Verification Gate:**
  - Realtime push verified on task assignment & booking status update.
  - Trigger.dev tasks verified idempotent (re-running hourly sweep never double-emails the same shift).
  - Coordinator requesting payment CSV export receives `403`.

---

### PHASE 5: Security Hardening, QA Penetration Suite & Production Cutover
**Objective:** Validate security boundaries, performance under load, seed realism, disaster recovery, and staging-to-production deployment.

#### Milestone 5.1 — Realistic Studio Seed & Automated Permission-Boundary / Penetration Suite
- **Deliverables (`supabase/seed.sql`, `backend/tests/security/`):**
  - Comprehensive idempotent seed script populating `50+` realistic records matching the Figma design:
    - Staff: Ayesha Khan (`STF-001`, Admin), Hamza Tariq (`STF-004`, Admin), Sana Ahmed (`STF-002`, Coordinator), Bilal Sheikh (`STF-003`, Coordinator), Mahnoor Raza (`STF-005`, Coordinator), Daniyal Mir (`STF-006`, Pending Invite).
    - Clients (`CL-1001`..), Enquiries (`ENQ-2026-419`..), Bookings (`BK-2026-084`..), Events (`EVT-2026-084`..), Vendors (`VND-2026-014`..), Payments (`PAY-2041`..), Tasks (`TSK-1042`..), Notifications, and Gallery items.
  - **Automated Security Regression Suite (Vitest):**
    - IDOR & horizontal privilege escalation tests across every `:id` route (Coordinator A cannot access Coordinator B's exclusive events/clients/tasks).
    - Vertical escalation tests (Coordinator cannot hit Admin routes, mutate `role_tier`, approve `cancelled`/`refunded` bookings, record payments, or view payment ledgers).
    - SQL injection, XSS payload sanitization, oversized body rejection, expired/tampered JWT rejection, and rate-limit enforcement tests.
- **Verification Gate:** 100% pass across unit, integration, concurrency, and RBAC penetration suites in CI.

#### Milestone 5.2 — Performance Tuning, CI/CD & Production Infrastructure Cutover
- **Deliverables:**
  - GitHub Actions CI/CD pipeline: `typecheck` -> `lint` -> `supabase db lint` -> `vitest` (including `RUN_DB_INTEGRATION_TESTS=true` against ephemeral Supabase/Postgres) -> OpenAPI spec drift check (`packages/shared` synced) -> deploy `backend/` & Trigger.dev workers -> apply `supabase db push` to staging/prod.
  - **Mandatory Production Database & Pooling Checklist (from DOCX Section 7.1):**
    - Runtime queries (`Drizzle`) connect via **Supabase Transaction Pooler (`:6543`, `prepare: false`)**; migrations run exclusively via Direct Session connection (`:5432`).
    - Upgrade Supabase project from Free Tier to **Supabase Pro** prior to client demo/launch (prevents 7-day inactivity auto-pause, enables daily automated backups & Point-in-Time Recovery).
    - Configure Sentry alert rules (`>1% 5xx rate`, unhandled RPC failures, Trigger.dev dead-letter failures) + uptime monitoring on `/ready`.
    - Run `EXPLAIN ANALYZE` on `GET /api/dashboard/admin`, `GET /api/calendar`, `GET /api/bookings`, and `GET /api/payments` ensuring index scans on all hot queries.
- **Verification Gate:**
  - Staging sign-off across all 56 screen workflows with zero P0/P1 defects; PITR/backup restore dry run documented; OpenAPI contract published for `frontend/`.

---

## 4. Complete API & Security Matrix Summary

| Route Group | Primary Endpoints | Auth / Role | Key Protections |
| :--- | :--- | :--- | :--- |
| **Public & Gallery** | `POST /api/public/enquiries`, `GET /api/public/gallery`, `POST /api/gallery`, `POST /api/gallery/upload-url`, `PATCH /api/gallery/:id`, `DELETE /api/gallery/:id` | Public / **Admin** (mutations) | `UpstashRedisRateLimiter` (`RATE_LIMIT_REDIS_URL`) + in-memory fallback, honeypot, Turnstile verification, idempotency |
| **Auth** | `GET /api/auth/me`, `POST /api/auth/forgot-password`, `POST /api/auth/complete-first-login`, `GET /api/auth/invite/:token`, `POST /api/auth/accept-invite`, `POST /api/auth/session/logout-all` | Mixed | Anti-enumeration, SHA-256 single-use invite token, strong password policy |
| **Staff** | `GET/POST /api/staff`, `GET/PATCH /api/staff/:id`, `POST /api/staff/:id/resend-invite` | **Admin only** | Session revocation on suspend, last-admin guard, audit log |
| **Settings & Audit** | `GET/PATCH /api/settings/me`, `POST /api/settings/me/avatar-upload-url`, `POST /api/settings/me/change-password`, `GET/PATCH /api/settings/studio`, `GET /api/audit-logs` | Self / **Admin** (studio & audit) | Allowlisted profile fields (`role_tier` immutable), current password check |
| **Clients** | `GET/POST /api/clients`, `GET/PATCH/DELETE /api/clients/:id` | Admin / Scoped Coord (read + notes) | RLS client scope, optimistic concurrency, tiered financial redaction + `financialOverviewByCurrency` |
| **Enquiries** | `GET/POST /api/enquiries`, `PATCH/DELETE /api/enquiries/:id`, `POST /api/enquiries/:id/convert` | Admin / Scoped Coord | Atomic conversion RPC (`client` + `booking` + `timeline`), idempotency |
| **Bookings** | `GET /api/bookings`, `GET/PATCH /api/bookings/:id`, `PATCH /api/bookings/:id/status`, `POST /api/bookings/:id/notes`, `PATCH /api/bookings/:id/readiness` | Admin / Scoped Coord | Role-gated status transitions (`ready_for_setup`/`in_progress` only for Coord), `sendBookingStatusEmail` |
| **Events** | `GET/POST /api/events`, `GET/PATCH/DELETE /api/events/:id`, `POST/DELETE /api/events/:id/staff`, `POST/PATCH/DELETE /api/events/:id/vendors` | Admin / Scoped Coord | `create_event_with_links` RPC, **GiST hard-reject overlap check**, client-booking match |
| **Vendors** | `GET/POST /api/vendors`, `GET/PATCH/DELETE /api/vendors/:id`, `POST /api/vendors/:id/events` | Admin / Scoped Coord (read) | Duplicate link guard, soft delete retention |
| **Payments** | `GET /api/payments/summary`, `GET/POST /api/payments`, `GET /api/payments/:id`, `GET /api/payments/:id/receipt`, `PATCH /api/payments/:id/notes` | **Admin only** | Immutable append-only ledger, `FOR UPDATE` overpayment/refund guard, optional `sendReceipt` |
| **Tasks** | `GET/POST /api/tasks`, `GET/PATCH/DELETE /api/tasks/:id`, `PATCH /api/tasks/:id/status` | Admin / Assigned Coord | Dynamic `is_overdue`, Coord restricted to `status` + `note` + checklist |
| **Calendar & Dashboards** | `GET /api/calendar`, `GET /api/dashboard/admin`, `GET /api/dashboard/coordinator` | Role-scoped | Studio timezone bucketing, single-roundtrip composite DTOs |
| **Notifications & Exports** | `GET /api/notifications`, `PATCH /api/notifications/:id/read`, `POST /api/notifications/read-all`, `POST /api/exports/:module` | Self / Admin (exports) | Realtime RLS (`recipient_id = auth.uid()`), archive PII redaction, signed URLs |

---

## 5. Environment & Secrets Checklist

| Variable | Scope | Usage & Security Notes |
| :--- | :--- | :--- |
| `SUPABASE_URL` | `backend/`, `frontend/` | Public Supabase project URL |
| `SUPABASE_ANON_KEY` | `backend/`, `frontend/` | Used for per-request JWT-scoped RLS client |
| `SUPABASE_SERVICE_ROLE_KEY` | `backend/` **SERVER ONLY** | Used exclusively for Admin user creation/revocation, invite token checks, and public enquiry insert; **never** exposed to `frontend/` |
| `DATABASE_URL` | `backend/` **SERVER ONLY** | Supabase Transaction Pooler (`:6543`) for Drizzle runtime queries |
| `DIRECT_DATABASE_URL` | CI / Local CLI **ONLY** | Direct Postgres (`:5432`) exclusively for schema migrations |
| `RESEND_API_KEY` | `backend/`, Trigger.dev | Transactional emails & digests |
| `TRIGGER_SECRET_KEY` | `backend/`, Trigger.dev | Background jobs authentication |
| `SENTRY_DSN` | `backend/`, `frontend/` | Error & trace monitoring with PII scrubbing enabled |
| `FRONTEND_ORIGIN` | `backend/` | Strict CORS origin allowlist |
| `INVITE_TOKEN_SECRET` | `backend/` | Optional HMAC pepper for `staff_invitations` token hashing |

---

## 6. Exact State Machines & Transition Guards

### 6.1 Booking Lifecycle State Machine (`booking_lifecycle_status`)

| Current Status | Allowed Next Statuses | Permitted Role(s) | Guard / Side Effect |
| :--- | :--- | :--- | :--- |
| `new_enquiry` | `awaiting_response`, `proposal_sent`, `cancelled`, `archived` | Admin, Assigned Coordinator (`awaiting_response`, `proposal_sent` only) | Logs `booking_timeline`; `cancelled`/`archived` is **Admin only** |
| `awaiting_response` | `proposal_sent`, `awaiting_deposit`, `cancelled`, `archived` | Admin, Assigned Coordinator (`proposal_sent` only) | Admin required for `awaiting_deposit`/`cancelled` |
| `proposal_sent` | `awaiting_deposit`, `confirmed`, `cancelled`, `archived` | Admin | Confirming requires Admin authorization |
| `awaiting_deposit` | `confirmed`, `cancelled`, `archived` | Admin | Optional check/warning if `net_paid == 0` on `confirmed` |
| `confirmed` | `ready_for_setup`, `in_progress`, `cancelled`, `refunded`, `archived` | Admin (all), Assigned Coordinator (`ready_for_setup`, `in_progress` only) | Matches `P55`: Coordinator advances operational readiness only |
| `ready_for_setup` | `in_progress`, `completed`, `cancelled`, `refunded` | Admin (all), Assigned Coordinator (`in_progress` only) | `booking_timeline` + notification to lead & owner |
| `in_progress` | `completed`, `cancelled`, `refunded` | Admin | Only Admin completes or cancels live execution |
| `completed` | `archived`, `refunded` | Admin | Terminal operational state; post-event refund allowed via ledger |
| `cancelled` | `refunded`, `archived` | Admin | Terminal unless refund adjustment recorded |
| `refunded` | `archived` | Admin | Requires `net_paid >= 0` invariant |
| `archived` | *(terminal)* | Admin | Coordinators lose open-link access (`P63` restricted archive lock) |

### 6.2 Task Lifecycle State Machine (`task_status`)
- **Stored Enum:** `pending` (UI displays `Pending` / `Not started`), `in_progress`, `completed`.
- **Computed Urgency Fields (Never Stored as Enum):**
  - `is_overdue`: `due_at < now() AND status <> 'completed'`
  - `is_due_soon`: `due_at >= now() AND due_at <= now() + interval '48 hours' AND status <> 'completed'`
- **Transitions:**
  - `Admin`: Any transition among `pending <-> in_progress <-> completed` + reassignment + priority/due-date changes.
  - `Assigned Coordinator`: `pending -> in_progress -> completed` (and `in_progress -> pending` / `completed -> in_progress` with mandatory or optional note logged in `task_logs`), blocked from mutating `priority`, `due_at`, or `assigned_to`.

### 6.3 Staff Account Lifecycle (`staff_account_status`)
- `pending_invite` -> `active` (via `POST /api/auth/accept-invite` inside token TTL)
- `active` <-> `suspended` (Admin only; immediately triggers `supabase.auth.admin.signOut(id, 'global')`)
- `active` / `suspended` -> `archived` (Admin soft-retire; sets `deleted_at`, preserves historical assignments, payments, and `audit_logs`, rejects last active Admin)

---

## 7. Canonical Error Code Catalog & Response Envelope

All API errors follow one deterministic JSON schema exported from `@elegans/shared`:

```json
{
  "error": {
    "code": "STAFF_SHIFT_OVERLAP",
    "message": "Sana Ahmed is already assigned to EVT-2026-084 (19 Dec 2026, 18:30–23:30 PKT).",
    "requestId": "req_01J...",
    "fieldErrors": {
      "staff_ids": ["Overlaps with EVT-2026-084"]
    },
    "details": {
      "conflictingEventCode": "EVT-2026-084"
    }
  }
}
```

| HTTP | `error.code` | Trigger Scenario |
| :--- | :--- | :--- |
| `400` | `INVALID_JSON` / `INVALID_IDEMPOTENCY_KEY` | Malformed request body or missing/malformed header |
| `401` | `UNAUTHENTICATED` / `TOKEN_EXPIRED` / `INVALID_CREDENTIALS` | Missing/invalid JWT or wrong `current_password` on change-password |
| `403` | `FORBIDDEN_ROLE` / `FORBIDDEN_SCOPE` / `ADMIN_AUTHORIZATION_REQUIRED` | Coordinator hits Admin route, unassigned record, or restricted status (`Cancelled`/`Refunded`/`Archived`) |
| `403` | `PASSWORD_CHANGE_REQUIRED` | User with `must_change_password = true` attempts any endpoint other than `/api/auth/me` or `/complete-first-login` |
| `403` | `ACCOUNT_INACTIVE` | User status is `suspended`, `archived`, or `pending_invite` |
| `404` | `RESOURCE_NOT_FOUND` | Non-existent UUID or soft-deleted record (also returned when RLS hides unassigned record to prevent ID probing) |
| `409` | `STAFF_SHIFT_OVERLAP` | Concurrent or direct assignment violates GiST shift-overlap constraint |
| `409` | `STALE_RECORD` | `expected_updated_at` mismatch during concurrent edits (`Edit Client`, `Edit Booking`, `Edit Event`) |
| `409` | `IDEMPOTENCY_CONFLICT` | Same `Idempotency-Key` reused with a different payload hash |
| `409` | `LAST_ADMIN_PROTECTED` / `CLIENT_HAS_ACTIVE_BOOKINGS` / `VENDOR_ALREADY_LINKED` | Referential or safety invariant violation |
| `410` | `INVITE_EXPIRED` / `INVITE_ALREADY_USED` / `INVITE_REVOKED` | Powers `PREVIEW EXPIRED LINK` UI (`P22`) |
| `422` | `VALIDATION_ERROR` | Zod validation failure with per-field `fieldErrors` |
| `422` | `PAYMENT_EXCEEDS_BALANCE` / `REFUND_EXCEEDS_PAID` | Manual ledger overpayment or invalid refund amount |
| `429` | `RATE_LIMIT_EXCEEDED` | Burst limit triggered (`Retry-After` header included) |
| `500` | `INTERNAL_ERROR` | Unhandled server failure (sanitized message + `requestId`, full trace sent to Sentry) |

---

## 8. Supabase Storage Buckets, Upload Security & Storage RLS

| Bucket | Visibility | Path Convention | Limits & Validation | Storage RLS Policy |
| :--- | :--- | :--- | :--- | :--- |
| `avatars` | Signed / Authenticated read | `{staff_user_id}/avatar.{ext}` | Max `2 MB`; `image/jpeg`, `image/png`, `image/webp` | Owner can `INSERT`/`UPDATE`/`DELETE` only under `auth.uid()/*`; active staff can `SELECT` |
| `public-gallery` | Public CDN read | `gallery/{category}/{uuid}.{ext}` | Max `8 MB`; `image/jpeg`, `image/png`, `image/webp` | Public `SELECT`; **Admin only** `INSERT`/`UPDATE`/`DELETE` |
| `exports` | Private (signed URL `15m`) | `exports/{staff_user_id}/{job_id}.{csv\|pdf}` | Max `25 MB`; `text/csv`, `application/pdf` | Generated via Trigger.dev using service role; `SELECT` via signed URL generated only for requesting `staff_user_id` |

- **Upload Protocol:** Frontend requests `POST /api/.../upload-url`, Hono validates file extension + size + role permission and returns a short-lived (`5 min`) Supabase signed upload URL. Binary file bytes never traverse the Hono Node process.

---

## 9. Rate Limiting, Idempotency & Soft-Delete Retention

### 9.1 Rate Limiting Policy
| Endpoint Group | Key Strategy | Limit | Action on Breach |
| :--- | :--- | :--- | :--- |
| `POST /api/public/enquiries` | `IP` + normalized `email` | `5 req / 15 min` (IP), `3 req / hour` (email) | `429` + `Retry-After`; silent `202` drop if hidden honeypot field populated |
| `POST /api/auth/forgot-password` | `IP` + normalized `email` | `5 req / 15 min` | `429` (never confirm whether email exists) |
| `GET /api/auth/invite/:token`, `accept-invite` | `IP` | `10 req / 15 min` | `429` |
| `POST /api/exports/:module` | `user_id` | `10 req / hour` | `429` |
| Authenticated general API | `user_id` | `120 req / min` | `429` |

### 9.2 Idempotency Lifecycle (`idempotency_keys`)
1. Client sends `Idempotency-Key: <uuid-v4>` on `POST /api/public/enquiries`, `POST /api/enquiries/:id/convert`, `POST /api/events`, and `POST /api/payments`.
2. Backend computes `SHA-256(canonicalJson(body))` and checks `(key, actor_id, route)`.
3. **If unseen:** Acquires lock row (`status = 'in_progress'`), runs transaction, stores `(response_status, response_body, expires_at = now() + 24h)`.
4. **If completed with identical hash:** Immediately replays cached `(response_status, response_body)` with `X-Idempotency-Replayed: true`.
5. **If same key reused with different payload hash:** Rejects with `409 IDEMPOTENCY_CONFLICT`.
6. **Cleanup:** Daily Trigger.dev sweep deletes rows where `expires_at < now()`.

### 9.3 Soft-Delete Retention Policy
- `staff_profiles`, `clients`, `enquiries`, `bookings`, `events`, `vendors`, `tasks` use `deleted_at timestamptz NULL`.
- All read queries include `WHERE deleted_at IS NULL` by default.
- Soft-deleting a Client or Staff member **never** deletes linked `bookings`, `payments`, or `audit_logs`, preserving historical revenue reporting and audit compliance.

---

## 10. Seed Data Matrix & Critical End-to-End Verification Scenarios

### 10.1 Mandatory Seed Fixtures (`supabase/seed.sql`)
- **Studio Settings:** `Élégans Studio v2.4`, `Karachi · Luxury Events`, default currency `PKR` (plus sample `USD` corporate bookings to exercise multi-currency display), timezone `Asia/Karachi`.
- **Staff (`6` accounts):** Ayesha Khan (`STF-001`, Admin), Hamza Tariq (`STF-004`, Admin), Sana Ahmed (`STF-002`, Coordinator), Bilal Sheikh (`STF-003`, Coordinator), Mahnoor Raza (`STF-005`, Coordinator), Daniyal Mir (`STF-006`, `pending_invite`).
- **Domain Volume (`50+` records total):** `10` Clients (`CL-1001`..), `8` Enquiries/Bookings spanning all lifecycle stages (`BK-2026-084`, `ENQ-2026-419`, etc.), `8` Events (`EVT-2026-084`, `EV-2026-089`..), `6` Vendors (`VND-2026-014`..), `12` Manual Payments (`PAY-2041`..), `12` Tasks (`TSK-1042`, `TSK-304`..), `10` Notifications (including 1 restricted archive notification), and `6` Published Gallery Items.

### 10.2 Mandatory End-to-End Test Scenarios
1. **Public Enquiry -> Conversion -> Event -> Payment Flow:** Public visitor submits `POST /api/public/enquiries` -> Admin receives notification & email -> Admin converts `ENQ` to `BK` -> Admin runs `Create Event` wizard (`POST /api/events`) linking booking, 2 staff, 2 vendors, 3 tasks -> Admin records Deposit & Additional Payment (`POST /api/payments`) -> Overpayment fails with `422` -> Refund entry updates remaining balance.
2. **Coordinator Isolation & Financial Redaction:** Sana logs in -> receives only her assigned Events (`P47`), Bookings (`P41`), derived Clients (`P39`), and Tasks (`P58`) -> `payments` ledger returns `403` -> attempting `Cancelled` booking status returns `403` -> attempting priority escalation on `TSK-304` returns `403`.
3. **Double-Booking Concurrency Stress Test:** 10 concurrent `POST /api/events/:id/staff` requests targeting overlapping slots -> `1` succeeds, `9` fail deterministically with `409 STAFF_SHIFT_OVERLAP`.
4. **Account Suspension & Forced Password Reset:** Admin creates user via `Set Initial Password` (`must_change_password = true`) -> user blocked from `/api/events` until `/complete-first-login` completes -> Admin suspends user -> active JWT immediately rejected with `403 ACCOUNT_INACTIVE`.

---

## 11. Migration, Rollback & Disaster Recovery Runbook

1. **Zero-Downtime Migration Discipline:**
   - Every schema change lives in sequential timestamped files under `supabase/migrations/`.
   - Use **expand-and-contract** for breaking changes (add nullable column -> backfill -> switch code -> add `NOT NULL` constraint in subsequent migration).
   - Never modify already-applied production migration files; always push forward compensating migrations.
   - CI enforces a custom check blocking `.match(` on any Supabase client call containing known enum field names (`status`, `role_tier`, `priority`, `payment_type`, `payment_method`, `service_category`, `currency`).
2. **Database Connection Hygiene:**
   - Runtime (`backend/` Hono + Trigger.dev): `DATABASE_URL` via Supabase **Transaction Pooler (`:6543`)** with `max: 10` connections per instance and prepared statements disabled (`prepare: false`).
   - Migrations & `supabase db push`: `DIRECT_DATABASE_URL` via **Session/Direct connection (`:5432`)**.
3. **Production Uptime & Recovery:**
   - **Supabase Pro Plan** active before staging demo / production launch (eliminates 7-day free-tier pause, enables daily backups & Point-in-Time Recovery).
   - Quarterly restore drill: restore latest snapshot into an isolated scratch Supabase branch, run row-count + `booking_financial_summary` checksum verification.
   - Secret rotation schedule (90 days): `INVITE_TOKEN_SECRET`, `RESEND_API_KEY`, `TRIGGER_SECRET_KEY`, and `SUPABASE_SERVICE_ROLE_KEY` rotated without downtime via staggered deploy.
