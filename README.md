<div align="center">

# ✨ Élégans Events

### *Events designed to be **felt**, not just seen.*

**A luxury event management studio platform — pairing an editorial Next.js 16 public showcase with a zero-trust Hono + TypeScript REST API, shared Zod contracts, and Supabase PostgreSQL RLS & atomic RPCs.**

[![Node.js](https://img.shields.io/badge/Node.js-%E2%89%A522_LTS-339933?style=flat-square&logo=node.js&logoColor=white)](https://nodejs.org/)
[![Next.js](https://img.shields.io/badge/Next.js-16.5.1-000000?style=flat-square&logo=next.js&logoColor=white)](https://nextjs.org/)
[![Hono](https://img.shields.io/badge/Hono-4.x_OpenAPI-E36002?style=flat-square&logo=hono&logoColor=white)](https://hono.dev/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.9_Strict-3178C6?style=flat-square&logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![Supabase](https://img.shields.io/badge/Supabase-PostgreSQL_%2B_RLS_%2B_RPCs-3ECF8E?style=flat-square&logo=supabase&logoColor=white)](https://supabase.com/)
[![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS-4.3-06B6D4?style=flat-square&logo=tailwindcss&logoColor=white)](https://tailwindcss.com/)

</div>

---

## 📖 Table of Contents

- [About the Platform](#-about-the-platform)
- [System Architecture](#-system-architecture)
- [Monorepo Topology](#-monorepo-topology)
- [Public Showcase Frontend (`frontend/`)](#-public-showcase-frontend-frontend)
- [Backend API & Clean Architecture (`backend/`)](#-backend-api--clean-architecture-backend)
- [Database, RLS & Concurrency Guarantees (`supabase/`)](#-database-rls--concurrency-guarantees-supabase)
- [Background Jobs & Notifications](#-background-jobs--notifications)
- [Quick Start: Running on Localhost](#-quick-start-running-on-localhost)
- [Environment Configuration](#-environment-configuration)
- [Scripts, Testing & CI Gates](#-scripts-testing--ci-gates)
- [Documentation Index](#-documentation-index)

---

## 🏛️ About the Platform

**Élégans Events** is built to run the full lifecycle of a bespoke event planning studio—spanning weddings, corporate summits, galas, and private milestone celebrations—from the first prospective client enquiry on the public website to day-of floor coordination, vendor logistics, and multi-currency financial settlement.

The project is designed around **four experience tracks** (documented across 56 UI screens in [`docs/ELEGANS_UI_REFERENCE.md`](./docs/ELEGANS_UI_REFERENCE.md)):

| Track | Audience | Scope | Current Codebase Status |
| :--- | :--- | :--- | :--- |
| **1. Public Website** | Prospective Clients | Editorial marketing site, service showcases, portfolio gallery, and event enquiry form | **Live in `frontend/`** (7 App Router pages; `ContactForm` ready to wire to `/api/public/enquiries`) |
| **2. Shared Auth Portal** | Studio Staff & Owners | Portal sign-in, invite acceptance, forced first-login password change, TOTP 2FA | **Backend ready** in `backend/src/http/routes/auth.routes.ts` & `supabase/` |
| **3. Business Owner Desktop** | Administrator / Owner | Full 11-module studio command center (Dashboard, Calendar, Clients, Enquiries, Events, Bookings, Vendors, Payments, Tasks, Staff, Settings + Notifications & Audit Logs) | **Backend ready** across all 17 API route groups & PostgreSQL RPCs |
| **4. Coordinator Portal** | Event Coordinators | Scoped 8-module operational workspace (`assigned_lead`, `co_lead`, `support`) with strict RLS isolation and financial redaction | **Backend & RLS ready** with server-side scope & financial projection |

---

## 🧭 System Architecture

```mermaid
flowchart LR
    subgraph Client["Experience Layer"]
        WEB["Public Website<br/>Next.js 16 · React 19 · Tailwind 4<br/>(frontend/)"]
        PORTAL["Owner & Coordinator Portals<br/>(API-backed via OpenAPI 3.1)"]
    end

    subgraph Shared["Shared Contracts (packages/shared)"]
        ZOD["Zod Schemas · Enums<br/>Permissions · Error Codes · DB Types"]
    end

    subgraph API["Hono REST API (backend/src)"]
        HTTP["HTTP Layer<br/>OpenAPI Routes · Auth · RBAC<br/>Idempotency · Rate Limit"]
        APP["Application Services<br/>CRM · Operations · Finance<br/>Staff · Platform"]
        DOM["Domain Rules<br/>Booking State Machine · Timezone<br/>Financial Visibility · CSV"]
        INFRA["Infrastructure Adapters<br/>Supabase · Drizzle Pooler · Resend<br/>PDFKit · Upstash Redis · Turnstile · Sentry"]
    end

    subgraph Data["Supabase Platform (supabase/)"]
        AUTH["Supabase Auth + TOTP MFA"]
        PG["PostgreSQL + RLS<br/>GiST Shift Lock · Atomic RPCs"]
        STORE["Storage Buckets<br/>avatars · public-gallery · exports"]
        RT["Realtime Notifications"]
    end

    subgraph Jobs["Trigger.dev v4 Workers"]
        J1["daily-task-reminders"]
        J2["upcoming-shift-reminders"]
        J3["async-export-job (CSV / PDF)"]
        J4["cleanup-expired-records"]
    end

    WEB -->|"Public Enquiries & Gallery"| HTTP
    PORTAL -->|"Bearer JWT + Idempotency-Key"| HTTP
    Shared -.->|"Single Source of Truth"| WEB
    Shared -.->|"Single Source of Truth"| API
    HTTP --> APP --> DOM
    APP --> INFRA
    INFRA --> AUTH
    INFRA --> PG
    INFRA --> STORE
    PG --> RT
    APP -->|"Dispatch"| Jobs
    Jobs --> PG
    Jobs --> STORE
```

---

## 🗂️ Monorepo Topology

```text
Elegans-Event-WA-Project/
├── package.json                          # Root npm workspaces ("backend", "packages/*")
├── tsconfig.base.json                    # Strict TypeScript 5.9 baseline
├── eslint.config.mjs                     # ESLint + custom enum .match() guard
├── .env.example                          # Root/backend environment template
├── AGENTS.md                             # Engineering & security guardrails
│
├── frontend/                             # Standalone Next.js 16.5 App Router app
│   ├── package.json                      # Next.js 16.5.1, React 19.3.1, Tailwind CSS 4.3.3
│   ├── next.config.ts                    # cacheComponents, partialPrefetching, local image patterns
│   ├── public/images/                    # Curated luxury wedding, corporate & gala photography
│   └── src/
│       ├── app/                          # /, /about, /services, /weddings, /corporate-events, /special-occasions, /contact
│       ├── components/                   # Navbar, Footer, PageHero, SplitIntro, Gallery, ContactForm, Icons, etc.
│       └── lib/                          # data.ts (copy/catalog) & api.ts (NEXT_PUBLIC_API_URL client)
│
├── packages/
│   └── shared/                           # @elegans/shared — Zod v4 schemas, enums, permissions, DB types
│       └── src/
│           ├── enums.ts                  # Roles, statuses, currencies (USD/PKR/GBP), payment methods
│           ├── errors.ts                 # Canonical ERROR_CODES registry
│           ├── permissions.ts            # Role tiers & granular permission keys
│           ├── schemas/                  # 17 domain Zod schema modules
│           └── types/database.types.ts   # Generated Supabase TypeScript types
│
├── backend/                              # @elegans/backend — Hono + Zod OpenAPI REST API
│   ├── src/
│   │   ├── app.ts                        # App composition, CORS, rate limiting, /openapi.json & /docs
│   │   ├── env.ts                        # Fail-fast Zod environment validation
│   │   ├── index.ts                      # Node server entrypoint & graceful pool shutdown
│   │   ├── instrument.ts                 # Sentry instrumentation bootstrap
│   │   ├── http/                         # Routes (17 routers), middleware & HTTP schemas
│   │   ├── application/                  # Services (crm, finance, operations, platform, staff) & ports
│   │   ├── domain/                       # Pure business logic (lifecycle, pagination, timezone, visibility, csv)
│   │   ├── infrastructure/               # Supabase, Drizzle pooler, Resend templates, PDFKit, Redis, Turnstile
│   │   ├── jobs/                         # Trigger.dev v4 scheduled & async tasks
│   │   └── scripts/                      # OpenAPI generator & query benchmark scripts
│   └── tests/                            # Phase 0–5, security penetration & real-Postgres integration suites
│
├── supabase/
│   ├── config.toml                       # Local Supabase stack config (Auth, Storage, Postgres)
│   ├── seed.sql                          # Idempotent Karachi/London studio demo dataset (50+ records)
│   └── migrations/                       # 6 chronological SQL migrations (schema, RLS, RBAC, RPCs)
│
├── docs/
│   ├── BACKEND_ARCHITECTURE_PLAN.md      # Unified architecture & 16-domain schema spec
│   ├── BACKEND_IMPLEMENTATION_PHASED_PLAN.md # Phased engineering blueprint & UX contracts
│   ├── ELEGANS_UI_REFERENCE.md           # 87-page Figma PDF screen & design grammar reference
│   ├── PRODUCTION_RUNBOOK.md             # Cloud cutover, pooling (:6543 vs :5432), PITR & alerts
│   └── openapi.json                      # Checked-in OpenAPI 3.1 specification
│
└── .github/workflows/ci.yml              # Build, typecheck, lint, OpenAPI check, Vitest & local Supabase CI
```

---

## 🎨 Public Showcase Frontend (`frontend/`)

The `frontend/` package delivers an editorial luxury experience built with **Next.js 16.5.1 (App Router)**, **React 19.3.1**, and **Tailwind CSS 4.3.3**:

- **Design Tokens (`frontend/src/app/globals.css`)**: Deep obsidian-plum (`#17121f` / `#2a1d32`), warm alabaster cream (`#f4efe8`), and dusty champagne rose (`#d8a6a6` / `#edc9c5`), paired with **Poppins** (`--font-sans`) and **Outfit** as the fallback sans font, with **Great Vibes** (`--font-script`) for script accents via `next/font/google`.
- **Editorial Silhouettes**: Arched photo frames (`.arch`), floating glass chips, animated category marquee, and high-resolution studio photography in `frontend/public/images/`.
- **App Router Pages**:
  - `/` — Full studio showcase: hero, marquee, about split, 6-card services grid, weddings highlight, corporate split, special occasions trio, and bento gallery.
  - `/about` — Brand story, 4-step process (`Discover → Design → Deliver → Celebrate`), and studio milestones (`500+` events, `15+` years, `450+` clients).
  - `/services` — Comprehensive capabilities across Weddings, Corporate Events, Special Occasions, Décor & Styling, Venue & Vendors, and Event Coordination.
  - `/weddings`, `/corporate-events`, `/special-occasions` — Dedicated service verticals and curated galleries.
  - `/contact` — Interactive public event enquiry form (`ContactForm.tsx`) collecting name, email, phone, event type, optional date, and event brief.

---

## ⚙️ Backend API & Clean Architecture (`backend/`)

The backend follows a layered **Ports & Adapters (Clean Architecture)** layout:

- **HTTP Layer (`backend/src/http/`)**: `@hono/zod-openapi` routes validating every request/response against `@elegans/shared`, wrapped in deterministic error envelopes (`{ error: { code, message, requestId, fieldErrors } }`), `Idempotency-Key` deduplication, body-size limits, security headers, and sliding-window rate limits (Upstash Redis with in-memory fallback).
- **Application Layer (`backend/src/application/`)**: Domain-grouped services (`crm/`, `operations/`, `finance/`, `staff/`, `platform/`) orchestrated through explicit ports (`auth.port.ts`, `email.port.ts`, `idempotency.port.ts`, `rate-limit.port.ts`).
- **Domain Layer (`backend/src/domain/`)**: Pure, framework-free rules for the 11-stage booking lifecycle state machine, role-based financial redaction, studio-timezone calendar bucketing, export scope resolution, CSV formatting, and pagination.
- **Infrastructure Layer (`backend/src/infrastructure/`)**: Per-request JWT-scoped Supabase client (`rls-query.ts`), Drizzle ORM via Supabase Transaction Pooler (`:6543`), Resend HTML email templates, `pdfkit` binary PDF export renderer, Cloudflare Turnstile verification, Sentry error capture, and PII-redacting Pino logging.

### API Route Surface

| Mount Path | Capabilities | Primary Access |
| :--- | :--- | :--- |
| `GET /health`, `GET /ready` | Liveness & live Postgres/Supabase readiness checks | Public |
| `GET /openapi.json`, `GET /docs` | Auto-generated OpenAPI 3.1 spec & Scalar API Reference (`NODE_ENV !== 'production'` or `ENABLE_OPENAPI_DOCS=true`) | Dev / Docs |
| `/api/public` | Rate-limited public enquiry intake (with Turnstile hook) & published gallery feed | Public |
| `/api/gallery` | Curated portfolio item uploads, metadata updates & publishing | Admin |
| `/api/auth` | Invite token verification, invite acceptance, first-login password gate, session activity ping | Public Token / Authenticated |
| `/api/dashboard` | Composite Owner & Coordinator KPIs and attention feeds | Admin / Coordinator |
| `/api/calendar` | Unified events + tasks feed (`day \| week \| month`) bucketed in studio timezone | Role-Scoped |
| `/api/clients`, `/api/vendors` | Client CRM, VIP flagging, vendor directory & event vendor links | Admin / Scoped Coordinator |
| `/api/enquiries`, `/api/bookings` | Enquiry triage, 1:1 `ENQ → BK` conversion, 11-stage lifecycle, readiness checklist, notes | Admin / Scoped Coordinator |
| `/api/events`, `/api/tasks` | Multi-link event wizard, overlap-safe staff shift assignments, milestone tasks & logs | Admin / Scoped Coordinator |
| `/api/payments` | Immutable ledger (`deposit`, `additional_payment`, `refund`), `PAY-` / `RCP-` receipts | Admin only (sanitized status on Bookings/Clients) |
| `/api/staff`, `/api/settings` | Dual staff onboarding (Invite Link or Initial Password), profile & studio settings | Admin / Self |
| `/api/notifications`, `/api/exports`, `/api/audit-logs` | Real-time unread feed, async CSV/PDF export jobs, immutable compliance trail | User-Scoped / Admin |

---

## 🛡️ Database, RLS & Concurrency Guarantees (`supabase/`)

Six chronological migrations under `supabase/migrations/` establish the database foundation:

1. **Zero Double-Booking (Database-Enforced)**: `staff_assignments` enforces a PostgreSQL GiST exclusion constraint (`EXCLUDE USING gist (staff_id WITH =, tstzrange(shift_start, shift_end, '[)') WITH &&)`), paired with `SELECT ... FOR UPDATE` inside `assign_staff_to_event` and `create_event_with_links` RPCs (`409 STAFF_SHIFT_OVERLAP` on collision).
2. **Immutable Financial Ledger & Multi-Currency Honesty**: `payments` blocks destructive updates/deletes via triggers. `record_manual_payment` locks the booking row, rejects overpayments or over-refunds, generates sequential `PAY-` and `RCP-` codes, and dynamically computes totals in `booking_financial_summary` grouped cleanly by `USD`, `PKR`, or `GBP`.
3. **Default-Deny Row Level Security**: Every table in `public` enables RLS with `SECURITY DEFINER` helpers (`is_admin()`, `has_event_access()`, `has_booking_access()`, `has_client_access()`).
4. **Physical Financial Redaction**: Coordinators without `payment:read_summary` never receive monetary amounts or ledger lines; even with `payment:read_summary`, serializers expose only status/percentage summaries (`deposit_status`, `paid_percentage`, `balance_due_date`).
5. **PostgREST Enum Safety**: Mutations resolve UUID primary keys first and filter via `.eq("id", uuid)`—never `.match()` on PostgreSQL enum columns (enforced by ESLint).

---

## ⚡ Background Jobs & Notifications

Powered by **Trigger.dev v4** (`backend/src/jobs/`) and **Resend**:

- `daily-task-reminders`: Hourly cron checking `08:00` in `studio_settings.timezone` to email staff with tasks due today/tomorrow or overdue.
- `upcoming-shift-reminders`: Scheduled/delayed briefings ahead of assigned event `start_time`.
- `async-export-job`: Generates scoped CSV or binary `pdfkit` PDF exports to the private `exports` Supabase Storage bucket and notifies the requester.
- `cleanup-expired-records`: Cleans up expired `idempotency_keys` and stale operational artifacts.
- **Transactional Emails (Resend)**: Branded HTML templates for staff invites (`72h` SHA-256 hashed tokens), public enquiry receipts & owner alerts, shift assignments, booking status transitions, and payment receipts.

---

## 🚀 Quick Start: Running on Localhost

### Prerequisites
- **Node.js** `>= 22.0.0` and **npm** `>= 10.0.0`
- A **Supabase** project (Cloud or local via [Supabase CLI](https://supabase.com/docs/guides/cli)) for the backend API

### 1. Run the Frontend Showcase (`http://localhost:3000`)

> **Note:** `frontend/` manages its own `package-lock.json` separately from the root npm workspaces (`backend`, `packages/*`).

```powershell
cd frontend
npm install
npm run dev
```

Open **[http://localhost:3000](http://localhost:3000)** in your browser to explore the refreshed Élégans Events website (`/`, `/about`, `/services`, `/weddings`, `/corporate-events`, `/special-occasions`, `/contact`).

### 2. Run the Backend API (`http://localhost:4000`)

From the repository root:

```powershell
# 1. Install root, shared, and backend dependencies
npm install

# 2. Configure backend environment variables
Copy-Item backend/.env.example backend/.env
# Fill in your Supabase URL/keys, DATABASE_URL (:6543 pooler), and INVITE_TOKEN_SECRET (32+ chars)

# 3. Build @elegans/shared and start the Hono dev server with hot reload
npm run dev:backend
```

Once running, verify locally:
- **Health check:** [http://localhost:4000/health](http://localhost:4000/health)
- **Readiness check:** [http://localhost:4000/ready](http://localhost:4000/ready)
- **Interactive API Docs (Scalar):** [http://localhost:4000/docs](http://localhost:4000/docs)
- **OpenAPI 3.1 JSON:** [http://localhost:4000/openapi.json](http://localhost:4000/openapi.json)

### 3. Apply Database Migrations & Seed Data (Supabase)

```powershell
supabase login
supabase link --project-ref <your-project-ref>
supabase db push --linked
```

To load the studio demo dataset (`50+` records across staff, clients, enquiries, bookings, events, vendors, payments, tasks, notifications, and gallery), execute `supabase/seed.sql` in the Supabase SQL Editor or via `psql` against `DIRECT_DATABASE_URL` (`:5432`).

---

## 🔐 Environment Configuration

### Backend (`backend/.env`)

| Variable | Required | Description |
| :--- | :---: | :--- |
| `NODE_ENV` | Yes | `development` \| `test` \| `production` (defaults to `development`) |
| `PORT` | No | HTTP port (defaults to `4000`) |
| `FRONTEND_ORIGIN` | Yes | Comma-separated allowed CORS origins (e.g., `http://localhost:3000`) |
| `ENABLE_OPENAPI_DOCS` | No | Set `true` to expose `/docs` and `/openapi.json` |
| `SUPABASE_URL` | Yes | Supabase project URL |
| `SUPABASE_ANON_KEY` | Yes | Supabase anon/publishable key |
| `SUPABASE_SERVICE_ROLE_KEY` | Yes | Server-only service role key (never expose to browsers) |
| `DATABASE_URL` | Yes | Supabase Transaction Pooler URI (`:6543`, `prepare: false`) |
| `DIRECT_DATABASE_URL` | Migrations | Direct Postgres session URI (`:5432`) for CLI migrations/seeds |
| `INVITE_TOKEN_SECRET` | Yes | Random secret (`>= 32` chars) for HMAC/SHA-256 invite token handling |
| `RESEND_API_KEY` / `RESEND_FROM_EMAIL` | Optional | Transactional emails via Resend |
| `TRIGGER_SECRET_KEY` / `TRIGGER_PROJECT_REF` | Optional | Trigger.dev v4 background job execution |
| `TURNSTILE_SECRET_KEY` | Optional | Cloudflare Turnstile bot verification for public enquiries |
| `UPSTASH_REDIS_REST_URL` / `UPSTASH_REDIS_REST_TOKEN` / `RATE_LIMIT_REDIS_URL` | Optional | Distributed rate limiting (falls back to in-memory locally) |
| `SENTRY_DSN` / `SENTRY_RELEASE` | Optional | Error & performance monitoring |

### Frontend (`frontend/.env.local`, when connecting API calls)

| Variable | Required | Description |
| :--- | :---: | :--- |
| `NEXT_PUBLIC_API_URL` | When wired | Base URL of the Hono API (e.g., `http://localhost:4000`) used by `frontend/src/lib/api.ts` |

---

## 🧪 Scripts, Testing & CI Gates

### Root Workspace Commands (`packages/shared` & `backend`)

```powershell
npm run build             # Compile @elegans/shared and @elegans/backend
npm run typecheck         # Strict TypeScript check across shared & backend
npm run lint              # ESLint + custom enum .match() guard
npm run openapi:generate  # Regenerate docs/openapi.json from Zod OpenAPI routes
npm run openapi:check     # Verify docs/openapi.json matches current backend routes
npm test                  # Run Vitest unit & security penetration suites
```

### Frontend Commands (`cd frontend`)

```powershell
npm run dev               # Start Next.js 16 dev server on http://localhost:3000
npm run build             # Production webpack build
npm run start             # Start production Next.js server
npm run lint              # Run ESLint across frontend/
```

Every push/PR to `main` runs `.github/workflows/ci.yml`, validating builds, strict TypeScript, ESLint rules, OpenAPI 3.1 contract sync, Vitest security/domain suites, `supabase db lint --local`, and live PostgreSQL RLS & RPC integration tests (`RUN_DB_INTEGRATION_TESTS=true`).

---

## 📚 Documentation Index

- **[Backend Architecture Plan](./docs/BACKEND_ARCHITECTURE_PLAN.md)** — Canonical 16-domain schema, RLS model, RPCs & Hono endpoints
- **[Phased Implementation Blueprint](./docs/BACKEND_IMPLEMENTATION_PHASED_PLAN.md)** — Security pillars, UX contracts & milestone roadmap
- **[UI & Visual Specification](./docs/ELEGANS_UI_REFERENCE.md)** — Complete 87-page Figma PDF breakdown across all 56 screens
- **[Production Runbook](./docs/PRODUCTION_RUNBOOK.md)** — Supabase Cloud cutover, `:6543` vs `:5432` pooling, PITR drills & alerts
- **[OpenAPI 3.1 Specification](./docs/openapi.json)** — Machine-readable REST API contract
- **[Repository Agent Rules](./AGENTS.md)** — Verification gates and security boundaries
