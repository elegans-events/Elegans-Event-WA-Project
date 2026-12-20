import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const MIGRATIONS_DIR = path.resolve(process.cwd(), "../supabase/migrations");

function readMigration(filename: string): string {
  return readFileSync(path.join(MIGRATIONS_DIR, filename), "utf8");
}

describe("Phase 1 SQL Migrations Security & Integrity Static Checks", () => {
  const m1 = readMigration("20261204000100_extensions_enums_tables.sql");
  const m2 = readMigration("20261204000200_rls_audit_and_storage.sql");
  const m3 = readMigration("20261204000300_seed_rbac_and_settings.sql");

  it("enables RLS on every created public table", () => {
    const tableMatches = [...m1.matchAll(/CREATE TABLE public\.([a-z0-9_]+)/g)];
    expect(tableMatches.length).toBeGreaterThanOrEqual(19);

    for (const m of tableMatches) {
      const tableName = m[1];
      expect(m2).toContain(
        `ALTER TABLE public.${tableName} ENABLE ROW LEVEL SECURITY;`,
      );
    }
  });

  it("enforces GiST shift-overlap exclusion constraint and booking_financial_summary security_invoker", () => {
    expect(m1).toContain("EXCLUDE USING gist");
    expect(m1).toContain("tstzrange(shift_start, shift_end, '[)') WITH &&");
    expect(m1).toContain("WITH (security_invoker = true)");
  });

  it("protects immutable audit_logs, payments ledger, and staff_profiles privileged columns", () => {
    expect(m2).toContain("trg_audit_logs_immutable");
    expect(m2).toContain("trg_payments_protect_ledger");
    expect(m2).toContain("trg_staff_profiles_protect_columns");
    expect(m2).toContain("storage.buckets");
  });

  it("seeds baseline roles, permissions, and studio settings idempotently", () => {
    expect(m3).toContain("Administrator / Business Owner");
    expect(m3).toContain("Staff / Event Coordinator");
    expect(m3).toContain("payment:read_summary");
    expect(m3).toContain("ON CONFLICT");
  });

  it("revokes direct PostgREST EXECUTE on SECURITY DEFINER RPCs and locks CRM/Ops table writes in Phase 0", () => {
    const p0 = readMigration("20261220000200_phase0_lock_rpcs_and_columns.sql");
    for (const fn of [
      "generate_prefixed_code",
      "convert_enquiry_to_booking",
      "update_booking_status",
      "assign_staff_to_event",
      "create_event_with_links",
      "record_manual_payment",
    ]) {
      expect(p0).toContain(`REVOKE ALL ON FUNCTION public.${fn}`);
      expect(p0).toContain(`GRANT EXECUTE ON FUNCTION public.${fn}`);
    }
    expect(p0).toContain("REVOKE INSERT, UPDATE, DELETE ON");
    expect(p0).toContain("public.bookings");
    expect(p0).toContain("public.events");
    expect(p0).toContain("public.clients");
    expect(p0).toContain("public.enquiries");
    expect(p0).toContain("public.tasks");
  });
});
