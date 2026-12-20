import {
  type BookingLifecycleStatus,
  type ClientDetailResponseSchema,
  type ClientListItemSchema,
  type ClientsListQuery,
  type ClientsListResponseSchema,
  type CreateClientRequest,
  type CurrencyCode,
  type Database,
  ERROR_CODES,
  hasPermission,
  isRoleAdmin,
  PERMISSIONS,
  UpdateClientNotesRequestSchema,
  type UpdateClientRequest,
  UpdateClientRequestSchema,
} from "@elegans/shared";
import type { z } from "zod";
import { recordAudit } from "../../../application/common/audit-recorder.js";
import { AppError } from "../../../application/common/errors.js";
import type { RequestMeta } from "../../../application/common/request-meta.js";
import { requireAdminSupabase } from "../../../application/common/supabase-context.js";
import type { AuthContext } from "../../../application/ports/auth.port.js";
import { INACTIVE_BOOKING_STATUSES } from "../../../domain/bookings/lifecycle.js";
import { buildPaginationMeta, slicePage } from "../../../domain/shared/pagination.js";
import {
  escapeIlikePattern,
  toIsoString,
  withActorRls,
} from "../../../infrastructure/db/rls-query.js";
import type { TypedSupabaseClient } from "../../../infrastructure/db/supabase.js";
import type { AppDependencies } from "../../../types.js";

export type ClientListItem = z.infer<typeof ClientListItemSchema>;
export type ClientsListResponse = z.infer<typeof ClientsListResponseSchema>;
export type ClientDetailResponse = z.infer<typeof ClientDetailResponseSchema>;

export interface ClientsService {
  listClients(params: {
    query: ClientsListQuery;
    userSupabase: TypedSupabaseClient;
    actor?: AuthContext;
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

export function createSupabaseClientsService(
  deps: AppDependencies,
): ClientsService {
  return {
    async listClients({ query, userSupabase, actor }) {
      if (deps.dbConnection && actor) {
        const offset = (query.page - 1) * query.pageSize;
        const inactiveStatuses = [...INACTIVE_BOOKING_STATUSES];
        const term = query.search?.trim() ?? "";
        const areaFilter = query.area?.trim() ?? "";

        return withActorRls(deps.dbConnection.sql, actor.userId, async (tx) => {
          const conditions = [tx`c.deleted_at IS NULL`];

          if (query.bookingFilter === "with_bookings") {
            conditions.push(
              tx`EXISTS (SELECT 1 FROM public.bookings b WHERE b.client_id = c.id AND b.deleted_at IS NULL)`,
            );
          } else if (query.bookingFilter === "no_bookings") {
            conditions.push(
              tx`NOT EXISTS (SELECT 1 FROM public.bookings b WHERE b.client_id = c.id AND b.deleted_at IS NULL)`,
            );
          } else if (query.bookingFilter === "vip") {
            conditions.push(
              tx`(c.is_vip = true OR (SELECT COUNT(*) FROM public.bookings b WHERE b.client_id = c.id AND b.deleted_at IS NULL) >= 2)`,
            );
          }

          if (areaFilter.length > 0) {
            const areaPattern = escapeIlikePattern(areaFilter);
            conditions.push(
              tx`COALESCE(c.area, c.address, '') ILIKE ${areaPattern} ESCAPE '\\'`,
            );
          }

          if (term.length > 0) {
            const pattern = escapeIlikePattern(term);
            if (query.searchField === "name") {
              conditions.push(tx`c.full_name ILIKE ${pattern} ESCAPE '\\'`);
            } else if (query.searchField === "email") {
              conditions.push(tx`c.email ILIKE ${pattern} ESCAPE '\\'`);
            } else if (query.searchField === "phone") {
              conditions.push(tx`c.phone ILIKE ${pattern} ESCAPE '\\'`);
            } else {
              conditions.push(tx`(
                c.full_name ILIKE ${pattern} ESCAPE '\\'
                OR c.email ILIKE ${pattern} ESCAPE '\\'
                OR c.phone ILIKE ${pattern} ESCAPE '\\'
                OR c.client_code ILIKE ${pattern} ESCAPE '\\'
              )`);
            }
          }

          const whereClause = conditions.reduce(
            (acc, cond) => tx`${acc} AND ${cond}`,
          );

          const orderBy =
            query.sort === "name_asc"
              ? tx`c.full_name ASC, c.created_at DESC`
              : query.sort === "name_desc"
                ? tx`c.full_name DESC, c.created_at DESC`
                : tx`c.created_at DESC`;

          const [kpiRow] = await tx<
            Array<{
              total_clients: number;
              active_booking_clients: number;
              repeat_vip_clients: number;
            }>
          >`
            SELECT
              COUNT(*)::int AS total_clients,
              COUNT(*) FILTER (
                WHERE EXISTS (
                  SELECT 1 FROM public.bookings b
                  WHERE b.client_id = c.id
                    AND b.deleted_at IS NULL
                    AND b.status::text <> ALL(${inactiveStatuses}::text[])
                )
              )::int AS active_booking_clients,
              COUNT(*) FILTER (
                WHERE c.is_vip = true
                  OR (
                    SELECT COUNT(*) FROM public.bookings b
                    WHERE b.client_id = c.id AND b.deleted_at IS NULL
                  ) >= 2
              )::int AS repeat_vip_clients
            FROM public.clients c
            WHERE c.deleted_at IS NULL
          `;

          const [countRow] = await tx<Array<{ total: number }>>`
            SELECT COUNT(*)::int AS total
            FROM public.clients c
            WHERE ${whereClause}
          `;

          const rows = await tx<
            Array<{
              id: string;
              client_code: string;
              full_name: string;
              email: string;
              phone: string;
              address: string | null;
              area: string | null;
              is_vip: boolean;
              related_bookings_count: number;
              latest_booking_title: string | null;
              created_at: Date | string;
              updated_at: Date | string;
            }>
          >`
            SELECT
              c.id,
              c.client_code,
              c.full_name,
              c.email,
              c.phone,
              c.address,
              c.area,
              c.is_vip,
              COALESCE(bk.cnt, 0)::int AS related_bookings_count,
              bk.latest_title AS latest_booking_title,
              c.created_at,
              c.updated_at
            FROM public.clients c
            LEFT JOIN LATERAL (
              SELECT
                COUNT(*)::int AS cnt,
                (
                  SELECT b2.title
                  FROM public.bookings b2
                  WHERE b2.client_id = c.id AND b2.deleted_at IS NULL
                  ORDER BY b2.created_at DESC
                  LIMIT 1
                ) AS latest_title
              FROM public.bookings b
              WHERE b.client_id = c.id AND b.deleted_at IS NULL
            ) bk ON TRUE
            WHERE ${whereClause}
            ORDER BY ${orderBy}
            LIMIT ${query.pageSize}
            OFFSET ${offset}
          `;

          return {
            items: rows.map((r) => ({
              id: r.id,
              clientCode: r.client_code,
              fullName: r.full_name,
              email: r.email,
              phone: r.phone,
              address: r.address,
              area: r.area,
              isVip: r.is_vip,
              relatedBookingsCount: r.related_bookings_count,
              latestBookingTitle: r.latest_booking_title,
              createdAt: toIsoString(r.created_at),
              updatedAt: toIsoString(r.updated_at),
            })),
            meta: buildPaginationMeta(
              countRow?.total ?? 0,
              query.page,
              query.pageSize,
            ),
            kpis: {
              totalClients: kpiRow?.total_clients ?? 0,
              activeBookingClients: kpiRow?.active_booking_clients ?? 0,
              repeatVipClients: kpiRow?.repeat_vip_clients ?? 0,
            },
          };
        });
      }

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
        if (
          query.bookingFilter === "with_bookings" &&
          item.relatedBookingsCount === 0
        ) {
          return false;
        }
        if (
          query.bookingFilter === "no_bookings" &&
          item.relatedBookingsCount > 0
        ) {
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
          const hay =
            `${item.fullName} ${item.email} ${item.phone} ${item.clientCode}`.toLowerCase();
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
      const admin = requireAdminSupabase(deps);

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

      await recordAudit(admin, deps.logger, {
        actorId: actor.userId,
        requestMeta,
        action: "client.created",
        targetType: "clients",
        targetId: created.id,
        metadata: { clientCode: created.client_code },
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
        const admin = requireAdminSupabase(deps);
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
        const admin = requireAdminSupabase(deps);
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
      const admin = requireAdminSupabase(deps);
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

      await recordAudit(admin, deps.logger, {
        actorId: actor.userId,
        requestMeta,
        action: canEditAll ? "client.updated" : "client.notes_updated",
        targetType: "clients",
        targetId: id,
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
      const admin = requireAdminSupabase(deps);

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

      await recordAudit(admin, deps.logger, {
        actorId: actor.userId,
        requestMeta,
        action: "client.soft_deleted",
        targetType: "clients",
        targetId: id,
      });
    },
  };
}
