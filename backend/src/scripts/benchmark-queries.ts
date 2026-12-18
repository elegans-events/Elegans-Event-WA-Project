import dotenv from "dotenv";
import { createPooledDb } from "../infrastructure/db/pool.js";

dotenv.config();

interface ExplainPlanResult {
  "Planning Time"?: number;
  "Execution Time"?: number;
  Plan?: {
    "Node Type"?: string;
    "Index Name"?: string;
    "Shared Hit Blocks"?: number;
    "Shared Read Blocks"?: number;
  };
}

interface BenchmarkCase {
  name: string;
  sql: string;
}

const BENCHMARKS: BenchmarkCase[] = [
  {
    name: "clients.list (trigram search + pagination)",
    sql: `
      SELECT id, client_code, full_name, email, phone, is_vip, created_at
      FROM public.clients
      WHERE deleted_at IS NULL
        AND (full_name ILIKE '%clifton%' OR email ILIKE '%clifton%' OR phone ILIKE '%clifton%' OR area ILIKE '%clifton%')
      ORDER BY created_at DESC
      LIMIT 25 OFFSET 0
    `,
  },
  {
    name: "events.list (date window + status)",
    sql: `
      SELECT id, event_code, title, event_date, status
      FROM public.events
      WHERE deleted_at IS NULL
        AND event_date >= CURRENT_DATE - INTERVAL '30 days'
        AND event_date <= CURRENT_DATE + INTERVAL '90 days'
      ORDER BY event_date ASC
      LIMIT 25 OFFSET 0
    `,
  },
  {
    name: "tasks.reminders (due_at upper bound)",
    sql: `
      SELECT id, task_code, title, event_id, assigned_to, due_at, status
      FROM public.tasks
      WHERE deleted_at IS NULL
        AND status <> 'completed'
        AND due_at < NOW() + INTERVAL '2 days'
      LIMIT 100
    `,
  },
  {
    name: "dashboard.aggregates (events + tasks counts)",
    sql: `
      SELECT
        COUNT(*) FILTER (WHERE deleted_at IS NULL AND status <> 'cancelled') AS active_events,
        COUNT(*) FILTER (WHERE deleted_at IS NULL AND event_date >= CURRENT_DATE AND event_date <= CURRENT_DATE + INTERVAL '30 days') AS upcoming_events
      FROM public.events
    `,
  },
  {
    name: "staff.getById (single-row PK lookup)",
    sql: `
      SELECT id, staff_code, full_name, email, role_tier, status
      FROM public.staff_profiles
      WHERE id = '00000000-0000-0000-0000-000000000000'::uuid
        AND deleted_at IS NULL
      LIMIT 1
    `,
  },
];

async function main(): Promise<void> {
  const databaseUrl = process.env.DATABASE_URL?.trim();
  if (!databaseUrl) {
    console.error(
      "DATABASE_URL is not set. Provide a Postgres connection string in .env to run EXPLAIN ANALYZE benchmarks.",
    );
    process.exitCode = 1;
    return;
  }

  const db = createPooledDb(databaseUrl);
  try {
    console.log("Running EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) benchmarks...\n");
    for (const bench of BENCHMARKS) {
      const rows = await db.sql.unsafe<Array<{ "QUERY PLAN": ExplainPlanResult[] }>>(
        `EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) ${bench.sql}`,
      );
      const parsed = rows[0]?.["QUERY PLAN"]?.[0];
      const plan = parsed?.Plan;
      console.log(`- ${bench.name}`);
      console.log(
        `  node=${plan?.["Node Type"] ?? "unknown"}` +
          `${plan?.["Index Name"] ? ` index=${plan["Index Name"]}` : ""}` +
          ` planningMs=${parsed?.["Planning Time"] ?? "?"}` +
          ` executionMs=${parsed?.["Execution Time"] ?? "?"}` +
          ` sharedHit=${plan?.["Shared Hit Blocks"] ?? 0}` +
          ` sharedRead=${plan?.["Shared Read Blocks"] ?? 0}`,
      );
    }
  } finally {
    await db.close();
  }
}

void main();
