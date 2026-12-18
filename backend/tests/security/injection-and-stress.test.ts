import {
  DEFAULT_ADMIN_PERMISSIONS,
  ERROR_CODES,
} from "@elegans/shared";
import { describe, expect, it } from "vitest";
import { createApp } from "../../src/app.js";
import { parseEnv } from "../../src/env.js";
import { AppError } from "../../src/application/common/errors.js";
import { type PaymentsService } from "../../src/application/services/finance/payments.service.js";
import { type EventsService } from "../../src/application/services/operations/events.service.js";
import { createEventsRouter } from "../../src/http/routes/events.routes.js";
import { createPaymentsRouter } from "../../src/http/routes/payments.routes.js";
import { createLogger } from "../../src/infrastructure/observability/logger.js";
import type { AuthContext, AuthServiceAdapter } from "../../src/types.js";

const TEST_ENV = parseEnv({
  NODE_ENV: "test",
  PORT: "4000",
  LOG_LEVEL: "silent",
  FRONTEND_ORIGIN: "http://localhost:3000",
  ENABLE_OPENAPI_DOCS: "true",
  SUPABASE_URL: "https://example.supabase.co",
  SUPABASE_ANON_KEY: "anon-key-placeholder-at-least-20-chars",
  SUPABASE_SERVICE_ROLE_KEY: "service-role-placeholder-at-least-20-chars",
  DATABASE_URL: "postgresql://postgres:secret@localhost:6543/postgres",
  INVITE_TOKEN_SECRET: "12345678901234567890123456789012",
});

function buildAdminHarness() {
  const admin: AuthContext = {
    userId: "11111111-1111-4111-8111-111111111111",
    accessToken: "admin-token",
    staffCode: "STF-001",
    email: "ayesha@elegansevents.pk",
    fullName: "Ayesha Khan",
    specialtyTitle: "Business Owner",
    phone: null,
    avatarUrl: null,
    roleTier: "admin",
    status: "active",
    mustChangePassword: false,
    mfaEnabled: true,
    permissions: [...DEFAULT_ADMIN_PERMISSIONS],
    lastActiveAt: null,
    studio: {
      studioName: "Élégans Events",
      studioVersion: "v2.4",
      officeLabel: "Karachi · Luxury Events",
      defaultCurrency: "USD",
      timezone: "Asia/Karachi",
    },
  };

  const authService: AuthServiceAdapter = {
    verifyAccessToken: (token) =>
      Promise.resolve(
        token === "admin-token"
          ? {
              userId: admin.userId,
              email: admin.email,
              mfaEnabled: admin.mfaEnabled,
            }
          : null,
      ),
    loadAuthContext: ({ accessToken }) =>
      Promise.resolve(accessToken === "admin-token" ? admin : null),
  };

  const logger = createLogger("silent", "test");
  const app = createApp({ env: TEST_ENV, logger, authService });
  return { app, logger, admin, authService };
}

describe("Phase 5 Security: Injection Guards, Idempotency Conflicts & Concurrency Stress", () => {
  it("rejects SQLi/XSS malformed route params and oversized >100KB request payloads", async () => {
    const { app } = buildAdminHarness();

    const sqliParam = await app.request(
      "/api/bookings/'%20OR%201=1%20--",
      {
        headers: { Authorization: "Bearer admin-token" },
      },
    );
    expect(sqliParam.status).toBe(422);

    const oversized = await app.request("/api/public/enquiries", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        fullName: "Test User",
        email: "test@example.com",
        phone: "+923001112233",
        eventType: "Wedding",
        message: "x".repeat(120 * 1024),
      }),
    });
    expect(oversized.status).toBe(413);
    const overBody = (await oversized.json()) as { error: { code: string } };
    expect(overBody.error.code).toBe(ERROR_CODES.PAYLOAD_TOO_LARGE);
  });

  it("enforces idempotency replay vs 409 conflict on tampered payloads", async () => {
    const { app, logger, authService } = buildAdminHarness();
    const bookingId = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

    const paymentsService: PaymentsService = {
      getPaymentsSummary: () => Promise.reject(new Error("unused")),
      listPayments: () => Promise.reject(new Error("unused")),
      recordManualPayment: ({ input }) =>
        Promise.resolve({
          ok: true,
          receiptCode: "RCP-999",
          balanceBefore: "10000.00",
          balanceAfter: (10000 - input.amount).toFixed(2),
          payment: {
            id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
            paymentCode: "PAY-2999",
            receiptCode: "RCP-999",
            bookingId: input.bookingId,
            bookingCode: "BK-2026-084",
            bookingTitle: "Test Booking",
            eventId: null,
            eventCode: null,
            eventTitle: null,
            clientId: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
            clientName: "Test Client",
            paymentType: input.paymentType,
            currency: input.currency,
            amount: input.amount.toFixed(2),
            paymentDate: input.paymentDate,
            paymentMethod: input.paymentMethod,
            referenceNumber: null,
            notes: null,
            recordedBy: "11111111-1111-4111-8111-111111111111",
            recordedByName: "Ayesha Khan",
            createdAt: "2026-12-05T10:00:00Z",
            updatedAt: "2026-12-05T10:00:00Z",
          },
        }),
      getPaymentDetail: () => Promise.resolve(null),
      getPaymentReceipt: () => Promise.resolve(null),
      updatePaymentNotes: () => Promise.reject(new Error("unused")),
    };

    app.route(
      "/stress-payments",
      createPaymentsRouter({ env: TEST_ENV, logger, authService }, paymentsService),
    );

    const payload = {
      bookingId,
      paymentType: "deposit",
      currency: "USD",
      amount: 2500,
      paymentDate: "2026-12-05",
      paymentMethod: "bank_transfer",
    };

    const first = await app.request("/stress-payments", {
      method: "POST",
      headers: {
        Authorization: "Bearer admin-token",
        "Content-Type": "application/json",
        "Idempotency-Key": "idem-key-0001",
      },
      body: JSON.stringify(payload),
    });
    expect(first.status).toBe(201);

    const replay = await app.request("/stress-payments", {
      method: "POST",
      headers: {
        Authorization: "Bearer admin-token",
        "Content-Type": "application/json",
        "Idempotency-Key": "idem-key-0001",
      },
      body: JSON.stringify(payload),
    });
    expect(replay.status).toBe(201);
    expect(replay.headers.get("X-Idempotency-Replayed")).toBe("true");

    const tampered = await app.request("/stress-payments", {
      method: "POST",
      headers: {
        Authorization: "Bearer admin-token",
        "Content-Type": "application/json",
        "Idempotency-Key": "idem-key-0001",
      },
      body: JSON.stringify({ ...payload, amount: 9000 }),
    });
    expect(tampered.status).toBe(409);
    const conflictBody = (await tampered.json()) as { error: { code: string } };
    expect(conflictBody.error.code).toBe(ERROR_CODES.IDEMPOTENCY_CONFLICT);
  });

  it("handles 10 concurrent overlapping staff shift assignments deterministically (1 wins, 9 fail 409)", async () => {
    const { app, logger, authService } = buildAdminHarness();
    const staffId = "22222222-2222-4222-8222-222222222222";
    const eventId = "77777777-7777-4777-8777-777777777777";
    const existingWindows: Array<{ start: number; end: number }> = [];

    const eventsService: EventsService = {
      listEvents: () => Promise.reject(new Error("unused")),
      createEventWizard: () => Promise.reject(new Error("unused")),
      getEventWorkspace: () => Promise.resolve(null),
      updateEvent: () => Promise.reject(new Error("unused")),
      assignStaff: ({ input }) => {
        const start = Date.parse(input.shiftStart ?? "2027-05-01T14:00:00Z");
        const end = Date.parse(input.shiftEnd ?? "2027-05-01T22:00:00Z");
        const overlaps = existingWindows.some(
          (w) => start < w.end && end > w.start,
        );
        if (overlaps) {
          return Promise.reject(
            new AppError({
              code: ERROR_CODES.STAFF_SHIFT_OVERLAP,
              status: 409,
              message: "Staff member is already booked during this time window.",
            }),
          );
        }
        existingWindows.push({ start, end });
        return Promise.resolve({
          ok: true,
          assignmentId: "99999999-9999-4999-8999-999999999999",
          eventId,
          staffId,
          shiftStart: new Date(start).toISOString(),
          shiftEnd: new Date(end).toISOString(),
        });
      },
      removeStaffAssignment: () => Promise.resolve(),
      updateEventVendor: () => Promise.reject(new Error("unused")),
    };

    app.route(
      "/stress-events",
      createEventsRouter({ env: TEST_ENV, logger, authService }, eventsService),
    );

    const results = await Promise.all(
      Array.from({ length: 10 }, (_, idx) =>
        Promise.resolve(
          app.request(`/stress-events/${eventId}/staff`, {
            method: "POST",
            headers: {
              Authorization: "Bearer admin-token",
              "Content-Type": "application/json",
              "Idempotency-Key": `shift-race-${idx + 1}`,
            },
            body: JSON.stringify({
              staffId,
              assignmentRole: "Lead Coordinator",
              accessTier: "assigned_lead",
              shiftStart: "2027-05-01T14:00:00Z",
              shiftEnd: "2027-05-01T22:00:00Z",
            }),
          }),
        ),
      ),
    );

    const statuses = results.map((r) => r.status);
    expect(statuses.filter((s) => s === 201)).toHaveLength(1);
    expect(statuses.filter((s) => s === 409)).toHaveLength(9);
  });

  it("handles concurrent payment race deterministically (two $6,000 charges against $10,000 balance -> 1 succeeds, 1 fails 422)", async () => {
    const { app, logger, authService } = buildAdminHarness();
    const bookingId = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
    let remainingBalance = 10000;

    const paymentsService: PaymentsService = {
      getPaymentsSummary: () => Promise.reject(new Error("unused")),
      listPayments: () => Promise.reject(new Error("unused")),
      recordManualPayment: ({ input }) => {
        if (input.amount > remainingBalance) {
          return Promise.reject(
            new AppError({
              code: ERROR_CODES.PAYMENT_EXCEEDS_BALANCE,
              status: 422,
              message: "Payment amount exceeds the remaining booking balance.",
            }),
          );
        }
        const before = remainingBalance;
        remainingBalance -= input.amount;
        return Promise.resolve({
          ok: true,
          receiptCode: "RCP-950",
          balanceBefore: before.toFixed(2),
          balanceAfter: remainingBalance.toFixed(2),
          payment: {
            id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
            paymentCode: "PAY-2950",
            receiptCode: "RCP-950",
            bookingId,
            bookingCode: "BK-2026-084",
            bookingTitle: "Test Booking",
            eventId: null,
            eventCode: null,
            eventTitle: null,
            clientId: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
            clientName: "Test Client",
            paymentType: input.paymentType,
            currency: input.currency,
            amount: input.amount.toFixed(2),
            paymentDate: input.paymentDate,
            paymentMethod: input.paymentMethod,
            referenceNumber: null,
            notes: null,
            recordedBy: "11111111-1111-4111-8111-111111111111",
            recordedByName: "Ayesha Khan",
            createdAt: "2026-12-05T10:00:00Z",
            updatedAt: "2026-12-05T10:00:00Z",
          },
        });
      },
      getPaymentDetail: () => Promise.resolve(null),
      getPaymentReceipt: () => Promise.resolve(null),
      updatePaymentNotes: () => Promise.reject(new Error("unused")),
    };

    app.route(
      "/race-payments",
      createPaymentsRouter({ env: TEST_ENV, logger, authService }, paymentsService),
    );

    const responses = await Promise.all([
      Promise.resolve(
        app.request("/race-payments", {
          method: "POST",
          headers: {
            Authorization: "Bearer admin-token",
            "Content-Type": "application/json",
            "Idempotency-Key": "race-pay-1",
          },
          body: JSON.stringify({
            bookingId,
            paymentType: "deposit",
            currency: "USD",
            amount: 6000,
            paymentDate: "2026-12-05",
            paymentMethod: "bank_transfer",
          }),
        }),
      ),
      Promise.resolve(
        app.request("/race-payments", {
          method: "POST",
          headers: {
            Authorization: "Bearer admin-token",
            "Content-Type": "application/json",
            "Idempotency-Key": "race-pay-2",
          },
          body: JSON.stringify({
            bookingId,
            paymentType: "additional_payment",
            currency: "USD",
            amount: 6000,
            paymentDate: "2026-12-05",
            paymentMethod: "bank_transfer",
          }),
        }),
      ),
    ]);

    const statuses = responses.map((r) => r.status).sort();
    expect(statuses).toEqual([201, 422]);
    expect(remainingBalance).toBe(4000);
  });
});
