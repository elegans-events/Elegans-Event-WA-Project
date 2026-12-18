import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  DEFAULT_ADMIN_PERMISSIONS,
  DEFAULT_COORDINATOR_PERMISSIONS,
  ERROR_CODES,
  PERMISSIONS,
} from "@elegans/shared";
import { describe, expect, it, vi } from "vitest";
import { createApp } from "../../src/app.js";
import { parseEnv } from "../../src/env.js";
import { AppError } from "../../src/application/common/errors.js";
import type { EmailSender } from "../../src/application/ports/email.port.js";
import {
  createSupabasePaymentsService,
  type PaymentsService,
} from "../../src/application/services/finance/payments.service.js";
import { createPaymentsRouter } from "../../src/http/routes/payments.routes.js";
import { translateDatabaseError } from "../../src/infrastructure/db/errors.js";
import type { TypedSupabaseClient } from "../../src/infrastructure/db/supabase.js";
import { createLogger } from "../../src/infrastructure/observability/logger.js";
import type { AuthContext, AuthServiceAdapter } from "../../src/types.js";

const MIGRATION_PATH = resolve(
  process.cwd(),
  "../supabase/migrations/20261205000200_phase4_payment_and_export_rpcs.sql",
);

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

function makeAuth(overrides: Partial<AuthContext> = {}): AuthContext {
  return {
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
    ...overrides,
  };
}

function buildAuthDeps() {
  const admin = makeAuth();
  const coordinatorSummary = makeAuth({
    userId: "22222222-2222-4222-8222-222222222222",
    accessToken: "coord-summary-token",
    staffCode: "STF-002",
    email: "sana@elegansevents.pk",
    fullName: "Sana Ahmed",
    roleTier: "coordinator",
    permissions: [
      ...DEFAULT_COORDINATOR_PERMISSIONS,
      PERMISSIONS.PAYMENT_READ_SUMMARY,
    ],
  });

  const tokens: Record<string, AuthContext> = {
    "admin-token": admin,
    "coord-summary-token": coordinatorSummary,
  };

  const authService: AuthServiceAdapter = {
    verifyAccessToken: (token) => {
      const ctx = tokens[token];
      return Promise.resolve(
        ctx
          ? { userId: ctx.userId, email: ctx.email, mfaEnabled: ctx.mfaEnabled }
          : null,
      );
    },
    loadAuthContext: ({ accessToken }) =>
      Promise.resolve(tokens[accessToken] ?? null),
  };

  return { admin, coordinatorSummary, authService };
}

describe("Phase 4: Payments Ledger & RPC Integrity", () => {
  it("verifies Phase 4 SQL migration atomic FOR UPDATE locking and export_jobs table security", () => {
    const sql = readFileSync(MIGRATION_PATH, "utf8");
    expect(sql).toContain(
      "CREATE OR REPLACE FUNCTION public.record_manual_payment",
    );
    expect(sql).toContain("SECURITY DEFINER");
    expect(sql).toContain("SET search_path = public, extensions");
    expect(sql).toContain("FOR UPDATE");
    expect(sql).toContain("PAYMENT_EXCEEDS_BALANCE");
    expect(sql).toContain("REFUND_EXCEEDS_PAID");
    expect(sql).toContain("PAYMENT_CURRENCY_MISMATCH");
    expect(sql).toContain("ADMIN_AUTHORIZATION_REQUIRED");
    expect(sql).toContain("CREATE TABLE IF NOT EXISTS public.export_jobs");
    expect(sql).toContain("'text/html'");
  });

  it("translates payment RPC business exceptions to accurate HTTP 422 errors", () => {
    const exceedErr = translateDatabaseError({
      code: "P0001",
      message: "PAYMENT_EXCEEDS_BALANCE: remaining USD 4000.00",
    });
    expect(exceedErr?.status).toBe(422);
    expect(exceedErr?.code).toBe(ERROR_CODES.PAYMENT_EXCEEDS_BALANCE);

    const refundErr = translateDatabaseError({
      code: "P0001",
      message: "REFUND_EXCEEDS_PAID: net_paid USD 2000.00",
    });
    expect(refundErr?.status).toBe(422);
    expect(refundErr?.code).toBe(ERROR_CODES.REFUND_EXCEEDS_PAID);

    const curErr = translateDatabaseError({
      code: "P0001",
      message: "PAYMENT_CURRENCY_MISMATCH: expected PKR, got USD",
    });
    expect(curErr?.status).toBe(422);
    expect(curErr?.code).toBe(ERROR_CODES.PAYMENT_CURRENCY_MISMATCH);
  });

  it("strictly denies all /api/payments routes to Coordinators and permits Admin ledger operations", async () => {
    const { authService } = buildAuthDeps();
    const logger = createLogger("silent", "test");
    const app = createApp({ env: TEST_ENV, logger, authService });

    const paymentId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
    const bookingId = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
    const clientId = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";

    const samplePayment = {
      id: paymentId,
      paymentCode: "PAY-2101",
      receiptCode: "RCP-901",
      bookingId,
      bookingCode: "BK-2026-101",
      bookingTitle: "Clifton Pavilion Nikah",
      eventId: null,
      eventCode: null,
      eventTitle: null,
      clientId,
      clientName: "Zainab & Tariq",
      paymentType: "deposit" as const,
      currency: "USD" as const,
      amount: "6000.00",
      paymentDate: "2026-12-05",
      paymentMethod: "bank_transfer" as const,
      referenceNumber: "HBL-88219",
      notes: "Initial deposit",
      recordedBy: "11111111-1111-4111-8111-111111111111",
      recordedByName: "Ayesha Khan",
      createdAt: "2026-12-05T10:00:00Z",
      updatedAt: "2026-12-05T10:00:00Z",
    };

    const recordSpy = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true as const,
        payment: samplePayment,
        receiptCode: "RCP-901",
        balanceBefore: "10000.00",
        balanceAfter: "4000.00",
      })
      .mockRejectedValueOnce(
        new AppError({
          code: ERROR_CODES.PAYMENT_EXCEEDS_BALANCE,
          status: 422,
          message: "Payment amount exceeds the remaining booking balance.",
        }),
      );

    const paymentsService: PaymentsService = {
      getPaymentsSummary: () =>
        Promise.resolve({
          primaryCurrency: "USD",
          totalAgreedAmount: "10000.00",
          totalAmountPaid: "6000.00",
          outstandingBalance: "4000.00",
          depositsReceived: "6000.00",
          additionalPaymentsReceived: "0.00",
          pendingBalances: "4000.00",
          collectedPercentage: 60,
          clientsWithBalanceCount: 1,
          paymentsDueCount: 1,
          byCurrency: [],
        }),
      listPayments: () =>
        Promise.resolve({
          items: [samplePayment],
          meta: { total: 1, page: 1, pageSize: 20, totalPages: 1 },
          filteredTotal: "6000.00",
          filteredTotalsByCurrency: { USD: "6000.00" },
        }),
      recordManualPayment: recordSpy,
      getPaymentDetail: () =>
        Promise.resolve({
          payment: samplePayment,
          bookingBalance: {
            currency: "USD",
            agreedAmount: "10000.00",
            netPaid: "6000.00",
            remainingBalance: "4000.00",
            paidPercentage: 60,
          },
        }),
      getPaymentReceipt: () =>
        Promise.resolve({
          receiptCode: "RCP-901",
          paymentCode: "PAY-2101",
          issuedAt: "2026-12-05T10:00:00Z",
          paymentDate: "2026-12-05",
          studio: {
            studioName: "Élégans Events",
            officeLabel: "Karachi · Luxury Events",
            supportEmail: "support@elegansevents.com",
          },
          client: {
            id: clientId,
            clientCode: "CL-1001",
            fullName: "Zainab & Tariq",
            email: "zainab@example.com",
            phone: "+92 300 0000001",
          },
          booking: {
            id: bookingId,
            bookingCode: "BK-2026-101",
            referenceId: "ELG-101-2026",
            title: "Clifton Pavilion Nikah",
          },
          paymentType: "deposit",
          paymentMethod: "bank_transfer",
          referenceNumber: "HBL-88219",
          currency: "USD",
          amount: "6000.00",
          balanceBefore: "10000.00",
          balanceAfter: "4000.00",
          notes: "Initial deposit",
          recordedByName: "Ayesha Khan",
        }),
      updatePaymentNotes: ({ input }) =>
        Promise.resolve({
          ...samplePayment,
          notes: input.notes ?? null,
        }),
    };

    app.route(
      "/test-payments",
      createPaymentsRouter({ env: TEST_ENV, logger, authService }, paymentsService),
    );

    const coordSummary = await app.request("/test-payments/summary", {
      headers: { Authorization: "Bearer coord-summary-token" },
    });
    expect(coordSummary.status).toBe(403);

    const coordList = await app.request("/test-payments", {
      headers: { Authorization: "Bearer coord-summary-token" },
    });
    expect(coordList.status).toBe(403);

    const coordReceipt = await app.request(`/test-payments/${paymentId}/receipt`, {
      headers: { Authorization: "Bearer coord-summary-token" },
    });
    expect(coordReceipt.status).toBe(403);

    const firstPost = await app.request("/test-payments", {
      method: "POST",
      headers: {
        Authorization: "Bearer admin-token",
        "Content-Type": "application/json",
        "Idempotency-Key": "pay-test-0001",
      },
      body: JSON.stringify({
        bookingId,
        paymentType: "deposit",
        currency: "USD",
        amount: 6000,
        paymentDate: "2026-12-05",
        paymentMethod: "bank_transfer",
        referenceNumber: "HBL-88219",
      }),
    });
    expect(firstPost.status).toBe(201);

    const secondPost = await app.request("/test-payments", {
      method: "POST",
      headers: {
        Authorization: "Bearer admin-token",
        "Content-Type": "application/json",
        "Idempotency-Key": "pay-test-0002",
      },
      body: JSON.stringify({
        bookingId,
        paymentType: "additional_payment",
        currency: "USD",
        amount: 6000,
        paymentDate: "2026-12-05",
        paymentMethod: "bank_transfer",
      }),
    });
    expect(secondPost.status).toBe(422);
    const exceedBody = (await secondPost.json()) as { error: { code: string } };
    expect(exceedBody.error.code).toBe(ERROR_CODES.PAYMENT_EXCEEDS_BALANCE);

    const adminReceipt = await app.request(`/test-payments/${paymentId}/receipt`, {
      headers: { Authorization: "Bearer admin-token" },
    });
    expect(adminReceipt.status).toBe(200);
    const receiptBody = (await adminReceipt.json()) as {
      receiptCode: string;
      balanceBefore: string;
      balanceAfter: string;
    };
    expect(receiptBody.receiptCode).toBe("RCP-901");
    expect(receiptBody.balanceBefore).toBe("10000.00");
    expect(receiptBody.balanceAfter).toBe("4000.00");

    const notesPatch = await app.request(`/test-payments/${paymentId}/notes`, {
      method: "PATCH",
      headers: {
        Authorization: "Bearer admin-token",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ notes: "Cleared via IBFT" }),
    });
    expect(notesPatch.status).toBe(200);
  });

  it("dispatches payment receipt email when sendReceipt is true and ignores email transport errors", async () => {
    const logger = createLogger("silent", "test");
    const paymentId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
    const bookingId = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
    const clientId = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
    const adminId = "11111111-1111-4111-8111-111111111111";

    const mockAdmin = {
      rpc: () =>
        Promise.resolve({
          data: {
            paymentId,
            receiptCode: "RCP-901",
            balanceBefore: "10000.00",
            balanceAfter: "4000.00",
          },
          error: null,
        }),
      from: (table: string) => {
        if (table === "payments") {
          return {
            select: () => ({
              eq: () => ({
                single: () =>
                  Promise.resolve({
                    data: {
                      id: paymentId,
                      payment_code: "PAY-2101",
                      receipt_code: "RCP-901",
                      booking_id: bookingId,
                      event_id: null,
                      client_id: clientId,
                      payment_type: "deposit",
                      currency: "USD",
                      amount: "6000.00",
                      payment_date: "2026-12-05",
                      payment_method: "bank_transfer",
                      reference_number: "HBL-88219",
                      notes: "Initial deposit",
                      recorded_by: adminId,
                      created_at: "2026-12-05T10:00:00Z",
                      updated_at: "2026-12-05T10:00:00Z",
                    },
                    error: null,
                  }),
              }),
            }),
          };
        }
        if (table === "bookings") {
          return {
            select: () => ({
              in: () =>
                Promise.resolve({
                  data: [
                    {
                      id: bookingId,
                      booking_code: "BK-2026-101",
                      title: "Clifton Pavilion Nikah",
                    },
                  ],
                  error: null,
                }),
              eq: () => ({
                maybeSingle: () =>
                  Promise.resolve({
                    data: {
                      booking_code: "BK-2026-101",
                      title: "Clifton Pavilion Nikah",
                    },
                    error: null,
                  }),
              }),
            }),
          };
        }
        if (table === "clients") {
          return {
            select: () => ({
              in: () =>
                Promise.resolve({
                  data: [{ id: clientId, full_name: "Nadia Malik" }],
                  error: null,
                }),
              eq: () => ({
                maybeSingle: () =>
                  Promise.resolve({
                    data: {
                      full_name: "Nadia Malik",
                      email: "nadia@example.com",
                    },
                    error: null,
                  }),
              }),
            }),
          };
        }
        if (table === "staff_profiles") {
          return {
            select: () => ({
              in: () =>
                Promise.resolve({
                  data: [{ id: adminId, full_name: "Ayesha Khan" }],
                  error: null,
                }),
            }),
          };
        }
        if (table === "studio_settings") {
          return {
            select: () => ({
              eq: () => ({
                maybeSingle: () =>
                  Promise.resolve({
                    data: {
                      studio_name: "Élégans Events",
                      support_email: "concierge@elegansevents.com",
                    },
                    error: null,
                  }),
              }),
            }),
          };
        }
        if (table === "audit_logs") {
          return {
            insert: () => Promise.resolve({ error: null }),
          };
        }
        return {};
      },
    } as unknown as TypedSupabaseClient;

    const sendPaymentReceiptEmail = vi.fn().mockResolvedValue(undefined);
    const service = createSupabasePaymentsService({
      env: TEST_ENV,
      logger,
      adminSupabase: mockAdmin,
      emailSender: { sendPaymentReceiptEmail } as unknown as EmailSender,
    });

    const baseInput = {
      bookingId,
      paymentType: "deposit" as const,
      currency: "USD" as const,
      amount: 6000,
      paymentDate: "2026-12-05",
      paymentMethod: "bank_transfer" as const,
      referenceNumber: "HBL-88219",
      notes: "Initial deposit",
    };

    // Without sendReceipt -> email is skipped
    await service.recordManualPayment({
      input: baseInput,
      actor: makeAuth(),
      requestMeta: { ip: "127.0.0.1", userAgent: "vitest", requestId: "r-1" },
    });
    expect(sendPaymentReceiptEmail).not.toHaveBeenCalled();

    // With sendReceipt: true -> email is dispatched
    await service.recordManualPayment({
      input: { ...baseInput, sendReceipt: true },
      actor: makeAuth(),
      requestMeta: { ip: "127.0.0.1", userAgent: "vitest", requestId: "r-2" },
    });
    expect(sendPaymentReceiptEmail).toHaveBeenCalledTimes(1);
    expect(sendPaymentReceiptEmail).toHaveBeenCalledWith({
      to: "nadia@example.com",
      clientName: "Nadia Malik",
      receiptCode: "RCP-901",
      paymentCode: "PAY-2101",
      bookingCode: "BK-2026-101",
      bookingTitle: "Clifton Pavilion Nikah",
      paymentType: "deposit",
      currency: "USD",
      amount: "6000.00",
      paymentDate: "2026-12-05",
      paymentMethod: "bank_transfer",
      balanceAfter: "4000.00",
      studioName: "Élégans Events",
      supportEmail: "concierge@elegansevents.com",
    });

    // Transport error is swallowed non-fatally
    sendPaymentReceiptEmail.mockRejectedValueOnce(new Error("Resend 503"));
    const res = await service.recordManualPayment({
      input: { ...baseInput, sendReceipt: true },
      actor: makeAuth(),
      requestMeta: { ip: "127.0.0.1", userAgent: "vitest", requestId: "r-3" },
    });
    expect(res.ok).toBe(true);
    expect(res.receiptCode).toBe("RCP-901");
  });
});
