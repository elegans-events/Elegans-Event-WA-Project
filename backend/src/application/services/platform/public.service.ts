import {
  type CreateGalleryItemRequest,
  type Database,
  ERROR_CODES,
  type GalleryItemSchema,
  type GalleryListQuery,
  type GalleryUploadUrlRequest,
  type PublicEnquiryRequest,
  type UpdateGalleryItemRequest,
} from "@elegans/shared";
import { randomUUID } from "node:crypto";
import type { z } from "zod";
import { recordAudit } from "../../../application/common/audit-recorder.js";
import { AppError } from "../../../application/common/errors.js";
import type { RequestMeta } from "../../../application/common/request-meta.js";
import { requireAdminSupabase } from "../../../application/common/supabase-context.js";
import type { AuthContext } from "../../../application/ports/auth.port.js";
import type { AppDependencies } from "../../../types.js";

export type GalleryItem = z.infer<typeof GalleryItemSchema>;

export interface PublicAndGalleryService {
  submitPublicEnquiry(params: {
    input: PublicEnquiryRequest;
    requestMeta: RequestMeta;
  }): Promise<{
    acceptedSilently: boolean;
    enquiryCode: string;
    message: string;
  }>;
  listPublicGallery(query: GalleryListQuery): Promise<{ items: GalleryItem[] }>;
  listAdminGallery(query: GalleryListQuery): Promise<{ items: GalleryItem[] }>;
  createGalleryUploadUrl(params: {
    input: GalleryUploadUrlRequest;
    actor: AuthContext;
  }): Promise<{
    uploadUrl: string;
    storagePath: string;
    expiresInSeconds: number;
  }>;
  createGalleryItem(params: {
    input: CreateGalleryItemRequest;
    actor: AuthContext;
    requestMeta: RequestMeta;
  }): Promise<GalleryItem>;
  updateGalleryItem(params: {
    id: string;
    input: UpdateGalleryItemRequest;
    actor: AuthContext;
    requestMeta: RequestMeta;
  }): Promise<GalleryItem>;
  deleteGalleryItem(params: {
    id: string;
    actor: AuthContext;
    requestMeta: RequestMeta;
  }): Promise<void>;
}

const CONTENT_TYPE_TO_EXT: Record<
  GalleryUploadUrlRequest["contentType"],
  string
> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};

export function createSupabasePublicAndGalleryService(
  deps: AppDependencies,
): PublicAndGalleryService {
  function resolveGalleryPublicUrl(storagePath: string): string {
    if (!deps.adminSupabase) return storagePath;
    const { data } = deps.adminSupabase.storage
      .from("public-gallery")
      .getPublicUrl(storagePath);
    return data.publicUrl;
  }

  function mapGalleryRow(
    row: Database["public"]["Tables"]["gallery_items"]["Row"],
  ): GalleryItem {
    return {
      id: row.id,
      title: row.title,
      locationLabel: row.location_label,
      category: row.category,
      subTag: row.sub_tag,
      storagePath: row.storage_path,
      publicUrl: resolveGalleryPublicUrl(row.storage_path),
      isFeatured: row.is_featured,
      isPublished: row.is_published,
      displayOrder: row.display_order,
      createdAt: row.created_at,
    };
  }

  return {
    async submitPublicEnquiry({ input, requestMeta }) {
      if (input.website && input.website.trim().length > 0) {
        deps.logger.warn(
          { ip: requestMeta.ip, requestId: requestMeta.requestId },
          "Honeypot triggered on public enquiry submission; dropping silently",
        );
        return {
          acceptedSilently: true,
          enquiryCode: "ENQ-RECEIVED",
          message:
            "Thank you for reaching out. Our concierge team will respond shortly.",
        };
      }

      const admin = requireAdminSupabase(deps);

      const insertPayload: Database["public"]["Tables"]["enquiries"]["Insert"] =
        {
          source: "public_web",
          client_id: null,
          contact_name: input.fullName,
          contact_email: input.email.toLowerCase(),
          contact_phone: input.phone,
          event_type: input.eventType,
          preferred_event_date: input.eventDate ?? null,
          is_date_tbd: !input.eventDate,
          event_information: input.message,
          status: "new_enquiry",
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
          message: "Unable to submit your enquiry right now.",
          cause: error,
        });
      }

      const [{ data: studio }, { data: adminStaff }] = await Promise.all([
        admin
          .from("studio_settings")
          .select("studio_name, concierge_email")
          .eq("singleton_key", true)
          .maybeSingle(),
        admin
          .from("staff_profiles")
          .select("id, email, notify_booking_updates")
          .eq("role_tier", "admin")
          .eq("status", "active")
          .is("deleted_at", null),
      ]);

      const activeAdmins = adminStaff ?? [];
      if (activeAdmins.length > 0) {
        const notifications: Database["public"]["Tables"]["notifications"]["Insert"][] =
          activeAdmins.map((staff) => ({
            recipient_id: staff.id,
            actor_id: null,
            category: "new_enquiry",
            title: `New Website Enquiry: ${created.enquiry_code}`,
            body: `${created.contact_name} enquired about ${created.event_type}.`,
            target_type: "enquiry",
            target_id: created.id,
            target_code: created.enquiry_code,
          }));
        const { error: notifErr } = await admin
          .from("notifications")
          .insert(notifications);
        if (notifErr) {
          deps.logger.error(
            { err: notifErr, enquiryId: created.id },
            "Failed to create admin notifications for public enquiry",
          );
        }
      }

      const studioName = studio?.studio_name ?? "Élégans Events";
      const conciergeEmail =
        studio?.concierge_email ?? "concierge@elegansevents.com";
      const primaryOrigin =
        deps.env.FRONTEND_ORIGIN[0] ?? "http://localhost:3000";

      try {
        await deps.emailSender?.sendPublicEnquiryAcknowledgement?.({
          to: created.contact_email,
          contactName: created.contact_name,
          enquiryCode: created.enquiry_code,
          eventType: created.event_type,
          preferredEventDate: created.preferred_event_date,
          studioName,
          conciergeEmail,
        });

        const ownerRecipients = activeAdmins
          .filter((a) => a.notify_booking_updates)
          .map((a) => a.email);
        const alertRecipients =
          ownerRecipients.length > 0 ? ownerRecipients : [conciergeEmail];

        await deps.emailSender?.sendOwnerNewEnquiryAlert?.({
          to: alertRecipients,
          enquiryCode: created.enquiry_code,
          contactName: created.contact_name,
          contactEmail: created.contact_email,
          contactPhone: created.contact_phone,
          eventType: created.event_type,
          preferredEventDate: created.preferred_event_date,
          portalUrl: `${primaryOrigin.replace(/\/+$/, "")}/enquiries`,
        });
      } catch (emailErr) {
        deps.logger.error(
          { err: emailErr, enquiryCode: created.enquiry_code },
          "Enquiry persisted cleanly, but follow-up email dispatch threw",
        );
      }

      await recordAudit(admin, deps.logger, {
        actorId: null,
        requestMeta,
        action: "public_enquiry.submitted",
        targetType: "enquiries",
        targetId: created.id,
        metadata: {
          enquiryCode: created.enquiry_code,
          source: "public_web",
        },
      });

      return {
        acceptedSilently: false,
        enquiryCode: created.enquiry_code,
        message:
          "Thank you for your enquiry. Our concierge team will respond within 24 business hours.",
      };
    },

    async listPublicGallery(query) {
      const admin = requireAdminSupabase(deps);

      let req = admin
        .from("gallery_items")
        .select("*")
        .eq("is_published", true);

      if (query.category !== "all") {
        req = req.eq("category", query.category);
      }
      if (query.featuredOnly) {
        req = req.eq("is_featured", true);
      }

      const { data, error } = await req
        .order("display_order", { ascending: true })
        .order("created_at", { ascending: false });

      if (error) {
        throw new AppError({
          code: ERROR_CODES.INTERNAL_ERROR,
          status: 500,
          message: "Failed to load curated gallery items.",
          cause: error,
        });
      }

      return {
        items: (data ?? []).map(mapGalleryRow),
      };
    },

    async listAdminGallery(query) {
      const admin = requireAdminSupabase(deps);

      let req = admin.from("gallery_items").select("*");

      if (query.category !== "all") {
        req = req.eq("category", query.category);
      }
      if (query.featuredOnly) {
        req = req.eq("is_featured", true);
      }

      const { data, error } = await req
        .order("display_order", { ascending: true })
        .order("created_at", { ascending: false });

      if (error) {
        throw new AppError({
          code: ERROR_CODES.INTERNAL_ERROR,
          status: 500,
          message: "Failed to load gallery items.",
          cause: error,
        });
      }

      return {
        items: (data ?? []).map(mapGalleryRow),
      };
    },

    async createGalleryUploadUrl({ input }) {
      const admin = requireAdminSupabase(deps);
      const ext = CONTENT_TYPE_TO_EXT[input.contentType];
      const storagePath = `gallery/${input.category}/${Date.now()}-${randomUUID()}.${ext}`;

      const { data, error } = await admin.storage
        .from("public-gallery")
        .createSignedUploadUrl(storagePath);

      if (error || !data) {
        throw new AppError({
          code: ERROR_CODES.SERVICE_UNAVAILABLE,
          status: 503,
          message: "Unable to provision gallery signed upload URL.",
          cause: error,
        });
      }

      return {
        uploadUrl: data.signedUrl,
        storagePath,
        expiresInSeconds: 7200,
      };
    },

    async createGalleryItem({ input, actor, requestMeta }) {
      const admin = requireAdminSupabase(deps);

      const { data: created, error } = await admin
        .from("gallery_items")
        .insert({
          title: input.title,
          location_label: input.locationLabel,
          category: input.category,
          sub_tag: input.subTag ?? null,
          storage_path: input.storagePath,
          is_featured: input.isFeatured,
          is_published: input.isPublished,
          display_order: input.displayOrder,
          created_by: actor.userId,
        })
        .select("*")
        .single();

      if (error || !created) {
        throw new AppError({
          code: ERROR_CODES.INTERNAL_ERROR,
          status: 500,
          message: "Failed to save gallery item.",
          cause: error,
        });
      }

      await recordAudit(admin, deps.logger, {
        actorId: actor.userId,
        requestMeta,
        action: "gallery.item_created",
        targetType: "gallery_items",
        targetId: created.id,
        metadata: { category: created.category, title: created.title },
      });

      return mapGalleryRow(created);
    },

    async updateGalleryItem({ id, input, actor, requestMeta }) {
      const admin = requireAdminSupabase(deps);

      const { data: existing } = await admin
        .from("gallery_items")
        .select("*")
        .eq("id", id)
        .maybeSingle();

      if (!existing) {
        throw new AppError({
          code: ERROR_CODES.RESOURCE_NOT_FOUND,
          status: 404,
          message: "Gallery item was not found.",
        });
      }

      const patch: Database["public"]["Tables"]["gallery_items"]["Update"] = {};
      if (input.title !== undefined) patch.title = input.title;
      if (input.locationLabel !== undefined)
        patch.location_label = input.locationLabel;
      if (input.category !== undefined) patch.category = input.category;
      if (input.subTag !== undefined) patch.sub_tag = input.subTag;
      if (input.isFeatured !== undefined) patch.is_featured = input.isFeatured;
      if (input.isPublished !== undefined)
        patch.is_published = input.isPublished;
      if (input.displayOrder !== undefined)
        patch.display_order = input.displayOrder;

      if (Object.keys(patch).length === 0) {
        return mapGalleryRow(existing);
      }

      const { data: updated, error: updErr } = await admin
        .from("gallery_items")
        .update(patch)
        .eq("id", existing.id)
        .select("*")
        .single();

      if (updErr || !updated) {
        throw new AppError({
          code: ERROR_CODES.INTERNAL_ERROR,
          status: 500,
          message: "Failed to update gallery item.",
          cause: updErr,
        });
      }

      await recordAudit(admin, deps.logger, {
        actorId: actor.userId,
        requestMeta,
        action: "gallery.item_updated",
        targetType: "gallery_items",
        targetId: updated.id,
        metadata: { updatedFields: Object.keys(patch) },
      });

      return mapGalleryRow(updated);
    },

    async deleteGalleryItem({ id, actor, requestMeta }) {
      const admin = requireAdminSupabase(deps);

      const { data: existing } = await admin
        .from("gallery_items")
        .select("id, storage_path")
        .eq("id", id)
        .maybeSingle();

      if (!existing) {
        throw new AppError({
          code: ERROR_CODES.RESOURCE_NOT_FOUND,
          status: 404,
          message: "Gallery item was not found.",
        });
      }

      const { error: delErr } = await admin
        .from("gallery_items")
        .delete()
        .eq("id", existing.id);

      if (delErr) {
        throw new AppError({
          code: ERROR_CODES.INTERNAL_ERROR,
          status: 500,
          message: "Failed to delete gallery item.",
          cause: delErr,
        });
      }

      const { error: storageErr } = await admin.storage
        .from("public-gallery")
        .remove([existing.storage_path]);
      if (storageErr) {
        deps.logger.warn(
          { err: storageErr, storagePath: existing.storage_path },
          "Gallery database record deleted, but Storage asset removal failed",
        );
      }

      await recordAudit(admin, deps.logger, {
        actorId: actor.userId,
        requestMeta,
        action: "gallery.item_deleted",
        targetType: "gallery_items",
        targetId: existing.id,
      });
    },
  };
}
