# Élégans Events Backend — Production Cutover, Database Pooling & Recovery Runbook

## 1. Supabase Cloud Setup (No Local Docker Required)

All database provisioning, migrations, RLS policies, Storage buckets, and Realtime publications target **Supabase Cloud directly**.

### Connection String Hygiene (Mandatory)
| Usage | Connection Host / Port | Options Required |
| :--- | :--- | :--- |
| Runtime API (`backend/` Hono + Trigger.dev workers) | Supabase **Transaction Pooler** (`:6543`) | `prepare: false`, `max: 10` per instance (`DATABASE_URL`) |
| Schema migrations & seed execution (`supabase db push`) | Direct Postgres (`:5432`) or Supabase SQL Editor | Session mode (`DIRECT_DATABASE_URL`) |

> **Critical Rule:** Never point Drizzle runtime traffic (`DATABASE_URL`) at direct port `5432` in serverless/container deployments, and never run `supabase db push` through transaction pooler port `6543`.

### Migration Push Order
When connecting to your remote Supabase Cloud project for the first time:
```powershell
supabase login
supabase link --project-ref <your-supabase-project-ref>
supabase db push --linked
```
Migrations execute sequentially:
1. `20261204000100_extensions_enums_tables.sql` — Extensions, 14 enums, sequence-backed code generators, 23 tables, GiST `staff_assignments_no_overlap` constraint, `booking_financial_summary` view (`security_invoker = true`), indexes.
2. `20261204000200_rls_audit_and_storage.sql` — Default-deny RLS policies, immutability triggers (`audit_logs`, `payments`), privilege-escalation triggers (`staff_profiles`), Storage buckets & RLS, `supabase_realtime` notification publication.
3. `20261204000300_seed_rbac_and_settings.sql` — Canonical singleton `studio_settings`, `roles`, 28 granular `permissions`, and `role_permissions`.
4. `20261205000100_phase3_booking_event_rpcs.sql` — `convert_enquiry_to_booking`, `update_booking_status`, `assign_staff_to_event`, `create_event_with_links`.
5. `20261205000200_phase4_payment_and_export_rpcs.sql` — `export_jobs` table/RLS, `exports` MIME update, and `record_manual_payment` atomic RPC.

To load the demo dataset matching all 56 UI screens (`50+` records across Staff, Clients, Enquiries, Bookings, Events, Vendors, Payments, Tasks, Notifications, and Gallery):
Run `supabase/seed.sql` once inside the **Supabase Cloud SQL Editor** (or via `psql "$env:DIRECT_DATABASE_URL" -f supabase/seed.sql`). The script is idempotent via `ON CONFLICT DO NOTHING`.

---

## 2. Supabase Pro Upgrade, PITR Backups & Restore Drill

Before opening staging to studio staff or going live in production:
1. **Upgrade Supabase Project to Supabase Pro**:
   - Prevents the 7-day inactivity auto-pause on Free Tier projects.
   - Enables daily automated backups and **Point-in-Time Recovery (PITR)**.
2. **Quarterly Restore Verification Drill**:
   - Restore the latest PITR snapshot into an isolated scratch branch/project in Supabase Dashboard.
   - Run row-count and ledger balance integrity verification:
     ```sql
     SELECT COUNT(*) AS payments_count, COALESCE(SUM(amount), 0) AS ledger_volume FROM public.payments;
     SELECT COUNT(*) AS mismatched_balances FROM public.booking_financial_summary WHERE remaining_balance < 0 OR net_paid < 0;
     ```
   - Expected result: `mismatched_balances = 0`.

---

## 3. Hot Query `EXPLAIN ANALYZE` Verification

Verify index usage in Supabase SQL Editor after seeding and once production rows grow past `1,000+`:

```sql
-- 1. Executive Dashboard Upcoming Events & Tasks
EXPLAIN ANALYZE
SELECT id, event_code, title, event_date, start_time, status
FROM public.events
WHERE deleted_at IS NULL AND status <> 'cancelled' AND event_date >= CURRENT_DATE
ORDER BY event_date ASC, start_time ASC
LIMIT 10;

-- 2. Calendar Window Boundary Query
EXPLAIN ANALYZE
SELECT id, task_code, title, due_at, status
FROM public.tasks
WHERE deleted_at IS NULL AND status <> 'completed'
ORDER BY due_at ASC;

-- 3. Bookings List & Reference Lookup
EXPLAIN ANALYZE
SELECT id, booking_code, reference_id, status, agreed_amount
FROM public.bookings
WHERE deleted_at IS NULL AND status = 'confirmed'
ORDER BY created_at DESC
LIMIT 20;

-- 4. Payments Ledger by Client & Date
EXPLAIN ANALYZE
SELECT id, payment_code, receipt_code, payment_type, amount, payment_date
FROM public.payments
ORDER BY payment_date DESC, created_at DESC
LIMIT 20;
```

---

## 4. Monitoring, Alerts & Secret Rotation

### Sentry Alert Rules
Configure alert rules in Sentry before launch:
1. **Error Rate Spike**: `> 1%` HTTP `5xx` responses over any 5-minute window -> PagerDuty/Slack alert.
2. **RPC / Database Integrity Anomaly**: Any unhandled PostgreSQL error other than expected `409`/`422` domain errors (`STAFF_SHIFT_OVERLAP`, `PAYMENT_EXCEEDS_BALANCE`, `STALE_RECORD`).
3. **Trigger.dev Worker Failure**: Any exhausted retry on `daily-task-reminders`, `upcoming-shift-reminders`, `async-export-job`, or `cleanup-expired-records`.
4. **Uptime Probe**: Poll `GET /ready` every 60s (alerts if non-200 for `>= 2` consecutive checks).

### 90-Day Secret Rotation Cadence
Rotate these environment secrets quarterly with zero downtime:
1. `INVITE_TOKEN_SECRET`: Rotate once active pending invites are accepted/expired (or support dual verification window).
2. `RESEND_API_KEY`: Generate secondary key -> deploy `backend/` & Trigger.dev -> revoke old key.
3. `TRIGGER_SECRET_KEY`: Update environment variables via Trigger.dev Dashboard -> redeploy `backend/`.
4. `SUPABASE_SERVICE_ROLE_KEY`: Only rotate during coordinated maintenance if compromised; update server-side secret stores immediately (never exposed to browser clients).

---

## 5. Production Pre-Flight Checklist

- [ ] `NODE_ENV=production` and `ENABLE_OPENAPI_DOCS=false` in production `backend/`.
- [ ] `FRONTEND_ORIGIN` restricted to exact HTTPS studio + public website origins (zero wildcards).
- [ ] `supabase/config.toml` deployed settings match Cloud Auth: `enable_signup = false`, password length >= 8 with uppercase + digit/symbol requirements, TOTP MFA enabled.
- [ ] Storage buckets `avatars` (private, `2 MB`), `public-gallery` (public, `8 MB`), and `exports` (private, `25 MB`, `text/csv`, `application/pdf`, `text/html`) active with RLS policies.
- [ ] Trigger.dev workers deployed from `backend/` (`npx trigger deploy`).
- [ ] First Business Owner Admin provisioned securely and tested with MFA login.
