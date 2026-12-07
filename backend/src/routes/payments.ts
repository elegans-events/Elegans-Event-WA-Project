import {
  type BookingLifecycleStatus,
  type CurrencyCode,
  type Database,
  ERROR_CODES,
  ErrorEnvelopeSchema,
  type PaymentMethod,
  type PaymentType,
  PaymentDetailResponseSchema,
  PaymentReceiptResponseSchema,
  PaymentRecordSchema,
  PaymentsListQuerySchema,
  type PaymentsListQuery,
  PaymentsListResponseSchema,
  PaymentsSummaryResponseSchema,
  PERMISSIONS,
  RecordManualPaymentRequestSchema,
  type RecordManualPaymentRequest,
  UpdatePaymentNotesRequestSchema,
  type UpdatePaymentNotesRequest,
  UuidSchema,
} from "@elegans/shared";
import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import { writeAuditLog } from "../lib/audit.js";
import { AppError, translateDatabaseError } from "../lib/errors.js";
import { buildPaginationMeta, slicePage } from "../lib/pagination.js";
import { extractClientIp } from "../lib/rate-limit.js";
import { createAuthMiddleware } from "../middleware/auth.js";
import {
  createIdempotencyMiddleware,
  InMemoryIdempotencyStore,
} from "../middleware/idempotency.js";
import { forMethods, requireAdmin, requirePermission } from "../middleware/rbac.js";
import type { AppBindings, AppDependencies, AuthContext } from "../types.js";
import type { RequestMeta } from "./staff.js";

export type PaymentRecord = z.infer<typeof PaymentRecordSchema>;
export type PaymentsSummaryResponse = z.infer<
  typeof PaymentsSummaryResponseSchema
>;
export type PaymentsListResponse = z.infer<typeof PaymentsListResponseSchema>;
export type PaymentDetailResponse = z.infer<typeof PaymentDetailResponseSchema>;
export type PaymentReceiptResponse = z.infer<
  typeof PaymentReceiptResponseSchema
>;

export const RecordManualPaymentResponseSchema = z.object({
  ok: z.literal(true),
  payment: PaymentRecordSchema,
  receiptCode: z.string(),
  balanceBefore: z.string(),
  balanceAfter: z.string(),
});
export type RecordManualPaymentResponse = z.infer<
  typeof RecordManualPaymentResponseSchema
>;

export interface PaymentsService {
  getPaymentsSummary(): Promise<PaymentsSummaryResponse>;
  listPayments(query: PaymentsListQuery): Promise<PaymentsListResponse>;
  recordManualPayment(params: {
    input: RecordManualPaymentRequest;
    actor: AuthContext;
    requestMeta: RequestMeta;
  }): Promise<RecordManualPaymentResponse>;
  getPaymentDetail(id: string): Promise<PaymentDetailResponse | null>;
  getPaymentReceipt(id: string): Promise<PaymentReceiptResponse | null>;
  updatePaymentNotes(params: {
    id: string;
    input: UpdatePaymentNotesRequest;
    actor: AuthContext;
    requestMeta: RequestMeta;
  }): Promise<PaymentRecord>;
}

const ACTIVE_BALANCE_DUE_STATUSES = new Set<BookingLifecycleStatus>([
  "awaiting_deposit",
  "confirmed",
  "ready_for_setup",
  "in_progress",
]);

export function createSupabasePaymentsService(
  deps: AppDependencies,
): PaymentsService {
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

  async function hydratePayments(
    rows: Database["public"]["Tables"]["payments"]["Row"][],
  ): Promise<PaymentRecord[]> {
    if (rows.length === 0) return [];
    const admin = requireAdminClient();

    const bookingIds = [...new Set(rows.map((r) => r.booking_id))];
    const eventIds = [
      ...new Set(rows.map((r) => r.event_id).filter((v): v is string => v !== null)),
    ];
    const clientIds = [...new Set(rows.map((r) => r.client_id))];
    const staffIds = [...new Set(rows.map((r) => r.recorded_by))];

    const [
      { data: bookings },
      { data: events },
      { data: clients },
      { data: staff },
    ] = await Promise.all([
      admin.from("bookings").select("id, booking_code, title").in("id", bookingIds),
      eventIds.length > 0
        ? admin.from("events").select("id, event_code, title").in("id", eventIds)
        : Promise.resolve({ data: [] }),
      admin.from("clients").select("id, full_name").in("id", clientIds),
      admin.from("staff_profiles").select("id, full_name").in("id", staffIds),
    ]);

    const bookingMap = new Map((bookings ?? []).map((b) => [b.id, b]));
    const eventMap = new Map((events ?? []).map((e) => [e.id, e]));
    const clientMap = new Map((clients ?? []).map((c) => [c.id, c.full_name]));
    const staffMap = new Map((staff ?? []).map((s) => [s.id, s.full_name]));

    return rows.map((row) => {
      const b = bookingMap.get(row.booking_id);
      const e = row.event_id ? eventMap.get(row.event_id) : undefined;
      return {
        id: row.id,
        paymentCode: row.payment_code,
        receiptCode: row.receipt_code,
        bookingId: row.booking_id,
        bookingCode: b?.booking_code ?? "",
        bookingTitle: b?.title ?? "Booking",
        eventId: row.event_id,
        eventCode: e?.event_code ?? null,
        eventTitle: e?.title ?? null,
        clientId: row.client_id,
        clientName: clientMap.get(row.client_id) ?? "Client",
        paymentType: row.payment_type,
        currency: row.currency,
        amount: Number(row.amount).toFixed(2),
        paymentDate: row.payment_date,
        paymentMethod: row.payment_method,
        referenceNumber: row.reference_number,
        notes: row.notes,
        recordedBy: row.recorded_by,
        recordedByName: staffMap.get(row.recorded_by) ?? "Administrator",
        createdAt: row.created_at,
        updatedAt: row.updated_at,
      };
    });
  }

  return {
    async getPaymentsSummary() {
      const admin = requireAdminClient();

      const [{ data: studio }, { data: summaries }, { data: bookings }, { data: payments }] =
        await Promise.all([
          admin
            .from("studio_settings")
            .select("default_currency")
            .eq("singleton_key", true)
            .maybeSingle(),
          admin.from("booking_financial_summary").select("*"),
          admin
            .from("bookings")
            .select("id, client_id, status, agreed_amount, currency")
            .is("deleted_at", null),
          admin
            .from("payments")
            .select("payment_type, currency, amount"),
        ]);

      const primaryCurrency: CurrencyCode = studio?.default_currency ?? "USD";

      const accMap = new Map<
        CurrencyCode,
        {
          agreed: number;
          paid: number;
          remaining: number;
          deposits: number;
          additional: number;
          refunds: number;
        }
      >();

      const getBucket = (cur: CurrencyCode) => {
        let bucket = accMap.get(cur);
        if (!bucket) {
          bucket = {
            agreed: 0,
            paid: 0,
            remaining: 0,
            deposits: 0,
            additional: 0,
            refunds: 0,
          };
          accMap.set(cur, bucket);
        }
        return bucket;
      };

      const clientsWithBalance = new Set<string>();
      const bookingStatusMap = new Map(
        (bookings ?? []).map((b) => [b.id, b.status]),
      );
      let paymentsDueCount = 0;

      for (const s of summaries ?? []) {
        const bucket = getBucket(s.currency);
        const agreed = Number(s.agreed_amount);
        const netPaid = Number(s.net_paid);
        const remaining = Number(s.remaining_balance);
        bucket.agreed += agreed;
        bucket.paid += netPaid;
        bucket.remaining += remaining;
        if (remaining > 0) {
          clientsWithBalance.add(s.client_id);
          const st = bookingStatusMap.get(s.booking_id);
          if (st && ACTIVE_BALANCE_DUE_STATUSES.has(st)) {
            paymentsDueCount += 1;
          }
        }
      }

      for (const p of payments ?? []) {
        const bucket = getBucket(p.currency);
        const amt = Number(p.amount);
        if (p.payment_type === "deposit") bucket.deposits += amt;
        else if (p.payment_type === "additional_payment") bucket.additional += amt;
        else bucket.refunds += amt;
      }

      const byCurrency = [...accMap.entries()].map(([currency, b]) => ({
        currency,
        totalAgreedAmount: b.agreed.toFixed(2),
        totalAmountPaid: b.paid.toFixed(2),
        outstandingBalance: b.remaining.toFixed(2),
        depositsReceived: b.deposits.toFixed(2),
        additionalPaymentsReceived: b.additional.toFixed(2),
        refundsIssued: b.refunds.toFixed(2),
        collectedPercentage:
          b.agreed > 0
            ? Math.min(100, Math.round((b.paid / b.agreed) * 1000) / 10)
            : 0,
      }));

      const primary = accMap.get(primaryCurrency) ?? {
        agreed: 0,
        paid: 0,
        remaining: 0,
        deposits: 0,
        additional: 0,
        refunds: 0,
      };
      const primaryPct =
        primary.agreed > 0
          ? Math.min(100, Math.round((primary.paid / primary.agreed) * 1000) / 10)
          : 0;

      return {
        primaryCurrency,
        totalAgreedAmount: primary.agreed.toFixed(2),
        totalAmountPaid: primary.paid.toFixed(2),
        outstandingBalance: primary.remaining.toFixed(2),
        depositsReceived: primary.deposits.toFixed(2),
        additionalPaymentsReceived: primary.additional.toFixed(2),
        pendingBalances: primary.remaining.toFixed(2),
        collectedPercentage: primaryPct,
        clientsWithBalanceCount: clientsWithBalance.size,
        paymentsDueCount,
        byCurrency,
      };
    },

    async listPayments(query) {
      const admin = requireAdminClient();
      const offset = (query.page - 1) * query.pageSize;
      const searchTrim = query.search?.trim() ?? "";
      const clientTrim = query.clientSearch?.trim() ?? "";
      const eventTrim = query.eventSearch?.trim() ?? "";

      const computeTotals = (
        rows: Array<{
          currency: string;
          paymentType: PaymentType;
          amount: string | number;
        }>,
        defaultCurrency: string,
      ) => {
        const byCur = new Map<string, number>();
        for (const item of rows) {
          const signed =
            item.paymentType === "refund"
              ? -Number(item.amount)
              : Number(item.amount);
          byCur.set(item.currency, (byCur.get(item.currency) ?? 0) + signed);
        }

        const filteredTotalsByCurrency: Record<string, string> = {};
        for (const [cur, sum] of byCur.entries()) {
          filteredTotalsByCurrency[cur] = sum.toFixed(2);
        }

        const primaryTotal =
          filteredTotalsByCurrency[defaultCurrency] ??
          (byCur.size === 1
            ? ([...byCur.values()][0] ?? 0).toFixed(2)
            : "0.00");

        return { primaryTotal, filteredTotalsByCurrency };
      };

      if (deps.dbConnection) {
        const sql = deps.dbConnection.sql;
        const conditions = [sql`TRUE`];

        if (query.bookingId) {
          conditions.push(sql`p.booking_id = ${query.bookingId}::uuid`);
        }
        if (query.clientId) {
          conditions.push(sql`p.client_id = ${query.clientId}::uuid`);
        }
        if (query.paymentDate) {
          conditions.push(sql`p.payment_date = ${query.paymentDate}::date`);
        }
        if (query.paymentMethod !== "all") {
          conditions.push(
            sql`p.payment_method = ${query.paymentMethod}::public.payment_method`,
          );
        }
        if (query.paymentType !== "all") {
          conditions.push(
            sql`p.payment_type = ${query.paymentType}::public.payment_type`,
          );
        }
        if (clientTrim.length > 0) {
          const pattern = `%${clientTrim.replace(/[\\%_]/g, "\\$&")}%`;
          conditions.push(sql`c.full_name ILIKE ${pattern} ESCAPE '\\'`);
        }
        if (eventTrim.length > 0) {
          const pattern = `%${eventTrim.replace(/[\\%_]/g, "\\$&")}%`;
          conditions.push(sql`(
            COALESCE(e.title, '') ILIKE ${pattern} ESCAPE '\\'
            OR COALESCE(e.event_code, '') ILIKE ${pattern} ESCAPE '\\'
            OR b.title ILIKE ${pattern} ESCAPE '\\'
          )`);
        }
        if (searchTrim.length > 0) {
          const pattern = `%${searchTrim.replace(/[\\%_]/g, "\\$&")}%`;
          conditions.push(sql`(
            p.payment_code ILIKE ${pattern} ESCAPE '\\'
            OR p.receipt_code ILIKE ${pattern} ESCAPE '\\'
            OR b.booking_code ILIKE ${pattern} ESCAPE '\\'
            OR c.full_name ILIKE ${pattern} ESCAPE '\\'
            OR COALESCE(p.reference_number, '') ILIKE ${pattern} ESCAPE '\\'
          )`);
        }

        const whereClause = conditions.reduce(
          (acc, cond) => sql`${acc} AND ${cond}`,
        );

        const totalsPromise = sql<
          Array<{
            currency: CurrencyCode;
            row_count: number;
            net_total: string;
          }>
        >`
          SELECT
            p.currency,
            COUNT(*)::int AS row_count,
            COALESCE(
              SUM(
                CASE WHEN p.payment_type = 'refund'::public.payment_type
                  THEN -p.amount
                  ELSE p.amount
                END
              ),
              0
            )::numeric(14,2)::text AS net_total
          FROM public.payments p
          JOIN public.bookings b ON b.id = p.booking_id
          LEFT JOIN public.events e ON e.id = p.event_id
          JOIN public.clients c ON c.id = p.client_id
          WHERE ${whereClause}
          GROUP BY p.currency
        `;

        const rowsPromise = sql<
          Array<{
            id: string;
            payment_code: string;
            receipt_code: string;
            booking_id: string;
            booking_code: string;
            booking_title: string;
            event_id: string | null;
            event_code: string | null;
            event_title: string | null;
            client_id: string;
            client_name: string;
            payment_type: PaymentType;
            currency: CurrencyCode;
            amount: string;
            payment_date: string;
            payment_method: PaymentMethod;
            reference_number: string | null;
            notes: string | null;
            recorded_by: string;
            recorded_by_name: string;
            created_at: Date | string;
            updated_at: Date | string;
          }>
        >`
          SELECT
            p.id,
            p.payment_code,
            p.receipt_code,
            p.booking_id,
            b.booking_code,
            b.title AS booking_title,
            p.event_id,
            e.event_code,
            e.title AS event_title,
            p.client_id,
            c.full_name AS client_name,
            p.payment_type,
            p.currency,
            p.amount::numeric(14,2)::text AS amount,
            p.payment_date::text AS payment_date,
            p.payment_method,
            p.reference_number,
            p.notes,
            p.recorded_by,
            COALESCE(sp.full_name, 'Administrator') AS recorded_by_name,
            p.created_at,
            p.updated_at
          FROM public.payments p
          JOIN public.bookings b ON b.id = p.booking_id
          LEFT JOIN public.events e ON e.id = p.event_id
          JOIN public.clients c ON c.id = p.client_id
          LEFT JOIN public.staff_profiles sp ON sp.id = p.recorded_by
          WHERE ${whereClause}
          ORDER BY p.payment_date DESC, p.created_at DESC, p.id DESC
          LIMIT ${query.pageSize}
          OFFSET ${offset}
        `;

        const studioPromise = sql<Array<{ default_currency: CurrencyCode }>>`
          SELECT default_currency
          FROM public.studio_settings
          WHERE singleton_key = true
          LIMIT 1
        `;

        const [totalsRows, rows, studioRows] = await Promise.all([
          totalsPromise,
          rowsPromise,
          studioPromise,
        ]);

        let total = 0;
        const filteredTotalsByCurrency: Record<string, string> = {};
        for (const t of totalsRows) {
          total += t.row_count;
          filteredTotalsByCurrency[t.currency] = Number(t.net_total).toFixed(2);
        }
        const defaultCurrency = studioRows[0]?.default_currency ?? "USD";
        const primaryTotal =
          filteredTotalsByCurrency[defaultCurrency] ??
          (totalsRows.length === 1
            ? Number(totalsRows[0]?.net_total ?? 0).toFixed(2)
            : "0.00");

        const toIso = (val: Date | string) =>
          val instanceof Date ? val.toISOString() : val;

        return {
          items: rows.map((row) => ({
            id: row.id,
            paymentCode: row.payment_code,
            receiptCode: row.receipt_code,
            bookingId: row.booking_id,
            bookingCode: row.booking_code,
            bookingTitle: row.booking_title,
            eventId: row.event_id,
            eventCode: row.event_code,
            eventTitle: row.event_title,
            clientId: row.client_id,
            clientName: row.client_name,
            paymentType: row.payment_type,
            currency: row.currency,
            amount: Number(row.amount).toFixed(2),
            paymentDate: row.payment_date,
            paymentMethod: row.payment_method,
            referenceNumber: row.reference_number,
            notes: row.notes,
            recordedBy: row.recorded_by,
            recordedByName: row.recorded_by_name,
            createdAt: toIso(row.created_at),
            updatedAt: toIso(row.updated_at),
          })),
          meta: buildPaginationMeta(total, query.page, query.pageSize),
          filteredTotal: primaryTotal,
          filteredTotalsByCurrency,
        };
      }

      const hasTextSearch =
        searchTrim.length > 0 ||
        clientTrim.length > 0 ||
        eventTrim.length > 0;

      const studioReq = admin
        .from("studio_settings")
        .select("default_currency")
        .eq("singleton_key", true)
        .maybeSingle();

      if (!hasTextSearch) {
        let rowsReq = admin
          .from("payments")
          .select("*", { count: "exact" });
        let totalsReq = admin
          .from("payments")
          .select("currency, payment_type, amount");

        if (query.bookingId) {
          rowsReq = rowsReq.eq("booking_id", query.bookingId);
          totalsReq = totalsReq.eq("booking_id", query.bookingId);
        }
        if (query.clientId) {
          rowsReq = rowsReq.eq("client_id", query.clientId);
          totalsReq = totalsReq.eq("client_id", query.clientId);
        }
        if (query.paymentDate) {
          rowsReq = rowsReq.eq("payment_date", query.paymentDate);
          totalsReq = totalsReq.eq("payment_date", query.paymentDate);
        }
        if (query.paymentMethod !== "all") {
          rowsReq = rowsReq.eq("payment_method", query.paymentMethod);
          totalsReq = totalsReq.eq("payment_method", query.paymentMethod);
        }
        if (query.paymentType !== "all") {
          rowsReq = rowsReq.eq("payment_type", query.paymentType);
          totalsReq = totalsReq.eq("payment_type", query.paymentType);
        }

        const [
          { data: pageRows, count, error },
          { data: summaryRows, error: sumErr },
          { data: studio },
        ] = await Promise.all([
          rowsReq
            .order("payment_date", { ascending: false })
            .order("created_at", { ascending: false })
            .range(offset, offset + query.pageSize - 1),
          totalsReq,
          studioReq,
        ]);

        if (error || sumErr) {
          throw new AppError({
            code: ERROR_CODES.INTERNAL_ERROR,
            status: 500,
            message: "Failed to load payments ledger.",
            cause: error ?? sumErr,
          });
        }

        const items = await hydratePayments(pageRows ?? []);
        const total = count ?? (pageRows ?? []).length;
        const defaultCurrency = studio?.default_currency ?? "USD";
        const { primaryTotal, filteredTotalsByCurrency } = computeTotals(
          (summaryRows ?? []).map((r) => ({
            currency: r.currency,
            paymentType: r.payment_type,
            amount: r.amount,
          })),
          defaultCurrency,
        );

        return {
          items,
          meta: buildPaginationMeta(total, query.page, query.pageSize),
          filteredTotal: primaryTotal,
          filteredTotalsByCurrency,
        };
      }

      let candidateReq = admin.from("payments").select("*");
      if (query.bookingId) {
        candidateReq = candidateReq.eq("booking_id", query.bookingId);
      }
      if (query.clientId) {
        candidateReq = candidateReq.eq("client_id", query.clientId);
      }
      if (query.paymentDate) {
        candidateReq = candidateReq.eq("payment_date", query.paymentDate);
      }
      if (query.paymentMethod !== "all") {
        candidateReq = candidateReq.eq("payment_method", query.paymentMethod);
      }
      if (query.paymentType !== "all") {
        candidateReq = candidateReq.eq("payment_type", query.paymentType);
      }

      const [{ data: payments, error }, { data: studio }] = await Promise.all([
        candidateReq
          .order("payment_date", { ascending: false })
          .order("created_at", { ascending: false }),
        studioReq,
      ]);

      if (error) {
        throw new AppError({
          code: ERROR_CODES.INTERNAL_ERROR,
          status: 500,
          message: "Failed to load payments ledger.",
          cause: error,
        });
      }

      const hydrated = await hydratePayments(payments ?? []);
      const searchLower = searchTrim.toLowerCase();
      const clientLower = clientTrim.toLowerCase();
      const eventLower = eventTrim.toLowerCase();

      const filtered = hydrated.filter((item) => {
        if (clientLower && !item.clientName.toLowerCase().includes(clientLower)) {
          return false;
        }
        if (
          eventLower &&
          !(item.eventTitle ?? "").toLowerCase().includes(eventLower) &&
          !(item.eventCode ?? "").toLowerCase().includes(eventLower) &&
          !item.bookingTitle.toLowerCase().includes(eventLower)
        ) {
          return false;
        }
        if (searchLower) {
          const matched =
            item.paymentCode.toLowerCase().includes(searchLower) ||
            item.receiptCode.toLowerCase().includes(searchLower) ||
            item.bookingCode.toLowerCase().includes(searchLower) ||
            item.clientName.toLowerCase().includes(searchLower) ||
            (item.referenceNumber ?? "").toLowerCase().includes(searchLower);
          if (!matched) return false;
        }
        return true;
      });

      const defaultCurrency = studio?.default_currency ?? "USD";
      const { primaryTotal, filteredTotalsByCurrency } = computeTotals(
        filtered,
        defaultCurrency,
      );

      return {
        items: slicePage(filtered, query.page, query.pageSize),
        meta: buildPaginationMeta(filtered.length, query.page, query.pageSize),
        filteredTotal: primaryTotal,
        filteredTotalsByCurrency,
      };
    },

    async recordManualPayment({ input, actor, requestMeta }) {
      const admin = requireAdminClient();

      const { data, error } = await admin.rpc("record_manual_payment", {
        p_booking_id: input.bookingId,
        p_event_id: input.eventId ?? null,
        p_payment_type: input.paymentType,
        p_currency: input.currency,
        p_amount: input.amount,
        p_payment_date: input.paymentDate,
        p_payment_method: input.paymentMethod,
        p_reference_number: input.referenceNumber ?? null,
        p_notes: input.notes ?? null,
        p_actor_id: actor.userId,
      });

      if (error || !data || typeof data !== "object" || Array.isArray(data)) {
        throw (
          translateDatabaseError(error) ??
          new AppError({
            code: ERROR_CODES.INTERNAL_ERROR,
            status: 500,
            message: "Failed to record manual payment.",
            cause: error,
          })
        );
      }

      const payload = data as {
        paymentId?: string;
        receiptCode?: string;
        balanceBefore?: string;
        balanceAfter?: string;
      };

      if (!payload.paymentId || !payload.receiptCode) {
        throw new AppError({
          code: ERROR_CODES.INTERNAL_ERROR,
          status: 500,
          message: "Payment recording RPC returned an incomplete response.",
        });
      }

      const { data: createdRow } = await admin
        .from("payments")
        .select("*")
        .eq("id", payload.paymentId)
        .single();

      if (!createdRow) {
        throw new AppError({
          code: ERROR_CODES.INTERNAL_ERROR,
          status: 500,
          message: "Recorded payment could not be hydrated.",
        });
      }

      const [hydrated] = await hydratePayments([createdRow]);
      if (!hydrated) {
        throw new AppError({
          code: ERROR_CODES.INTERNAL_ERROR,
          status: 500,
          message: "Recorded payment could not be formatted.",
        });
      }

      await writeAuditLog(admin, deps.logger, {
        actorId: actor.userId,
        action: "payment.ledger_entry_posted",
        targetType: "payments",
        targetId: createdRow.id,
        metadata: {
          paymentCode: createdRow.payment_code,
          receiptCode: payload.receiptCode,
          bookingId: input.bookingId,
        },
        ipAddress: requestMeta.ip,
        userAgent: requestMeta.userAgent,
        requestId: requestMeta.requestId,
      });

      const balanceBefore = Number(payload.balanceBefore ?? "0").toFixed(2);
      const balanceAfter = Number(payload.balanceAfter ?? "0").toFixed(2);

      if (input.sendReceipt === true) {
        try {
          const [{ data: client }, { data: booking }, { data: studio }] =
            await Promise.all([
              admin
                .from("clients")
                .select("full_name, email")
                .eq("id", createdRow.client_id)
                .maybeSingle(),
              admin
                .from("bookings")
                .select("booking_code, title")
                .eq("id", createdRow.booking_id)
                .maybeSingle(),
              admin
                .from("studio_settings")
                .select("studio_name, support_email")
                .eq("singleton_key", true)
                .maybeSingle(),
            ]);

          if (client?.email) {
            await deps.emailSender?.sendPaymentReceiptEmail?.({
              to: client.email,
              clientName: client.full_name ?? hydrated.clientName,
              receiptCode: payload.receiptCode,
              paymentCode: hydrated.paymentCode,
              bookingCode: booking?.booking_code ?? hydrated.bookingCode,
              bookingTitle: booking?.title ?? hydrated.bookingTitle,
              paymentType: hydrated.paymentType,
              currency: hydrated.currency,
              amount: hydrated.amount,
              paymentDate: hydrated.paymentDate,
              paymentMethod: hydrated.paymentMethod,
              balanceAfter,
              studioName: studio?.studio_name ?? "Élégans Events",
              supportEmail: studio?.support_email ?? null,
            });
          }
        } catch (emailErr) {
          deps.logger.error(
            { err: emailErr, receiptCode: payload.receiptCode },
            "Payment recorded, but receipt email dispatch failed",
          );
        }
      }

      return {
        ok: true,
        payment: hydrated,
        receiptCode: payload.receiptCode,
        balanceBefore,
        balanceAfter,
      };
    },

    async getPaymentDetail(id) {
      const admin = requireAdminClient();

      const { data: row, error } = await admin
        .from("payments")
        .select("*")
        .eq("id", id)
        .maybeSingle();

      if (error) {
        throw new AppError({
          code: ERROR_CODES.INTERNAL_ERROR,
          status: 500,
          message: "Failed to load payment detail.",
          cause: error,
        });
      }
      if (!row) return null;

      const [[hydrated], { data: summary }] = await Promise.all([
        hydratePayments([row]),
        admin
          .from("booking_financial_summary")
          .select("*")
          .eq("booking_id", row.booking_id)
          .maybeSingle(),
      ]);

      if (!hydrated) return null;

      return {
        payment: hydrated,
        bookingBalance: {
          currency: summary?.currency ?? row.currency,
          agreedAmount: Number(summary?.agreed_amount ?? "0").toFixed(2),
          netPaid: Number(summary?.net_paid ?? "0").toFixed(2),
          remainingBalance: Number(summary?.remaining_balance ?? "0").toFixed(
            2,
          ),
          paidPercentage: Number(summary?.paid_percentage ?? "0"),
        },
      };
    },

    async getPaymentReceipt(id) {
      const admin = requireAdminClient();

      const { data: row, error } = await admin
        .from("payments")
        .select("*")
        .eq("id", id)
        .maybeSingle();

      if (error) {
        throw new AppError({
          code: ERROR_CODES.INTERNAL_ERROR,
          status: 500,
          message: "Failed to load payment receipt.",
          cause: error,
        });
      }
      if (!row) return null;

      const [
        { data: studio },
        { data: client },
        { data: booking },
        { data: bookingPayments },
        { data: staff },
      ] = await Promise.all([
        admin
          .from("studio_settings")
          .select("studio_name, office_label, support_email")
          .eq("singleton_key", true)
          .maybeSingle(),
        admin
          .from("clients")
          .select("id, client_code, full_name, email, phone")
          .eq("id", row.client_id)
          .maybeSingle(),
        admin
          .from("bookings")
          .select("id, booking_code, reference_id, title, agreed_amount")
          .eq("id", row.booking_id)
          .maybeSingle(),
        admin
          .from("payments")
          .select("id, payment_type, amount, created_at")
          .eq("booking_id", row.booking_id)
          .order("created_at", { ascending: true }),
        admin
          .from("staff_profiles")
          .select("full_name")
          .eq("id", row.recorded_by)
          .maybeSingle(),
      ]);

      let paidBefore = 0;
      for (const p of bookingPayments ?? []) {
        if (p.id === row.id) break;
        const amt = Number(p.amount);
        paidBefore += p.payment_type === "refund" ? -amt : amt;
      }

      const agreed = Number(booking?.agreed_amount ?? "0");
      const currentSigned =
        row.payment_type === "refund" ? -Number(row.amount) : Number(row.amount);
      const balanceBefore = Math.max(0, agreed - paidBefore);
      const balanceAfter = Math.max(0, agreed - (paidBefore + currentSigned));

      return {
        receiptCode: row.receipt_code,
        paymentCode: row.payment_code,
        issuedAt: row.created_at,
        paymentDate: row.payment_date,
        studio: {
          studioName: studio?.studio_name ?? "Élégans Events",
          officeLabel: studio?.office_label ?? "Karachi · Luxury Events",
          supportEmail: studio?.support_email ?? "support@elegansevents.com",
        },
        client: {
          id: client?.id ?? row.client_id,
          clientCode: client?.client_code ?? "",
          fullName: client?.full_name ?? "Client",
          email: client?.email ?? "",
          phone: client?.phone ?? "",
        },
        booking: {
          id: booking?.id ?? row.booking_id,
          bookingCode: booking?.booking_code ?? "",
          referenceId: booking?.reference_id ?? "",
          title: booking?.title ?? "Booking",
        },
        paymentType: row.payment_type,
        paymentMethod: row.payment_method,
        referenceNumber: row.reference_number,
        currency: row.currency,
        amount: Number(row.amount).toFixed(2),
        balanceBefore: balanceBefore.toFixed(2),
        balanceAfter: balanceAfter.toFixed(2),
        notes: row.notes,
        recordedByName: staff?.full_name ?? "Administrator",
      };
    },

    async updatePaymentNotes({ id, input, actor, requestMeta }) {
      const admin = requireAdminClient();

      const { data: existing, error: fetchErr } = await admin
        .from("payments")
        .select("*")
        .eq("id", id)
        .maybeSingle();

      if (fetchErr) {
        throw new AppError({
          code: ERROR_CODES.INTERNAL_ERROR,
          status: 500,
          message: "Failed to load payment entry.",
          cause: fetchErr,
        });
      }
      if (!existing) {
        throw new AppError({
          code: ERROR_CODES.RESOURCE_NOT_FOUND,
          status: 404,
          message: "Payment entry was not found.",
        });
      }

      if (
        input.expected_updated_at &&
        new Date(input.expected_updated_at).getTime() !==
          new Date(existing.updated_at).getTime()
      ) {
        throw new AppError({
          code: ERROR_CODES.STALE_RECORD,
          status: 409,
          message:
            "This payment entry was updated by another user. Refresh before saving.",
        });
      }

      const updatePayload: Database["public"]["Tables"]["payments"]["Update"] =
        {};
      if (input.notes !== undefined) updatePayload.notes = input.notes;
      if (input.referenceNumber !== undefined) {
        updatePayload.reference_number = input.referenceNumber;
      }

      const { data: updated, error: updErr } = await admin
        .from("payments")
        .update(updatePayload)
        .eq("id", existing.id)
        .select("*")
        .single();

      if (updErr || !updated) {
        throw (
          translateDatabaseError(updErr) ??
          new AppError({
            code: ERROR_CODES.INTERNAL_ERROR,
            status: 500,
            message: "Failed to update payment descriptive notes.",
            cause: updErr,
          })
        );
      }

      await writeAuditLog(admin, deps.logger, {
        actorId: actor.userId,
        action: "payment.notes_updated",
        targetType: "payments",
        targetId: updated.id,
        metadata: {
          previousNotes: existing.notes,
          newNotes: updated.notes,
          previousReferenceNumber: existing.reference_number,
          newReferenceNumber: updated.reference_number,
        },
        ipAddress: requestMeta.ip,
        userAgent: requestMeta.userAgent,
        requestId: requestMeta.requestId,
      });

      const [hydrated] = await hydratePayments([updated]);
      if (!hydrated) {
        throw new AppError({
          code: ERROR_CODES.INTERNAL_ERROR,
          status: 500,
          message: "Updated payment could not be hydrated.",
        });
      }
      return hydrated;
    },
  };
}

const getPaymentsSummaryRoute = createRoute({
  method: "get",
  path: "/summary",
  tags: ["Payments"],
  summary: "Fetch aggregated studio payment KPIs and currency breakdown (Admin only)",
  responses: {
    200: {
      description: "Aggregated payment metrics",
      content: { "application/json": { schema: PaymentsSummaryResponseSchema } },
    },
    403: {
      description: "Admin authorization required",
      content: { "application/json": { schema: ErrorEnvelopeSchema } },
    },
  },
});

const listPaymentsRoute = createRoute({
  method: "get",
  path: "/",
  tags: ["Payments"],
  summary: "Filter and paginate the immutable manual payments ledger (Admin only)",
  request: { query: PaymentsListQuerySchema },
  responses: {
    200: {
      description: "Filtered payment ledger entries",
      content: { "application/json": { schema: PaymentsListResponseSchema } },
    },
  },
});

const recordPaymentRoute = createRoute({
  method: "post",
  path: "/",
  tags: ["Payments"],
  summary:
    "Atomically record an immutable manual deposit, additional payment, or refund (Admin only)",
  request: {
    body: {
      required: true,
      content: {
        "application/json": { schema: RecordManualPaymentRequestSchema },
      },
    },
  },
  responses: {
    201: {
      description: "Immutable ledger entry posted",
      content: {
        "application/json": { schema: RecordManualPaymentResponseSchema },
      },
    },
    422: {
      description: "Balance/refund/currency validation failed",
      content: { "application/json": { schema: ErrorEnvelopeSchema } },
    },
  },
});

const getPaymentDetailRoute = createRoute({
  method: "get",
  path: "/{id}",
  tags: ["Payments"],
  summary: "View a payment entry alongside live booking balance (Admin only)",
  request: { params: z.object({ id: UuidSchema }) },
  responses: {
    200: {
      description: "Payment detail",
      content: { "application/json": { schema: PaymentDetailResponseSchema } },
    },
    404: {
      description: "Payment not found",
      content: { "application/json": { schema: ErrorEnvelopeSchema } },
    },
  },
});

const getPaymentReceiptRoute = createRoute({
  method: "get",
  path: "/{id}/receipt",
  tags: ["Payments"],
  summary: "Fetch structured printable receipt data (Admin only)",
  request: { params: z.object({ id: UuidSchema }) },
  responses: {
    200: {
      description: "Structured receipt payload",
      content: { "application/json": { schema: PaymentReceiptResponseSchema } },
    },
    404: {
      description: "Payment not found",
      content: { "application/json": { schema: ErrorEnvelopeSchema } },
    },
  },
});

const updatePaymentNotesRoute = createRoute({
  method: "patch",
  path: "/{id}/notes",
  tags: ["Payments"],
  summary: "Update only descriptive reference number or notes on a payment entry (Admin only)",
  request: {
    params: z.object({ id: UuidSchema }),
    body: {
      required: true,
      content: {
        "application/json": { schema: UpdatePaymentNotesRequestSchema },
      },
    },
  },
  responses: {
    200: {
      description: "Updated payment entry",
      content: { "application/json": { schema: PaymentRecordSchema } },
    },
  },
});

export function createPaymentsRouter(
  deps: AppDependencies,
  service: PaymentsService = createSupabasePaymentsService(deps),
) {
  const router = new OpenAPIHono<AppBindings>();
  const idempotencyStore =
    deps.idempotencyStore ?? new InMemoryIdempotencyStore();

  router.use("*", createAuthMiddleware(deps));
  router.use("*", requireAdmin());
  router.use("*", requirePermission(PERMISSIONS.PAYMENT_READ_LEDGER));

  router.openapi(getPaymentsSummaryRoute, async (c) => {
    const summary = await service.getPaymentsSummary();
    return c.json(summary, 200);
  });

  router.openapi(listPaymentsRoute, async (c) => {
    const query = c.req.valid("query");
    const result = await service.listPayments(query);
    return c.json(result, 200);
  });

  router.use(
    "/",
    forMethods(["POST"], requirePermission(PERMISSIONS.PAYMENT_RECORD)),
  );
  router.use(
    "/",
    forMethods(["POST"], createIdempotencyMiddleware(idempotencyStore)),
  );
  router.openapi(recordPaymentRoute, async (c) => {
    const auth = c.get("auth")!;
    const input = c.req.valid("json");
    const created = await service.recordManualPayment({
      input,
      actor: auth,
      requestMeta: {
        ip: extractClientIp(c),
        userAgent: c.req.header("user-agent") ?? null,
        requestId: c.get("requestId"),
      },
    });
    return c.json(created, 201);
  });

  router.openapi(getPaymentDetailRoute, async (c) => {
    const { id } = c.req.valid("param");
    const detail = await service.getPaymentDetail(id);
    if (!detail) {
      throw new AppError({
        code: ERROR_CODES.RESOURCE_NOT_FOUND,
        status: 404,
        message: "Payment entry was not found.",
      });
    }
    return c.json(detail, 200);
  });

  router.openapi(getPaymentReceiptRoute, async (c) => {
    const { id } = c.req.valid("param");
    const receipt = await service.getPaymentReceipt(id);
    if (!receipt) {
      throw new AppError({
        code: ERROR_CODES.RESOURCE_NOT_FOUND,
        status: 404,
        message: "Payment receipt was not found.",
      });
    }
    return c.json(receipt, 200);
  });

  router.openapi(updatePaymentNotesRoute, async (c) => {
    const auth = c.get("auth")!;
    const { id } = c.req.valid("param");
    const input = c.req.valid("json");
    const updated = await service.updatePaymentNotes({
      id,
      input,
      actor: auth,
      requestMeta: {
        ip: extractClientIp(c),
        userAgent: c.req.header("user-agent") ?? null,
        requestId: c.get("requestId"),
      },
    });
    return c.json(updated, 200);
  });

  return router;
}
