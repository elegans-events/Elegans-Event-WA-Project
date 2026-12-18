import type { Database } from "@elegans/shared";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { AppEnv } from "../../env.js";

export type TypedSupabaseClient = SupabaseClient<Database>;

const SAFE_FALLBACK_URL = "https://placeholder-elegans-project.supabase.co";
const SAFE_FALLBACK_KEY = "placeholder-anon-key-do-not-use-in-prod";

function resolveUrl(url: string | undefined): string {
  return url && url.trim().length > 0 ? url : SAFE_FALLBACK_URL;
}

function resolveKey(key: string | undefined): string {
  return key && key.trim().length > 0 ? key : SAFE_FALLBACK_KEY;
}

/**
 * Per-request JWT-scoped Supabase client.
 * Every query runs under PostgreSQL Row Level Security (RLS) for the authenticated caller.
 */
export function createUserSupabaseClient(
  env: Pick<AppEnv, "SUPABASE_URL" | "SUPABASE_ANON_KEY">,
  accessToken: string,
): TypedSupabaseClient {
  return createClient<Database>(
    resolveUrl(env.SUPABASE_URL),
    resolveKey(env.SUPABASE_ANON_KEY),
    {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
        detectSessionInUrl: false,
      },
      global: {
        headers: {
          Authorization: `Bearer ${accessToken}`,
        },
      },
    },
  );
}

/**
 * Public/anonymous Supabase client (e.g., reading published `public-gallery` items).
 */
export function createAnonSupabaseClient(
  env: Pick<AppEnv, "SUPABASE_URL" | "SUPABASE_ANON_KEY">,
): TypedSupabaseClient {
  return createClient<Database>(
    resolveUrl(env.SUPABASE_URL),
    resolveKey(env.SUPABASE_ANON_KEY),
    {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
        detectSessionInUrl: false,
      },
    },
  );
}

/**
 * Privileged Service-Role client.
 * Restricted strictly to Admin Auth provisioning, invite token verification, and public lead ingestion.
 */
export function createAdminSupabaseClient(
  env: Pick<AppEnv, "SUPABASE_URL" | "SUPABASE_SERVICE_ROLE_KEY">,
): TypedSupabaseClient {
  return createClient<Database>(
    resolveUrl(env.SUPABASE_URL),
    resolveKey(env.SUPABASE_SERVICE_ROLE_KEY),
    {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
        detectSessionInUrl: false,
      },
    },
  );
}
