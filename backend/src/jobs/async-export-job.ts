import { task } from "@trigger.dev/sdk/v3";
import { ADMIN_ONLY_EXPORT_MODULES } from "../domain/exports/scope.js";
import {
  assertQuerySucceeded,
  resolveCoordinatorExportScope,
} from "../infrastructure/db/queries/coordinator-scope.js";
import { buildExportPayload } from "../infrastructure/exports/export-data-loader.js";
import {
  createJobRuntimeDependencies,
  type JobRuntimeDependencies,
} from "./runtime.js";

export { buildCsvContent, neutralizeCsvCell } from "../domain/exports/csv.js";
export type { CoordinatorExportScope } from "../domain/exports/scope.js";
export { resolveCoordinatorExportScope } from "../infrastructure/db/queries/coordinator-scope.js";
export { renderPrintablePdfBuffer } from "../infrastructure/exports/pdf-renderer.js";

export interface AsyncExportResult {
  exportJobId: string;
  status: "completed" | "failed";
  storagePath: string | null;
  downloadUrl: string | null;
  rowCount: number;
  expiresAt: string | null;
  errorMessage: string | null;
}

export async function runAsyncExportJob(params: {
  exportJobId: string;
  deps: Pick<JobRuntimeDependencies, "adminSupabase" | "logger">;
}): Promise<AsyncExportResult> {
  const { adminSupabase, logger } = params.deps;

  const { data: job, error: jobErr } = await adminSupabase
    .from("export_jobs")
    .select("*")
    .eq("id", params.exportJobId)
    .maybeSingle();

  if (jobErr || !job) {
    throw new Error(`Export job ${params.exportJobId} not found.`);
  }

  await adminSupabase
    .from("export_jobs")
    .update({ status: "processing" })
    .eq("id", job.id);

  try {
    const requester = assertQuerySucceeded(
      await adminSupabase
        .from("staff_profiles")
        .select("id, role_tier, status, deleted_at")
        .eq("id", job.requested_by)
        .maybeSingle(),
      "Failed to verify export requester profile",
    );

    if (
      !requester ||
      requester.deleted_at !== null ||
      requester.status !== "active"
    ) {
      throw new Error("Requester account is inactive or unavailable.");
    }

    const isAdmin = requester.role_tier === "admin";
    const module = job.module;

    if (!isAdmin && ADMIN_ONLY_EXPORT_MODULES.has(module)) {
      throw new Error("ADMIN_AUTHORIZATION_REQUIRED");
    }

    const scope =
      isAdmin || module === "tasks"
        ? null
        : await resolveCoordinatorExportScope(adminSupabase, requester.id);

    const filters =
      job.filters && typeof job.filters === "object" && !Array.isArray(job.filters)
        ? (job.filters as Record<string, unknown>)
        : {};

    const payload = await buildExportPayload({
      adminSupabase,
      module,
      format: job.format,
      isAdmin,
      requesterId: requester.id,
      scope,
      filters,
    });

    const storagePath = `${job.requested_by}/${job.export_code}.${payload.ext}`;

    const { error: uploadErr } = await adminSupabase.storage
      .from("exports")
      .upload(storagePath, payload.bytes, {
        contentType: payload.contentType,
        upsert: true,
      });

    if (uploadErr) {
      throw new Error(`Storage upload failed: ${uploadErr.message}`);
    }

    const { data: signed, error: signErr } = await adminSupabase.storage
      .from("exports")
      .createSignedUrl(storagePath, 900);

    if (signErr || !signed) {
      throw new Error(
        `Signed URL generation failed: ${signErr?.message ?? "unknown error"}`,
      );
    }

    const expiresAt = new Date(Date.now() + 15 * 60 * 1000).toISOString();

    await adminSupabase
      .from("export_jobs")
      .update({
        status: "completed",
        storage_path: storagePath,
        row_count: payload.rowCount,
        error_message: null,
        expires_at: expiresAt,
      })
      .eq("id", job.id);

    await adminSupabase.from("notifications").insert({
      recipient_id: job.requested_by,
      actor_id: null,
      category: "booking_updated",
      title: `Export Ready: ${job.export_code}`,
      body: `Your ${module} (${payload.ext.toUpperCase()}) export (${payload.rowCount} rows) is ready to download.`,
      target_type: "export",
      target_id: job.id,
      target_code: job.export_code,
    });

    return {
      exportJobId: job.id,
      status: "completed",
      storagePath,
      downloadUrl: signed.signedUrl,
      rowCount: payload.rowCount,
      expiresAt,
      errorMessage: null,
    };
  } catch (err) {
    const errorMessage =
      err instanceof Error ? err.message : "Export generation failed.";
    logger.error({ err, exportJobId: job.id }, "Async export job failed");

    await adminSupabase
      .from("export_jobs")
      .update({
        status: "failed",
        error_message: errorMessage,
      })
      .eq("id", job.id);

    return {
      exportJobId: job.id,
      status: "failed",
      storagePath: null,
      downloadUrl: null,
      rowCount: 0,
      expiresAt: null,
      errorMessage,
    };
  }
}

export const asyncExportTask = task({
  id: "async-export-job",
  run: async (payload: { exportJobId: string }) => {
    const deps = createJobRuntimeDependencies();
    return runAsyncExportJob({ exportJobId: payload.exportJobId, deps });
  },
});
