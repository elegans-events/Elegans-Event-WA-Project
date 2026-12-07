import { createClient } from "@supabase/supabase-js";
import postgres from "postgres";
import { describe, expect, it } from "vitest";

const ENABLED = process.env.RUN_DB_INTEGRATION_TESTS === "true";

const ADMIN_ID = "00000000-0000-4000-8000-000000000001";
const OPS_ADMIN_ID = "00000000-0000-4000-8000-000000000004";
const CLIENT_1_ID = "00000000-0000-4000-8100-000000000001";
const CLIENT_2_ID = "00000000-0000-4000-8100-000000000002";
const BOOKING_1_ID = "00000000-0000-4000-8300-000000000001"; // client 1, confirmed
const BOOKING_3_ID = "00000000-0000-4000-8300-000000000003"; // assigned to Bilal, not Sana
const BOOKING_4_ID = "00000000-0000-4000-8300-000000000004"; // awaiting_deposit, 0 paid
const EVENT_1_ID = "00000000-0000-4000-8400-000000000001";
const EVENT_2_ID = "00000000-0000-4000-8400-000000000002";

function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(`Missing required integration test env var: ${name}`);
  }
  return value;
}

describe.skipIf(!ENABLED)("Live Postgres RLS, GiST & Financial RPC Verification", () => {
  it("enforces coordinator RLS isolation on bookings and payments", async () => {
    const supabaseUrl = requireEnv("SUPABASE_URL");
    const anonKey = requireEnv("SUPABASE_ANON_KEY");

    const coordClient = createClient(supabaseUrl, anonKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    const { error: signInErr } = await coordClient.auth.signInWithPassword({
      email: "sana@elegansevents.pk",
      password: "ElegansSeed#2026",
    });
    expect(signInErr).toBeNull();

    const { data: ownBooking, error: ownErr } = await coordClient
      .from("bookings")
      .select("id")
      .eq("id", BOOKING_1_ID)
      .maybeSingle();
    expect(ownErr).toBeNull();
    expect(ownBooking?.id).toBe(BOOKING_1_ID);

    const { data: otherBooking, error: otherErr } = await coordClient
      .from("bookings")
      .select("id")
      .eq("id", BOOKING_3_ID)
      .maybeSingle();
    expect(otherErr).toBeNull();
    expect(otherBooking).toBeNull();

    const { data: paymentsRows } = await coordClient
      .from("payments")
      .select("id")
      .limit(5);
    expect(paymentsRows ?? []).toHaveLength(0);
  });

  it("rejects zero-paid refund transitions and booking-client mismatches", async () => {
    const sql = postgres(requireEnv("DATABASE_URL"), { prepare: false });
    const adminSupa = createClient(
      requireEnv("SUPABASE_URL"),
      requireEnv("SUPABASE_SERVICE_ROLE_KEY"),
      { auth: { persistSession: false, autoRefreshToken: false } },
    );

    try {
      const [row] = await sql`SELECT count(*)::int AS cnt FROM public.staff_profiles`;
      expect(row?.cnt ?? 0).toBeGreaterThanOrEqual(5);

      const { error: unpaidErr } = await adminSupa.rpc("update_booking_status", {
        p_booking_id: BOOKING_4_ID,
        p_next_status: "refunded",
        p_actor_id: ADMIN_ID,
      });
      expect(unpaidErr).not.toBeNull();

      const { error: mismatchErr } = await adminSupa.rpc("create_event_with_links", {
        p_event: {
          bookingId: BOOKING_1_ID,
          clientId: CLIENT_2_ID,
          title: "Mismatched Client Event",
          eventType: "Corporate Gala",
          eventDate: "2026-12-30",
          startTime: "2026-12-30T14:00:00Z",
          endTime: "2026-12-30T18:00:00Z",
          venue: "Test Venue",
        },
        p_actor_id: ADMIN_ID,
      });
      expect(mismatchErr).not.toBeNull();
      expect(mismatchErr?.message).toContain("EVENT_BOOKING_MISMATCH");
      expect(CLIENT_1_ID).not.toBe(CLIENT_2_ID);
    } finally {
      await sql.end();
    }
  });

  it("enforces atomic GiST shift overlap and payment overpayment guards under concurrency", async () => {
    const adminSupa = createClient(
      requireEnv("SUPABASE_URL"),
      requireEnv("SUPABASE_SERVICE_ROLE_KEY"),
      { auth: { persistSession: false, autoRefreshToken: false } },
    );

    const overlapStart = "2027-06-15T14:00:00Z";
    const overlapEnd = "2027-06-15T19:00:00Z";

    const shiftResults = await Promise.all([
      adminSupa.rpc("assign_staff_to_event", {
        p_event_id: EVENT_1_ID,
        p_staff_id: OPS_ADMIN_ID,
        p_assignment_role: "Overlap Probe A",
        p_access_tier: "support",
        p_shift_start: overlapStart,
        p_shift_end: overlapEnd,
        p_actor_id: ADMIN_ID,
      }),
      adminSupa.rpc("assign_staff_to_event", {
        p_event_id: EVENT_2_ID,
        p_staff_id: OPS_ADMIN_ID,
        p_assignment_role: "Overlap Probe B",
        p_access_tier: "support",
        p_shift_start: overlapStart,
        p_shift_end: overlapEnd,
        p_actor_id: ADMIN_ID,
      }),
    ]);

    const shiftSuccesses = shiftResults.filter((r) => r.error === null);
    const shiftFailures = shiftResults.filter((r) => r.error !== null);
    expect(shiftSuccesses).toHaveLength(1);
    expect(shiftFailures).toHaveLength(1);
    expect(shiftFailures[0]?.error?.message ?? "").toMatch(/STAFF_SHIFT_OVERLAP|23P01/);

    const paymentResults = await Promise.all([
      adminSupa.rpc("record_manual_payment", {
        p_booking_id: BOOKING_4_ID,
        p_payment_type: "deposit",
        p_currency: "PKR",
        p_amount: 600000,
        p_payment_method: "bank_transfer",
        p_reference_number: "RACE-TEST-01",
        p_actor_id: ADMIN_ID,
      }),
      adminSupa.rpc("record_manual_payment", {
        p_booking_id: BOOKING_4_ID,
        p_payment_type: "deposit",
        p_currency: "PKR",
        p_amount: 600000,
        p_payment_method: "bank_transfer",
        p_reference_number: "RACE-TEST-02",
        p_actor_id: ADMIN_ID,
      }),
    ]);

    const paymentSuccesses = paymentResults.filter((r) => r.error === null);
    const paymentFailures = paymentResults.filter((r) => r.error !== null);
    expect(paymentSuccesses).toHaveLength(1);
    expect(paymentFailures).toHaveLength(1);
    expect(String(paymentFailures[0]?.error?.message ?? "")).toMatch(
      /PAYMENT_EXCEEDS_BALANCE/i,
    );
  });
});
