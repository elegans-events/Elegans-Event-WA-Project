import {
  ActionSuccessResponseSchema,
  ClientDetailResponseSchema,
  ClientListItemSchema,
  ClientsListQuerySchema,
  ClientsListResponseSchema,
  CreateClientRequestSchema,
  ERROR_CODES,
  ErrorEnvelopeSchema,
  hasPermission,
  isRoleAdmin,
  PERMISSIONS,
  UpdateClientNotesRequestSchema,
  UpdateClientRequestSchema,
  type BookingLifecycleStatus,
  type ClientsListQuery,
  type CreateClientRequest,
  type CurrencyCode,
  type Database,
  type UpdateClientRequest,
} from "@elegans/shared";
import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import { writeAuditLog } from "../lib/audit.js";
import { AppError } from "../lib/errors.js";
import { buildPaginationMeta, slicePage } from "../lib/pagination.js";
import { extractClientIp } from "../lib/rate-limit.js";
import type { TypedSupabaseClient } from "../lib/supabase.js";
import { createAuthMiddleware } from "../middleware/auth.js";
import {
  createIdempotencyMiddleware,
  InMemoryIdempotencyStore,
} from "../middleware/idempotency.js";
import {
  forMethods,
  requireAdmin,
  requirePermission,
} from "../middleware/rbac.js";
import type { AppBindings, AppDependencies, AuthContext } from "../types.js";
import type { RequestMeta } from "./staff.js";

export type ClientListItem = z.infer<typeof ClientListItemSchema>;
export type ClientsListResponse = z.infer<typeof ClientsListResponseSchema>;
export type ClientDetailResponse = z.infer<typeof ClientDetailResponseSchema>;

export interface ClientsService {
  listClients(params: {
    query: ClientsListQuery;
    userSupabase: TypedSupabaseClient;
  }): Promise<ClientsListResponse>;
  createClient(params: {
    input: CreateClientRequest;
    actor: AuthContext;
    userSupabase: TypedSupabaseClient;
    requestMeta: RequestMeta;
  }): Promise<ClientListItem & { notes: string | null }>;
  getClientDetail(params: {
    id: string;
    actor: AuthContext;
    userSupabase: TypedSupabaseClient;
  }): Promise<ClientDetailResponse | null>;
  updateClient(params: {
    id: string;
    rawBody: Record<string, unknown>;
    actor: AuthContext;
    userSupabase: TypedSupabaseClient;
    requestMeta: RequestMeta;
  }): Promise<ClientListItem & { notes: string | null }>;
  softDeleteClient(params: {
    id: string;
    actor: AuthContext;
    requestMeta: RequestMeta;
  }): Promise<void>;
}

const INACTIVE_BOOKING_STATUSES = new Set<BookingLifecycleStatus>([
  "completed",
  "cancelled",
  "refunded",
  "archived",
]);

export function createSupabaseClientsService(
  deps: AppDependencies,
): ClientsService {
  function requireAdminClient() {
    if (!deps.adminSupabase) {
      throw new AppError({
        code: ERROR_CODES.SERVICE_UNAVAILABLE,
        status: 503,
        message: "Supabase admin client is not configured.",
      });
    }
    return deps.adminSupabase;
  }

  return {
    async listClients({ query, userSupabase }) {
      const [{ data: clients, error: cErr }, { data: bookings }] =
        await Promise.all([
          userSupabase
            .from("clients")
            .select("*")
            .is("deleted_at", null)
            .order("created_at", { ascending: false }),
          userSupabase
            .from("bookings")
            .select("id, client_id, title, status, created_at")
            .is("deleted_at", null)
            .order("created_at", { ascending: false }),
        ]);

      if (cErr) {
        throw new AppError({
          code: ERROR_CODES.INTERNAL_ERROR,
          status: 500,
          message: "Failed to load clients directory.",
          cause: cErr,
        });
      }

      const bookingsByClient = new Map<
        string,
        Array<{ id: string; title: string; status: BookingLifecycleStatus }>
      >();

      for (const b of bookings ?? []) {
        const list = bookingsByClient.get(b.client_id) ?? [];
        list.push({ id: b.id, title: b.title, status: b.status });
        bookingsByClient.set(b.client_id, list);
      }

      const mapped: ClientListItem[] = (clients ?? []).map((c) => {
        const linked = bookingsByClient.get(c.id) ?? [];
        return {
          id: c.id,
          clientCode: c.client_code,
          fullName: c.full_name,
          email: c.email,
          phone: c.phone,
          address: c.address,
          area: c.area,
          isVip: c.is_vip,
          relatedBookingsCount: linked.length,
          latestBookingTitle: linked[0]?.title ?? null,
          createdAt: c.created_at,
          updatedAt: c.updated_at,
        };
      });

      const activeBookingClients = mapped.filter((c) => {
        const linked = bookingsByClient.get(c.id) ?? [];
        return linked.some((b) => !INACTIVE_BOOKING_STATUSES.has(b.status));
      }).length;

      const kpis = {
        totalClients: mapped.length,
        activeBookingClients,
        repeatVipClients: mapped.filter(
          (c) => c.isVip || c.relatedBookingsCount >= 2,
        ).length,
      };

      const term = query.search?.trim().toLowerCase() ?? "";
      const areaFilter = query.area?.trim().toLowerCase() ?? "";

      const filtered = mapped.filter((item) => {
        if (query.bookingFilter === "with_bookings" && item.relatedBookingsCount === 0) {
          return false;
        }
        if (query.bookingFilter === "no_bookings" && item.relatedBookingsCount > 0) {
          return false;
        }
        if (
          query.bookingFilter === "vip" &&
          !item.isVip &&
          item.relatedBookingsCount < 2
        ) {
          return false;
        }
        if (areaFilter) {
          const itemArea = (item.area ?? item.address ?? "").toLowerCase();
          if (!itemArea.includes(areaFilter)) return false;
        }
        if (term) {
          if (query.searchField === "name") {
            return item.fullName.toLowerCase().includes(term);
          }
          if (query.searchField === "email") {
            return item.email.toLowerCase().includes(term);
          }
          if (query.searchField === "phone") {
            return item.phone.toLowerCase().includes(term);
          }
          const hay = `${item.fullName} ${item.email} ${item.phone} ${item.clientCode}`.toLowerCase();
          return hay.includes(term);
        }
        return true;
      });

      if (query.sort === "name_asc") {
        filtered.sort((a, b) => a.fullName.localeCompare(b.fullName));
      } else if (query.sort === "name_desc") {
        filtered.sort((a, b) => b.fullName.localeCompare(a.fullName));
      }

      const items = slicePage(filtered, query.page, query.pageSize);
      return {
        items,
        meta: buildPaginationMeta(filtered.length, query.page, query.pageSize),
        kpis,
      };
    },

    async createClient({ input, actor, userSupabase, requestMeta }) {
      const admin = requireAdminClient();

      const { data: created, error } = await userSupabase
        .from("clients")
        .insert({
          full_name: input.fullName,
          email: input.email.toLowerCase(),
          phone: input.phone,
          address: input.address ?? null,
          area: input.area ?? null,
          notes: input.notes ?? null,
          is_vip: input.isVip,
          created_by: actor.userId,
        })
        .select("*")
        .single();

      if (error || !created) {
        throw new AppError({
          code: ERROR_CODES.INTERNAL_ERROR,
          status: 500,
          message: "Failed to create client profile.",
          cause: error,
        });
      }

      await writeAuditLog(admin, deps.logger, {
        actorId: actor.userId,
        action: "client.created",
        targetType: "clients",
        targetId: created.id,
        metadata: { clientCode: created.client_code },
        ipAddress: requestMeta.ip,
        userAgent: requestMeta.userAgent,
        requestId: requestMeta.requestId,
      });

      try {
        const { data: activeAdmins, error: adminsErr } = await admin
          .from("staff_profiles")
          .select("id")
          .eq("role_tier", "admin")
          .eq("status", "active")
          .is("deleted_at", null);

        if (adminsErr) {
          deps.logger.warn(
            { err: adminsErr, clientId: created.id },
            "Failed to query active admins for new client notification",
          );
        } else if (activeAdmins && activeAdmins.length > 0) {
          const notifications: Database["public"]["Tables"]["notifications"]["Insert"][] =
            activeAdmins.map((staff) => ({
              recipient_id: staff.id,
              actor_id: actor.userId,
              category: "client_created",
              title: `New Client Created: ${created.full_name}`,
              body: `${created.full_name} (${created.client_code}) was added.`,
              target_type: "client",
              target_id: created.id,
              target_code: created.client_code,
            }));
          const { error: notifErr } = await admin
            .from("notifications")
            .insert(notifications);
          if (notifErr) {
            deps.logger.warn(
              { err: notifErr, clientId: created.id },
              "Failed to insert new client notifications for admins",
            );
          }
        }
      } catch (notifErr) {
        deps.logger.warn(
          { err: notifErr, clientId: created.id },
          "Unexpected error dispatching new client notifications",
        );
      }

      return {
        id: created.id,
        clientCode: created.client_code,
        fullName: created.full_name,
        email: created.email,
        phone: created.phone,
        address: created.address,
        area: created.area,
        notes: created.notes,
        isVip: created.is_vip,
        relatedBookingsCount: 0,
        latestBookingTitle: null,
        createdAt: created.created_at,
        updatedAt: created.updated_at,
      };
    },

    async getClientDetail({ id, actor, userSupabase }) {
      const { data: client, error: cErr } = await userSupabase
        .from("clients")
        .select("*")
        .eq("id", id)
        .is("deleted_at", null)
        .maybeSingle();

      if (cErr || !client) {
        return null;
      }

      const [{ data: enquiries }, { data: bookings }, { data: events }] =
        await Promise.all([
          userSupabase
            .from("enquiries")
            .select("id, enquiry_code, event_type, status, created_at")
            .eq("client_id", id)
            .is("deleted_at", null)
            .order("created_at", { ascending: false }),
          userSupabase
            .from("bookings")
            .select("id, booking_code, title, event_type, event_date, status")
            .eq("client_id", id)
            .is("deleted_at", null)
            .order("created_at", { ascending: false }),
          userSupabase
            .from("events")
            .select(
              "id, event_code, title, event_date, venue, guest_count, status",
            )
            .eq("client_id", id)
            .is("deleted_at", null)
            .order("event_date", { ascending: true }),
        ]);

      const bookingList = bookings ?? [];
      let financialVisibility: ClientDetailResponse["financialVisibility"] =
        "hidden";
      let financialOverview: ClientDetailResponse["financialOverview"] = null;
      let financialOverviewByCurrency: ClientDetailResponse["financialOverviewByCurrency"] =
        [];
      let paymentSummary: ClientDetailResponse["paymentSummary"] = null;
      let paymentHistory: ClientDetailResponse["paymentHistory"] = [];

      if (isRoleAdmin(actor.roleTier)) {
        financialVisibility = "full_ledger";
        const admin = requireAdminClient();
        const [{ data: summaries }, { data: paymentsRows }] = await Promise.all([
          admin
            .from("booking_financial_summary")
            .select("*")
            .eq("client_id", id),
          admin
            .from("payments")
            .select("*")
            .eq("client_id", id)
            .order("payment_date", { ascending: false }),
        ]);

        const byCur = new Map<
          CurrencyCode,
          { agreed: number; paid: number; remaining: number }
        >();
        for (const s of summaries ?? []) {
          const entry = byCur.get(s.currency) ?? {
            agreed: 0,
            paid: 0,
            remaining: 0,
          };
          entry.agreed += Number(s.agreed_amount);
          entry.paid += Number(s.net_paid);
          entry.remaining += Number(s.remaining_balance);
          byCur.set(s.currency, entry);
        }

        financialOverviewByCurrency = [...byCur.entries()]
          .map(([currency, v]) => ({
            currency,
            agreedAmount: v.agreed.toFixed(2),
            totalPaid: v.paid.toFixed(2),
            outstandingBalance: v.remaining.toFixed(2),
            paidPercentage:
              v.agreed <= 0
                ? 0
                : Math.round(Math.min(100, (v.paid / v.agreed) * 100) * 10) /
                  10,
          }))
          .sort((a, b) => a.currency.localeCompare(b.currency));

        const preferredCurrency: CurrencyCode = byCur.has(
          actor.studio.defaultCurrency,
        )
          ? actor.studio.defaultCurrency
          : (financialOverviewByCurrency[0]?.currency ??
            actor.studio.defaultCurrency);

        financialOverview = financialOverviewByCurrency.find(
          (f) => f.currency === preferredCurrency,
        ) ?? {
          currency: preferredCurrency,
          agreedAmount: "0.00",
          totalPaid: "0.00",
          outstandingBalance: "0.00",
          paidPercentage: 0,
        };

        const bookingMap = new Map(bookingList.map((b) => [b.id, b]));
        paymentHistory = (paymentsRows ?? []).map((p) => {
          const b = bookingMap.get(p.booking_id);
          return {
            id: p.id,
            receiptCode: p.receipt_code,
            bookingCode: b?.booking_code ?? "",
            bookingTitle: b?.title ?? "",
            paymentDate: p.payment_date,
            method: p.payment_method,
            currency: p.currency,
            amount: p.amount,
          };
        });
      } else if (
        hasPermission(actor.permissions, PERMISSIONS.PAYMENT_READ_SUMMARY)
      ) {
        financialVisibility = "status_summary";
        const admin = requireAdminClient();
        const bookingIds = bookingList.map((b) => b.id);
        if (bookingIds.length > 0) {
          const { data: summaries } = await admin
            .from("booking_financial_summary")
            .select("agreed_amount, net_paid, remaining_balance, balance_due_date")
            .in("booking_id", bookingIds);

          const summaryList = summaries ?? [];
          const totalAgreed = summaryList.reduce(
            (acc, s) => acc + Number(s.agreed_amount),
            0,
          );
          const totalPaid = summaryList.reduce(
            (acc, s) => acc + Number(s.net_paid),
            0,
          );
          const pct =
            totalAgreed <= 0
              ? 0
              : Math.round(
                  Math.min(100, (totalPaid / totalAgreed) * 100) * 10,
                ) / 10;
          const depositStatus: "not_paid" | "deposit_received" | "settled" =
            totalPaid <= 0
              ? "not_paid"
              : totalPaid >= totalAgreed && totalAgreed > 0
                ? "settled"
                : "deposit_received";
          const nextDue =
            summaryList
              .map((s) => s.balance_due_date)
              .filter((d): d is string => Boolean(d))
              .sort()[0] ?? null;

          paymentSummary = {
            depositStatus,
            paidPercentage: pct,
            balanceDueDate: nextDue,
          };
        } else {
          paymentSummary = {
            depositStatus: "not_paid",
            paidPercentage: 0,
            balanceDueDate: null,
          };
        }
      }

      return {
        client: {
          id: client.id,
          clientCode: client.client_code,
          fullName: client.full_name,
          email: client.email,
          phone: client.phone,
          address: client.address,
          area: client.area,
          notes: client.notes,
          isVip: client.is_vip,
          relatedBookingsCount: bookingList.length,
          latestBookingTitle: bookingList[0]?.title ?? null,
          createdAt: client.created_at,
          updatedAt: client.updated_at,
        },
        financialVisibility,
        financialOverview,
        financialOverviewByCurrency,
        paymentSummary,
        paymentHistory,
        relatedEnquiries: (enquiries ?? []).map((e) => ({
          id: e.id,
          enquiryCode: e.enquiry_code,
          eventType: e.event_type,
          status: e.status,
          createdAt: e.created_at,
        })),
        relatedBookings: bookingList.map((b) => ({
          id: b.id,
          bookingCode: b.booking_code,
          title: b.title,
          eventType: b.event_type,
          eventDate: b.event_date,
          status: b.status,
        })),
        relatedEvents: (events ?? []).map((ev) => ({
          id: ev.id,
          eventCode: ev.event_code,
          title: ev.title,
          eventDate: ev.event_date,
          venue: ev.venue,
          guestCount: ev.guest_count,
          status: ev.status,
        })),
      };
    },

    async updateClient({ id, rawBody, actor, userSupabase, requestMeta }) {
      const admin = requireAdminClient();
      const canEditAll =
        isRoleAdmin(actor.roleTier) ||
        hasPermission(actor.permissions, PERMISSIONS.CLIENT_UPDATE_ALL);
      const canEditNotes = hasPermission(
        actor.permissions,
        PERMISSIONS.CLIENT_UPDATE_NOTES,
      );

      if (!canEditAll && !canEditNotes) {
        throw new AppError({
          code: ERROR_CODES.FORBIDDEN_ROLE,
          status: 403,
          message: "You do not have permission to edit client records.",
        });
      }

      let updatePayload: Database["public"]["Tables"]["clients"]["Update"];
      let expectedUpdatedAt: string | undefined;

      if (canEditAll) {
        const parsed: UpdateClientRequest =
          UpdateClientRequestSchema.parse(rawBody);
        expectedUpdatedAt = parsed.expected_updated_at;
        updatePayload = {
          ...(parsed.fullName !== undefined
            ? { full_name: parsed.fullName }
            : {}),
          ...(parsed.email !== undefined
            ? { email: parsed.email.toLowerCase() }
            : {}),
          ...(parsed.phone !== undefined ? { phone: parsed.phone } : {}),
          ...(parsed.address !== undefined ? { address: parsed.address } : {}),
          ...(parsed.area !== undefined ? { area: parsed.area } : {}),
          ...(parsed.notes !== undefined ? { notes: parsed.notes } : {}),
          ...(parsed.isVip !== undefined ? { is_vip: parsed.isVip } : {}),
        };
      } else {
        const allowedKeys = new Set(["notes", "expected_updated_at"]);
        const attemptedRestricted = Object.keys(rawBody).filter(
          (k) => !allowedKeys.has(k),
        );
        if (attemptedRestricted.length > 0) {
          throw new AppError({
            code: ERROR_CODES.FORBIDDEN_ROLE,
            status: 403,
            message:
              "Coordinators may only update coordination notes on authorized clients.",
          });
        }
        const parsedNotes = UpdateClientNotesRequestSchema.parse(rawBody);
        expectedUpdatedAt = parsedNotes.expected_updated_at;
        updatePayload = { notes: parsedNotes.notes };
      }

      const { data: current } = await userSupabase
        .from("clients")
        .select("*")
        .eq("id", id)
        .is("deleted_at", null)
        .maybeSingle();

      if (!current) {
        throw new AppError({
          code: ERROR_CODES.RESOURCE_NOT_FOUND,
          status: 404,
          message: "Client profile was not found or is outside your scope.",
        });
      }

      if (expectedUpdatedAt && current.updated_at !== expectedUpdatedAt) {
        throw new AppError({
          code: ERROR_CODES.STALE_RECORD,
          status: 409,
          message:
            "This client profile was modified by another user. Refresh and retry.",
        });
      }

      const { data: updated, error: updErr } = await userSupabase
        .from("clients")
        .update(updatePayload)
        .eq("id", id)
        .select("*")
        .single();

      if (updErr || !updated) {
        throw new AppError({
          code: ERROR_CODES.INTERNAL_ERROR,
          status: 500,
          message: "Failed to update client profile.",
          cause: updErr,
        });
      }

      await writeAuditLog(admin, deps.logger, {
        actorId: actor.userId,
        action: canEditAll ? "client.updated" : "client.notes_updated",
        targetType: "clients",
        targetId: id,
        ipAddress: requestMeta.ip,
        userAgent: requestMeta.userAgent,
        requestId: requestMeta.requestId,
      });

      return {
        id: updated.id,
        clientCode: updated.client_code,
        fullName: updated.full_name,
        email: updated.email,
        phone: updated.phone,
        address: updated.address,
        area: updated.area,
        notes: updated.notes,
        isVip: updated.is_vip,
        relatedBookingsCount: 0,
        latestBookingTitle: null,
        createdAt: updated.created_at,
        updatedAt: updated.updated_at,
      };
    },

    async softDeleteClient({ id, actor, requestMeta }) {
      const admin = requireAdminClient();

      const { data: existing } = await admin
        .from("clients")
        .select("id, deleted_at")
        .eq("id", id)
        .is("deleted_at", null)
        .maybeSingle();

      if (!existing) {
        throw new AppError({
          code: ERROR_CODES.RESOURCE_NOT_FOUND,
          status: 404,
          message: "Client profile was not found.",
        });
      }

      const { data: bookings } = await admin
        .from("bookings")
        .select("id, status")
        .eq("client_id", id)
        .is("deleted_at", null);

      const hasActiveBooking = (bookings ?? []).some(
        (b) => !INACTIVE_BOOKING_STATUSES.has(b.status),
      );
      if (hasActiveBooking) {
        throw new AppError({
          code: ERROR_CODES.CLIENT_HAS_ACTIVE_BOOKINGS,
          status: 409,
          message:
            "Cannot delete client with active bookings. Complete or cancel linked bookings first.",
        });
      }

      await admin
        .from("clients")
        .update({ deleted_at: new Date().toISOString() })
        .eq("id", id);

      await writeAuditLog(admin, deps.logger, {
        actorId: actor.userId,
        action: "client.soft_deleted",
        targetType: "clients",
        targetId: id,
        ipAddress: requestMeta.ip,
        userAgent: requestMeta.userAgent,
        requestId: requestMeta.requestId,
      });
    },
  };
}

const listClientsRoute = createRoute({
  method: "get",
  path: "/",
  tags: ["Clients"],
  summary: "List role-scoped client directory with search, filters, and KPIs",
  request: { query: ClientsListQuerySchema },
  responses: {
    200: {
      description: "Paginated clients list",
      content: { "application/json": { schema: ClientsListResponseSchema } },
    },
  },
});

const createClientRoute = createRoute({
  method: "post",
  path: "/",
  tags: ["Clients"],
  summary: "Create a new client profile",
  request: {
    body: {
      content: { "application/json": { schema: CreateClientRequestSchema } },
    },
  },
  responses: {
    201: {
      description: "Created client profile",
      content: {
        "application/json": {
          schema: ClientListItemSchema.extend({ notes: z.string().nullable() }),
        },
      },
    },
    403: {
      description: "Missing client:create permission",
      content: { "application/json": { schema: ErrorEnvelopeSchema } },
    },
  },
});

const getClientRoute = createRoute({
  method: "get",
  path: "/{id}",
  tags: ["Clients"],
  summary:
    "Retrieve client profile, linked records, and role-projected financial overview",
  request: { params: z.object({ id: z.string().uuid() }) },
  responses: {
    200: {
      description: "Client detail view",
      content: { "application/json": { schema: ClientDetailResponseSchema } },
    },
    404: {
      description: "Not found or outside coordinator scope",
      content: { "application/json": { schema: ErrorEnvelopeSchema } },
    },
  },
});

const updateClientRoute = createRoute({
  method: "patch",
  path: "/{id}",
  tags: ["Clients"],
  summary:
    "Update client details (Admin) or permitted coordination notes (Coordinator)",
  request: {
    params: z.object({ id: z.string().uuid() }),
    body: {
      content: {
        "application/json": {
          schema: UpdateClientRequestSchema,
        },
      },
    },
  },
  responses: {
    200: {
      description: "Updated client record",
      content: {
        "application/json": {
          schema: ClientListItemSchema.extend({ notes: z.string().nullable() }),
        },
      },
    },
    403: {
      description: "Forbidden field or permission",
      content: { "application/json": { schema: ErrorEnvelopeSchema } },
    },
    409: {
      description: "Stale record conflict",
      content: { "application/json": { schema: ErrorEnvelopeSchema } },
    },
  },
});

const deleteClientRoute = createRoute({
  method: "delete",
  path: "/{id}",
  tags: ["Clients"],
  summary: "Soft-delete client profile (Administrator only)",
  request: { params: z.object({ id: z.string().uuid() }) },
  responses: {
    200: {
      description: "Client soft-deleted",
      content: { "application/json": { schema: ActionSuccessResponseSchema } },
    },
    409: {
      description: "Client has active bookings",
      content: { "application/json": { schema: ErrorEnvelopeSchema } },
    },
  },
});

export function createClientsRouter(
  deps: AppDependencies,
  options: { service?: ClientsService } = {},
): OpenAPIHono<AppBindings> {
  const router = new OpenAPIHono<AppBindings>({
    defaultHook: (result, _c) => {
      if (!result.success) throw result.error;
      return undefined;
    },
  });

  const service = options.service ?? createSupabaseClientsService(deps);
  const idempotencyStore =
    deps.idempotencyStore ?? new InMemoryIdempotencyStore();

  router.use("*", createAuthMiddleware(deps));

  router.openapi(listClientsRoute, async (c) => {
    const query = c.req.valid("query");
    const userSupabase = c.get("userSupabase")!;
    const result = await service.listClients({ query, userSupabase });
    return c.json(result, 200);
  });

  router.use("/", forMethods(["POST"], requirePermission(PERMISSIONS.CLIENT_CREATE)));
  router.use("/", forMethods(["POST"], createIdempotencyMiddleware(idempotencyStore)));
  router.openapi(createClientRoute, async (c) => {
    const auth = c.get("auth")!;
    const userSupabase = c.get("userSupabase")!;
    const input = c.req.valid("json");
    const created = await service.createClient({
      input,
      actor: auth,
      userSupabase,
      requestMeta: {
        ip: extractClientIp(c),
        userAgent: c.req.header("user-agent") ?? null,
        requestId: c.get("requestId"),
      },
    });
    return c.json(created, 201);
  });

  router.openapi(getClientRoute, async (c) => {
    const auth = c.get("auth")!;
    const userSupabase = c.get("userSupabase")!;
    const { id } = c.req.valid("param");
    const detail = await service.getClientDetail({
      id,
      actor: auth,
      userSupabase,
    });
    if (!detail) {
      throw new AppError({
        code: ERROR_CODES.RESOURCE_NOT_FOUND,
        status: 404,
        message: "Client profile was not found.",
      });
    }
    return c.json(detail, 200);
  });

  router.openapi(updateClientRoute, async (c) => {
    const auth = c.get("auth")!;
    const userSupabase = c.get("userSupabase")!;
    const { id } = c.req.valid("param");
    const rawBody = await c.req.json<Record<string, unknown>>();
    const updated = await service.updateClient({
      id,
      rawBody,
      actor: auth,
      userSupabase,
      requestMeta: {
        ip: extractClientIp(c),
        userAgent: c.req.header("user-agent") ?? null,
        requestId: c.get("requestId"),
      },
    });
    return c.json(updated, 200);
  });

  router.use("/:id", forMethods(["DELETE"], requireAdmin()));
  router.openapi(deleteClientRoute, async (c) => {
    const auth = c.get("auth")!;
    const { id } = c.req.valid("param");
    await service.softDeleteClient({
      id,
      actor: auth,
      requestMeta: {
        ip: extractClientIp(c),
        userAgent: c.req.header("user-agent") ?? null,
        requestId: c.get("requestId"),
      },
    });
    return c.json(
      { ok: true as const, message: "Client profile archived successfully." },
      200,
    );
  });

  return router;
}
