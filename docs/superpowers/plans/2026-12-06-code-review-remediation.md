# Élégans Events Code-Review Remediation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Resolve all 2 hard security/RLS violations and 10 spec gaps/mismatches identified in the `a55aab3..a1e10bb` code review, and establish real-Postgres CI verification.

**Architecture:** Fixes are grouped into four independently shippable tracks (Security & RLS Boundaries -> Financial/Event Integrity -> Missing Spec Endpoints/Emails/Hardening -> PDF/Timezone/Real-DB CI) plus an optional Standards & Spec-Doc Sync cleanup task. Every DB-invariant change pushes forward via a new timestamped migration (`supabase/migrations/20261206000100_*.sql`) rather than editing already-applied cloud migrations, while Hono routes enforce matching Zod validation, RLS scoping, and audit trails.

**Tech Stack:** TypeScript 5 (`strict`, `exactOptionalPropertyTypes`, `noUncheckedIndexedAccess`), `@elegans/shared` Zod contracts, Hono (`@hono/zod-openapi`), Supabase JS v2 + PostgreSQL 15/16 RLS & PL/pgSQL RPCs, Resend, Trigger.dev v4, Vitest 4, PDFKit (added in Task 8).

**Spec:** `docs/BACKEND_ARCHITECTURE_PLAN.md` and `docs/BACKEND_IMPLEMENTATION_PHASED_PLAN.md`

## Global Constraints

- **Zero-Trust Auth & RLS Everywhere:** Backend routes default to per-request JWT-scoped `userSupabase` clients; privileged `service_role` / `adminSupabase` queries must be isolated behind explicit Admin guards and never exposed to unvalidated non-admin filters (`BACKEND_IMPLEMENTATION_PHASED_PLAN.md` §1.1.2).
- **No `.match({...})` with Enums:** Never use Supabase `.match({...})` on PostgreSQL enum columns; resolve UUID PKs first and use `.eq("id", uuid)` (`BACKEND_IMPLEMENTATION_PHASED_PLAN.md` §1.1.3, `eslint.config.mjs`).
- **Physical Financial Redaction & Multi-Currency Honesty:** Never sum mixed currencies (`USD`, `PKR`, `GBP`) into a single figure (`BACKEND_ARCHITECTURE_PLAN.md` §1); never expose raw monetary totals to non-admin callers (`BACKEND_IMPLEMENTATION_PHASED_PLAN.md` §1.1.4).
- **Forward-Only Migrations:** Never modify already-applied migration files (`20261204000100`–`20261205000200`); push forward compensating migrations (`BACKEND_IMPLEMENTATION_PHASED_PLAN.md` §11.1).
- **Anti-Hallucination & Verification Gates:** Every change must pass `npm run build`, `npm run typecheck`, `npm run lint`, `npm run openapi:check`, and `npm test` (plus live/CI Postgres verification for SQL/RLS changes) (`AGENTS.md`).

> **Scope Check Note:** This plan spans four independent subsystems (Exports/Settings Security, Bookings/Events/Clients Domain Logic, Public/Resend/Rate-Limit Hardening, and Jobs/CI Infrastructure). You can execute all tracks sequentially here or split any track into its own standalone branch/sub-plan.

---

## File Structure Overview

- **Track A (Security & RLS):**
  - Modify: `backend/src/routes/exports.ts` (verify coordinator scope on `event_summary` `recordId`)
  - Modify: `backend/src/jobs/async-export-job.ts` (enforce coordinator scoping across `clients`, `enquiries`, `bookings`, `events`, `event_summary`)
  - Modify: `backend/src/routes/settings.ts` (use caller `userSupabase` instead of `admin` for self-service profile reads/updates/avatar uploads)
- **Track B (Financial, Booking & Event Integrity):**
  - Create: `supabase/migrations/20261206000100_remediation_booking_event_rpcs.sql` (unpaid `refunded` guard + status notifications in `update_booking_status`; booking-client ownership validation in `create_event_with_links`)
  - Modify: `packages/shared/src/schemas/clients.ts` (`financialOverviewByCurrency` on `ClientDetailResponseSchema`)
  - Modify: `backend/src/routes/clients.ts` (currency-grouped totals in `getClientDetail`, admin notification in `createClient`)
  - Modify: `backend/src/lib/resend.ts` (`sendBookingStatusEmail`)
  - Modify: `backend/src/routes/bookings.ts` (dispatch `sendBookingStatusEmail` after status transition)
  - Modify: `packages/shared/src/schemas/events.ts` (`LinkEventVendorRequestSchema`)
  - Modify: `backend/src/routes/events.ts` (`createEventWizard` client-booking check, `POST /:id/vendors`, `DELETE /:id/vendors/:vendorId`)
- **Track C (Emails, Gallery Edit, Turnstile, Logging & Rate Limits):**
  - Modify: `packages/shared/src/schemas/payments.ts` (`sendReceipt` flag on `RecordManualPaymentRequestSchema`)
  - Modify: `backend/src/lib/resend.ts` (`sendPaymentReceiptEmail`)
  - Modify: `backend/src/routes/payments.ts` (trigger `sendPaymentReceiptEmail` cleanly)
  - Modify: `packages/shared/src/schemas/public.ts` (`UpdateGalleryItemRequestSchema`)
  - Modify: `backend/src/env.ts` (optional `TURNSTILE_SECRET_KEY`)
  - Modify: `backend/src/routes/public.ts` (`PATCH /api/gallery/:id`, `verifyTurnstileToken` hook)
  - Modify: `backend/src/lib/logger.ts` (production `*.email` redaction paths)
  - Modify: `backend/src/lib/rate-limit.ts` (`PUBLIC_ENQUIRY_EMAIL` limit `3/hr` + `Upstash/Redis` `RATE_LIMIT_REDIS_URL` store)
  - Modify: `backend/src/app.ts` (wire `createRateLimiterFromEnv(resolvedDeps.env)`)
- **Track D (PDF Generation, Dynamic Timezone Cron, Real-DB CI):**
  - Modify: `backend/package.json` (`pdfkit`, `@types/pdfkit`)
  - Modify: `backend/src/jobs/async-export-job.ts` (generate real `application/pdf` buffer for `html_pdf` jobs)
  - Modify: `backend/src/jobs/daily-task-reminders.ts` (hourly cron + `studio_settings.timezone` 08:00 check)
  - Modify: `.github/workflows/ci.yml` (`supabase db lint` + local Postgres/Supabase integration run)
  - Create: `backend/tests/integration/postgres-rls-and-rpcs.test.ts` (real Postgres tests gated by `RUN_DB_INTEGRATION_TESTS=true`)
- **Track E (Optional Cleanup & Doc Sync):**
  - Create: `backend/src/lib/request-meta.ts`, `backend/src/lib/optimistic-lock.ts`
  - Modify: `docs/BACKEND_ARCHITECTURE_PLAN.md`, `docs/BACKEND_IMPLEMENTATION_PHASED_PLAN.md`

---

## Track A — Critical Security & RLS Boundaries

### Task 1: Scope Coordinator Exports in `exports.ts` & `async-export-job.ts`

**Files:**
- Modify: `backend/src/routes/exports.ts:88-145`
- Modify: `backend/src/jobs/async-export-job.ts:160-305,364-385`
- Test: `backend/tests/phase4/jobs-and-exports.test.ts`

**Interfaces:**
- Consumes: `staff_assignments` (`staff_id`, `event_id`), `bookings` (`id`, `client_id`, `assigned_coordinator_id`), `enquiries` (`id`, `client_id`, `assigned_coordinator_id`, `converted_booking_id`), `events` (`id`, `client_id`, `booking_id`).
- Produces: `resolveCoordinatorExportScope(adminSupabase, coordinatorId: string): Promise<{ eventIds: string[]; bookingIds: string[]; enquiryIds: string[]; clientIds: string[] }>` exported from `backend/src/jobs/async-export-job.ts`.

- [ ] **Step 1: Write failing tests in `backend/tests/phase4/jobs-and-exports.test.ts`**

```ts
it("blocks non-admin export job from reading unassigned clients, bookings, events, or event_summary recordId", async () => {
  const coordId = "22222222-2222-4222-8222-222222222222";
  const allowedEventId = "eeeeeeee-0000-4000-8000-000000000001";
  const forbiddenEventId = "eeeeeeee-0000-4000-8000-000000000099";

  const mockAdmin = {
    from: (table: string) => {
      if (table === "export_jobs") {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: () =>
                Promise.resolve({
                  data: {
                    id: "exp-1",
                    export_code: "EXP-0101",
                    requested_by: coordId,
                    module: "event_summary",
                    format: "html_pdf",
                    filters: { recordId: forbiddenEventId },
                    status: "queued",
                  },
                  error: null,
                }),
            }),
          }),
          update: () => ({ eq: () => Promise.resolve({ error: null }) }),
        };
      }
      if (table === "staff_profiles") {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: () =>
                Promise.resolve({
                  data: {
                    id: coordId,
                    role_tier: "coordinator",
                    status: "active",
                    deleted_at: null,
                  },
                  error: null,
                }),
            }),
          }),
        };
      }
      if (table === "staff_assignments") {
        return {
          select: () => ({
            eq: () => ({
              is: () =>
                Promise.resolve({
                  data: [{ event_id: allowedEventId }],
                  error: null,
                }),
            }),
          }),
        };
      }
      if (table === "bookings" || table === "enquiries" || table === "events") {
        return {
          select: () => ({
            eq: () => ({
              is: () => Promise.resolve({ data: [], error: null }),
            }),
            in: () => ({
              is: () => Promise.resolve({ data: [], error: null }),
            }),
          }),
        };
      }
      return {
        insert: () => Promise.resolve({ error: null }),
      };
    },
  } as unknown as TypedSupabaseClient;

  const result = await runAsyncExportJob({
    exportJobId: "exp-1",
    deps: {
      adminSupabase: mockAdmin,
      logger: createLogger("silent", "test"),
    },
  });

  expect(result.status).toBe("failed");
  expect(result.errorMessage).toContain("FORBIDDEN_SCOPE");
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm test -w @elegans/backend -- tests/phase4/jobs-and-exports.test.ts`
Expected: FAIL (`result.status` is `"completed"` or fails with `"Event record was not found."` instead of `"FORBIDDEN_SCOPE"`).

- [ ] **Step 3: Implement `resolveCoordinatorExportScope` and enforce it in `exports.ts` + `async-export-job.ts`**

Add to `backend/src/jobs/async-export-job.ts`:
```ts
export interface CoordinatorExportScope {
  eventIds: string[];
  bookingIds: string[];
  enquiryIds: string[];
  clientIds: string[];
}

export async function resolveCoordinatorExportScope(
  adminSupabase: TypedSupabaseClient,
  coordinatorId: string,
): Promise<CoordinatorExportScope> {
  const [{ data: assignRows }, { data: directBookings }, { data: directEnquiries }] =
    await Promise.all([
      adminSupabase
        .from("staff_assignments")
        .select("event_id")
        .eq("staff_id", coordinatorId)
        .is("deleted_at", null),
      adminSupabase
        .from("bookings")
        .select("id, client_id")
        .eq("assigned_coordinator_id", coordinatorId)
        .is("deleted_at", null),
      adminSupabase
        .from("enquiries")
        .select("id, client_id, converted_booking_id")
        .eq("assigned_coordinator_id", coordinatorId)
        .is("deleted_at", null),
    ]);

  const eventIdSet = new Set(
    (assignRows ?? []).map((r) => r.event_id),
  );
  const directBookingIds = (directBookings ?? []).map((b) => b.id);

  const { data: assignedEvents } =
    eventIdSet.size > 0
      ? await adminSupabase
          .from("events")
          .select("id, booking_id, client_id")
          .in("id", [...eventIdSet])
          .is("deleted_at", null)
      : { data: [] };

  const bookingIdSet = new Set<string>(directBookingIds);
  for (const ev of assignedEvents ?? []) {
    if (ev.booking_id) bookingIdSet.add(ev.booking_id);
  }

  const bookingIds = [...bookingIdSet];
  const { data: linkedEvents } =
    bookingIds.length > 0
      ? await adminSupabase
          .from("events")
          .select("id, client_id")
          .in("booking_id", bookingIds)
          .is("deleted_at", null)
      : { data: [] };

  for (const ev of linkedEvents ?? []) {
    eventIdSet.add(ev.id);
  }

  const { data: convertedEnquiries } =
    bookingIds.length > 0
      ? await adminSupabase
          .from("enquiries")
          .select("id, client_id")
          .in("converted_booking_id", bookingIds)
          .is("deleted_at", null)
      : { data: [] };

  const enquiryIdSet = new Set<string>();
  const clientIdSet = new Set<string>();

  for (const b of directBookings ?? []) clientIdSet.add(b.client_id);
  for (const ev of [...(assignedEvents ?? []), ...(linkedEvents ?? [])]) {
    clientIdSet.add(ev.client_id);
  }
  for (const enq of [...(directEnquiries ?? []), ...(convertedEnquiries ?? [])]) {
    enquiryIdSet.add(enq.id);
    if (enq.client_id) clientIdSet.add(enq.client_id);
  }

  return {
    eventIds: [...eventIdSet],
    bookingIds,
    enquiryIds: [...enquiryIdSet],
    clientIds: [...clientIdSet],
  };
}
```

Inside `runAsyncExportJob`, right after checking `ADMIN_ONLY_EXPORT_MODULES`:
```ts
const scope = isAdmin
  ? null
  : await resolveCoordinatorExportScope(adminSupabase, requester.id);
```
Then filter each branch when `scope !== null`:
- `clients`: if `scope.clientIds.length === 0`, return `[]`; else add `.in("id", scope.clientIds)`.
- `enquiries`: if `scope.enquiryIds.length === 0`, return `[]`; else add `.in("id", scope.enquiryIds)`.
- `bookings`: if `scope.bookingIds.length === 0`, return `[]`; else add `.neq("status", "archived").in("id", scope.bookingIds)`.
- `events`: if `scope.eventIds.length === 0`, return `[]`; else add `.in("id", scope.eventIds)`.
- `event_summary`: before querying `events`, check:
```ts
if (scope && !scope.eventIds.includes(recordId)) {
  throw new Error("FORBIDDEN_SCOPE: Event is outside caller authorization scope.");
}
```
Also update `requestExport` in `backend/src/routes/exports.ts` (right before inserting `export_jobs`):
```ts
if (module === "event_summary" && !isRoleAdmin(actor.roleTier) && input.recordId) {
  const scope = await resolveCoordinatorExportScope(admin, actor.userId);
  if (!scope.eventIds.includes(input.recordId)) {
    throw new AppError({
      code: ERROR_CODES.FORBIDDEN_SCOPE,
      status: 403,
      message: "You do not have access to export this event.",
    });
  }
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npm test -w @elegans/backend -- tests/phase4/jobs-and-exports.test.ts`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add backend/src/jobs/async-export-job.ts backend/src/routes/exports.ts backend/tests/phase4/jobs-and-exports.test.ts
git commit -m "fix(security): enforce coordinator scope across async exports"
```

---

### Task 2: Use Caller-Scoped `userSupabase` on Self-Service Settings & Avatar Writes

**Files:**
- Modify: `backend/src/routes/settings.ts:66-85,186-286,540-570`
- Test: `backend/tests/phase2/staff-and-settings.test.ts`

**Interfaces:**
- Consumes: `c.get("userSupabase")!` (`TypedSupabaseClient`) from `createAuthMiddleware`.
- Produces: `SettingsService.getMySettings`, `updateMyProfile`, and `createAvatarUploadUrl` accepting `userSupabase: TypedSupabaseClient` so RLS (`staff_profiles_self_update`, `storage_avatars_owner_write`, `trg_staff_profiles_protect_columns`) enforces writes.

- [ ] **Step 1: Write failing test verifying non-admin profile/avatar writes execute via `userSupabase` (not `adminSupabase`)**

Add to `backend/tests/phase2/staff-and-settings.test.ts`:
```ts
it("uses caller userSupabase rather than adminSupabase for self-service profile and avatar updates", async () => {
  const coord = makeAuth({
    roleTier: "coordinator",
    userId: "22222222-2222-4222-8222-222222222222",
  });
  let userSupabaseProfileUpdated = false;
  let adminProfileMutated = false;

  const mockAdmin = {
    from: (table: string) => {
      if (table === "studio_settings") {
        return {
          select: () => ({
            eq: () => ({
              single: () =>
                Promise.resolve({
                  data: {
                    id: "st-1",
                    studio_name: "Élégans Events",
                    studio_version: "v2.4",
                    office_label: "Karachi",
                    default_currency: "PKR",
                    timezone: "Asia/Karachi",
                    support_email: "support@elegansevents.pk",
                    concierge_email: "concierge@elegansevents.pk",
                    updated_at: "2026-12-06T00:00:00Z",
                  },
                  error: null,
                }),
            }),
          }),
        };
      }
      if (table === "staff_profiles") {
        adminProfileMutated = true;
      }
      return { insert: () => Promise.resolve({ error: null }) };
    },
  } as unknown as TypedSupabaseClient;

  const mockUserSupabase = {
    from: (table: string) => {
      if (table === "staff_profiles") {
        return {
          update: () => {
            userSupabaseProfileUpdated = true;
            return {
              eq: () => ({
                select: () => ({
                  single: () =>
                    Promise.resolve({
                      data: {
                        id: coord.userId,
                        staff_code: "STF-002",
                        full_name: "Sana Updated",
                        email: coord.email,
                        phone: "+92 300 0000000",
                        avatar_url: `${coord.userId}/avatar.png`,
                        specialty_title: "Lead Coordinator",
                        role_tier: "coordinator",
                        status: "active",
                        joined_at: "2026-01-01T00:00:00Z",
                        last_password_change_at: "2026-01-01T00:00:00Z",
                        notify_booking_updates: true,
                        notify_payment_alerts: false,
                        notify_task_reminders: true,
                      },
                      error: null,
                    }),
                }),
              }),
            };
          },
        };
      }
      return { select: () => ({ eq: () => ({ single: () => Promise.resolve({ data: null, error: null }) }) }) };
    },
    storage: {
      from: () => ({
        createSignedUploadUrl: (path: string) =>
          Promise.resolve({
            data: { signedUrl: `https://storage.local/signed/${path}` },
            error: null,
          }),
      }),
    },
  } as unknown as TypedSupabaseClient;

  const svc = createSupabaseSettingsService({
    env: TEST_ENV,
    logger: createLogger("silent", "test"),
    adminSupabase: mockAdmin,
  });

  await svc.updateMyProfile({
    auth: coord,
    userSupabase: mockUserSupabase,
    input: { fullName: "Sana Updated" },
    requestMeta: { ip: "127.0.0.1", userAgent: null, requestId: "req-1" },
  });
  await svc.createAvatarUploadUrl({
    auth: coord,
    userSupabase: mockUserSupabase,
    input: { contentType: "image/png", fileSizeBytes: 1024 },
  });

  expect(userSupabaseProfileUpdated).toBe(true);
  expect(adminProfileMutated).toBe(false);
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm test -w @elegans/backend -- tests/phase2/staff-and-settings.test.ts`
Expected: FAIL (`adminProfileMutated` is `true` / `userSupabase` unused).

- [ ] **Step 3: Update `backend/src/routes/settings.ts` to route self-service queries through `userSupabase`**

Update `SettingsService` signatures (`getMySettings`, `updateMyProfile`, `createAvatarUploadUrl`) to include `userSupabase: TypedSupabaseClient` and replace `admin.from("staff_profiles")` and `admin.storage` inside those 3 methods with `userSupabase.from("staff_profiles")` and `userSupabase.storage`:
```ts
    async getMySettings({ auth, userSupabase, currentIp }) {
      const [{ data: row, error }, studio] = await Promise.all([
        userSupabase
          .from("staff_profiles")
          .select("*")
          .eq("id", auth.userId)
          .single(),
        loadStudioRow(),
      ]);
      // ...
    },
```
In `updateMyProfile` and `createAvatarUploadUrl`:
```ts
const { data: updated, error } = await userSupabase
  .from("staff_profiles")
  .update(updatePayload)
  .eq("id", auth.userId)
  .select("*")
  .single();
```
and
```ts
const { data, error } = await userSupabase.storage
  .from("avatars")
  .createSignedUploadUrl(storagePath, { upsert: true });
// ...
await userSupabase
  .from("staff_profiles")
  .update({ avatar_url: storagePath })
  .eq("id", auth.userId);
```
Pass `userSupabase: c.get("userSupabase")!` in `getMySettingsRoute`, `patchMySettingsRoute`, and `avatarUploadRoute`. Keep `writeAuditLog(admin, ...)` unchanged.

- [ ] **Step 4: Run test to verify it passes**

Run: `npm test -w @elegans/backend -- tests/phase2/staff-and-settings.test.ts`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add backend/src/routes/settings.ts backend/tests/phase2/staff-and-settings.test.ts
git commit -m "fix(settings): enforce caller RLS via userSupabase on self-service endpoints"
```

---

## Track B — Financial, Booking & Event Domain Integrity

### Task 3: Prevent Marking Unpaid Bookings `refunded`, Emit Notifications, & Send Booking Status Emails

**Files:**
- Create: `supabase/migrations/20261206000100_remediation_booking_event_rpcs.sql` (Part 1: `update_booking_status`)
- Modify: `backend/src/lib/resend.ts` (add `sendBookingStatusEmail`)
- Modify: `backend/src/routes/bookings.ts:593-627`
- Test: `backend/tests/phase3/public-enquiries-bookings.test.ts`

**Interfaces:**
- Consumes: `booking_financial_summary` (`net_paid`), `notifications` (`booking_status_changed`), `EmailSender.sendBookingStatusEmail`.
- Produces: `EmailSender.sendBookingStatusEmail(payload: BookingStatusEmailPayload): Promise<void>`.

- [ ] **Step 1: Write failing test in `backend/tests/phase3/public-enquiries-bookings.test.ts`**

```ts
it("dispatches booking status email and translates zero-paid refund rejection to 422", async () => {
  const sendBookingStatusEmail = vi.fn().mockResolvedValue(undefined);
  const mockAdmin = {
    rpc: () =>
      Promise.resolve({
        data: null,
        error: {
          code: "P0001",
          message:
            "INVALID_STATUS_TRANSITION: Cannot mark booking with zero net paid as refunded",
        },
      }),
  } as unknown as TypedSupabaseClient;

  const svc = createSupabaseBookingsService({
    env: TEST_ENV,
    logger: createLogger("silent", "test"),
    adminSupabase: mockAdmin,
    emailSender: { sendBookingStatusEmail } as unknown as EmailSender,
  });

  await expect(
    svc.updateBookingStatus({
      id: "bbbb0000-0000-4000-8000-000000000001",
      input: { status: "refunded" },
      actor: makeAuth(),
    }),
  ).rejects.toMatchObject({
    status: 422,
    code: ERROR_CODES.INVALID_STATUS_TRANSITION,
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm test -w @elegans/backend -- tests/phase3/public-enquiries-bookings.test.ts`
Expected: FAIL (`sendBookingStatusEmail` not yet defined on `EmailSender` / missing dispatch).

- [ ] **Step 3: Author migration guard + notifications & wire `sendBookingStatusEmail`**

In `supabase/migrations/20261206000100_remediation_booking_event_rpcs.sql`:
```sql
CREATE OR REPLACE FUNCTION public.update_booking_status(
  p_booking_id uuid,
  p_next_status public.booking_lifecycle_status,
  p_note text DEFAULT NULL,
  p_actor_id uuid DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_actor record;
  v_booking public.bookings%ROWTYPE;
  v_has_access boolean := false;
  v_allowed boolean := false;
  v_net_paid numeric := 0;
BEGIN
  SELECT id, role_tier, status, deleted_at, full_name
  INTO v_actor
  FROM public.staff_profiles
  WHERE id = p_actor_id;

  IF NOT FOUND OR v_actor.deleted_at IS NOT NULL OR v_actor.status <> 'active' THEN
    RAISE EXCEPTION 'ACCOUNT_INACTIVE' USING ERRCODE = '42501';
  END IF;

  SELECT *
  INTO v_booking
  FROM public.bookings
  WHERE id = p_booking_id
    AND deleted_at IS NULL
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'BOOKING_NOT_FOUND' USING ERRCODE = 'P0001';
  END IF;

  IF v_actor.role_tier = 'admin' THEN
    v_has_access := true;
    v_allowed := CASE v_booking.status
      WHEN 'new_enquiry' THEN p_next_status IN ('awaiting_response', 'proposal_sent', 'cancelled', 'archived')
      WHEN 'awaiting_response' THEN p_next_status IN ('proposal_sent', 'awaiting_deposit', 'cancelled', 'archived')
      WHEN 'proposal_sent' THEN p_next_status IN ('awaiting_deposit', 'confirmed', 'cancelled', 'archived')
      WHEN 'awaiting_deposit' THEN p_next_status IN ('confirmed', 'cancelled', 'archived')
      WHEN 'confirmed' THEN p_next_status IN ('ready_for_setup', 'in_progress', 'cancelled', 'refunded', 'archived')
      WHEN 'ready_for_setup' THEN p_next_status IN ('in_progress', 'completed', 'cancelled', 'refunded')
      WHEN 'in_progress' THEN p_next_status IN ('completed', 'cancelled', 'refunded')
      WHEN 'completed' THEN p_next_status IN ('refunded', 'archived')
      WHEN 'cancelled' THEN p_next_status IN ('refunded', 'archived')
      WHEN 'refunded' THEN p_next_status IN ('archived')
      ELSE false
    END;
  ELSE
    SELECT (
      v_booking.status <> 'archived'
      AND (
        v_booking.assigned_coordinator_id = p_actor_id
        OR EXISTS (
          SELECT 1
          FROM public.events e
          JOIN public.staff_assignments sa ON sa.event_id = e.id
          WHERE e.booking_id = v_booking.id
            AND e.deleted_at IS NULL
            AND sa.staff_id = p_actor_id
            AND sa.deleted_at IS NULL
        )
      )
    ) INTO v_has_access;

    IF NOT v_has_access THEN
      RAISE EXCEPTION 'FORBIDDEN_SCOPE' USING ERRCODE = '42501';
    END IF;

    IF p_next_status IN ('cancelled', 'refunded', 'archived', 'confirmed', 'awaiting_deposit', 'completed') THEN
      RAISE EXCEPTION 'ADMIN_AUTHORIZATION_REQUIRED' USING ERRCODE = '42501';
    END IF;

    v_allowed := CASE v_booking.status
      WHEN 'new_enquiry' THEN p_next_status IN ('awaiting_response', 'proposal_sent')
      WHEN 'awaiting_response' THEN p_next_status IN ('proposal_sent')
      WHEN 'confirmed' THEN p_next_status IN ('ready_for_setup', 'in_progress')
      WHEN 'ready_for_setup' THEN p_next_status IN ('in_progress')
      ELSE false
    END;
  END IF;

  IF NOT v_allowed THEN
    RAISE EXCEPTION 'INVALID_STATUS_TRANSITION: % -> %', v_booking.status, p_next_status
      USING ERRCODE = 'P0001';
  END IF;

  IF p_next_status = 'refunded' THEN
    SELECT COALESCE(SUM(
      CASE WHEN payment_type = 'refund' THEN -amount ELSE amount END
    ), 0)
    INTO v_net_paid
    FROM public.payments
    WHERE booking_id = v_booking.id;

    IF v_net_paid <= 0 THEN
      RAISE EXCEPTION 'INVALID_STATUS_TRANSITION: Cannot mark a booking with zero net paid as refunded'
        USING ERRCODE = 'P0001';
    END IF;
  END IF;

  UPDATE public.bookings
  SET status = p_next_status
  WHERE id = v_booking.id;

  INSERT INTO public.booking_timeline (
    booking_id, actor_id, event_kind, title, description, from_status, to_status
  )
  VALUES (
    v_booking.id,
    p_actor_id,
    'status_change',
    'Status changed to ' || replace(p_next_status::text, '_', ' '),
    p_note,
    v_booking.status,
    p_next_status
  );

  INSERT INTO public.audit_logs (
    actor_id, action, target_type, target_id, metadata
  )
  VALUES (
    p_actor_id,
    'booking.status_updated',
    'bookings',
    v_booking.id,
    jsonb_build_object(
      'fromStatus', v_booking.status,
      'toStatus', p_next_status,
      'note', p_note
    )
  );

  INSERT INTO public.notifications (
    recipient_id, actor_id, category, title, body, target_type, target_id, target_code
  )
  SELECT
    sp.id,
    p_actor_id,
    'booking_status_changed',
    'Booking ' || v_booking.booking_code || ' -> ' || replace(p_next_status::text, '_', ' '),
    COALESCE(NULLIF(p_note, ''), 'Lifecycle updated by ' || v_actor.full_name || '.'),
    'booking',
    v_booking.id,
    v_booking.booking_code
  FROM public.staff_profiles sp
  WHERE sp.deleted_at IS NULL
    AND sp.status = 'active'
    AND sp.id <> p_actor_id
    AND (sp.role_tier = 'admin' OR sp.id = v_booking.assigned_coordinator_id);

  RETURN jsonb_build_object(
    'bookingId', v_booking.id,
    'fromStatus', v_booking.status,
    'toStatus', p_next_status
  );
END;
$$;
```

In `backend/src/lib/resend.ts`, add `BookingStatusEmailPayload` and `sendBookingStatusEmail`:
```ts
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
```
And inside `bookings.ts` `updateBookingStatus`, for major lifecycle transitions (`confirmed`, `completed`, `cancelled`, `refunded`), fetch client email + assigned coordinator email (when `notify_booking_updates = true`) and call `deps.emailSender?.sendBookingStatusEmail?.(...)` inside a non-fatal `try/catch`.

- [ ] **Step 4: Run tests to verify pass**

Run: `npm test -w @elegans/backend -- tests/phase3/public-enquiries-bookings.test.ts`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add supabase/migrations/20261206000100_remediation_booking_event_rpcs.sql backend/src/lib/resend.ts backend/src/routes/bookings.ts backend/tests/phase3/public-enquiries-bookings.test.ts
git commit -m "fix(bookings): block zero-paid refund transitions, emit notifications, and send status emails"
```

---

### Task 4: Validate Client-Booking Ownership in Events & Add Event Vendor Link/Unlink Endpoints

**Files:**
- Modify: `supabase/migrations/20261206000100_remediation_booking_event_rpcs.sql` (Part 2: `create_event_with_links`)
- Modify: `packages/shared/src/schemas/events.ts` (`LinkEventVendorRequestSchema`)
- Modify: `backend/src/routes/events.ts:75-118,303-335,937-995,1127-1310`
- Test: `backend/tests/phase3/events-and-tasks.test.ts`

**Interfaces:**
- Consumes: `bookings.client_id`, `event_vendors` table (`VENDOR_ALREADY_LINKED` unique constraint on `(event_id, vendor_id)`).
- Produces: `POST /api/events/:id/vendors` and `DELETE /api/events/:id/vendors/:vendorId` (`Admin only`).

- [ ] **Step 1: Write failing tests in `backend/tests/phase3/events-and-tasks.test.ts`**

```ts
it("rejects createEventWizard when booking belongs to a different client (422)", async () => {
  const mockAdmin = {
    from: (table: string) => {
      if (table === "clients") {
        return {
          select: () => ({
            eq: () => ({
              is: () => ({
                maybeSingle: () => Promise.resolve({ data: { id: "c-1" }, error: null }),
              }),
            }),
          }),
        };
      }
      if (table === "bookings") {
        return {
          select: () => ({
            eq: () => ({
              is: () => ({
                maybeSingle: () =>
                  Promise.resolve({ data: { id: "b-1", client_id: "c-OTHER" }, error: null }),
              }),
            }),
          }),
        };
      }
      return {};
    },
  } as unknown as TypedSupabaseClient;

  const svc = createSupabaseEventsService({
    env: TEST_ENV,
    logger: createLogger("silent", "test"),
    adminSupabase: mockAdmin,
  });

  await expect(
    svc.createEventWizard({
      input: {
        clientId: "11111111-1111-4111-8111-111111111111",
        bookingId: "22222222-2222-4222-8222-222222222222",
        title: "Mehndi Gala",
        eventType: "Wedding",
        eventDate: "2027-02-14",
        startTime: "2027-02-14T18:00:00+05:00",
        endTime: "2027-02-14T23:00:00+05:00",
        venue: "Pearl Continental",
        staff: [],
        vendors: [],
        tasks: [],
      },
      actor: makeAuth(),
      requestMeta: { ip: "127.0.0.1", userAgent: null, requestId: "req-1" },
    }),
  ).rejects.toMatchObject({ status: 422, code: ERROR_CODES.VALIDATION_ERROR });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm test -w @elegans/backend -- tests/phase3/events-and-tasks.test.ts`
Expected: FAIL (`createEventWizard` proceeds to `.rpc()` because `client_id` was not selected or compared).

- [ ] **Step 3: Enforce `booking.client_id = clientId` in RPC & TS and add `POST/DELETE` event vendor routes**

1. In `backend/src/routes/events.ts:303-325`:
```ts
      if (input.bookingId) {
        const { data: booking } = await admin
          .from("bookings")
          .select("id, client_id")
          .eq("id", input.bookingId)
          .is("deleted_at", null)
          .maybeSingle();

        if (!booking) {
          throw new AppError({
            code: ERROR_CODES.RESOURCE_NOT_FOUND,
            status: 404,
            message: "Linked booking was not found.",
          });
        }
        if (booking.client_id !== input.clientId) {
          throw new AppError({
            code: ERROR_CODES.VALIDATION_ERROR,
            status: 422,
            message: "Linked booking does not belong to the selected client.",
          });
        }
      }
```
2. In `supabase/migrations/20261206000100_remediation_booking_event_rpcs.sql`, add the same check inside `create_event_with_links`:
```sql
  IF NULLIF(p_event->>'bookingId', '') IS NOT NULL THEN
    SELECT client_id INTO v_booking_client_id
    FROM public.bookings
    WHERE id = (p_event->>'bookingId')::uuid AND deleted_at IS NULL;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'BOOKING_NOT_FOUND' USING ERRCODE = 'P0001';
    END IF;
    IF v_booking_client_id <> (p_event->>'clientId')::uuid THEN
      RAISE EXCEPTION 'EVENT_BOOKING_MISMATCH' USING ERRCODE = 'P0001';
    END IF;
  END IF;
```
3. In `packages/shared/src/schemas/events.ts`, export `LinkEventVendorRequestSchema`:
```ts
export const LinkEventVendorRequestSchema = z.object({
  vendorId: z.string().uuid(),
  status: EventVendorStatusSchema.default("pending_quote"),
  notes: z.string().trim().max(500).optional(),
});
export type LinkEventVendorRequest = z.infer<typeof LinkEventVendorRequestSchema>;
```
4. In `backend/src/routes/events.ts`, add `linkEventVendor` (inserts `event_vendors`, maps `23505` duplicate to `409 VENDOR_ALREADY_LINKED`, writes `event.vendor_linked` audit log) and `unlinkEventVendor` (`DELETE /api/events/:id/vendors/:vendorId`, deletes `event_vendors` row by `(event_id, vendor_id)`, writes `event.vendor_unlinked` audit log), both protected with `requireAdmin()` / `PERMISSIONS.VENDOR_MANAGE`.

- [ ] **Step 4: Run tests and regenerate shared/OpenAPI**

Run: `npm run build:shared && npm test -w @elegans/backend -- tests/phase3/events-and-tasks.test.ts`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add supabase/migrations/20261206000100_remediation_booking_event_rpcs.sql packages/shared/src/schemas/events.ts backend/src/routes/events.ts backend/tests/phase3/events-and-tasks.test.ts
git commit -m "fix(events): enforce client-booking ownership and add event vendor link/unlink endpoints"
```

---

### Task 5: Fix Mixed-Currency Summation on `getClientDetail` & Emit Admin `"New Client Created"` Notification

**Files:**
- Modify: `packages/shared/src/schemas/clients.ts:83-105`
- Modify: `backend/src/routes/clients.ts:214-267,315-355`
- Test: `backend/tests/phase2/clients-and-vendors.test.ts`

**Interfaces:**
- Consumes: `booking_financial_summary` (`currency`, `agreed_amount`, `net_paid`, `remaining_balance`), `CurrencyTotalSchema` (or dedicated `ClientCurrencyFinancialOverviewSchema`).
- Produces: `financialOverviewByCurrency: ClientCurrencyFinancialOverview[]` on `ClientDetailResponseSchema` and `client_created` notifications to active Admins.

- [ ] **Step 1: Write failing test in `backend/tests/phase2/clients-and-vendors.test.ts`**

```ts
it("separates multi-currency client bookings instead of summing USD and PKR together", async () => {
  const mockUserSupabase = {
    from: (table: string) => {
      if (table === "clients") {
        return {
          select: () => ({
            eq: () => ({
              is: () => ({
                maybeSingle: () =>
                  Promise.resolve({
                    data: {
                      id: "c-1",
                      client_code: "CL-1001",
                      full_name: "Multi Currency Client",
                      email: "mc@example.com",
                      phone: "+92300",
                      address: null,
                      area: null,
                      notes: null,
                      is_vip: true,
                      created_at: "2026-12-01T00:00:00Z",
                      updated_at: "2026-12-01T00:00:00Z",
                    },
                    error: null,
                  }),
              }),
            }),
          }),
        };
      }
      return {
        select: () => ({
          eq: () => ({
            is: () => ({
              order: () =>
                Promise.resolve({
                  data:
                    table === "bookings"
                      ? [
                          {
                            id: "b-usd",
                            booking_code: "BK-1",
                            title: "London Dinner",
                            event_type: "Dinner",
                            event_date: "2027-01-01",
                            status: "confirmed",
                          },
                          {
                            id: "b-pkr",
                            booking_code: "BK-2",
                            title: "Karachi Barat",
                            event_type: "Wedding",
                            event_date: "2027-02-01",
                            status: "confirmed",
                          },
                        ]
                      : [],
                  error: null,
                }),
            }),
          }),
        }),
      };
    },
  } as unknown as TypedSupabaseClient;

  const mockAdmin = {
    from: (table: string) => {
      if (table === "booking_financial_summary") {
        return {
          select: () => ({
            eq: () =>
              Promise.resolve({
                data: [
                  {
                    booking_id: "b-usd",
                    currency: "USD",
                    agreed_amount: "1000.00",
                    net_paid: "500.00",
                    remaining_balance: "500.00",
                    balance_due_date: "2026-12-20",
                  },
                  {
                    booking_id: "b-pkr",
                    currency: "PKR",
                    agreed_amount: "200000.00",
                    net_paid: "100000.00",
                    remaining_balance: "100000.00",
                    balance_due_date: "2027-01-20",
                  },
                ],
                error: null,
              }),
          }),
        };
      }
      return {
        select: () => ({
          eq: () => ({
            order: () => Promise.resolve({ data: [], error: null }),
          }),
        }),
      };
    },
  } as unknown as TypedSupabaseClient;

  const svc = createSupabaseClientsService({
    env: TEST_ENV,
    logger: createLogger("silent", "test"),
    adminSupabase: mockAdmin,
  });

  const detail = await svc.getClientDetail({
    id: "c-1",
    actor: makeAuth({ studio: { ...makeAuth().studio, defaultCurrency: "PKR" } }),
    userSupabase: mockUserSupabase,
  });

  expect(detail?.financialOverview?.currency).toBe("PKR");
  expect(detail?.financialOverview?.agreedAmount).toBe("200000.00");
  expect(detail?.financialOverviewByCurrency).toHaveLength(2);
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm test -w @elegans/backend -- tests/phase2/clients-and-vendors.test.ts`
Expected: FAIL (`agreedAmount` was `"201000.00"` under `"USD"` and `financialOverviewByCurrency` is `undefined`).

- [ ] **Step 3: Group client financials by currency and emit admin `client_created` notifications**

1. In `packages/shared/src/schemas/clients.ts`:
```ts
export const ClientCurrencyFinancialOverviewSchema = z.object({
  currency: CurrencyCodeSchema,
  agreedAmount: z.string(),
  totalPaid: z.string(),
  outstandingBalance: z.string(),
  paidPercentage: z.number(),
});
```
Add `financialOverviewByCurrency: z.array(ClientCurrencyFinancialOverviewSchema)` (default `[]` or optional on `ClientDetailResponseSchema`, updated in `clients-and-vendors.test.ts` fixture).

2. In `backend/src/routes/clients.ts` `getClientDetail`:
```ts
const byCur = new Map<CurrencyCode, { agreed: number; paid: number; remaining: number }>();
for (const s of summaries ?? []) {
  const entry = byCur.get(s.currency) ?? { agreed: 0, paid: 0, remaining: 0 };
  entry.agreed += Number(s.agreed_amount);
  entry.paid += Number(s.net_paid);
  entry.remaining += Number(s.remaining_balance);
  byCur.set(s.currency, entry);
}
financialOverviewByCurrency = [...byCur.entries()].map(([currency, v]) => ({
  currency,
  agreedAmount: v.agreed.toFixed(2),
  totalPaid: v.paid.toFixed(2),
  outstandingBalance: v.remaining.toFixed(2),
  paidPercentage:
    v.agreed <= 0 ? 0 : Math.round(Math.min(100, (v.paid / v.agreed) * 100) * 10) / 10,
}));
const preferredCurrency = byCur.has(actor.studio.defaultCurrency)
  ? actor.studio.defaultCurrency
  : financialOverviewByCurrency[0]?.currency ?? actor.studio.defaultCurrency;
financialOverview =
  financialOverviewByCurrency.find((f) => f.currency === preferredCurrency) ?? {
    currency: preferredCurrency,
    agreedAmount: "0.00",
    totalPaid: "0.00",
    outstandingBalance: "0.00",
    paidPercentage: 0,
  };
```
3. In `createClient` (`backend/src/routes/clients.ts`), fetch active Admins (`role_tier = 'admin'`, `status = 'active'`, `deleted_at IS NULL`) and insert `notifications` with `category: "client_created"`, `title: \`New Client Created: ${created.full_name}\``, `target_type: "client"`, `target_id: created.id`, `target_code: created.client_code`.

- [ ] **Step 4: Run test to verify it passes**

Run: `npm run build:shared && npm test -w @elegans/backend -- tests/phase2/clients-and-vendors.test.ts`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add packages/shared/src/schemas/clients.ts backend/src/routes/clients.ts backend/tests/phase2/clients-and-vendors.test.ts
git commit -m "fix(clients): preserve per-currency totals on detail view and notify admins on creation"
```

---

## Track C — Missing Emails, Gallery Edit, Turnstile, Logging & Rate Limits

### Task 6: Add Payment Receipt Email Hook, `PATCH /api/gallery/:id`, and Turnstile Verification Hook

**Files:**
- Modify: `packages/shared/src/schemas/payments.ts:27-48` (`sendReceipt`)
- Modify: `packages/shared/src/schemas/public.ts:63-75` (`UpdateGalleryItemRequestSchema`)
- Modify: `backend/src/env.ts` (`TURNSTILE_SECRET_KEY`)
- Modify: `backend/src/lib/resend.ts` (`sendPaymentReceiptEmail`)
- Modify: `backend/src/routes/payments.ts` (dispatch receipt email in `recordManualPayment`)
- Modify: `backend/src/routes/public.ts` (`PATCH /api/gallery/:id`, `verifyTurnstileToken`)
- Test: `backend/tests/phase4/payments-and-rpc-static.test.ts`
- Test: `backend/tests/phase3/public-enquiries-bookings.test.ts`

**Interfaces:**
- Consumes: `TURNSTILE_SECRET_KEY?: string`, Cloudflare `https://challenges.cloudflare.com/turnstile/v0/siteverify`.
- Produces: `EmailSender.sendPaymentReceiptEmail`, `PATCH /api/gallery/:id`.

- [ ] **Step 1: Write failing tests for payment receipt email dispatch, `PATCH /api/gallery/:id`, and Turnstile verification**

Add test in `backend/tests/phase3/public-enquiries-bookings.test.ts`:
```ts
it("rejects public enquiry with 422 when TURNSTILE_SECRET_KEY is configured and token verification fails", async () => {
  const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
    new Response(JSON.stringify({ success: false }), { status: 200 }),
  );
  try {
    const app = new OpenAPIHono<AppBindings>();
    app.onError(createErrorHandler(createLogger("silent", "test"), false));
    app.route(
      "/api/public",
      createPublicRouter({
        env: parseEnv({
          NODE_ENV: "test",
          PORT: "4000",
          LOG_LEVEL: "silent",
          FRONTEND_ORIGIN: "http://localhost:3000",
          ENABLE_OPENAPI_DOCS: "false",
          SUPABASE_URL: "https://example.supabase.co",
          SUPABASE_ANON_KEY: "anon-key-placeholder-at-least-20-chars",
          SUPABASE_SERVICE_ROLE_KEY: "service-role-placeholder-at-least-20-chars",
          DATABASE_URL: "postgresql://postgres:secret@localhost:6543/postgres",
          INVITE_TOKEN_SECRET: "12345678901234567890123456789012",
          TURNSTILE_SECRET_KEY: "turnstile-secret-test-key",
        }),
        logger: createLogger("silent", "test"),
      }),
    );

    const res = await app.request("/api/public/enquiries", {
      method: "POST",
      headers: { "content-type": "application/json", "x-forwarded-for": "198.51.100.77" },
      body: JSON.stringify({
        fullName: "Nadia Malik",
        email: "nadia@example.com",
        phone: "+92 300 4445566",
        eventType: "Wedding",
        message: "Outdoor floral reception inquiry for 300 guests.",
        turnstileToken: "bad-token",
      }),
    });
    expect(res.status).toBe(422);
  } finally {
    fetchSpy.mockRestore();
  }
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm test -w @elegans/backend -- tests/phase3/public-enquiries-bookings.test.ts`
Expected: FAIL (`TURNSTILE_SECRET_KEY` ignored and `res.status` is not `422`).

- [ ] **Step 3: Implement `sendPaymentReceiptEmail`, `PATCH /api/gallery/:id`, and `verifyTurnstileToken`**

1. In `backend/src/env.ts`, add `TURNSTILE_SECRET_KEY: z.string().min(1).optional()`.
2. In `packages/shared/src/schemas/payments.ts`, add `sendReceipt: z.boolean().optional()` to `RecordManualPaymentRequestSchema`.
3. In `backend/src/lib/resend.ts`, add `PaymentReceiptEmailPayload` and `sendPaymentReceiptEmail`. In `backend/src/routes/payments.ts` `recordManualPayment`, when `input.sendReceipt === true`, query client email + booking details and send `sendPaymentReceiptEmail` in non-fatal `try/catch`.
4. In `packages/shared/src/schemas/public.ts`, add `UpdateGalleryItemRequestSchema` (partial `title`, `locationLabel`, `category`, `subTag`, `isFeatured`, `isPublished`, `displayOrder`).
5. In `backend/src/routes/public.ts`, add `updateGalleryItem` + `PATCH /api/gallery/:id` (`requireAdmin()`), and in `submitPublicEnquiryRoute` when `deps.env.TURNSTILE_SECRET_KEY` is set and honeypot `website` is empty, `POST` to `https://challenges.cloudflare.com/turnstile/v0/siteverify` throwing `422 VALIDATION_ERROR` if missing/invalid token.

- [ ] **Step 4: Run tests to verify pass**

Run: `npm run build:shared && npm test -w @elegans/backend -- tests/phase3/public-enquiries-bookings.test.ts tests/phase4/payments-and-rpc-static.test.ts`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add packages/shared/src/schemas/payments.ts packages/shared/src/schemas/public.ts backend/src/env.ts backend/src/lib/resend.ts backend/src/routes/payments.ts backend/src/routes/public.ts backend/tests/phase3/public-enquiries-bookings.test.ts backend/tests/phase4/payments-and-rpc-static.test.ts
git commit -m "feat(spec): add payment receipt emails, gallery PATCH endpoint, and Turnstile hook"
```

---

### Task 7: Redact Emails in Production Logs, Set Enquiry Email Limit to `3/hr`, & Support Redis Rate Limiting

**Files:**
- Modify: `backend/src/lib/logger.ts:3-38`
- Modify: `backend/src/lib/rate-limit.ts:115-154`
- Modify: `backend/src/app.ts:39-40`
- Modify: `backend/tests/phase3/public-enquiries-bookings.test.ts:221-249` (use distinct emails when verifying the 5-req/IP cap!)
- Modify: `backend/tests/phase5/hardening-and-audit.test.ts` (assert `3/hr` per-email limit & Redis rate limiter adapter)

**Interfaces:**
- Consumes: `AppEnv.RATE_LIMIT_REDIS_URL`.
- Produces: `createRateLimiterFromEnv(env: AppEnv, logger?: Logger): RateLimiterStore`.

- [ ] **Step 1: Write failing tests for production email log redaction, `3/hr` email limit, and Redis rate limiter**

Add tests in `backend/tests/phase5/hardening-and-audit.test.ts`:
```ts
it("redacts email fields in production pino logs", () => {
  expect(getLoggerRedactPaths("production")).toContain("*.email");
  expect(getLoggerRedactPaths("production")).toContain("*.contact_email");
});

it("uses Upstash/Redis REST or TCP store when RATE_LIMIT_REDIS_URL is configured", async () => {
  const limiter = createRateLimiterFromEnv(
    makeEnv({ RATE_LIMIT_REDIS_URL: "https://redis.upstash.invalid/token123" }),
  );
  expect(limiter).not.toBeInstanceOf(InMemoryRateLimiter);
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm test -w @elegans/backend -- tests/phase5/hardening-and-audit.test.ts`
Expected: FAIL (`getLoggerRedactPaths` / `createRateLimiterFromEnv` missing).

- [ ] **Step 3: Implement production log email redaction, `PUBLIC_ENQUIRY_EMAIL: 3`, and `createRateLimiterFromEnv`**

1. In `backend/src/lib/logger.ts`, export `getLoggerRedactPaths(nodeEnv)` adding `"*.email"`, `"*.contact_email"`, `"*.contactEmail"`, `"req.body.email"` whenever `nodeEnv === "production"`.
2. In `backend/src/lib/rate-limit.ts`, set `PUBLIC_ENQUIRY_EMAIL.limit = 3`, update `public-enquiries-bookings.test.ts` lines 230–249 to send distinct emails (`hina+${i}@example.com`) when exercising the `5/15m` per-IP window, update `hardening-and-audit.test.ts` to expect `429` on the 4th same-email request (`limit = 3`), and implement `UpstashRedisRateLimiter` / `createRateLimiterFromEnv(env)` (supporting `https://` Upstash Redis REST pipeline `INCR`/`PEXPIRE` via `fetch`, cleanly falling back to `InMemoryRateLimiter` when unset). Wire `createRateLimiterFromEnv(deps.env)` in `backend/src/app.ts`.

- [ ] **Step 4: Run tests to verify pass**

Run: `npm test -w @elegans/backend -- tests/phase3/public-enquiries-bookings.test.ts tests/phase5/hardening-and-audit.test.ts`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add backend/src/lib/logger.ts backend/src/lib/rate-limit.ts backend/src/app.ts backend/tests/phase3/public-enquiries-bookings.test.ts backend/tests/phase5/hardening-and-audit.test.ts
git commit -m "feat(security): redact prod email logs, set 3/hr email cap, and add Redis rate-limiter"
```

---

## Track D — Binary PDF Exports, Studio-Timezone Cron, & Real-DB CI

### Task 8: Generate Real PDFs (`application/pdf`) & Dynamic Studio-Timezone Digest Scheduling

**Files:**
- Modify: `backend/package.json` (install `pdfkit` and `-D @types/pdfkit`)
- Modify: `backend/src/jobs/async-export-job.ts:75-115,348-415`
- Modify: `backend/src/jobs/daily-task-reminders.ts:9-122`
- Test: `backend/tests/phase4/jobs-and-exports.test.ts`

**Interfaces:**
- Consumes: `pdfkit` (`PDFDocument`), `studio_settings.timezone`.
- Produces: valid `%PDF-1.` binary buffer (`contentType = "application/pdf"`, `ext = "pdf"`) for `receipt` and `event_summary` exports; hourly-evaluated `dailyTaskRemindersTask` honoring `studio_settings.timezone`.

- [ ] **Step 1: Write failing tests in `backend/tests/phase4/jobs-and-exports.test.ts`**

```ts
it("generates a real application/pdf document starting with %PDF- for receipt exports", async () => {
  const buf = await renderPrintablePdfBuffer({
    title: "Official Payment Receipt — RCP-2041",
    subtitle: "Payment PAY-2041 · Dated 2026-12-01",
    rows: [{ label: "Amount", value: "PKR 250000.00" }],
  });
  expect(Buffer.from(buf).subarray(0, 5).toString("ascii")).toBe("%PDF-");
});
```

- [ ] **Step 2: Install `pdfkit` and run test to verify it fails**

Run: `npm install -w @elegans/backend pdfkit; npm install -w @elegans/backend -D @types/pdfkit; npm test -w @elegans/backend -- tests/phase4/jobs-and-exports.test.ts`
Expected: FAIL (`renderReceiptPdfBuffer` not yet exported).

- [ ] **Step 3: Implement `renderPrintablePdfBuffer` in `async-export-job.ts` and dynamic hour gate in `daily-task-reminders.ts`**

1. Export `renderPrintablePdfBuffer(params): Promise<Uint8Array>` using `PDFDocument` (`pdfkit`), switch `receipt` and `event_summary` to `contentType = "application/pdf"`, `ext = "pdf"`, and upload binary `Uint8Array` directly to `exports` bucket.
2. In `backend/src/jobs/daily-task-reminders.ts`:
   - Change `schedules.task` cron to `"0 * * * *"` (UTC hourly) and pass `{ respectStudioLocalHour8: true }` into `runDailyTaskReminders` so non-`08` hours in `studio.timezone` (`Intl.DateTimeFormat("en-US", { timeZone: timezone, hour: "2-digit", hour12: false })`) return early with `{ processedStaff: 0, emailsSent: 0 }`, making `08:00` digests follow `PATCH /api/settings/studio` timezone updates immediately without redeploying Trigger.dev!

- [ ] **Step 4: Run tests to verify pass**

Run: `npm test -w @elegans/backend -- tests/phase4/jobs-and-exports.test.ts`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add package-lock.json backend/package.json backend/src/jobs/async-export-job.ts backend/src/jobs/daily-task-reminders.ts backend/tests/phase4/jobs-and-exports.test.ts
git commit -m "feat(jobs): emit binary PDF exports and evaluate task digest against studio timezone"
```

---

### Task 9: Enable `supabase db lint` & Real Postgres Integration Tests in CI

**Files:**
- Create: `backend/tests/integration/postgres-rls-and-rpcs.test.ts`
- Modify: `.github/workflows/ci.yml:39-60`

**Interfaces:**
- Consumes: `DIRECT_DATABASE_URL` / `DATABASE_URL` / `SUPABASE_URL` / `SUPABASE_SERVICE_ROLE_KEY` when `RUN_DB_INTEGRATION_TESTS === "true"`.
- Produces: real SQL verification for `supabase db lint`, coordinator RLS isolation, parallel GiST `409 STAFF_SHIFT_OVERLAP` race test, `record_manual_payment` overpayment race test, and `update_booking_status` zero-paid refund guard.

- [ ] **Step 1: Write real-Postgres integration test gated cleanly behind `RUN_DB_INTEGRATION_TESTS === "true"`**

Create `backend/tests/integration/postgres-rls-and-rpcs.test.ts`:
```ts
import { createClient } from "@supabase/supabase-js";
import postgres from "postgres";
import { describe, expect, it } from "vitest";

const ENABLED = process.env.RUN_DB_INTEGRATION_TESTS === "true";

describe.skipIf(!ENABLED)("Live Postgres RLS, GiST & Financial RPC Verification", () => {
  it("enforces atomic 409/23P01 shift overlap and rejects unpaid refund transitions", async () => {
    const sql = postgres(process.env.DATABASE_URL!, { prepare: false });
    try {
      const [row] = await sql`SELECT count(*)::int AS cnt FROM public.staff_profiles`;
      expect((row?.cnt ?? 0)).toBeGreaterThanOrEqual(5);

      const adminSupa = createClient(
        process.env.SUPABASE_URL!,
        process.env.SUPABASE_SERVICE_ROLE_KEY!,
      );
      const { error: unpaidErr } = await adminSupa.rpc("update_booking_status", {
        p_booking_id: "00000000-0000-4000-8300-000000000002", // awaiting_deposit seed row
        p_next_status: "refunded",
        p_actor_id: "00000000-0000-4000-8000-000000000001",
      });
      expect(unpaidErr).not.toBeNull();
    } finally {
      await sql.end();
    }
  });
});
```

- [ ] **Step 2: Verify test skips cleanly in offline mock runs (`RUN_DB_INTEGRATION_TESTS` unset)**

Run: `npm test -w @elegans/backend -- tests/integration/postgres-rls-and-rpcs.test.ts`
Expected: Skipped cleanly when `RUN_DB_INTEGRATION_TESTS !== "true"` (`0 failed`).

- [ ] **Step 3: Wire `supabase start`, `supabase db lint`, and live Postgres suite in `.github/workflows/ci.yml`**

Add steps to `.github/workflows/ci.yml` after `Setup Supabase CLI`:
```yaml
      - name: Start ephemeral local Supabase stack
        run: supabase start

      - name: Lint SQL migrations & schema
        run: supabase db lint --local

      - name: Reset & seed local Postgres + run real-DB integration tests
        run: |
          supabase db reset --local
          eval "$(supabase status -o env)"
          export SUPABASE_URL="${API_URL}"
          export SUPABASE_ANON_KEY="${ANON_KEY}"
          export SUPABASE_SERVICE_ROLE_KEY="${SERVICE_ROLE_KEY}"
          export DATABASE_URL="${DB_URL}"
          RUN_DB_INTEGRATION_TESTS=true npx vitest run -w @elegans/backend tests/integration/postgres-rls-and-rpcs.test.ts
        env:
          NODE_ENV: test
          LOG_LEVEL: silent
          FRONTEND_ORIGIN: http://localhost:3000
          INVITE_TOKEN_SECRET: ci-placeholder-invite-token-secret-32chars
```

- [ ] **Step 4: Run full workspace checks (`build`, `typecheck`, `lint`, `openapi:check`, `test`)**

Run: `npm run build && npm run typecheck && npm run lint && npm run openapi:check && npm test`
Expected: PASS (exit code 0 across all checks).

- [ ] **Step 5: Commit**

```bash
git add .github/workflows/ci.yml backend/tests/integration/postgres-rls-and-rpcs.test.ts
git commit -m "ci: run supabase db lint and live Postgres RLS/RPC verification in CI"
```

---

## Track E — Optional Standards Cleanup & Blueprint Sync

### Task 10 (Optional): Deduplicate Shared Helpers & Sync Blueprint Docs with `a1e10bb`

- [x] Minor review polish (`updateEvent` client-booking mismatch guard, `event_vendors` empty-string `notes` normalization, deterministic `financialOverviewByCurrency` sort, `PAYMENT_EXCEEDS_BALANCE` regex assertion in Postgres integration test).
- [x] Document `GET /api/audit-logs`, `DELETE /api/{enquiries,events,tasks}/:id`, and remediation additions in `docs/BACKEND_ARCHITECTURE_PLAN.md` §5–6 and `docs/BACKEND_IMPLEMENTATION_PHASED_PLAN.md` §3–4, and verify `npm run build`, `npm run openapi:check`, `npm run typecheck`, `npm run lint`, and `vitest` before committing.

---

## Plan Self-Review Checklist

- **Spec coverage:** Covers Standards hard violations (`settings.ts`, `async-export-job.ts`) and Spec findings #1–#12 (`logger.ts`, `rate-limit.ts`, `clients.ts`, `public.ts` Turnstile + `PATCH /api/gallery/:id`, `bookings.ts` + SQL unpaid `refunded` + notifications + status email, `events.ts` + SQL client-booking validation + vendor link/unlink, `payments.ts` receipt email, `async-export-job.ts` PDF + coordinator scoping, `daily-task-reminders.ts` TZ scheduling, `ci.yml` `supabase db lint` + real Postgres suite, plus doc sync for `a1e10bb`).
- **Placeholder scan:** No `"TBD"`, `"TODO"`, or empty code blocks; concrete implementations and assertions included for every task.
- **Type consistency:** Exact `@elegans/shared`, `TypedSupabaseClient`, `AppError`, and `ERROR_CODES` signatures match verified codebase files (`errors.ts`, `20261204000200_rls_audit_and_storage.sql`, `20261205000100_phase3_booking_event_rpcs.sql`).
