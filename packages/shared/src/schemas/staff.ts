import { z } from "zod";
import {
  StaffAccountStatusSchema,
  SystemRoleTierSchema,
} from "../enums.js";
import {
  OptimisticConcurrencySchema,
  PaginationMetaSchema,
  PaginationQuerySchema,
  PasswordPolicySchema,
} from "./common.js";

export const StaffListQuerySchema = PaginationQuerySchema.extend({
  roleTier: z.enum(["all", "admin", "coordinator"]).default("all"),
  status: z
    .enum(["all", "pending_invite", "active", "suspended", "archived"])
    .default("all"),
});
export type StaffListQuery = z.infer<typeof StaffListQuerySchema>;

const BaseCreateStaffSchema = z.object({
  fullName: z.string().trim().min(2, "Staff name is required").max(120),
  email: z.string().trim().email("Enter a valid email address").max(254),
  specialtyTitle: z
    .string()
    .trim()
    .min(2)
    .max(120)
    .default("Event Coordinator"),
  phone: z.string().trim().min(7).max(32).optional(),
  roleTier: SystemRoleTierSchema,
  permissions: z.array(z.string()).optional(),
});

export const CreateStaffSetPasswordSchema = BaseCreateStaffSchema.extend({
  setupMode: z.literal("set_initial_password"),
  password: PasswordPolicySchema,
  confirmPassword: z.string().min(1, "Please confirm password"),
  requirePasswordResetOnFirstLogin: z.boolean().default(true),
});

export const CreateStaffInviteSchema = BaseCreateStaffSchema.extend({
  setupMode: z.literal("send_invite_link"),
});

export const CreateStaffRequestSchema = z
  .discriminatedUnion("setupMode", [
    CreateStaffSetPasswordSchema,
    CreateStaffInviteSchema,
  ])
  .superRefine((data, ctx) => {
    if (
      data.setupMode === "set_initial_password" &&
      data.password !== data.confirmPassword
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Passwords do not match",
        path: ["confirmPassword"],
      });
    }
  });
export type CreateStaffRequest = z.infer<typeof CreateStaffRequestSchema>;

export const UpdateStaffRequestSchema = OptimisticConcurrencySchema.extend({
  fullName: z.string().trim().min(2).max(120).optional(),
  specialtyTitle: z.string().trim().min(2).max(120).optional(),
  phone: z.string().trim().min(7).max(32).nullable().optional(),
  roleTier: SystemRoleTierSchema.optional(),
  status: z.enum(["active", "suspended", "archived"]).optional(),
  permissions: z.array(z.string()).optional(),
});
export type UpdateStaffRequest = z.infer<typeof UpdateStaffRequestSchema>;

export const StaffRecordSchema = z.object({
  id: z.string().uuid(),
  recordType: z.enum(["staff_profile", "pending_invite"]),
  staffCode: z.string().nullable(),
  fullName: z.string(),
  email: z.string().email(),
  specialtyTitle: z.string(),
  phone: z.string().nullable(),
  avatarUrl: z.string().nullable(),
  roleTier: SystemRoleTierSchema,
  status: StaffAccountStatusSchema,
  assignedEventsCount: z.number().int().nonnegative(),
  lastActiveAt: z.string().nullable(),
  joinedAt: z.string(),
  inviteSentAt: z.string().nullable(),
  inviteExpiresAt: z.string().nullable(),
  updatedAt: z.string(),
});
export type StaffRecord = z.infer<typeof StaffRecordSchema>;

export const StaffListResponseSchema = z.object({
  items: z.array(StaffRecordSchema),
  meta: PaginationMetaSchema,
  kpis: z.object({
    totalTeamMembers: z.number().int().nonnegative(),
    administrators: z.number().int().nonnegative(),
    eventCoordinators: z.number().int().nonnegative(),
    activeAccounts: z.number().int().nonnegative(),
    pendingInvites: z.number().int().nonnegative(),
  }),
});
export type StaffListResponse = z.infer<typeof StaffListResponseSchema>;
