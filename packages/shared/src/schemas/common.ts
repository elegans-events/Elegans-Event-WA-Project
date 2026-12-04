import { z } from "zod";

export const UuidSchema = z.string().uuid("Must be a valid UUID");

export const PaginationQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
  search: z.string().trim().max(120).optional(),
});

export type PaginationQuery = z.infer<typeof PaginationQuerySchema>;

export const PaginationMetaSchema = z.object({
  total: z.number().int().nonnegative(),
  page: z.number().int().min(1),
  pageSize: z.number().int().min(1),
  totalPages: z.number().int().nonnegative(),
});

export type PaginationMeta = z.infer<typeof PaginationMetaSchema>;

export const PasswordPolicySchema = z
  .string()
  .min(8, "Password must be at least 8 characters")
  .max(128, "Password must be at most 128 characters")
  .regex(/[A-Z]/, "Password must contain at least one uppercase letter")
  .regex(
    /[0-9!@#$%^&*()_+\-=[\]{};':"\\|,.<>/?]/,
    "Password must contain at least one number or special character",
  );

export const OptimisticConcurrencySchema = z.object({
  expected_updated_at: z.string().datetime({ offset: true }).optional(),
});

export const IsoDateSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Date must be in YYYY-MM-DD format");

export const IsoDateTimeSchema = z.string().datetime({ offset: true });

export function checkPasswordPolicy(password: string): {
  valid: boolean;
  minLength: boolean;
  hasUppercase: boolean;
  hasNumberOrSpecial: boolean;
} {
  const minLength = password.length >= 8 && password.length <= 128;
  const hasUppercase = /[A-Z]/.test(password);
  const hasNumberOrSpecial = /[0-9!@#$%^&*()_+\-=[\]{};':"\\|,.<>/?]/.test(
    password,
  );
  return {
    valid: minLength && hasUppercase && hasNumberOrSpecial,
    minLength,
    hasUppercase,
    hasNumberOrSpecial,
  };
}
