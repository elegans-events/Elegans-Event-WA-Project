import { schedules } from "@trigger.dev/sdk/v3";
import {
  createJobRuntimeDependencies,
  type JobRuntimeDependencies,
} from "./runtime.js";

export async function runExpiredRecordsCleanup(
  deps: Pick<JobRuntimeDependencies, "adminSupabase" | "logger">,
  now: Date = new Date(),
): Promise<{
  deletedIdempotencyKeys: number;
  clearedExpiredExportUrls: number;
}> {
  const { adminSupabase, logger } = deps;
  const nowIso = now.toISOString();

  const { data: deletedKeys, error: idemErr } = await adminSupabase
    .from("idempotency_keys")
    .delete()
    .lt("expires_at", nowIso)
    .select("id");

  if (idemErr) {
    logger.error(
      { err: idemErr },
      "Failed deleting expired idempotency_keys rows",
    );
  }

  const { data: expiredExports, error: expErr } = await adminSupabase
    .from("export_jobs")
    .select("id, storage_path")
    .eq("status", "completed")
    .lt("expires_at", nowIso);

  if (expErr) {
    logger.error(
      { err: expErr },
      "Failed scanning expired export_jobs artifacts",
    );
  }

  const staleRows = expiredExports ?? [];
  const stalePaths = staleRows
    .map((r) => r.storage_path)
    .filter((p): p is string => p !== null && p.length > 0);

  if (stalePaths.length > 0) {
    const { error: rmErr } = await adminSupabase.storage
      .from("exports")
      .remove(stalePaths);
    if (rmErr) {
      logger.warn(
        { err: rmErr, count: stalePaths.length },
        "Failed removing expired export files from Storage",
      );
    }
  }

  if (staleRows.length > 0) {
    await adminSupabase
      .from("export_jobs")
      .update({ storage_path: null, expires_at: null })
      .in(
        "id",
        staleRows.map((r) => r.id),
      );
  }

  return {
    deletedIdempotencyKeys: (deletedKeys ?? []).length,
    clearedExpiredExportUrls: staleRows.length,
  };
}

export const cleanupExpiredRecordsTask = schedules.task({
  id: "cleanup-expired-records",
  cron: "30 2 * * *",
  run: async () => {
    const deps = createJobRuntimeDependencies();
    return runExpiredRecordsCleanup(deps);
  },
});
