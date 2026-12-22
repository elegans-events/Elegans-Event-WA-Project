import { z } from "zod";
import {
  CurrencyCodeSchema,
  StaffAccountStatusSchema,
  SystemRoleTierSchema,
} from "../enums.js";
import { PasswordPolicySchema } from "./common.js";

export const LoginRequestSchema = z.object({
  email: z.string().trim().email("Enter a valid email address").max(254),
  password: z.string().min(1, "Password is required").max(128),
  rememberMe: z.boolean().optional().default(false),
});
export type LoginRequest = z.infer<typeof LoginRequestSchema>;

export const ForgotPasswordRequestSchema = z.object({
  email: z.string().trim().email("Enter a valid email address").max(254),
  turnstileToken: z.string().trim().min(1).max(4096).optional(),
});
export type ForgotPasswordRequest = z.infer<typeof ForgotPasswordRequestSchema>;

export const ForgotPasswordResponseSchema = z.object({
  message: z.string(),
});
export type ForgotPasswordResponse = z.infer<
  typeof ForgotPasswordResponseSchema
>;

export const ResetPasswordRequestSchema = z
  .object({
    newPassword: PasswordPolicySchema,
    confirmPassword: z.string().min(1, "Please confirm your password"),
  })
  .refine((data) => data.newPassword === data.confirmPassword, {
    message: "Passwords do not match",
    path: ["confirmPassword"],
  });
export type ResetPasswordRequest = z.infer<typeof ResetPasswordRequestSchema>;

export const CompleteFirstLoginRequestSchema = z
  .object({
    newPassword: PasswordPolicySchema,
    confirmPassword: z.string().min(1, "Please confirm your password"),
  })
  .refine((data) => data.newPassword === data.confirmPassword, {
    message: "Passwords do not match",
    path: ["confirmPassword"],
  });
export type CompleteFirstLoginRequest = z.infer<
  typeof CompleteFirstLoginRequestSchema
>;

export const AcceptInviteRequestSchema = z
  .object({
    token: z.string().trim().min(20, "Invalid invitation token").max(256),
    newPassword: PasswordPolicySchema,
    confirmPassword: z.string().min(1, "Please confirm your password"),
    phone: z.string().trim().min(7).max(32).optional(),
  })
  .refine((data) => data.newPassword === data.confirmPassword, {
    message: "Passwords do not match",
    path: ["confirmPassword"],
  });
export type AcceptInviteRequest = z.infer<typeof AcceptInviteRequestSchema>;

export const InvitePreviewResponseSchema = z.object({
  emailMasked: z.string(),
  fullName: z.string(),
  specialtyTitle: z.string(),
  roleTier: SystemRoleTierSchema,
  expiresAt: z.string(),
});
export type InvitePreviewResponse = z.infer<typeof InvitePreviewResponseSchema>;

export const AuthMeResponseSchema = z.object({
  id: z.string().uuid(),
  staffCode: z.string(),
  email: z.string().email(),
  fullName: z.string(),
  specialtyTitle: z.string(),
  phone: z.string().nullable(),
  avatarUrl: z.string().nullable(),
  roleTier: SystemRoleTierSchema,
  status: StaffAccountStatusSchema,
  mustChangePassword: z.boolean(),
  mfaEnabled: z.boolean(),
  permissions: z.array(z.string()),
  studio: z.object({
    studioName: z.string(),
    studioVersion: z.string(),
    officeLabel: z.string(),
    defaultCurrency: CurrencyCodeSchema,
    timezone: z.string(),
  }),
});
export type AuthMeResponse = z.infer<typeof AuthMeResponseSchema>;

export const ActionSuccessResponseSchema = z.object({
  ok: z.literal(true),
  message: z.string(),
});
export type ActionSuccessResponse = z.infer<typeof ActionSuccessResponseSchema>;
