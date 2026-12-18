import { ERROR_CODES } from "@elegans/shared";
import type { TypedSupabaseClient } from "../../infrastructure/db/supabase.js";
import { AppError } from "./errors.js";

/**
 * Ensures the privileged Supabase service-role client is configured.
 * ponytail: centralizes the guard previously duplicated across 10+ route services.
 */
export function requireAdminSupabase(deps: {
  adminSupabase?: TypedSupabaseClient;
}): TypedSupabaseClient {
  if (!deps.adminSupabase) {
    throw new AppError({
      code: ERROR_CODES.SERVICE_UNAVAILABLE,
      status: 503,
      message: "Supabase admin client is not configured.",
    });
  }
  return deps.adminSupabase;
}
