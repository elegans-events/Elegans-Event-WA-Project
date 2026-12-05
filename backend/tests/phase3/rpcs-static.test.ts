import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const MIGRATION_PATH = resolve(
  process.cwd(),
  "../supabase/migrations/20261205000100_phase3_booking_event_rpcs.sql",
);

describe("Phase 3 PostgreSQL RPC static integrity checks", () => {
  const sql = readFileSync(MIGRATION_PATH, "utf8");

  it("defines all four Phase 3 transactional SECURITY DEFINER RPCs with locked search_path", () => {
    for (const fnName of [
      "convert_enquiry_to_booking",
      "update_booking_status",
      "assign_staff_to_event",
      "create_event_with_links",
    ]) {
      expect(sql).toContain(`CREATE OR REPLACE FUNCTION public.${fnName}`);
    }

    const secDefinerMatches = sql.match(/SECURITY DEFINER/g) ?? [];
    const searchPathMatches =
      sql.match(/SET search_path = public, extensions/g) ?? [];
    expect(secDefinerMatches.length).toBe(4);
    expect(searchPathMatches.length).toBeGreaterThanOrEqual(4);
  });

  it("locks rows FOR UPDATE and prevents duplicate enquiry conversion", () => {
    expect(sql).toContain("FROM public.enquiries");
    expect(sql).toContain("FOR UPDATE");
    expect(sql).toContain("ENQUIRY_ALREADY_CONVERTED");
    expect(sql).toContain("INSERT INTO public.booking_timeline");
    expect(sql).toContain("enquiry.converted_to_booking");
  });

  it("enforces role-gated 11-stage booking lifecycle transitions inside update_booking_status", () => {
    expect(sql).toContain(
      "p_next_status IN ('cancelled', 'refunded', 'archived', 'confirmed', 'awaiting_deposit', 'completed')",
    );
    expect(sql).toContain("ADMIN_AUTHORIZATION_REQUIRED");
    expect(sql).toContain("INVALID_STATUS_TRANSITION");
  });

  it("enforces strict GiST-aligned tstzrange shift overlap rejection in assign_staff_to_event", () => {
    expect(sql).toContain(
      "tstzrange(sa.shift_start, sa.shift_end, '[)') && tstzrange(v_shift_start, v_shift_end, '[)')",
    );
    expect(sql).toContain("STAFF_SHIFT_OVERLAP");
    expect(sql).toContain("DELETE FROM public.staff_assignments");
    expect(sql).toContain("AND deleted_at IS NOT NULL");
  });
});
