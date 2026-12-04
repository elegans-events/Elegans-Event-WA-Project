import { drizzle, type PostgresJsDatabase } from "drizzle-orm/postgres-js";
import postgres, { type Sql } from "postgres";

export interface DbConnection {
  sql: Sql;
  db: PostgresJsDatabase;
  close: () => Promise<void>;
}

/**
 * Creates a Drizzle connection configured specifically for Supabase Transaction Pooler (:6543).
 * `prepare: false` is mandatory in PgBouncer/Supavisor transaction pooling mode.
 */
export function createPooledDb(databaseUrl: string): DbConnection {
  const sql = postgres(databaseUrl, {
    prepare: false,
    max: 10,
    idle_timeout: 20,
    connect_timeout: 10,
  });

  const db = drizzle(sql);

  return {
    sql,
    db,
    close: async () => {
      await sql.end({ timeout: 5 });
    },
  };
}
