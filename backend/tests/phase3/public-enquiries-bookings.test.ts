import {
  DEFAULT_ADMIN_PERMISSIONS,
  DEFAULT_COORDINATOR_PERMISSIONS,
  ERROR_CODES,
  PERMISSIONS,
} from "@elegans/shared";
import { OpenAPIHono } from "@hono/zod-openapi";
import { describe, expect, it, vi } from "vitest";
import { createApp } from "../../src/app.js";
import { parseEnv } from "../../src/env.js";
import type { EmailSender } from "../../src/application/ports/email.port.js";
import {
  type BookingsService,
  createSupabaseBookingsService,
} from "../../src/application/services/crm/bookings.service.js";
import { type EnquiriesService } from "../../src/application/services/crm/enquiries.service.js";
import {
  createSupabasePublicAndGalleryService,
  type PublicAndGalleryService,
} from "../../src/application/services/platform/public.service.js";
import { projectFinancialView } from "../../src/domain/financial/visibility.js";
import { createErrorHandler } from "../../src/http/middleware/error-handler.js";
import { createBookingsRouter } from "../../src/http/routes/bookings.routes.js";
import { createEnquiriesRouter } from "../../src/http/routes/enquiries.routes.js";
import {
  createGalleryRouter,
  createPublicRouter,
} from "../../src/http/routes/public.routes.js";
import type { TypedSupabaseClient } from "../../src/infrastructure/db/supabase.js";
import { createLogger } from "../../src/infrastructure/observability/logger.js";
import { InMemoryRateLimiter } from "../../src/infrastructure/security/rate-limiter.js";
import type { AppBindings, AuthContext, AuthServiceAdapter } from "../../src/types.js";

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
    phone: "+92 300 8214490",
    avatarUrl: null,
    roleTier: "admin",
    status: "active",
    mustChangePassword: false,
    mfaEnabled: true,
    permissions: [...DEFAULT_ADMIN_PERMISSIONS],
    lastActiveAt: new Date().toISOString(),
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
  const coordinator = makeAuth({
    userId: "22222222-2222-4222-8222-222222222222",
    accessToken: "coord-token",
    staffCode: "STF-002",
    email: "sana@elegansevents.pk",
    fullName: "Sana Ahmed",
    roleTier: "coordinator",
    permissions: [...DEFAULT_COORDINATOR_PERMISSIONS],
  });
  const tokens: Record<string, AuthContext> = {
    "admin-token": admin,
    "coord-token": coordinator,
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

  return { admin, coordinator, authService };
}

describe("Phase 3: Public Website, Enquiries & Bookings", () => {
  it("silently returns 202 when honeypot website field is populated without calling DB", async () => {
    const logger = createLogger("silent", "test");
    const service = createSupabasePublicAndGalleryService({
      env: TEST_ENV,
      logger,
    });

    const result = await service.submitPublicEnquiry({
      input: {
        fullName: "Bot User",
        email: "bot@example.com",
        phone: "+923001111111",
        eventType: "Wedding",
        message: "Automated bot spam submission longer than ten chars",
        website: "https://spam.invalid",
      },
      requestMeta: { ip: "1.2.3.4", userAgent: "bot", requestId: "req-1" },
    });

    expect(result.acceptedSilently).toBe(true);
    expect(result.enquiryCode).toBe("ENQ-RECEIVED");
  });

  it("rate-limits public enquiries to 5 requests per 15-minute window and validates payloads", async () => {
    const { authService } = buildAuthDeps();
    const logger = createLogger("silent", "test");
    const app = createApp({
      env: TEST_ENV,
      logger,
      authService,
      rateLimiter: new InMemoryRateLimiter(),
    });

    const publicService: PublicAndGalleryService = {
      submitPublicEnquiry: ({ input }) =>
        Promise.resolve({
          acceptedSilently: Boolean(input.website),
          enquiryCode: input.website ? "ENQ-RECEIVED" : "ENQ-2026-001",
          message: "Received",
        }),
      listPublicGallery: () =>
        Promise.resolve({
          items: [
            {
              id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
              title: "Royal Nikah Pavilion",
              locationLabel: "Karachi · Clifton",
              category: "weddings",
              subTag: "Floral Mandap",
              storagePath: "gallery/weddings/1.jpg",
              publicUrl: "https://example.supabase.co/storage/v1/object/public/public-gallery/gallery/weddings/1.jpg",
              isFeatured: true,
              isPublished: true,
              displayOrder: 1,
              createdAt: "2026-12-01T10:00:00Z",
            },
          ],
        }),
      createGalleryUploadUrl: () =>
        Promise.resolve({
          uploadUrl: "https://example.supabase.co/upload",
          storagePath: "gallery/weddings/test.jpg",
          expiresInSeconds: 7200,
        }),
      createGalleryItem: ({ input }) =>
        Promise.resolve({
          id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
          title: input.title,
          locationLabel: input.locationLabel,
          category: input.category,
          subTag: input.subTag ?? null,
          storagePath: input.storagePath,
          publicUrl: input.storagePath,
          isFeatured: input.isFeatured,
          isPublished: input.isPublished,
          displayOrder: input.displayOrder,
          createdAt: "2026-12-01T10:00:00Z",
        }),
      updateGalleryItem: ({ id, input }) =>
        Promise.resolve({
          id,
          title: input.title ?? "Royal Nikah Pavilion",
          locationLabel: input.locationLabel ?? "Karachi · Clifton",
          category: input.category ?? "weddings",
          subTag: input.subTag === undefined ? "Floral Mandap" : input.subTag,
          storagePath: "gallery/weddings/1.jpg",
          publicUrl: "gallery/weddings/1.jpg",
          isFeatured: input.isFeatured ?? true,
          isPublished: input.isPublished ?? true,
          displayOrder: input.displayOrder ?? 1,
          createdAt: "2026-12-01T10:00:00Z",
        }),
      deleteGalleryItem: () => Promise.resolve(),
    };

    app.route(
      "/test-public",
      createPublicRouter(
        { env: TEST_ENV, logger, authService },
        publicService,
      ),
    );
    app.route(
      "/test-gallery",
      createGalleryRouter(
        { env: TEST_ENV, logger, authService },
        publicService,
      ),
    );

    const galleryRes = await app.request("/test-public/gallery");
    expect(galleryRes.status).toBe(200);
    const galleryBody = (await galleryRes.json()) as {
      items: Array<{ title: string }>;
    };
    expect(galleryBody.items).toHaveLength(1);

    const badReq = await app.request("/test-public/enquiries", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Forwarded-For": "203.0.113.10",
      },
      body: JSON.stringify({
        fullName: "A",
        email: "invalid",
        phone: "123",
        eventType: "W",
        message: "short",
      }),
    });
    expect(badReq.status).toBe(422);

    const validPayload = {
      fullName: "Hina Siddiqui",
      email: "hina@example.com",
      phone: "+92 321 5550199",
      eventType: "Nikah Reception",
      eventDate: "2027-02-14",
      message: "Looking for full luxury floral and lighting design for 350 guests.",
    };

    for (let i = 0; i < 4; i++) {
      const ok = await app.request("/test-public/enquiries", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Forwarded-For": "203.0.113.10",
        },
        body: JSON.stringify({
          ...validPayload,
          email: `hina+${i}@example.com`,
        }),
      });
      expect(ok.status).toBe(201);
    }

    const blocked = await app.request("/test-public/enquiries", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Forwarded-For": "203.0.113.10",
      },
      body: JSON.stringify({
        ...validPayload,
        email: "hina+blocked@example.com",
      }),
    });
    expect(blocked.status).toBe(429);
    const errBody = (await blocked.json()) as { error: { code: string } };
    expect(errBody.error.code).toBe(ERROR_CODES.RATE_LIMIT_EXCEEDED);

    const coordUploadRes = await app.request("/test-gallery/upload-url", {
      method: "POST",
      headers: {
        Authorization: "Bearer coord-token",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        category: "weddings",
        contentType: "image/jpeg",
        fileSizeBytes: 102400,
      }),
    });
    expect(coordUploadRes.status).toBe(403);
  });

  it("blocks coordinators from creating or converting enquiries and restricts admin-only booking edits", async () => {
    const { authService } = buildAuthDeps();
    const logger = createLogger("silent", "test");
    const app = createApp({ env: TEST_ENV, logger, authService });

    const convertSpy = vi.fn().mockResolvedValue({
      ok: true as const,
      bookingId: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
      bookingCode: "BK-2026-001",
      clientId: "dddddddd-dddd-4ddd-8ddd-dddddddddddd",
    });

    const enquiriesService: EnquiriesService = {
      listEnquiries: () =>
        Promise.resolve({
          items: [],
          meta: { total: 0, page: 1, pageSize: 20, totalPages: 1 },
          statusCounts: {},
        }),
      createEnquiry: ({ input }) =>
        Promise.resolve({
          id: "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee",
          enquiryCode: "ENQ-2026-002",
          source: "internal_portal",
          clientId: input.clientId,
          contactName: "Client",
          contactEmail: "client@example.com",
          contactPhone: "+923000000000",
          eventType: input.eventType,
          preferredEventDate: input.preferredEventDate ?? null,
          isDateTbd: input.isDateTbd,
          eventInformation: input.eventInformation,
          relevantNotes: input.relevantNotes ?? null,
          status: input.initialStatus,
          assignedCoordinatorId: input.assignedCoordinatorId ?? null,
          convertedBookingId: null,
          createdAt: "2026-12-01T10:00:00Z",
          updatedAt: "2026-12-01T10:00:00Z",
        }),
      updateEnquiry: () => Promise.reject(new Error("unused")),
      convertEnquiryToBooking: convertSpy,
    };

    const bookingsService: BookingsService = {
      listBookings: () =>
        Promise.resolve({
          items: [],
          meta: { total: 0, page: 1, pageSize: 20, totalPages: 1 },
          kpis: {
            totalBookings: 0,
            openEnquiriesAndProposals: 0,
            confirmedAndActive: 0,
            awaitingDeposit: 0,
          },
          statusCounts: {},
        }),
      getBookingDetail: () => Promise.resolve(null),
      updateBooking: () => Promise.reject(new Error("unused")),
      updateBookingStatus: ({ id, input }) =>
        Promise.resolve({
          ok: true,
          bookingId: id,
          fromStatus: "confirmed",
          toStatus: input.status,
        }),
      addBookingNote: ({ id, input, actor }) =>
        Promise.resolve({
          id: "ffffffff-ffff-4fff-8fff-ffffffffffff",
          bookingId: id,
          authorId: actor.userId,
          title: input.title,
          body: input.body,
          isStaffNote: actor.roleTier !== "admin",
          createdAt: "2026-12-01T10:00:00Z",
        }),
      updateBookingReadiness: ({ id, input }) =>
        Promise.resolve({
          ok: true,
          bookingId: id,
          readinessChecklist: input.items,
          updatedAt: "2026-12-01T10:00:00Z",
        }),
    };

    app.route(
      "/test-enquiries",
      createEnquiriesRouter({ env: TEST_ENV, logger, authService }, enquiriesService),
    );
    app.route(
      "/test-bookings",
      createBookingsRouter({ env: TEST_ENV, logger, authService }, bookingsService),
    );

    const coordConvert = await app.request(
      "/test-enquiries/eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee/convert",
      {
        method: "POST",
        headers: {
          Authorization: "Bearer coord-token",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ title: "Walima Celebration" }),
      },
    );
    expect(coordConvert.status).toBe(403);
    expect(convertSpy).not.toHaveBeenCalled();

    const adminConvert = await app.request(
      "/test-enquiries/eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee/convert",
      {
        method: "POST",
        headers: {
          Authorization: "Bearer admin-token",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ title: "Walima Celebration", agreedAmount: 15000 }),
      },
    );
    expect(adminConvert.status).toBe(201);
    expect(convertSpy).toHaveBeenCalledTimes(1);

    const coordBookingPatch = await app.request(
      "/test-bookings/cccccccc-cccc-4ccc-8ccc-cccccccccccc",
      {
        method: "PATCH",
        headers: {
          Authorization: "Bearer coord-token",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ agreedAmount: 999999 }),
      },
    );
    expect(coordBookingPatch.status).toBe(403);

    const coordNote = await app.request(
      "/test-bookings/cccccccc-cccc-4ccc-8ccc-cccccccccccc/notes",
      {
        method: "POST",
        headers: {
          Authorization: "Bearer coord-token",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          title: "Floral Walkthrough",
          body: "Stage dimensions verified at 28x14 ft.",
        }),
      },
    );
    expect(coordNote.status).toBe(201);
  });

  it("enforces three-tier financial redaction without leaking raw monetary totals", () => {
    const summaryRow = {
      booking_id: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
      client_id: "dddddddd-dddd-4ddd-8ddd-dddddddddddd",
      currency: "USD" as const,
      agreed_amount: "25000.00",
      total_deposits: "10000.00",
      total_additional: "2500.00",
      total_refunded: "0.00",
      net_paid: "12500.00",
      remaining_balance: "12500.00",
      paid_percentage: "50.00",
      balance_due_date: "2027-01-10",
    };

    const fullLedger = projectFinancialView({
      actor: { roleTier: "admin", permissions: [PERMISSIONS.ALL] },
      summary: summaryRow,
    });
    expect(fullLedger.financialVisibility).toBe("full_ledger");
    expect(fullLedger.financialOverview?.agreedAmount).toBe("25000.00");
    expect(fullLedger.paymentSummary).toBeNull();

    const summaryOnly = projectFinancialView({
      actor: {
        roleTier: "coordinator",
        permissions: [PERMISSIONS.BOOKING_READ_SCOPED, PERMISSIONS.PAYMENT_READ_SUMMARY],
      },
      summary: summaryRow,
    });
    expect(summaryOnly.financialVisibility).toBe("status_summary");
    expect(summaryOnly.financialOverview).toBeNull();
    expect(summaryOnly.paymentSummary).toEqual({
      depositStatus: "deposit_received",
      paidPercentage: 50,
      balanceDueDate: "2027-01-10",
    });

    const hidden = projectFinancialView({
      actor: {
        roleTier: "coordinator",
        permissions: [...DEFAULT_COORDINATOR_PERMISSIONS],
      },
      summary: summaryRow,
    });
    expect(hidden.financialVisibility).toBe("hidden");
    expect(hidden.financialOverview).toBeNull();
    expect(hidden.paymentSummary).toBeNull();
  });

  it("translates zero-paid refund rejection (P0001) to 422 INVALID_STATUS_TRANSITION", async () => {
    const sendBookingStatusEmail = vi.fn().mockResolvedValue(undefined);
    const mockAdmin = {
      rpc: () =>
        Promise.resolve({
          data: null,
          error: {
            code: "P0001",
            message:
              "INVALID_STATUS_TRANSITION: Cannot mark a booking with zero net paid as refunded",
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
    expect(sendBookingStatusEmail).not.toHaveBeenCalled();
  });

  it("dispatches booking status email on major transitions, skips minor transitions, and swallows email errors", async () => {
    const bookingId = "bbbb0000-0000-4000-8000-000000000002";
    const clientId = "dddd0000-0000-4000-8000-000000000001";
    const coordId = "22222222-2222-4222-8222-222222222222";

    let coordinatorNotifyEnabled = true;
    let nextRpcTransition = {
      bookingId,
      fromStatus: "awaiting_deposit",
      toStatus: "confirmed",
    };

    const mockAdmin = {
      rpc: () => Promise.resolve({ data: nextRpcTransition, error: null }),
      from: (table: string) => {
        if (table === "bookings") {
          return {
            select: () => ({
              eq: () => ({
                maybeSingle: () =>
                  Promise.resolve({
                    data: {
                      booking_code: "BK-2026-042",
                      title: "Mehendi & Barat",
                      client_id: clientId,
                      assigned_coordinator_id: coordId,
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
              eq: () => ({
                maybeSingle: () =>
                  Promise.resolve({
                    data: {
                      full_name: "Zara Malik",
                      email: "zara@example.com",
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
              eq: () => ({
                maybeSingle: () =>
                  Promise.resolve({
                    data: {
                      email: "sana@elegansevents.pk",
                      notify_booking_updates: coordinatorNotifyEnabled,
                      status: "active",
                      deleted_at: null,
                    },
                    error: null,
                  }),
              }),
            }),
          };
        }
        return {};
      },
    } as unknown as TypedSupabaseClient;

    const sendBookingStatusEmail = vi.fn().mockResolvedValue(undefined);
    const svc = createSupabaseBookingsService({
      env: TEST_ENV,
      logger: createLogger("silent", "test"),
      adminSupabase: mockAdmin,
      emailSender: { sendBookingStatusEmail } as unknown as EmailSender,
    });

    // Major transition (confirmed) -> sends to client + coordinator
    const confirmed = await svc.updateBookingStatus({
      id: bookingId,
      input: { status: "confirmed", note: "Deposit cleared" },
      actor: makeAuth(),
    });
    expect(confirmed).toEqual({
      ok: true,
      bookingId,
      fromStatus: "awaiting_deposit",
      toStatus: "confirmed",
    });
    expect(sendBookingStatusEmail).toHaveBeenCalledTimes(1);
    expect(sendBookingStatusEmail).toHaveBeenCalledWith({
      to: ["zara@example.com", "sana@elegansevents.pk"],
      recipientName: "Zara Malik",
      bookingCode: "BK-2026-042",
      bookingTitle: "Mehendi & Barat",
      fromStatus: "awaiting_deposit",
      toStatus: "confirmed",
      note: "Deposit cleared",
      portalUrl: "http://localhost:3000/bookings/bbbb0000-0000-4000-8000-000000000002",
    });

    // Minor operational transition (ready_for_setup) -> skips email dispatch
    sendBookingStatusEmail.mockClear();
    nextRpcTransition = {
      bookingId,
      fromStatus: "confirmed",
      toStatus: "ready_for_setup",
    };
    await svc.updateBookingStatus({
      id: bookingId,
      input: { status: "ready_for_setup" },
      actor: makeAuth(),
    });
    expect(sendBookingStatusEmail).not.toHaveBeenCalled();

    // Respects notify_booking_updates = false & swallows transport errors non-fatally
    coordinatorNotifyEnabled = false;
    nextRpcTransition = {
      bookingId,
      fromStatus: "ready_for_setup",
      toStatus: "completed",
    };
    sendBookingStatusEmail.mockRejectedValueOnce(new Error("Resend 503"));

    const completed = await svc.updateBookingStatus({
      id: bookingId,
      input: { status: "completed" },
      actor: makeAuth(),
    });
    expect(completed.toStatus).toBe("completed");
    expect(sendBookingStatusEmail).toHaveBeenCalledTimes(1);
    expect(sendBookingStatusEmail).toHaveBeenCalledWith(
      expect.objectContaining({
        to: ["zara@example.com"],
        toStatus: "completed",
      }),
    );
  });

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
        headers: {
          "content-type": "application/json",
          "x-forwarded-for": "198.51.100.77",
        },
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

  it("rejects public enquiry with 422 when TURNSTILE_SECRET_KEY is configured and turnstileToken is missing", async () => {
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
      headers: {
        "content-type": "application/json",
        "x-forwarded-for": "198.51.100.78",
      },
      body: JSON.stringify({
        fullName: "Nadia Malik",
        email: "nadia@example.com",
        phone: "+92 300 4445566",
        eventType: "Wedding",
        message: "Outdoor floral reception inquiry for 300 guests.",
      }),
    });
    expect(res.status).toBe(422);
  });

  it("accepts public enquiry with 201 when TURNSTILE_SECRET_KEY is configured and Turnstile returns success: true", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(JSON.stringify({ success: true }), { status: 200 }),
    );
    try {
      const app = new OpenAPIHono<AppBindings>();
      app.onError(createErrorHandler(createLogger("silent", "test"), false));
      const stubService: PublicAndGalleryService = {
        submitPublicEnquiry: () =>
          Promise.resolve({
            acceptedSilently: false,
            enquiryCode: "ENQ-2026-099",
            message: "Received",
          }),
        listPublicGallery: () => Promise.resolve({ items: [] }),
        createGalleryUploadUrl: () =>
          Promise.resolve({
            uploadUrl: "https://example.supabase.co/upload",
            storagePath: "gallery/weddings/test.jpg",
            expiresInSeconds: 7200,
          }),
        createGalleryItem: ({ input }) =>
          Promise.resolve({
            id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
            title: input.title,
            locationLabel: input.locationLabel,
            category: input.category,
            subTag: input.subTag ?? null,
            storagePath: input.storagePath,
            publicUrl: input.storagePath,
            isFeatured: input.isFeatured,
            isPublished: input.isPublished,
            displayOrder: input.displayOrder,
            createdAt: "2026-12-01T10:00:00Z",
          }),
        updateGalleryItem: () => Promise.reject(new Error("unused")),
        deleteGalleryItem: () => Promise.resolve(),
      };

      app.route(
        "/api/public",
        createPublicRouter(
          {
            env: parseEnv({
              NODE_ENV: "test",
              PORT: "4000",
              LOG_LEVEL: "silent",
              FRONTEND_ORIGIN: "http://localhost:3000",
              ENABLE_OPENAPI_DOCS: "false",
              SUPABASE_URL: "https://example.supabase.co",
              SUPABASE_ANON_KEY: "anon-key-placeholder-at-least-20-chars",
              SUPABASE_SERVICE_ROLE_KEY:
                "service-role-placeholder-at-least-20-chars",
              DATABASE_URL: "postgresql://postgres:secret@localhost:6543/postgres",
              INVITE_TOKEN_SECRET: "12345678901234567890123456789012",
              TURNSTILE_SECRET_KEY: "turnstile-secret-test-key",
            }),
            logger: createLogger("silent", "test"),
          },
          stubService,
        ),
      );

      const res = await app.request("/api/public/enquiries", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-forwarded-for": "198.51.100.79",
        },
        body: JSON.stringify({
          fullName: "Nadia Malik",
          email: "nadia@example.com",
          phone: "+92 300 4445566",
          eventType: "Wedding",
          message: "Outdoor floral reception inquiry for 300 guests.",
          turnstileToken: "valid-token",
        }),
      });
      expect(res.status).toBe(201);
    } finally {
      fetchSpy.mockRestore();
    }
  });

  it("updates curated gallery item via PATCH /api/gallery/:id for admins and blocks coordinators", async () => {
    const { authService } = buildAuthDeps();
    const logger = createLogger("silent", "test");
    const galleryId = "aaaa0000-0000-4000-8000-000000000010";
    let foundRow: Record<string, unknown> | null = {
      id: galleryId,
      title: "Original Title",
      location_label: "Karachi · DHA",
      category: "weddings",
      sub_tag: "Stage",
      storage_path: "gallery/weddings/10.jpg",
      is_featured: false,
      is_published: true,
      display_order: 2,
      created_at: "2026-12-01T10:00:00Z",
    };

    const mockAdmin = {
      storage: {
        from: () => ({
          getPublicUrl: (path: string) => ({
            data: { publicUrl: `https://cdn.example.com/${path}` },
          }),
        }),
      },
      from: (table: string) => {
        if (table === "gallery_items") {
          return {
            select: () => ({
              eq: (_col: string, id: string) => ({
                maybeSingle: () =>
                  Promise.resolve({
                    data: foundRow && foundRow.id === id ? foundRow : null,
                    error: null,
                  }),
              }),
            }),
            update: (patch: Record<string, unknown>) => ({
              eq: () => ({
                select: () => ({
                  single: () => {
                    foundRow = { ...foundRow, ...patch };
                    return Promise.resolve({ data: foundRow, error: null });
                  },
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

    const app = new OpenAPIHono<AppBindings>();
    app.onError(createErrorHandler(logger, false));
    app.route(
      "/api/gallery",
      createGalleryRouter(
        { env: TEST_ENV, logger, authService, adminSupabase: mockAdmin },
      ),
    );

    const coordRes = await app.request(`/api/gallery/${galleryId}`, {
      method: "PATCH",
      headers: {
        Authorization: "Bearer coord-token",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ title: "Blocked Update" }),
    });
    expect(coordRes.status).toBe(403);

    const adminRes = await app.request(`/api/gallery/${galleryId}`, {
      method: "PATCH",
      headers: {
        Authorization: "Bearer admin-token",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        title: "Updated Pavilion",
        isFeatured: true,
        displayOrder: 1,
      }),
    });
    expect(adminRes.status).toBe(200);
    const updated = (await adminRes.json()) as {
      id: string;
      title: string;
      isFeatured: boolean;
      displayOrder: number;
    };
    expect(updated.id).toBe(galleryId);
    expect(updated.title).toBe("Updated Pavilion");
    expect(updated.isFeatured).toBe(true);
    expect(updated.displayOrder).toBe(1);

    const missingRes = await app.request(
      "/api/gallery/aaaa0000-0000-4000-8000-000000000099",
      {
        method: "PATCH",
        headers: {
          Authorization: "Bearer admin-token",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ title: "Missing" }),
      },
    );
    expect(missingRes.status).toBe(404);
  });
});
