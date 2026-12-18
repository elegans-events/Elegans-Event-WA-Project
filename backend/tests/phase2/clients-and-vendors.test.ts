import {
  DEFAULT_ADMIN_PERMISSIONS,
  DEFAULT_COORDINATOR_PERMISSIONS,
  ERROR_CODES,
  hasPermission,
  isRoleAdmin,
  PERMISSIONS,
} from "@elegans/shared";
import { describe, expect, it } from "vitest";
import { createApp } from "../../src/app.js";
import { parseEnv } from "../../src/env.js";
import { AppError } from "../../src/application/common/errors.js";
import {
  createSupabaseClientsService,
  type ClientDetailResponse,
  type ClientsService,
} from "../../src/application/services/crm/clients.service.js";
import { type VendorsService } from "../../src/application/services/operations/vendors.service.js";
import { createClientsRouter } from "../../src/http/routes/clients.routes.js";
import { createVendorsRouter } from "../../src/http/routes/vendors.routes.js";
import type { TypedSupabaseClient } from "../../src/infrastructure/db/supabase.js";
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

function buildDeps() {
  const admin = makeAuth();
  const coordNoSummary = makeAuth({
    userId: "22222222-2222-4222-8222-222222222222",
    accessToken: "coord-hidden-token",
    staffCode: "STF-002",
    email: "sana@elegansevents.pk",
    fullName: "Sana Ahmed",
    roleTier: "coordinator",
    permissions: [...DEFAULT_COORDINATOR_PERMISSIONS],
  });
  const coordWithSummary = makeAuth({
    userId: "33333333-3333-4333-8333-333333333333",
    accessToken: "coord-summary-token",
    staffCode: "STF-003",
    email: "bilal@elegansevents.pk",
    fullName: "Bilal Sheikh",
    roleTier: "coordinator",
    permissions: [
      ...DEFAULT_COORDINATOR_PERMISSIONS,
      PERMISSIONS.PAYMENT_READ_SUMMARY,
    ],
  });

  const tokens: Record<string, AuthContext> = {
    "admin-token": admin,
    "coord-hidden-token": coordNoSummary,
    "coord-summary-token": coordWithSummary,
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
    touchLastActive: () => Promise.resolve(),
  };

  return {
    env: TEST_ENV,
    logger: createLogger("silent", "test"),
    authService,
  };
}

describe("Phase 2 Clients Financial Projection & Vendors Routes", () => {
  it("enforces tiered financial redaction and coordinator notes-only updates on Clients", async () => {
    const deps = buildDeps();
    const clientId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
    let storedNotes: string | null = "Prefers pastel florals.";

    const clientsService: ClientsService = {
      listClients: () =>
        Promise.resolve({
          items: [
            {
              id: clientId,
              clientCode: "CL-1001",
              fullName: "Raza & Hina",
              email: "raza.hina26@gmail.com",
              phone: "+92 300 8241902",
              address: "House 42-C, DHA Phase 6, Karachi",
              area: "DHA Phase 6",
              isVip: true,
              relatedBookingsCount: 2,
              latestBookingTitle: "Mehndi Night – Raza & Hina",
              createdAt: "2026-10-14T00:00:00.000Z",
              updatedAt: "2026-11-18T00:00:00.000Z",
            },
          ],
          meta: { total: 1, page: 1, pageSize: 20, totalPages: 1 },
          kpis: {
            totalClients: 1,
            activeBookingClients: 1,
            repeatVipClients: 1,
          },
        }),
      createClient: () => {
        throw new Error("unused");
      },
      getClientDetail: ({ actor }): Promise<ClientDetailResponse | null> => {
        const base: ClientDetailResponse = {
          client: {
            id: clientId,
            clientCode: "CL-1001",
            fullName: "Raza & Hina",
            email: "raza.hina26@gmail.com",
            phone: "+92 300 8241902",
            address: "House 42-C, DHA Phase 6, Karachi",
            area: "DHA Phase 6",
            notes: storedNotes,
            isVip: true,
            relatedBookingsCount: 2,
            latestBookingTitle: "Mehndi Night – Raza & Hina",
            createdAt: "2026-10-14T00:00:00.000Z",
            updatedAt: "2026-11-18T00:00:00.000Z",
          },
          financialVisibility: "hidden",
          financialOverview: null,
          financialOverviewByCurrency: [],
          paymentSummary: null,
          paymentHistory: [],
          relatedEnquiries: [],
          relatedBookings: [],
          relatedEvents: [],
        };

        if (isRoleAdmin(actor.roleTier)) {
          base.financialVisibility = "full_ledger";
          base.financialOverview = {
            currency: "USD",
            agreedAmount: "1850000.00",
            totalPaid: "1250000.00",
            outstandingBalance: "600000.00",
            paidPercentage: 67.6,
          };
          base.financialOverviewByCurrency = [base.financialOverview];
          base.paymentHistory = [
            {
              id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
              receiptCode: "RCP-771",
              bookingCode: "BK-2026-084",
              bookingTitle: "Mehndi Night – Raza & Hina",
              paymentDate: "2026-10-15",
              method: "bank_transfer",
              currency: "USD",
              amount: "250000.00",
            },
          ];
        } else if (
          hasPermission(actor.permissions, PERMISSIONS.PAYMENT_READ_SUMMARY)
        ) {
          base.financialVisibility = "status_summary";
          base.paymentSummary = {
            depositStatus: "deposit_received",
            paidPercentage: 67.6,
            balanceDueDate: "2026-12-07",
          };
        }

        return Promise.resolve(base);
      },
      updateClient: ({ rawBody, actor }) => {
        if (!isRoleAdmin(actor.roleTier)) {
          const disallowed = Object.keys(rawBody).filter(
            (k) => k !== "notes" && k !== "expected_updated_at",
          );
          if (disallowed.length > 0) {
            return Promise.reject(
              new AppError({
                code: ERROR_CODES.FORBIDDEN_ROLE,
                status: 403,
                message:
                  "Coordinators may only update coordination notes on authorized clients.",
              }),
            );
          }
        }
        storedNotes = (rawBody.notes as string | null) ?? storedNotes;
        return Promise.resolve({
          id: clientId,
          clientCode: "CL-1001",
          fullName: "Raza & Hina",
          email: "raza.hina26@gmail.com",
          phone: "+92 300 8241902",
          address: "House 42-C, DHA Phase 6, Karachi",
          area: "DHA Phase 6",
          notes: storedNotes,
          isVip: true,
          relatedBookingsCount: 2,
          latestBookingTitle: "Mehndi Night – Raza & Hina",
          createdAt: "2026-10-14T00:00:00.000Z",
          updatedAt: new Date().toISOString(),
        });
      },
      softDeleteClient: () => Promise.resolve(),
    };

    const app = createApp(deps);
    app.route(
      "/api/test-clients",
      createClientsRouter(deps, { service: clientsService }),
    );

    // 1. Admin gets full_ledger
    const adminDetail = await app.request(`/api/test-clients/${clientId}`, {
      headers: { Authorization: "Bearer admin-token" },
    });
    expect(adminDetail.status).toBe(200);
    const adminJson = await adminDetail.json();
    expect(adminJson.financialVisibility).toBe("full_ledger");
    expect(adminJson.financialOverview.agreedAmount).toBe("1850000.00");
    expect(adminJson.paymentHistory).toHaveLength(1);

    // 2. Coordinator with payment:read_summary gets status_summary ONLY (zero amounts)
    const summaryDetail = await app.request(`/api/test-clients/${clientId}`, {
      headers: { Authorization: "Bearer coord-summary-token" },
    });
    expect(summaryDetail.status).toBe(200);
    const summaryJson = await summaryDetail.json();
    expect(summaryJson.financialVisibility).toBe("status_summary");
    expect(summaryJson.financialOverview).toBeNull();
    expect(summaryJson.paymentHistory).toEqual([]);
    expect(summaryJson.paymentSummary.depositStatus).toBe("deposit_received");

    // 3. Coordinator without payment:read_summary gets hidden
    const hiddenDetail = await app.request(`/api/test-clients/${clientId}`, {
      headers: { Authorization: "Bearer coord-hidden-token" },
    });
    expect(hiddenDetail.status).toBe(200);
    const hiddenJson = await hiddenDetail.json();
    expect(hiddenJson.financialVisibility).toBe("hidden");
    expect(hiddenJson.paymentSummary).toBeNull();

    // 4. Coordinator cannot create or delete client
    const coordCreate = await app.request("/api/test-clients", {
      method: "POST",
      headers: {
        Authorization: "Bearer coord-hidden-token",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        fullName: "Test Client",
        email: "test@example.com",
        phone: "+92 300 1234567",
      }),
    });
    expect(coordCreate.status).toBe(403);

    const coordDelete = await app.request(`/api/test-clients/${clientId}`, {
      method: "DELETE",
      headers: { Authorization: "Bearer coord-hidden-token" },
    });
    expect(coordDelete.status).toBe(403);

    // 5. Coordinator cannot mutate restricted contact fields, but CAN update notes
    const coordEditEmail = await app.request(`/api/test-clients/${clientId}`, {
      method: "PATCH",
      headers: {
        Authorization: "Bearer coord-hidden-token",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ email: "hijacked@example.com" }),
    });
    expect(coordEditEmail.status).toBe(403);

    const coordEditNotes = await app.request(`/api/test-clients/${clientId}`, {
      method: "PATCH",
      headers: {
        Authorization: "Bearer coord-hidden-token",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ notes: "Updated floral notes." }),
    });
    expect(coordEditNotes.status).toBe(200);
    expect((await coordEditNotes.json()).notes).toBe("Updated floral notes.");
  });

  it("enforces Admin-only writes and duplicate link rejection on Vendors", async () => {
    const deps = buildDeps();
    const vendorId = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
    const eventId = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
    const linkedEvents = new Set<string>();

    const vendorsService: VendorsService = {
      listVendors: () =>
        Promise.resolve({
          items: [
            {
              id: vendorId,
              vendorCode: "VND-2026-014",
              businessName: "Royal Caterers",
              contactPerson: "Kamran Siddiqui",
              phone: "+92 300 4129876",
              email: "kamran@royalcaterers.pk",
              serviceCategory: "catering_food",
              address: "Plot 14-C, DHA Phase 6, Karachi",
              specialties: "Live BBQ stations",
              notes: "4h kitchen staging",
              status: "active",
              createdAt: "2026-10-01T00:00:00.000Z",
              updatedAt: "2026-11-01T00:00:00.000Z",
            },
          ],
          meta: { total: 1, page: 1, pageSize: 20, totalPages: 1 },
        }),
      createVendor: ({ input }) =>
        Promise.resolve({
          id: vendorId,
          vendorCode: "VND-2026-014",
          businessName: input.businessName,
          contactPerson: input.contactPerson,
          phone: input.phone ?? null,
          email: input.email ?? null,
          serviceCategory: input.serviceCategory,
          address: input.address ?? null,
          specialties: input.specialties ?? null,
          notes: input.notes ?? null,
          status: "active",
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        }),
      getVendorDetail: () => Promise.resolve(null),
      updateVendor: () => {
        throw new Error("unused");
      },
      associateEvent: ({ input }) => {
        if (linkedEvents.has(input.eventId)) {
          return Promise.reject(
            new AppError({
              code: ERROR_CODES.VENDOR_ALREADY_LINKED,
              status: 409,
              message: "This vendor is already linked to the selected event.",
            }),
          );
        }
        linkedEvents.add(input.eventId);
        return Promise.resolve({
          linkId: "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee",
          eventId: input.eventId,
          vendorId,
          status: input.status,
        });
      },
      softDeleteVendor: () => Promise.resolve(),
    };

    const app = createApp(deps);
    app.route(
      "/api/test-vendors",
      createVendorsRouter(deps, { service: vendorsService }),
    );

    // Coordinator can read scoped vendors, blocked from creating
    const coordList = await app.request("/api/test-vendors", {
      headers: { Authorization: "Bearer coord-hidden-token" },
    });
    expect(coordList.status).toBe(200);

    const coordCreate = await app.request("/api/test-vendors", {
      method: "POST",
      headers: {
        Authorization: "Bearer coord-hidden-token",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        businessName: "Unauthorized Florals",
        contactPerson: "Test",
      }),
    });
    expect(coordCreate.status).toBe(403);

    // Admin associates vendor -> 201, duplicate -> 409 VENDOR_ALREADY_LINKED
    const link1 = await app.request(`/api/test-vendors/${vendorId}/events`, {
      method: "POST",
      headers: {
        Authorization: "Bearer admin-token",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ eventId, status: "confirmed" }),
    });
    expect(link1.status).toBe(201);

    const linkDup = await app.request(`/api/test-vendors/${vendorId}/events`, {
      method: "POST",
      headers: {
        Authorization: "Bearer admin-token",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ eventId, status: "confirmed" }),
    });
    expect(linkDup.status).toBe(409);
    expect((await linkDup.json()).error.code).toBe(
      ERROR_CODES.VENDOR_ALREADY_LINKED,
    );
  });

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
              in: () =>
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
    expect(detail?.financialOverview?.totalPaid).toBe("100000.00");
    expect(detail?.financialOverview?.outstandingBalance).toBe("100000.00");
    expect(detail?.financialOverviewByCurrency).toEqual([
      {
        currency: "PKR",
        agreedAmount: "200000.00",
        totalPaid: "100000.00",
        outstandingBalance: "100000.00",
        paidPercentage: 50,
      },
      {
        currency: "USD",
        agreedAmount: "1000.00",
        totalPaid: "500.00",
        outstandingBalance: "500.00",
        paidPercentage: 50,
      },
    ]);

    // When defaultCurrency has no bookings, falls back to first currency bucket
    const gbpDetail = await svc.getClientDetail({
      id: "c-1",
      actor: makeAuth({ studio: { ...makeAuth().studio, defaultCurrency: "GBP" } }),
      userSupabase: mockUserSupabase,
    });
    expect(gbpDetail?.financialOverview?.currency).toBe("PKR");
    expect(gbpDetail?.financialOverview?.agreedAmount).toBe("200000.00");

    // Coordinator with payment:read_summary omits raw amounts and financialOverviewByCurrency
    const coordDetail = await svc.getClientDetail({
      id: "c-1",
      actor: makeAuth({
        userId: "33333333-3333-4333-8333-333333333333",
        roleTier: "coordinator",
        permissions: [
          ...DEFAULT_COORDINATOR_PERMISSIONS,
          PERMISSIONS.PAYMENT_READ_SUMMARY,
        ],
      }),
      userSupabase: mockUserSupabase,
    });
    expect(coordDetail?.financialVisibility).toBe("status_summary");
    expect(coordDetail?.financialOverview).toBeNull();
    expect(coordDetail?.financialOverviewByCurrency).toEqual([]);
    expect(coordDetail?.paymentHistory).toEqual([]);
  });

  it("emits 'New Client Created' notifications to active admins without failing on notification insert error", async () => {
    const insertedNotifications: Array<Record<string, unknown>> = [];
    const staffFilters: Array<[string, unknown]> = [];

    const mockUserSupabase = {
      from: (table: string) => {
        if (table === "clients") {
          return {
            insert: () => ({
              select: () => ({
                single: () =>
                  Promise.resolve({
                    data: {
                      id: "c-new-1",
                      client_code: "CL-2001",
                      full_name: "Zainab & Omar",
                      email: "zainab.omar@example.com",
                      phone: "+92 300 5551234",
                      address: null,
                      area: "Clifton",
                      notes: null,
                      is_vip: false,
                      created_at: "2026-12-07T00:00:00Z",
                      updated_at: "2026-12-07T00:00:00Z",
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

    const makeMockAdmin = (failNotificationInsert: boolean) =>
      ({
        from: (table: string) => {
          if (table === "audit_logs") {
            return {
              insert: () => Promise.resolve({ error: null }),
            };
          }
          if (table === "staff_profiles") {
            return {
              select: () => ({
                eq: (col: string, val: unknown) => {
                  staffFilters.push([col, val]);
                  return {
                    eq: (col2: string, val2: unknown) => {
                      staffFilters.push([col2, val2]);
                      return {
                        is: (col3: string, val3: unknown) => {
                          staffFilters.push([col3, val3]);
                          return Promise.resolve({
                            data: [
                              { id: "admin-1" },
                              { id: "admin-2" },
                            ],
                            error: null,
                          });
                        },
                      };
                    },
                  };
                },
              }),
            };
          }
          if (table === "notifications") {
            return {
              insert: (rows: Array<Record<string, unknown>>) => {
                if (failNotificationInsert) {
                  return Promise.resolve({
                    error: { message: "transient notification error" },
                  });
                }
                insertedNotifications.push(...rows);
                return Promise.resolve({ error: null });
              },
            };
          }
          return {};
        },
      }) as unknown as TypedSupabaseClient;

    const svc = createSupabaseClientsService({
      env: TEST_ENV,
      logger: createLogger("silent", "test"),
      adminSupabase: makeMockAdmin(false),
    });

    const created = await svc.createClient({
      input: {
        fullName: "Zainab & Omar",
        email: "zainab.omar@example.com",
        phone: "+92 300 5551234",
        area: "Clifton",
        isVip: false,
      },
      actor: makeAuth(),
      userSupabase: mockUserSupabase,
      requestMeta: { ip: "127.0.0.1", userAgent: null, requestId: "req-1" },
    });

    expect(created.id).toBe("c-new-1");
    expect(staffFilters).toEqual([
      ["role_tier", "admin"],
      ["status", "active"],
      ["deleted_at", null],
    ]);
    expect(insertedNotifications).toHaveLength(2);
    expect(insertedNotifications[0]).toMatchObject({
      recipient_id: "admin-1",
      actor_id: "11111111-1111-4111-8111-111111111111",
      category: "client_created",
      title: "New Client Created: Zainab & Omar",
      target_type: "client",
      target_id: "c-new-1",
      target_code: "CL-2001",
    });

    // Notification failure must NOT fail client creation
    const svcWithFailingNotif = createSupabaseClientsService({
      env: TEST_ENV,
      logger: createLogger("silent", "test"),
      adminSupabase: makeMockAdmin(true),
    });

    const createdDespiteNotifErr = await svcWithFailingNotif.createClient({
      input: {
        fullName: "Zainab & Omar",
        email: "zainab.omar@example.com",
        phone: "+92 300 5551234",
        area: "Clifton",
        isVip: false,
      },
      actor: makeAuth(),
      userSupabase: mockUserSupabase,
      requestMeta: { ip: "127.0.0.1", userAgent: null, requestId: "req-2" },
    });
    expect(createdDespiteNotifErr.id).toBe("c-new-1");
  });
});
