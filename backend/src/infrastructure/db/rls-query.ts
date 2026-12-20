import type { Sql, TransactionSql } from "postgres";

/**
 * Executes a callback inside a Postgres transaction scoped to the authenticated
 * actor's JWT claims and `authenticated` role, ensuring Supabase RLS policies
 * are enforced identically to PostgREST while allowing SQL-level pagination,
 * search, and aggregation.
 */
export async function withActorRls<T>(
  sql: Sql,
  actorId: string,
  fn: (tx: TransactionSql) => Promise<T>,
): Promise<T> {
  const result = await sql.begin(async (tx) => {
    const claims = JSON.stringify({ sub: actorId, role: "authenticated" });
    await tx`
      SELECT
        set_config('role', 'authenticated', true),
        set_config('request.jwt.claim.sub', ${actorId}, true),
        set_config('request.jwt.claims', ${claims}, true)
    `;
    return fn(tx);
  });
  return result as T;
}

/** Escapes LIKE/ILIKE wildcard characters and wraps with `%...%`. */
export function escapeIlikePattern(raw: string): string {
  return `%${raw.replace(/[\\%_]/g, "\\$&")}%`;
}

/** Normalizes a `postgres` Date or ISO string column to an ISO-8601 string. */
export function toIsoString(val: Date | string): string {
  return val instanceof Date ? val.toISOString() : val;
}
