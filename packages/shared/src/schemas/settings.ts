import { z } from "zod";
import {
  CurrencyCodeSchema,
  StaffAccountStatusSchema,
  SystemRoleTierSchema,
} from "../enums.js";
import { PasswordPolicySchema } from "./common.js";

export const UpdateMyProfileSchema = z
  .object({
    fullName: z.string().trim().min(2).max(120).optional(),
    phone: z.string().trim().min(7).max(32).nullable().optional(),
    notifyBookingUpdates: z.boolean().optional(),
    notifyPaymentAlerts: z.boolean().optional(),
    notifyTaskReminders: z.boolean().optional(),
  })
  .strict();
export type UpdateMyProfileRequest = z.infer<typeof UpdateMyProfileSchema>;

export const ChangePasswordRequestSchema = z
  .object({
    currentPassword: z.string().min(1, "Current password is required").max(128),
    newPassword: PasswordPolicySchema,
    confirmPassword: z.string().min(1, "Please confirm your new password"),
  })
  .refine((d) => d.newPassword === d.confirmPassword, {
    message: "Passwords do not match",
    path: ["confirmPassword"],
  });
export type ChangePasswordRequest = z.infer<typeof ChangePasswordRequestSchema>;

export const AvatarUploadUrlRequestSchema = z.object({
  contentType: z.enum(["image/jpeg", "image/png", "image/webp"]),
  fileSizeBytes: z.number().int().min(1).max(2 * 1024 * 1024),
});
export type AvatarUploadUrlRequest = z.infer<
  typeof AvatarUploadUrlRequestSchema
>;

export const AvatarUploadUrlResponseSchema = z.object({
  uploadUrl: z.string().url(),
  storagePath: z.string(),
  expiresInSeconds: z.number().int().positive(),
});

export const UpdateStudioSettingsSchema = z
  .object({
    studioName: z.string().trim().min(2).max(120).optional(),
    officeLabel: z.string().trim().min(2).max(120).optional(),
    defaultCurrency: CurrencyCodeSchema.optional(),
    timezone: z.string().trim().min(2).max(64).optional(),
    supportEmail: z.string().trim().email().max(254).optional(),
    conciergeEmail: z.string().trim().email().max(254).optional(),
  })
  .strict();
export type UpdateStudioSettingsRequest = z.infer<
  typeof UpdateStudioSettingsSchema
>;

export const StudioSettingsResponseSchema = z.object({
  id: z.string().uuid(),
  studioName: z.string(),
  studioVersion: z.string(),
  officeLabel: z.string(),
  defaultCurrency: CurrencyCodeSchema,
  timezone: z.string(),
  supportEmail: z.string().email(),
  conciergeEmail: z.string().email(),
  updatedAt: z.string(),
});

export const MySettingsResponseSchema = z.object({
  profile: z.object({
    id: z.string().uuid(),
    staffCode: z.string(),
    fullName: z.string(),
    email: z.string().email(),
    phone: z.string().nullable(),
    avatarUrl: z.string().nullable(),
    specialtyTitle: z.string(),
    roleTier: SystemRoleTierSchema,
    status: StaffAccountStatusSchema,
    joinedAt: z.string(),
    lastPasswordChangeAt: z.string(),
    mfaEnabled: z.boolean(),
    notifyBookingUpdates: z.boolean(),
    notifyPaymentAlerts: z.boolean(),
    notifyTaskReminders: z.boolean(),
  }),
  session: z.object({
    currentIp: z.string(),
    active: z.literal(true),
  }),
  studio: StudioSettingsResponseSchema,
});
