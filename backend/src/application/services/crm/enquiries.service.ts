import {
  ADMIN_BOOKING_TRANSITIONS,
  type BookingLifecycleStatus,
  type ConvertEnquiryToBookingRequest,
  COORDINATOR_PERMITTED_BOOKING_TRANSITIONS,
  type CreateEnquiryRequest,
  type Database,
  type EnquiriesListQuery,
  type EnquiriesListResponseSchema,
  type EnquiryRecordSchema,
  ERROR_CODES,
  isRoleAdmin,
  type UpdateEnquiryRequest,
} from "@elegans/shared";
import type { z } from "zod";
import { recordAudit } from "../../../application/common/audit-recorder.js";
import { AppError } from "../../../application/common/errors.js";
import type { RequestMeta } from "../../../application/common/request-meta.js";
import { requireAdminSupabase } from "../../../application/common/supabase-context.js";
import type { AuthContext } from "../../../application/ports/auth.port.js";
import { buildPaginationMeta, slicePage } from "../../../domain/shared/pagination.js";
import type { ConvertEnquiryResponse } from "../../../http/schemas/enquiries.schemas.js";
import { translateDatabaseError } from "../../../infrastructure/db/errors.js";
import {
  escapeIlikePattern,
  toIsoString,
  withActorRls,
} from "../../../infrastructure/db/rls-query.js";
import type { TypedSupabaseClient } from "../../../infrastructure/db/supabase.js";
import type { AppDependencies } from "../../../types.js";

export type EnquiryRecord = z.infer<typeof EnquiryRecordSchema>;
export type EnquiriesListResponse = z.infer<typeof EnquiriesListResponseSchema>;

export interface EnquiriesService {
  listEnquiries(params: {
    query: EnquiriesListQuery;
    userSupabase: TypedSupabaseClient;
    actor?: AuthContext;
  }): Promise<EnquiriesListResponse>;
  createEnquiry(params: {
    input: CreateEnquiryRequest;
    actor: AuthContext;
    requestMeta: RequestMeta;
  }): Promise<EnquiryRecord>;
  updateEnquiry(params: {
    id: string;
    input: UpdateEnquiryRequest;
    actor: AuthContext;
    userSupabase: TypedSupabaseClient;
    requestMeta: RequestMeta;
  }): Promise<EnquiryRecord>;
  convertEnquiryToBooking(params: {
    id: string;
    input: ConvertEnquiryToBookingRequest;
    actor: AuthContext;
    requestMeta: RequestMeta;
  }): Promise<ConvertEnquiryResponse>;
  softDeleteEnquiry(params: {
    id: string;
    actor: AuthContext;
    requestMeta: RequestMeta;
  }): Promise<void>;
}

const RESTRICTED_COORDINATOR_STATUSES = new Set<BookingLifecycleStatus>([
  "awaiting_deposit",
  "confirmed",
  "completed",
  "cancelled",
  "refunded",
  "archived",
]);

function mapEnquiryRow(
  row: Database["public"]["Tables"]["enquiries"]["Row"],
): EnquiryRecord {
  return {
    id: row.id,
    enquiryCode: row.enquiry_code,
    source: row.source,
    clientId: row.client_id,
    contactName: row.contact_name,
    contactEmail: row.contact_email,
    contactPhone: row.contact_phone,
    eventType: row.event_type,
    preferredEventDate: row.preferred_event_date,
    isDateTbd: row.is_date_tbd,
    eventInformation: row.event_information,
    relevantNotes: row.relevant_notes,
    status: row.status,
    assignedCoordinatorId: row.assigned_coordinator_id,
    convertedBookingId: row.converted_booking_id,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function createSupabaseEnquiriesService(
  deps: AppDependencies,
): EnquiriesService {
  async function assertActiveStaffExists(
    admin: TypedSupabaseClient,
    staffId: string,
  ): Promise<void> {
    const { data: staff } = await admin
      .from("staff_profiles")
      .select("id, status, deleted_at")
      .eq("id", staffId)
      .maybeSingle();

    if (!staff || staff.deleted_at !== null || staff.status !== "active") {
      throw new AppError({
        code: ERROR_CODES.VALIDATION_ERROR,
        status: 422,
        message: "Assigned coordinator must be an active staff member.",
      });
    }
  }

  return {
    async listEnquiries({ query, userSupabase, actor }) {
      if (deps.dbConnection && actor) {
        const offset = (query.page - 1) * query.pageSize;
        const searchTrim = query.search?.trim() ?? "";

        return withActorRls(deps.dbConnection.sql, actor.userId, async (tx) => {
          const baseConditions = [tx`deleted_at IS NULL`];
          if (query.source !== "all") {
            baseConditions.push(
              tx`source = ${query.source}::public.enquiry_source`,
            );
          }
          if (searchTrim.length > 0) {
            const pattern = escapeIlikePattern(searchTrim);
            baseConditions.push(tx`(
              enquiry_code ILIKE ${pattern} ESCAPE '\\'
              OR contact_name ILIKE ${pattern} ESCAPE '\\'
              OR contact_email ILIKE ${pattern} ESCAPE '\\'
              OR event_type ILIKE ${pattern} ESCAPE '\\'
              OR event_information ILIKE ${pattern} ESCAPE '\\'
            )`);
          }

          const baseWhere = baseConditions.reduce(
            (acc, cond) => tx`${acc} AND ${cond}`,
          );

          const countRows = await tx<
            Array<{ status: BookingLifecycleStatus; cnt: number }>
          >`
            SELECT status, COUNT(*)::int AS cnt
            FROM public.enquiries
            WHERE ${baseWhere}
            GROUP BY status
          `;

          const statusCounts: Record<string, number> = {};
          let baseTotal = 0;
          for (const row of countRows) {
            statusCounts[row.status] = row.cnt;
            baseTotal += row.cnt;
          }

          const fullWhere =
            query.status === "all"
              ? baseWhere
              : tx`${baseWhere} AND status = ${query.status}::public.booking_lifecycle_status`;

          const total =
            query.status === "all"
              ? baseTotal
              : (statusCounts[query.status] ?? 0);

          const rows = await tx<
            Array<{
              id: string;
              enquiry_code: string;
              source: EnquiryRecord["source"];
              client_id: string | null;
              contact_name: string;
              contact_email: string;
              contact_phone: string;
              event_type: string;
              preferred_event_date: string | null;
              is_date_tbd: boolean;
              event_information: string;
              relevant_notes: string | null;
              status: BookingLifecycleStatus;
              assigned_coordinator_id: string | null;
              converted_booking_id: string | null;
              created_at: Date | string;
              updated_at: Date | string;
            }>
          >`
            SELECT
              id,
              enquiry_code,
              source,
              client_id,
              contact_name,
              contact_email,
              contact_phone,
              event_type,
              preferred_event_date::text AS preferred_event_date,
              is_date_tbd,
              event_information,
              relevant_notes,
              status,
              assigned_coordinator_id,
              converted_booking_id,
              created_at,
              updated_at
            FROM public.enquiries
            WHERE ${fullWhere}
            ORDER BY created_at DESC
            LIMIT ${query.pageSize}
            OFFSET ${offset}
          `;

          return {
            items: rows.map((row) => ({
              id: row.id,
              enquiryCode: row.enquiry_code,
              source: row.source,
              clientId: row.client_id,
              contactName: row.contact_name,
              contactEmail: row.contact_email,
              contactPhone: row.contact_phone,
              eventType: row.event_type,
              preferredEventDate: row.preferred_event_date,
              isDateTbd: row.is_date_tbd,
              eventInformation: row.event_information,
              relevantNotes: row.relevant_notes,
              status: row.status,
              assignedCoordinatorId: row.assigned_coordinator_id,
              convertedBookingId: row.converted_booking_id,
              createdAt: toIsoString(row.created_at),
              updatedAt: toIsoString(row.updated_at),
            })),
            meta: buildPaginationMeta(total, query.page, query.pageSize),
            statusCounts,
          };
        });
      }

      const { data: rows, error } = await userSupabase
        .from("enquiries")
        .select("*")
        .is("deleted_at", null)
        .order("created_at", { ascending: false });

      if (error) {
        throw new AppError({
          code: ERROR_CODES.INTERNAL_ERROR,
          status: 500,
          message: "Failed to load enquiries.",
          cause: error,
        });
      }

      const authorized = rows ?? [];
      const searchLower = query.search?.trim().toLowerCase() ?? "";

      const baseFiltered = authorized.filter((row) => {
        if (query.source !== "all" && row.source !== query.source) {
          return false;
        }
        if (searchLower) {
          const matches =
            row.enquiry_code.toLowerCase().includes(searchLower) ||
            row.contact_name.toLowerCase().includes(searchLower) ||
            row.contact_email.toLowerCase().includes(searchLower) ||
            row.event_type.toLowerCase().includes(searchLower) ||
            row.event_information.toLowerCase().includes(searchLower);
          if (!matches) return false;
        }
        return true;
      });

      const statusCounts: Record<string, number> = {};
      for (const row of baseFiltered) {
        statusCounts[row.status] = (statusCounts[row.status] ?? 0) + 1;
      }

      const filtered =
        query.status === "all"
          ? baseFiltered
          : baseFiltered.filter((r) => r.status === query.status);

      const items = slicePage(filtered, query.page, query.pageSize).map(
        mapEnquiryRow,
      );

      return {
        items,
        meta: buildPaginationMeta(filtered.length, query.page, query.pageSize),
        statusCounts,
      };
    },

    async createEnquiry({ input, actor, requestMeta }) {
      const admin = requireAdminSupabase(deps);

      const { data: client } = await admin
        .from("clients")
        .select("id, full_name, email, phone, deleted_at")
        .eq("id", input.clientId)
        .is("deleted_at", null)
        .maybeSingle();

      if (!client) {
        throw new AppError({
          code: ERROR_CODES.RESOURCE_NOT_FOUND,
          status: 404,
          message: "Selected client profile was not found.",
        });
      }

      if (input.assignedCoordinatorId) {
        await assertActiveStaffExists(admin, input.assignedCoordinatorId);
      }

      const insertPayload: Database["public"]["Tables"]["enquiries"]["Insert"] =
        {
          source: "internal_portal",
          client_id: client.id,
          contact_name: client.full_name,
          contact_email: client.email,
          contact_phone: client.phone,
          event_type: input.eventType,
          preferred_event_date: input.isDateTbd
            ? null
            : (input.preferredEventDate ?? null),
          is_date_tbd: input.isDateTbd,
          event_information: input.eventInformation,
          relevant_notes: input.relevantNotes ?? null,
          status: input.initialStatus,
          assigned_coordinator_id: input.assignedCoordinatorId ?? null,
          created_by: actor.userId,
        };

      const { data: created, error } = await admin
        .from("enquiries")
        .insert(insertPayload)
        .select("*")
        .single();

      if (error || !created) {
        throw new AppError({
          code: ERROR_CODES.INTERNAL_ERROR,
          status: 500,
          message: "Failed to create internal enquiry.",
          cause: error,
        });
      }

      if (
        created.assigned_coordinator_id &&
        created.assigned_coordinator_id !== actor.userId
      ) {
        await admin.from("notifications").insert({
          recipient_id: created.assigned_coordinator_id,
          actor_id: actor.userId,
          category: "new_enquiry",
          title: `Enquiry Assigned: ${created.enquiry_code}`,
          body: `You have been assigned enquiry "${created.event_type}" for ${created.contact_name}.`,
          target_type: "enquiry",
          target_id: created.id,
          target_code: created.enquiry_code,
        });
      }

      await recordAudit(admin, deps.logger, {
        actorId: actor.userId,
        requestMeta,
        action: "enquiry.created",
        targetType: "enquiries",
        targetId: created.id,
        metadata: {
          enquiryCode: created.enquiry_code,
          clientId: client.id,
        },
      });

      return mapEnquiryRow(created);
    },

    async updateEnquiry({ id, input, actor, userSupabase, requestMeta }) {
      const admin = requireAdminSupabase(deps);

      const { data: existing, error: fetchErr } = await userSupabase
        .from("enquiries")
        .select("*")
        .eq("id", id)
        .is("deleted_at", null)
        .maybeSingle();

      if (fetchErr) {
        throw new AppError({
          code: ERROR_CODES.INTERNAL_ERROR,
          status: 500,
          message: "Failed to load enquiry record.",
          cause: fetchErr,
        });
      }
      if (!existing) {
        throw new AppError({
          code: ERROR_CODES.RESOURCE_NOT_FOUND,
          status: 404,
          message: "Enquiry was not found.",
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
            "This enquiry was updated by another user. Refresh before saving.",
        });
      }

      const adminUser = isRoleAdmin(actor.roleTier);

      if (!adminUser && input.assignedCoordinatorId !== undefined) {
        throw new AppError({
          code: ERROR_CODES.ADMIN_AUTHORIZATION_REQUIRED,
          status: 403,
          message:
            "Only administrators can assign or change enquiry coordinators.",
        });
      }

      if (input.assignedCoordinatorId) {
        await assertActiveStaffExists(admin, input.assignedCoordinatorId);
      }

      if (input.status && input.status !== existing.status) {
        if (!adminUser && RESTRICTED_COORDINATOR_STATUSES.has(input.status)) {
          throw new AppError({
            code: ERROR_CODES.ADMIN_AUTHORIZATION_REQUIRED,
            status: 403,
            message:
              "Only administrators can move an enquiry to deposit, confirmed, or terminal status.",
          });
        }
        const allowedTargets = adminUser
          ? ADMIN_BOOKING_TRANSITIONS[existing.status]
          : (COORDINATOR_PERMITTED_BOOKING_TRANSITIONS[existing.status] ?? []);

        if (!allowedTargets.includes(input.status)) {
          throw new AppError({
            code: ERROR_CODES.INVALID_STATUS_TRANSITION,
            status: 422,
            message: `Invalid enquiry status transition from ${existing.status} to ${input.status}.`,
          });
        }
      }

      const updatePayload: Database["public"]["Tables"]["enquiries"]["Update"] =
        {};
      if (input.eventType !== undefined) {
        updatePayload.event_type = input.eventType;
      }
      if (input.preferredEventDate !== undefined) {
        updatePayload.preferred_event_date = input.preferredEventDate;
      }
      if (input.isDateTbd !== undefined) {
        updatePayload.is_date_tbd = input.isDateTbd;
        if (input.isDateTbd) {
          updatePayload.preferred_event_date = null;
        }
      }
      if (input.eventInformation !== undefined) {
        updatePayload.event_information = input.eventInformation;
      }
      if (input.relevantNotes !== undefined) {
        updatePayload.relevant_notes = input.relevantNotes;
      }
      if (input.assignedCoordinatorId !== undefined) {
        updatePayload.assigned_coordinator_id = input.assignedCoordinatorId;
      }
      if (input.status !== undefined) {
        updatePayload.status = input.status;
      }

      const { data: updated, error: updErr } = await userSupabase
        .from("enquiries")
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
            message: "Failed to update enquiry.",
            cause: updErr,
          })
        );
      }

      if (
        input.assignedCoordinatorId &&
        input.assignedCoordinatorId !== existing.assigned_coordinator_id &&
        input.assignedCoordinatorId !== actor.userId
      ) {
        await admin.from("notifications").insert({
          recipient_id: input.assignedCoordinatorId,
          actor_id: actor.userId,
          category: "new_enquiry",
          title: `Enquiry Assigned: ${updated.enquiry_code}`,
          body: `You have been assigned enquiry "${updated.event_type}" for ${updated.contact_name}.`,
          target_type: "enquiry",
          target_id: updated.id,
          target_code: updated.enquiry_code,
        });
      }

      await recordAudit(admin, deps.logger, {
        actorId: actor.userId,
        requestMeta,
        action: "enquiry.updated",
        targetType: "enquiries",
        targetId: updated.id,
        metadata: {
          statusFrom: existing.status,
          statusTo: updated.status,
        },
      });

      return mapEnquiryRow(updated);
    },

    async convertEnquiryToBooking({ id, input, actor, requestMeta }) {
      const admin = requireAdminSupabase(deps);

      if (input.assignedCoordinatorId) {
        await assertActiveStaffExists(admin, input.assignedCoordinatorId);
      }

      const { data, error } = await admin.rpc("convert_enquiry_to_booking", {
        p_enquiry_id: id,
        p_actor_id: actor.userId,
        p_title: input.title,
        p_booking_package: input.bookingPackage ?? null,
        p_event_date: input.eventDate ?? null,
        p_start_time: input.startTime ?? null,
        p_end_time: input.endTime ?? null,
        p_venue: input.venue ?? null,
        p_area: input.area ?? null,
        p_estimated_guests: input.estimatedGuests ?? null,
        p_currency: input.currency,
        p_agreed_amount: input.agreedAmount,
        p_payment_term: input.paymentTerm ?? null,
        p_balance_due_date: input.balanceDueDate ?? null,
        p_assigned_coordinator_id: input.assignedCoordinatorId ?? null,
        p_setup_details: input.setupDetails ?? null,
        p_notes: input.notes ?? null,
      });

      if (error || !data || typeof data !== "object" || Array.isArray(data)) {
        throw (
          translateDatabaseError(error) ??
          new AppError({
            code: ERROR_CODES.INTERNAL_ERROR,
            status: 500,
            message: "Failed to convert enquiry into a booking.",
            cause: error,
          })
        );
      }

      const payload = data as {
        bookingId?: string;
        bookingCode?: string;
        clientId?: string;
      };

      if (!payload.bookingId || !payload.bookingCode || !payload.clientId) {
        throw new AppError({
          code: ERROR_CODES.INTERNAL_ERROR,
          status: 500,
          message: "Enquiry conversion RPC returned an incomplete response.",
        });
      }

      await recordAudit(admin, deps.logger, {
        actorId: actor.userId,
        requestMeta,
        action: "enquiry.conversion_completed",
        targetType: "bookings",
        targetId: payload.bookingId,
        metadata: {
          enquiryId: id,
          bookingCode: payload.bookingCode,
          clientId: payload.clientId,
        },
      });

      return {
        ok: true,
        bookingId: payload.bookingId,
        bookingCode: payload.bookingCode,
        clientId: payload.clientId,
      };
    },

    async softDeleteEnquiry({ id, actor, requestMeta }) {
      const admin = requireAdminSupabase(deps);

      const { data: existing, error: fetchErr } = await admin
        .from("enquiries")
        .select("id, enquiry_code, converted_booking_id")
        .eq("id", id)
        .is("deleted_at", null)
        .maybeSingle();

      if (fetchErr) {
        throw new AppError({
          code: ERROR_CODES.INTERNAL_ERROR,
          status: 500,
          message: "Failed to verify enquiry before archiving.",
          cause: fetchErr,
        });
      }

      if (!existing) {
        throw new AppError({
          code: ERROR_CODES.RESOURCE_NOT_FOUND,
          status: 404,
          message: "Enquiry was not found.",
        });
      }

      if (existing.converted_booking_id !== null) {
        throw new AppError({
          code: ERROR_CODES.INVALID_STATUS_TRANSITION,
          status: 409,
          message:
            "Cannot delete an enquiry that has already been converted to a booking.",
        });
      }

      const { error: delErr } = await admin
        .from("enquiries")
        .update({ deleted_at: new Date().toISOString() })
        .eq("id", id)
        .is("deleted_at", null);

      if (delErr) {
        throw new AppError({
          code: ERROR_CODES.INTERNAL_ERROR,
          status: 500,
          message: "Failed to archive enquiry.",
          cause: delErr,
        });
      }

      await recordAudit(admin, deps.logger, {
        actorId: actor.userId,
        requestMeta,
        action: "enquiry.soft_deleted",
        targetType: "enquiries",
        targetId: id,
        metadata: { enquiryCode: existing.enquiry_code },
      });
    },
  };
}
