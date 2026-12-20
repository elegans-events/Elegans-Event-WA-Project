import {
  type AssociateVendorEventRequest,
  type CreateVendorRequest,
  ERROR_CODES,
  type EventStatus,
  type EventVendorStatus,
  type UpdateVendorRequest,
  type VendorDetailResponseSchema,
  type VendorRecordSchema,
  type VendorsListQuery,
  type VendorsListResponseSchema,
} from "@elegans/shared";
import type { z } from "zod";
import { recordAudit } from "../../../application/common/audit-recorder.js";
import { AppError } from "../../../application/common/errors.js";
import type { RequestMeta } from "../../../application/common/request-meta.js";
import { requireAdminSupabase } from "../../../application/common/supabase-context.js";
import type { AuthContext } from "../../../application/ports/auth.port.js";
import { buildPaginationMeta, slicePage } from "../../../domain/shared/pagination.js";
import {
  escapeIlikePattern,
  toIsoString,
  withActorRls,
} from "../../../infrastructure/db/rls-query.js";
import type { TypedSupabaseClient } from "../../../infrastructure/db/supabase.js";
import type { AppDependencies } from "../../../types.js";

export type VendorRecord = z.infer<typeof VendorRecordSchema>;
export type VendorsListResponse = z.infer<typeof VendorsListResponseSchema>;
export type VendorDetailResponse = z.infer<typeof VendorDetailResponseSchema>;

export interface VendorsService {
  listVendors(params: {
    query: VendorsListQuery;
    userSupabase: TypedSupabaseClient;
    actor?: AuthContext;
  }): Promise<VendorsListResponse>;
  createVendor(params: {
    input: CreateVendorRequest;
    actor: AuthContext;
    requestMeta: RequestMeta;
  }): Promise<VendorRecord>;
  getVendorDetail(params: {
    id: string;
    userSupabase: TypedSupabaseClient;
  }): Promise<VendorDetailResponse | null>;
  updateVendor(params: {
    id: string;
    input: UpdateVendorRequest;
    actor: AuthContext;
    requestMeta: RequestMeta;
  }): Promise<VendorRecord>;
  associateEvent(params: {
    vendorId: string;
    input: AssociateVendorEventRequest;
    actor: AuthContext;
    requestMeta: RequestMeta;
  }): Promise<{
    linkId: string;
    eventId: string;
    vendorId: string;
    status: EventVendorStatus;
  }>;
  softDeleteVendor(params: {
    id: string;
    actor: AuthContext;
    requestMeta: RequestMeta;
  }): Promise<void>;
}

function mapVendorRow(v: {
  id: string;
  vendor_code: string;
  business_name: string;
  contact_person: string;
  phone: string | null;
  email: string | null;
  service_category: VendorRecord["serviceCategory"];
  address: string | null;
  specialties: string | null;
  notes: string | null;
  status: "active" | "inactive";
  created_at: string;
  updated_at: string;
}): VendorRecord {
  return {
    id: v.id,
    vendorCode: v.vendor_code,
    businessName: v.business_name,
    contactPerson: v.contact_person,
    phone: v.phone,
    email: v.email,
    serviceCategory: v.service_category,
    address: v.address,
    specialties: v.specialties,
    notes: v.notes,
    status: v.status,
    createdAt: v.created_at,
    updatedAt: v.updated_at,
  };
}

export function createSupabaseVendorsService(
  deps: AppDependencies,
): VendorsService {
  return {
    async listVendors({ query, userSupabase, actor }) {
      if (deps.dbConnection && actor) {
        const offset = (query.page - 1) * query.pageSize;
        const vendorSearch = query.searchVendor?.trim() ?? "";
        const contactSearch = query.searchContact?.trim() ?? "";
        const generalSearch = query.search?.trim() ?? "";

        return withActorRls(deps.dbConnection.sql, actor.userId, async (tx) => {
          const conditions = [tx`deleted_at IS NULL`];
          if (query.category !== "all") {
            conditions.push(
              tx`service_category = ${query.category}::public.vendor_category`,
            );
          }
          if (query.status !== "all") {
            conditions.push(
              tx`status = ${query.status}::public.vendor_status`,
            );
          }
          if (vendorSearch.length > 0) {
            const p = escapeIlikePattern(vendorSearch);
            conditions.push(
              tx`(business_name ILIKE ${p} ESCAPE '\\' OR vendor_code ILIKE ${p} ESCAPE '\\')`,
            );
          }
          if (contactSearch.length > 0) {
            const p = escapeIlikePattern(contactSearch);
            conditions.push(tx`contact_person ILIKE ${p} ESCAPE '\\'`);
          }
          if (generalSearch.length > 0) {
            const p = escapeIlikePattern(generalSearch);
            conditions.push(tx`(
              business_name ILIKE ${p} ESCAPE '\\'
              OR contact_person ILIKE ${p} ESCAPE '\\'
              OR COALESCE(email, '') ILIKE ${p} ESCAPE '\\'
              OR vendor_code ILIKE ${p} ESCAPE '\\'
            )`);
          }

          const whereClause = conditions.reduce(
            (acc, cond) => tx`${acc} AND ${cond}`,
          );

          const [countRow] = await tx<Array<{ total: number }>>`
            SELECT COUNT(*)::int AS total
            FROM public.vendors
            WHERE ${whereClause}
          `;

          const rows = await tx<
            Array<{
              id: string;
              vendor_code: string;
              business_name: string;
              contact_person: string;
              phone: string | null;
              email: string | null;
              service_category: VendorRecord["serviceCategory"];
              address: string | null;
              specialties: string | null;
              notes: string | null;
              status: "active" | "inactive";
              created_at: Date | string;
              updated_at: Date | string;
            }>
          >`
            SELECT
              id,
              vendor_code,
              business_name,
              contact_person,
              phone,
              email,
              service_category,
              address,
              specialties,
              notes,
              status,
              created_at,
              updated_at
            FROM public.vendors
            WHERE ${whereClause}
            ORDER BY business_name ASC
            LIMIT ${query.pageSize}
            OFFSET ${offset}
          `;

          return {
            items: rows.map((v) => ({
              id: v.id,
              vendorCode: v.vendor_code,
              businessName: v.business_name,
              contactPerson: v.contact_person,
              phone: v.phone,
              email: v.email,
              serviceCategory: v.service_category,
              address: v.address,
              specialties: v.specialties,
              notes: v.notes,
              status: v.status,
              createdAt: toIsoString(v.created_at),
              updatedAt: toIsoString(v.updated_at),
            })),
            meta: buildPaginationMeta(
              countRow?.total ?? 0,
              query.page,
              query.pageSize,
            ),
          };
        });
      }

      const { data: rows, error } = await userSupabase
        .from("vendors")
        .select("*")
        .is("deleted_at", null)
        .order("business_name", { ascending: true });

      if (error) {
        throw new AppError({
          code: ERROR_CODES.INTERNAL_ERROR,
          status: 500,
          message: "Failed to load vendor directory.",
          cause: error,
        });
      }

      const vendorSearch = query.searchVendor?.trim().toLowerCase() ?? "";
      const contactSearch = query.searchContact?.trim().toLowerCase() ?? "";
      const generalSearch = query.search?.trim().toLowerCase() ?? "";

      const mapped = (rows ?? []).map(mapVendorRow);
      const filtered = mapped.filter((v) => {
        if (query.category !== "all" && v.serviceCategory !== query.category) {
          return false;
        }
        if (query.status !== "all" && v.status !== query.status) {
          return false;
        }
        if (
          vendorSearch &&
          !`${v.businessName} ${v.vendorCode}`.toLowerCase().includes(vendorSearch)
        ) {
          return false;
        }
        if (
          contactSearch &&
          !v.contactPerson.toLowerCase().includes(contactSearch)
        ) {
          return false;
        }
        if (generalSearch) {
          const hay =
            `${v.businessName} ${v.contactPerson} ${v.email ?? ""} ${v.vendorCode}`.toLowerCase();
          if (!hay.includes(generalSearch)) return false;
        }
        return true;
      });

      return {
        items: slicePage(filtered, query.page, query.pageSize),
        meta: buildPaginationMeta(filtered.length, query.page, query.pageSize),
      };
    },

    async createVendor({ input, actor, requestMeta }) {
      const admin = requireAdminSupabase(deps);

      const { data: created, error } = await admin
        .from("vendors")
        .insert({
          business_name: input.businessName,
          contact_person: input.contactPerson,
          phone: input.phone ?? null,
          email: input.email ? input.email.toLowerCase() : null,
          service_category: input.serviceCategory,
          address: input.address ?? null,
          specialties: input.specialties ?? null,
          notes: input.notes ?? null,
          created_by: actor.userId,
        })
        .select("*")
        .single();

      if (error || !created) {
        throw new AppError({
          code: ERROR_CODES.INTERNAL_ERROR,
          status: 500,
          message: "Failed to create vendor record.",
          cause: error,
        });
      }

      await recordAudit(admin, deps.logger, {
        actorId: actor.userId,
        requestMeta,
        action: "vendor.created",
        targetType: "vendors",
        targetId: created.id,
        metadata: { vendorCode: created.vendor_code },
      });

      return mapVendorRow(created);
    },

    async getVendorDetail({ id, userSupabase }) {
      const { data: vendor, error: vErr } = await userSupabase
        .from("vendors")
        .select("*")
        .eq("id", id)
        .is("deleted_at", null)
        .maybeSingle();

      if (vErr || !vendor) return null;

      const { data: links } = await userSupabase
        .from("event_vendors")
        .select("id, event_id, status")
        .eq("vendor_id", id);

      const linkRows = links ?? [];
      const eventIds = linkRows.map((l) => l.event_id);
      const eventsMap = new Map<
        string,
        {
          id: string;
          event_code: string;
          title: string;
          event_date: string;
          venue: string;
          status: EventStatus;
        }
      >();

      if (eventIds.length > 0) {
        const { data: events } = await userSupabase
          .from("events")
          .select("id, event_code, title, event_date, venue, status")
          .in("id", eventIds)
          .is("deleted_at", null);

        for (const ev of events ?? []) {
          eventsMap.set(ev.id, {
            id: ev.id,
            event_code: ev.event_code,
            title: ev.title,
            event_date: ev.event_date,
            venue: ev.venue,
            status: ev.status,
          });
        }
      }

      const associatedEvents = linkRows
        .map((l) => {
          const ev = eventsMap.get(l.event_id);
          if (!ev) return null;
          return {
            linkId: l.id,
            eventId: ev.id,
            eventCode: ev.event_code,
            title: ev.title,
            eventDate: ev.event_date,
            venue: ev.venue,
            eventStatus: ev.status,
            vendorLinkStatus: l.status,
          };
        })
        .filter((x): x is NonNullable<typeof x> => x !== null);

      return {
        vendor: mapVendorRow(vendor),
        associatedEvents,
      };
    },

    async updateVendor({ id, input, actor, requestMeta }) {
      const admin = requireAdminSupabase(deps);

      const { data: current } = await admin
        .from("vendors")
        .select("*")
        .eq("id", id)
        .is("deleted_at", null)
        .maybeSingle();

      if (!current) {
        throw new AppError({
          code: ERROR_CODES.RESOURCE_NOT_FOUND,
          status: 404,
          message: "Vendor record was not found.",
        });
      }

      if (
        input.expected_updated_at &&
        current.updated_at !== input.expected_updated_at
      ) {
        throw new AppError({
          code: ERROR_CODES.STALE_RECORD,
          status: 409,
          message:
            "This vendor record was updated elsewhere. Refresh and retry.",
        });
      }

      const updatePayload = {
        ...(input.businessName !== undefined
          ? { business_name: input.businessName }
          : {}),
        ...(input.contactPerson !== undefined
          ? { contact_person: input.contactPerson }
          : {}),
        ...(input.phone !== undefined ? { phone: input.phone } : {}),
        ...(input.email !== undefined
          ? { email: input.email ? input.email.toLowerCase() : null }
          : {}),
        ...(input.serviceCategory !== undefined
          ? { service_category: input.serviceCategory }
          : {}),
        ...(input.address !== undefined ? { address: input.address } : {}),
        ...(input.specialties !== undefined
          ? { specialties: input.specialties }
          : {}),
        ...(input.notes !== undefined ? { notes: input.notes } : {}),
        ...(input.status !== undefined ? { status: input.status } : {}),
      };

      const { data: updated, error: updErr } = await admin
        .from("vendors")
        .update(updatePayload)
        .eq("id", id)
        .select("*")
        .single();

      if (updErr || !updated) {
        throw new AppError({
          code: ERROR_CODES.INTERNAL_ERROR,
          status: 500,
          message: "Failed to update vendor record.",
          cause: updErr,
        });
      }

      await recordAudit(admin, deps.logger, {
        actorId: actor.userId,
        requestMeta,
        action: "vendor.updated",
        targetType: "vendors",
        targetId: id,
      });

      return mapVendorRow(updated);
    },

    async associateEvent({ vendorId, input, actor, requestMeta }) {
      const admin = requireAdminSupabase(deps);

      const [{ data: vendor }, { data: event }, { data: existingLink }] =
        await Promise.all([
          admin
            .from("vendors")
            .select("id")
            .eq("id", vendorId)
            .is("deleted_at", null)
            .maybeSingle(),
          admin
            .from("events")
            .select("id")
            .eq("id", input.eventId)
            .is("deleted_at", null)
            .maybeSingle(),
          admin
            .from("event_vendors")
            .select("id")
            .eq("vendor_id", vendorId)
            .eq("event_id", input.eventId)
            .maybeSingle(),
        ]);

      if (!vendor) {
        throw new AppError({
          code: ERROR_CODES.RESOURCE_NOT_FOUND,
          status: 404,
          message: "Vendor record was not found.",
        });
      }
      if (!event) {
        throw new AppError({
          code: ERROR_CODES.RESOURCE_NOT_FOUND,
          status: 404,
          message: "Event record was not found.",
        });
      }
      if (existingLink) {
        throw new AppError({
          code: ERROR_CODES.VENDOR_ALREADY_LINKED,
          status: 409,
          message: "This vendor is already linked to the selected event.",
        });
      }

      const { data: link, error } = await admin
        .from("event_vendors")
        .insert({
          vendor_id: vendorId,
          event_id: input.eventId,
          status: input.status,
          notes: input.notes ?? null,
          linked_by: actor.userId,
        })
        .select("id, event_id, vendor_id, status")
        .single();

      if (error || !link) {
        throw new AppError({
          code: ERROR_CODES.INTERNAL_ERROR,
          status: 500,
          message: "Failed to associate vendor with event.",
          cause: error,
        });
      }

      await recordAudit(admin, deps.logger, {
        actorId: actor.userId,
        requestMeta,
        action: "vendor.associated_event",
        targetType: "event_vendors",
        targetId: link.id,
        metadata: { vendorId, eventId: input.eventId, status: input.status },
      });

      return {
        linkId: link.id,
        eventId: link.event_id,
        vendorId: link.vendor_id,
        status: link.status,
      };
    },

    async softDeleteVendor({ id, actor, requestMeta }) {
      const admin = requireAdminSupabase(deps);

      const { data: existing } = await admin
        .from("vendors")
        .select("id")
        .eq("id", id)
        .is("deleted_at", null)
        .maybeSingle();

      if (!existing) {
        throw new AppError({
          code: ERROR_CODES.RESOURCE_NOT_FOUND,
          status: 404,
          message: "Vendor record was not found.",
        });
      }

      await admin
        .from("vendors")
        .update({ deleted_at: new Date().toISOString() })
        .eq("id", id);

      await recordAudit(admin, deps.logger, {
        actorId: actor.userId,
        requestMeta,
        action: "vendor.soft_deleted",
        targetType: "vendors",
        targetId: id,
      });
    },
  };
}
