# Élégans Events — Phased Enterprise Security Hardening & Architecture Plan

> **Document Purpose:** End-to-end, execution-ready security remediation, cloaking, identity hardening, attack-surface verification, and performance-vs-security blueprint across `backend/`, `frontend/`, `packages/shared/`, and `supabase/`.  
> **Baseline Architecture:** [BACKEND_ARCHITECTURE_PLAN.md](./BACKEND_ARCHITECTURE_PLAN.md) · [BACKEND_IMPLEMENTATION_PHASED_PLAN.md](./BACKEND_IMPLEMENTATION_PHASED_PLAN.md) · [PRODUCTION_RUNBOOK.md](./PRODUCTION_RUNBOOK.md)  
> **Date:** 2026-12-20

---

## 1. Executive Summary & Core Architectural Shifts

The existing backend already implements solid baseline primitives (Zod OpenAPI validation, parameterized `postgres.js` queries, GiST shift-overlap exclusion, immutable `payments`/`audit_logs` triggers, HMAC-hashed invite tokens, and CSV formula neutralization). However, **baseline controls are routinely defeated when attackers target the seams between layers**—specifically:

1. **Direct Supabase PostgREST Bypass:** Because the browser holds `NEXT_PUBLIC_SUPABASE_ANON_KEY` and authenticates directly with Supabase, attackers do not have to go through your Hono API. Unrevoked `EXECUTE` privileges on `SECURITY DEFINER` RPCs and missing column-level restrictions on tables allow direct PostgREST tampering.
2. **Publicly Discoverable Admin Surface:** Next.js App Router exposes `/admin/*` routes, `ADMIN_NAV` in [Shell.tsx](../frontend/src/components/Shell.tsx), and the `role_tier === "admin" ? "/admin" : "/staff"` login redirect in [AuthForm.tsx](../frontend/src/components/AuthForm.tsx) inside the public client JS bundle.
3. **Authentication & Session Gaps:** TOTP `aal2` is not enforced on JWTs, `changeMyPassword` does not revoke existing sessions, password complexity in `AuthForm.tsx` only checks `length >= 8` (and `PasswordPolicySchema` lacks mandatory lowercase + breached-password checks), and Google OAuth + onboarding must be cleanly isolated between Clients and Staff/Admins.
4. **Edge & DoS Bypasses:** `extractClientIp` trusts the leftmost `X-Forwarded-For` header, `GENERAL_API` runs before authentication and buckets by unverified Bearer token hashes, and `body-limit.ts` buffers chunked bodies into memory before enforcing the 100 KB cap.

---

## 2. Out-of-the-Box Enterprise Security Model (Beyond Generic Checklists)

Generic security ("add helmet headers, add Zod, rename `/admin` to `/secret-admin`") breaks quickly against real attackers:

| Generic Control (Breaks) | Why Attackers Break It | Enterprise / Out-of-the-Box Control |
| :--- | :--- | :--- |
| **Renaming `/admin` to `/portal-x9z`** | Next.js emits every route in `_buildManifest.js` and client JS chunks; `AuthForm.tsx` & `Shell.tsx` leak route names and API paths. | **Build-Time Elimination + Network-Edge Cloaking:** Physically exclude `/admin` from the public Next.js build (separate internal/admin origin behind Cloudflare Access / Zero-Trust / mTLS / IP allowlist), OR return stealth `404 Not Found` from Next.js `middleware.ts` with zero public `<Link>` or bundle references. |
| **JWT in `localStorage`** | Any single XSS bug, compromised npm dependency, or browser extension steals the Admin JWT and replays it from any country. | **BFF `HttpOnly; Secure; SameSite=Strict` Cookie Session** for Staff/Admin portals + short 5–15 min access TTL + IP/device-binding anomaly checks. |
| **Checking `factors.length > 0` for MFA** | Password-only login still issues an `aal1` JWT even when TOTP is enrolled. | **Strict `aal2` JWT Claim Enforcement + Step-Up Re-Auth:** Require `aal === "aal2"` on all Staff/Admin endpoints and fresh (<5 min) WebAuthn/TOTP step-up for payments, refunds, role elevation, and exports. |
| **Client-side RBAC + Hono-only checks** | Attackers extract `NEXT_PUBLIC_SUPABASE_ANON_KEY` and call Supabase `/rest/v1/*` and `/rest/v1/rpc/*` directly. | **Zero-Trust Database Boundary:** Revoke `PUBLIC`/`anon`/`authenticated` `EXECUTE` on all `SECURITY DEFINER` RPCs; lock CRM/Ops table writes to `service_role` only; enforce `auth.uid()` + column-level `GRANT`s where direct PostgREST is used. |
| **Simple `length >= 8` + regex** | Attackers use credential stuffing from breach dumps (`Password1!`, `Admin@123`). | **NIST SP 800-63B + Breached-Password Screening:** Require 10–12+ chars with upper + lower + digit + symbol + **HIBP k-Anonymity check** (only first 5 chars of SHA-1 leave the client/server) + email/name similarity rejection. |
| **Dual-Control & Canary Deception** | Compromised single admin account can silently drain/refund or export full client PII. | **Dual-Approval / Alerting + Canary Decoys:** Real-time out-of-band alerts on admin creation/role change/large export; honeypot `/admin` & `/api/internal/*` decoys that trigger instant Sentry alerts and automatic IP/session quarantine. |
| **Raw image upload via signed URL** | Attackers upload polyglot payloads or photos containing client/venue GPS EXIF metadata. | **EXIF Stripping & Server-Side Re-Encoding** on avatar/gallery uploads before public serving. |

---

## 3. Hiding Admin Routes & Admin Onboarding (Top Priority Architecture)

### 3.1 Why Current Admin Routing Is Exposed
1. Public Next.js routes exist at `frontend/src/app/admin/**` (`/admin`, `/admin/staff`, `/admin/payments`, etc.).
2. [Shell.tsx](../frontend/src/components/Shell.tsx#L12-L16) embeds `ADMIN_NAV` in client JS.
3. [AuthForm.tsx](../frontend/src/components/AuthForm.tsx#L83-L95) runs a direct browser query to `staff_profiles` after login and redirects to `/admin` or `/staff`.
4. [admin/layout.tsx](../frontend/src/app/admin/layout.tsx) renders client-side `<Shell role="admin">` before checking `/api/auth/me`.

### 3.2 Recommended Target Architecture (Two-Tier Cloaking)

#### Tier A (Recommended Enterprise Standard): Separate Admin Origin + Zero-Trust Edge Gate
1. **Public App (`elegansevents.com`):**
   - Hosts **only** marketing pages, `/spaces` (Client Portal), `/login`, `/signup`, `/onboarding`, and optionally Staff Coordinator portal (`/staff` or on `ops.elegansevents.com`).
   - **Delete `frontend/src/app/admin/**` and `ADMIN_NAV` from the public deployment build.** Nobody can discover `/admin` links or code because they are literally not compiled into the public site.
2. **Private Admin App (`<private-subdomain>.elegansevents.com` or dedicated Vercel/Railway deployment):**
   - Hosts the Business Owner / Admin console at an internal subdomain not listed in `robots.txt`, `sitemap.xml`, DNS wildcard CT logs (use wildcard `*.internal.elegansevents.com` cert), or public UI links.
   - Protected **in front of Next.js** by **Cloudflare Zero Trust Access / Tailscale / WireGuard / IP Allowlist**: unauthenticated requests never even reach the Next.js server or login form.
3. **Hiding How Admins Sign Up:**
   - **Zero self-registration:** Public `/signup` and Google OAuth **only** ever create `customer_profiles`. `staff_profiles` has no public signup path.
   - **First Admin:** Provisioned strictly via offline/CI CLI bootstrap script (`supabase.auth.admin.createUser` + `staff_profiles` insert + mandatory TOTP/Passkey setup).
   - **Additional Admins/Staff:** Provisioned only by an `aal2`-authenticated Admin via `POST /api/staff` (which sends a single-use 256-bit HMAC-hashed invite link to `/accept-invite` hosted on the private/staff origin, never linked from public pages).

#### Tier B (Interim Single-Deployment Cloaking — If Hosting One Next.js App)
If you must run one Next.js deployment initially:
1. Move `app/admin/**` behind an env-driven obscure segment (e.g. `ADMIN_PORTAL_PREFIX` rewritten internally by Next.js `middleware.ts`) AND remove all `/admin` strings from `AuthForm.tsx` and public components.
2. In Next.js `middleware.ts`, **any request to `/admin*` or the internal prefix without a valid server-verified Admin session cookie (`HttpOnly`) + `aal2` returns an indistinguishable `404 Not Found`** (never `401`, `403`, or `302 /login`).
3. Remove the browser `supabase.from("staff_profiles")` lookup from [AuthForm.tsx](../frontend/src/components/AuthForm.tsx#L83-L95); route staff/admin login through a server-side Next.js Route Handler (`/api/portal-session`) that sets `HttpOnly` cookies and returns a generic error on invalid credentials.
4. Keep `/admin` decoy routes (e.g. `/admin`, `/admin/login`) returning fake `404` while logging scanner IPs to Sentry/security alerts.

---

## 4. Comprehensive Attack Matrix Checked Against Current System

| # | Attack Class | Status in Current Codebase | Exact Evidence & Why It Breaks / Holds | Remediation Phase |
| :-: | :--- | :--- | :--- | :--- |
| 1 | **Direct PostgREST RPC Forgery (`p_actor_id` spoofing)** | **BREAKS (CRITICAL)** | `EXECUTE` on `record_manual_payment`, `convert_enquiry_to_booking`, `update_booking_status`, `assign_staff_to_event`, `create_event_with_links` is granted to `PUBLIC`/`anon`/`authenticated` by default, and RPCs trust `p_actor_id` instead of `auth.uid()`/`service_role`. | **Phase 0** |
| 2 | **Direct PostgREST Column/Lifecycle Tampering** | **BREAKS (HIGH)** | `bookings_update`, `events_update`, `enquiries_update`, `tasks_update`, `clients_update` allow `authenticated` to `UPDATE` all columns (including `agreed_amount`, `currency`, `status`, `deleted_at`) bypassing Hono TS checks. | **Phase 0** |
| 3 | **MFA Bypass (`aal1` JWT on Admin routes)** | **BREAKS (HIGH)** | [supabase-auth.adapter.ts](../backend/src/infrastructure/auth/supabase-auth.adapter.ts#L106-L115) checks `data.user.factors` (enrolled), not JWT `aal === "aal2"`. Password-only JWT passes all Admin routes. | **Phase 2** |
| 4 | **IP Spoofing (`X-Forwarded-For` Bypass)** | **BREAKS (HIGH)** | [rate-limit.middleware.ts](../backend/src/http/middleware/rate-limit.middleware.ts#L11-L20) takes leftmost `X-Forwarded-For`, bypassing IP rate limits, Turnstile `remoteip`, and forging `audit_logs.ip_address`. | **Phase 0** |
| 5 | **Pre-Auth Rate-Limit Bypass & Auth DoS Amplification** | **BREAKS (HIGH)** | [app.ts](../backend/src/app.ts#L114-L117) mounts `GENERAL_API` before auth; `keyGenerator` hashes arbitrary `Bearer <str>` into new buckets while forcing external `getUser()` calls. | **Phase 0** |
| 6 | **Admin Route & Schema Reconnaissance** | **BREAKS (HIGH)** | Public Next.js bundle ships `app/admin/**`, `ADMIN_NAV`, and `role_tier === "admin"` redirect logic. | **Phase 1** |
| 7 | **Weak Password & Credential Stuffing** | **BREAKS (HIGH)** | [AuthForm.tsx](../frontend/src/components/AuthForm.tsx#L56) only checks `length >= 8`; `PasswordPolicySchema` lacks lowercase `[a-z]` & breached-password check; `changeMyPassword` allows 120 req/min from backend NAT IP. | **Phase 2** |
| 8 | **Post-Password-Change Session Persistence** | **BREAKS (HIGH)** | [settings.service.ts](../backend/src/application/services/staff/settings.service.ts#L336-L382) (`changeMyPassword`) and `completeFirstLogin` do not revoke existing refresh/browser sessions. | **Phase 2** |
| 9 | **XSS Session Token Theft** | **PARTIAL (HIGH)** | Browser Supabase stores JWTs in `localStorage` ([supabase.ts](../frontend/src/lib/supabase.ts#L20-L24)); Next.js lacks strict nonce-based CSP headers. | **Phase 1 / 2** |
| 10 | **Google OAuth Account Confusion / Missing Profile** | **BREAKS IF ADDED NAIVELY (HIGH)** | [20261217000100_space_booking_portal.sql](../supabase/migrations/20261217000100_space_booking_portal.sql#L50) requires `raw_user_meta_data ->> 'account_type' = 'client'`, which Google OAuth doesn't set; naive OAuth login could also collide with staff emails. | **Phase 2** |
| 11 | **Public Enquiry Spam & Email-Bombing** | **BREAKS (MEDIUM-HIGH)** | `TURNSTILE_SECRET_KEY` is optional in [env.ts](../backend/src/env.ts#L62); `/forgot-password` has no Turnstile; `website` honeypot skips email rate limit. | **Phase 0 / 3** |
| 12 | **Chunked Body Memory Exhaustion (OOM DoS)** | **BREAKS (MEDIUM-HIGH)** | [body-limit.ts](../backend/src/http/middleware/body-limit.ts#L30-L31) buffers full stream via `.text()` when `Content-Length` is omitted; [export-data-loader.ts](../backend/src/infrastructure/exports/export-data-loader.ts#L44-L287) loads unbounded rows & crashes `.in("id", ids)` with `414`. | **Phase 3** |
| 13 | **Concurrent Invite Token Replay** | **BREAKS UNDER RACE (MEDIUM)** | [supabase-auth-ops.adapter.ts](../backend/src/infrastructure/auth/supabase-auth-ops.adapter.ts#L86-L190) marks `accepted_at` at the end without atomic conditional `UPDATE` or `createUser` rollback. | **Phase 2** |
| 14 | **Invalid Timezone Crash (500 DoS)** | **BREAKS (MEDIUM)** | `UpdateStudioSettingsSchema.timezone` lacks IANA validation; invalid strings crash `/api/calendar` and `/api/dashboard/*`. | **Phase 3** |
| 15 | **Unencrypted Postgres Pool / `postgres` Superuser Risk** | **BREAKS IF UNSET (MEDIUM)** | [pool.ts](../backend/src/infrastructure/db/pool.ts#L14-L20) does not force `ssl: "require"` or `statement_timeout`, and connects as RLS-bypassing `postgres` role. | **Phase 3** |
| 16 | **Docker Healthcheck Cascading Restart** | **BREAKS UNDER AUTH BLIP (LOW-MED)** | [Dockerfile](../backend/Dockerfile#L37-L38) points `HEALTHCHECK` at `/ready` instead of `/health`; brief Supabase Auth downtime restarts all API containers. | **Phase 3** |
| 17 | **SQL Injection & PostgREST Filter Injection** | **DEFENDED** | Parameterized `postgres.js` tagged templates + `escapeIlikePattern` + `.or()` sanitization in `audit-logs.service.ts`. | **Phase 4 (Audit)** |
| 18 | **CSV Formula Injection** | **DEFENDED** | `neutralizeCsvCell` in [csv.ts](../backend/src/domain/exports/csv.ts#L1-L28) prefixes `'`; tighten for leading whitespace/newline edge cases. | **Phase 3** |
| 19 | **Payment Overpayment & Shift Double-Booking Races** | **DEFENDED (IF #1 FIXED)** | `FOR UPDATE` row locks + `staff_assignments_no_overlap` GiST exclusion constraint hold—only once direct PostgREST RPC access is closed. | **Phase 0** |

---

## 5. Phased Hardening Plan (Deliverables, Milestones & Verification Gates)

### Phase 0 — Emergency Containment & Trust-Boundary Lockdown (Days 1–3)
**Objective:** Close all critical/high direct bypasses in PostgreSQL, PostgREST, and Hono edge middleware before any new features ship.

- **Deliverables:**
  1. **SQL Migration (`supabase/migrations/*_lock_rpcs_and_columns.sql`):**
     - `REVOKE ALL ON FUNCTION` from `PUBLIC`, `anon`, `authenticated` and `GRANT EXECUTE ... TO service_role` on `convert_enquiry_to_booking`, `update_booking_status`, `assign_staff_to_event`, `create_event_with_links`, `record_manual_payment`, and `generate_prefixed_code`.
     - Add `IF current_setting('request.jwt.claim.role', true) IS DISTINCT FROM 'service_role' AND current_user NOT IN ('postgres', 'supabase_admin') THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;` inside all 5 business RPCs.
     - Revoke `INSERT, UPDATE, DELETE` from `authenticated` on `clients`, `enquiries`, `bookings`, `events`, `tasks` (forcing all CRM/Ops mutations through Hono), **or** enforce strict column-level `GRANT`s + `BEFORE UPDATE` triggers matching `protect_staff_profile_privileged_columns`.
     - Tighten `staff_profiles_read` (`deleted_at IS NULL` check) and restrict `spaces` / `space_booking_requests` mutations (`is_admin()` for `spaces` pricing/creation; pending request rate/count cap for clients).
  2. **Trusted Proxy IP & Pre-Auth Rate Limit Fix (`backend/src/http/middleware/`):**
     - Update `extractClientIp` to read verified edge headers or rightmost untrusted hop based on `TRUSTED_PROXY_COUNT` (validated in `env.ts`).
     - Key global `GENERAL_API` strictly by verified IP (not arbitrary `Bearer` strings), reject non-JWT Bearer tokens (`parts.length !== 3`) before Supabase calls, and add a post-auth `userId` rate limiter.
  3. **Production Env Fail-Fast (`backend/src/env.ts`):**
     - Require `TURNSTILE_SECRET_KEY`, `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN`, and `ENABLE_OPENAPI_DOCS=false` when `NODE_ENV === "production"`.
- **Milestone & Verification Gate:**
  - Integration test in `postgres-rls-and-rpcs.test.ts` proves `anon` and `authenticated` PostgREST calls to `/rest/v1/rpc/*` and `PATCH /rest/v1/bookings` fail with `401/403 (42501)`.
  - Security test proves forged `X-Forwarded-For` and fake `Authorization: Bearer random` headers cannot bypass rate limits.

---

### Phase 1 — Admin Route Cloaking & Portal Separation (Days 4–8)
**Objective:** Ensure zero public knowledge of Admin URLs, Admin UI navigation, or Admin provisioning mechanisms.

- **Deliverables:**
  1. **Portal Decoupling Architecture:**
     - Split Admin console onto a dedicated private deployment/origin (e.g., behind Cloudflare Zero Trust Access / Tailscale / IP allowlist) **OR** (if single Next.js app) implement `middleware.ts` stealth `404` gating on `ADMIN_PORTAL_PREFIX` using verified `HttpOnly` admin session cookies.
     - Remove `staff_profiles` query and `/admin` redirect from public [AuthForm.tsx](../frontend/src/components/AuthForm.tsx#L83-L95); strip `ADMIN_NAV` from public client bundles.
  2. **Admin Onboarding Lockdown:**
     - Confirm `auth.users` public signup can **never** create `staff_profiles`.
     - Host `/accept-invite` exclusively on the internal/staff portal; require MFA enrollment during first-time admin activation.
  3. **Frontend Security Headers (`frontend/next.config.ts` / `middleware.ts`):**
     - Add `Strict-Transport-Security`, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy`, and nonce-based `Content-Security-Policy`.
  4. **Canary / Honeypot Routes:**
     - Mount decoy `/admin` (on public origin) and `/api/internal/export` returning `404` while emitting high-priority security alerts with client fingerprint.
- **Milestone & Verification Gate:**
  - Inspecting built public Next.js `.next/static/` JS chunks finds zero `/admin` routes, zero `ADMIN_NAV` labels, and zero admin API paths.
  - Unauthenticated/coordinator requests to admin portal routes return `404` (or edge Zero-Trust block), never `302 /login` or `403`.

---

### Phase 2 — Identity Hardening: Password Policy, Google OAuth, Onboarding & `aal2` MFA (Days 9–14)
**Objective:** Enforce enterprise password standards, add safe Google Sign-In + client onboarding, and enforce `aal2` MFA & session revocation.

- **Deliverables:**
  1. **Standard + Breached-Password Policy (`packages/shared/src/schemas/common.ts`, `frontend/`, `supabase/config.toml`):**
     - Upgrade `PasswordPolicySchema` to require: `min(10)` (or `min(12)` for staff/admin, `max(128)`), `>= 1` uppercase `[A-Z]`, `>= 1` lowercase `[a-z]`, `>= 1` digit `[0-9]`, `>= 1` symbol `[^A-Za-z0-9]`, plus breached-password check (HIBP k-Anonymity) and email/name substring rejection.
     - Sync `AuthForm.tsx` client validation + live strength/checklist UX + `supabase/config.toml` (`minimum_password_length = 10`, `password_requirements = "lower_upper_letters_digits_symbols"`).
     - Remove unused/dead `getUsers()` in [api.ts](../frontend/src/lib/api.ts#L85-L97).
  2. **Google OAuth + Client `/onboarding` Flow (`frontend/` + `supabase/migrations/`):**
     - Add "Continue with Google" on `/login` and `/signup` via `supabase.auth.signInWithOAuth({ provider: "google", options: { redirectTo: "${origin}/auth/callback" } })`.
     - Create `/auth/callback` and `/onboarding` pages:
       - **Strict Identity Isolation:** Google OAuth public signup only provisions `customer_profiles` (update `create_customer_profile_for_signup` trigger to handle `provider = 'google'` safely when email is verified and NOT present in `staff_profiles`).
       - If a Google OAuth email matches an active `staff_profiles` row: reject on public client portal or route through staff MFA (`aal2`) verification—**never** allow Google OAuth to bypass staff suspension or admin MFA.
       - New Google clients land on `/onboarding` to complete `full_name`, `phone`, and terms acceptance before entering `/spaces`.
  3. **Strict `aal2` MFA & Session Hygiene (`backend/src/infrastructure/auth/`, `settings.service.ts`):**
     - Verify JWT `aal` claim (`aal === "aal2"`) in `auth.middleware.ts` for all users with TOTP enrolled, and mandate MFA enrollment for all `admin` accounts.
     - Call `revokeGlobalSessions` (other sessions) in `changeMyPassword` and `completeFirstLogin`; rate-limit `changeMyPassword` with `AUTH_SENSITIVE` (5–10 attempts / 15 min per user).
     - Make `acceptInvite` atomic (claim `staff_invitations` with `WHERE accepted_at IS NULL AND revoked_at IS NULL`) and roll back orphaned `auth.users` on profile failure.
- **Milestone & Verification Gate:**
  - Unit & E2E tests verify weak passwords (`12345678`, `abcdefgh`, `Abcdefgh`, `Password1`) are rejected on frontend, shared Zod, and Supabase Auth.
  - Security tests verify `aal1` admin tokens receive `403 MFA_REQUIRED` on `/api/payments` and `/api/staff`.
  - Google OAuth test verifies new client creates `customer_profiles` via `/onboarding`, and cannot create or escalate to `staff_profiles`.

---

### Phase 3 — Resilience, Data Protection & Performance Optimization (Days 15–19)
**Objective:** Eliminate DoS/OOM surfaces, enforce transport/DB safety, and optimize auth & export performance.

- **Deliverables:**
  1. **Streaming Body Limits & Export Scalability:**
     - Replace `c.req.raw.clone().text()` in [body-limit.ts](../backend/src/http/middleware/body-limit.ts) with streaming `ReadableStream` byte counting.
     - Migrate `export-data-loader.ts` coordinator scope queries to `withActorRls` SQL `JOIN`s with hard row caps (`LIMIT 10000`), remove inline fallback for bulk exports when Trigger.dev is configured, and move signed URL minting out of `listExports` into `getExportJob`.
  2. **Auth Latency & Redis Atomicity:**
     - Switch `verifyAccessToken` to local JWKS verification (`jose`) + 30–60s Redis status/revocation cache (busted immediately on `/logout-all`, `changeMyPassword`, and `updateStaff` suspend/archive).
     - Replace two-step `INCR`+`PEXPIRE` in [rate-limiter.ts](../backend/src/infrastructure/security/rate-limiter.ts) with an atomic Redis Lua `EVAL` sliding-window script.
  3. **DB Pool, Validation & Infra Hardening:**
     - Enforce `ssl: "require"` (in production), `statement_timeout`, and a non-superuser `NOBYPASSRLS` Postgres role for `withActorRls` in [pool.ts](../backend/src/infrastructure/db/pool.ts).
     - Validate IANA `timezone` in `UpdateStudioSettingsSchema` ([settings.ts](../packages/shared/src/schemas/settings.ts#L51)), enforce `storagePath` regex in `CreateGalleryItemRequestSchema` ([public.ts](../packages/shared/src/schemas/public.ts#L68)), strip `[\r\n]` from email subjects, and scope `staff_profiles` lookups in `getTaskDetail` / `getBookingDetail` / `getEventWorkspace` to referenced IDs only.
     - Add `locked_until` lease recovery on `idempotency_keys`, pin SRI or disable `/docs` in production, and point Docker `HEALTHCHECK` in [Dockerfile](../backend/Dockerfile#L37-L38) to `/health`.
- **Milestone & Verification Gate:**
  - Load/stress test verifies chunked >100 KB bodies abort before buffering, local JWKS auth reduces p95 auth overhead from ~50–100 ms to <5 ms, and `npm run test`, `npm run typecheck`, `npm run lint`, and `npm run openapi:check` pass.

---

### Phase 4 — Adversarial Testing, Monitoring & Production Cutover (Days 20–22)
**Objective:** Prove every defense under live attack simulation and wire operational alerting.

- **Deliverables:**
  1. Expanded security & integration test suites (`backend/tests/security/` + `postgres-rls-and-rpcs.test.ts`) covering all 19 attack classes in Section 4.
  2. Sentry alert rules for `42501` RLS denials, canary/honeypot hits, `5xx` spikes, and failed `changeMyPassword` bursts.
  3. Updated [PRODUCTION_RUNBOOK.md](./PRODUCTION_RUNBOOK.md) with Cloudflare Access / separate admin origin checklist, Google OAuth client IDs, and 90-day rotation verification.
- **Milestone & Verification Gate:**
  - Full CI green + live Supabase staging penetration checklist signed off with zero Critical/High open findings.
