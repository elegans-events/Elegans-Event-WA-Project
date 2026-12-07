import { z } from "zod";
import { GalleryCategorySchema } from "../enums.js";
import { IsoDateSchema } from "./common.js";

export const PublicEnquiryRequestSchema = z.object({
  fullName: z.string().trim().min(2, "Full name is required").max(160),
  email: z.string().trim().email("Enter a valid email address").max(254),
  phone: z.string().trim().min(7, "Phone number is required").max(32),
  eventType: z.string().trim().min(2, "Event type is required").max(80),
  eventDate: IsoDateSchema.optional(),
  message: z
    .string()
    .trim()
    .min(10, "Please share a few details about your event")
    .max(2000, "Message must be under 2000 characters"),
  website: z.string().max(200).optional(), // Hidden anti-bot honeypot field
  turnstileToken: z.string().max(2048).optional(),
});
export type PublicEnquiryRequest = z.infer<typeof PublicEnquiryRequestSchema>;

export const PublicEnquiryResponseSchema = z.object({
  ok: z.literal(true),
  enquiryCode: z.string(),
  message: z.string(),
});

export const GalleryListQuerySchema = z.object({
  category: z.union([z.literal("all"), GalleryCategorySchema]).default("all"),
  featuredOnly: z
    .enum(["true", "false"])
    .optional()
    .transform((v) => v === "true"),
});
export type GalleryListQuery = z.infer<typeof GalleryListQuerySchema>;

export const GalleryItemSchema = z.object({
  id: z.string().uuid(),
  title: z.string(),
  locationLabel: z.string(),
  category: GalleryCategorySchema,
  subTag: z.string().nullable(),
  storagePath: z.string(),
  publicUrl: z.string(),
  isFeatured: z.boolean(),
  isPublished: z.boolean(),
  displayOrder: z.number().int(),
  createdAt: z.string(),
});

export const GalleryListResponseSchema = z.object({
  items: z.array(GalleryItemSchema),
});

export const GalleryUploadUrlRequestSchema = z.object({
  category: GalleryCategorySchema,
  contentType: z.enum(["image/jpeg", "image/png", "image/webp"]),
  fileSizeBytes: z.number().int().min(1).max(8 * 1024 * 1024),
});
export type GalleryUploadUrlRequest = z.infer<
  typeof GalleryUploadUrlRequestSchema
>;

export const CreateGalleryItemRequestSchema = z.object({
  title: z.string().trim().min(2).max(160),
  locationLabel: z.string().trim().min(2).max(120),
  category: GalleryCategorySchema,
  subTag: z.string().trim().max(80).optional(),
  storagePath: z.string().trim().min(3).max(400),
  isFeatured: z.boolean().default(false),
  isPublished: z.boolean().default(true),
  displayOrder: z.number().int().default(0),
});
export type CreateGalleryItemRequest = z.infer<
  typeof CreateGalleryItemRequestSchema
>;

export const UpdateGalleryItemRequestSchema = z
  .object({
    title: z.string().trim().min(2).max(160).optional(),
    locationLabel: z.string().trim().min(2).max(120).optional(),
    category: GalleryCategorySchema.optional(),
    subTag: z.string().trim().max(80).nullable().optional(),
    isFeatured: z.boolean().optional(),
    isPublished: z.boolean().optional(),
    displayOrder: z.number().int().optional(),
  })
  .strict();
export type UpdateGalleryItemRequest = z.infer<
  typeof UpdateGalleryItemRequestSchema
>;
