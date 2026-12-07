import type { ExportModule } from "@elegans/shared";
import { task } from "@trigger.dev/sdk/v3";
import type { TypedSupabaseClient } from "../lib/supabase.js";
import {
  createJobRuntimeDependencies,
  type JobRuntimeDependencies,
} from "./runtime.js";

const ADMIN_ONLY_EXPORT_MODULES = new Set<ExportModule>([
  "payments",
  "staff_audit",
  "receipt",
]);

export interface CoordinatorExportScope {
  eventIds: string[];
  bookingIds: string[];
  enquiryIds: string[];
  clientIds: string[];
}

function assertQuerySucceeded<T>(
  result: { data: T; error: { message: string } | null },
  context: string,
): T {
  if (result.error) {
    throw new Error(`${context}: ${result.error.message}`, {
      cause: result.error,
    });
  }
  return result.data;
}

export async function resolveCoordinatorExportScope(
  adminSupabase: TypedSupabaseClient,
  coordinatorId: string,
): Promise<CoordinatorExportScope> {
  const [assignRes, directBookingsRes, directEnquiriesRes] = await Promise.all([
    adminSupabase
      .from("staff_assignments")
      .select("event_id")
      .eq("staff_id", coordinatorId)
      .is("deleted_at", null),
    adminSupabase
      .from("bookings")
      .select("id, client_id")
      .eq("assigned_coordinator_id", coordinatorId)
      .is("deleted_at", null)
      .neq("status", "archived"),
    adminSupabase
      .from("enquiries")
      .select("id, client_id")
      .eq("assigned_coordinator_id", coordinatorId)
      .is("deleted_at", null),
  ]);

  const assignRows =
    assertQuerySucceeded(
      assignRes,
      "Failed to query coordinator staff assignments",
    ) ?? [];
  const directBookings =
    assertQuerySucceeded(
      directBookingsRes,
      "Failed to query coordinator direct bookings",
    ) ?? [];
  const directEnquiries =
    assertQuerySucceeded(
      directEnquiriesRes,
      "Failed to query coordinator direct enquiries",
    ) ?? [];

  const assignedEventCandidateIds = [
    ...new Set(assignRows.map((r) => r.event_id)),
  ];

  const assignedEvents =
    assignedEventCandidateIds.length > 0
      ? (assertQuerySucceeded(
          await adminSupabase
            .from("events")
            .select("id, booking_id, client_id")
            .in("id", assignedEventCandidateIds)
            .is("deleted_at", null),
          "Failed to query coordinator assigned events",
        ) ?? [])
      : [];

  const eventIdSet = new Set<string>();
  const bookingIdSet = new Set<string>();
  const clientIdSet = new Set<string>();
  const enquiryIdSet = new Set<string>();

  for (const b of directBookings) {
    bookingIdSet.add(b.id);
    if (b.client_id) {
      clientIdSet.add(b.client_id);
    }
  }

  const eventBookingIdSet = new Set<string>();
  for (const ev of assignedEvents) {
    eventIdSet.add(ev.id);
    if (ev.client_id) {
      clientIdSet.add(ev.client_id);
    }
    if (ev.booking_id !== null && !bookingIdSet.has(ev.booking_id)) {
      eventBookingIdSet.add(ev.booking_id);
    }
  }

  const eventBookingIds = [...eventBookingIdSet];
  const eventBookings =
    eventBookingIds.length > 0
      ? (assertQuerySucceeded(
          await adminSupabase
            .from("bookings")
            .select("id, client_id")
            .in("id", eventBookingIds)
            .is("deleted_at", null)
            .neq("status", "archived"),
          "Failed to query coordinator event-linked bookings",
        ) ?? [])
      : [];

  for (const b of eventBookings) {
    bookingIdSet.add(b.id);
    if (b.client_id) {
      clientIdSet.add(b.client_id);
    }
  }

  const bookingIds = [...bookingIdSet];
  const convertedEnquiries =
    bookingIds.length > 0
      ? (assertQuerySucceeded(
          await adminSupabase
            .from("enquiries")
            .select("id, client_id")
            .in("converted_booking_id", bookingIds)
            .is("deleted_at", null),
          "Failed to query coordinator converted enquiries",
        ) ?? [])
      : [];

  for (const enq of [...directEnquiries, ...convertedEnquiries]) {
    enquiryIdSet.add(enq.id);
    if (enq.client_id) {
      clientIdSet.add(enq.client_id);
    }
  }

  return {
    eventIds: [...eventIdSet],
    bookingIds,
    enquiryIds: [...enquiryIdSet],
    clientIds: [...clientIdSet],
  };
}

async function executeScopedQuery<T>(
  label: string,
  scopedIds: string[] | null,
  run: (
    ids: string[] | null,
  ) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>,
): Promise<T[]> {
  if (scopedIds !== null && scopedIds.length === 0) {
    return [];
  }
  const result = await run(scopedIds);
  return assertQuerySucceeded(result, `Failed to query ${label} export rows`) ?? [];
}

export function neutralizeCsvCell(raw: unknown): string {
  const str =
    raw === null || raw === undefined
      ? ""
      : typeof raw === "string"
        ? raw
        : typeof raw === "number" || typeof raw === "boolean"
          ? String(raw)
          : JSON.stringify(raw);

  // Neutralize CSV formula injection vectors for spreadsheet readers.
  const firstChar = str.charAt(0);
  const safe =
    firstChar === "=" ||
    firstChar === "+" ||
    firstChar === "-" ||
    firstChar === "@" ||
    firstChar === "\t" ||
    firstChar === "\r"
      ? `'${str}`
      : str;

  if (/[",\n\r]/.test(safe)) {
    return `"${safe.replaceAll('"', '""')}"`;
  }
  return safe;
}

export function buildCsvContent(
  headers: string[],
  rows: Array<Array<unknown>>,
): string {
  const lines = [
    headers.map(neutralizeCsvCell).join(","),
    ...rows.map((r) => r.map(neutralizeCsvCell).join(",")),
  ];
  return `${lines.join("\r\n")}\r\n`;
}

function escapeHtml(raw: unknown): string {
  const s =
    raw === null || raw === undefined
      ? ""
      : typeof raw === "string"
        ? raw
        : typeof raw === "number" || typeof raw === "boolean"
          ? String(raw)
          : JSON.stringify(raw);
  return s
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function renderPrintableHtml(params: {
  title: string;
  subtitle: string;
  rows: Array<{ label: string; value: unknown }>;
  sectionTitle?: string;
  items?: Array<{ col1: string; col2: string; col3: string }>;
}): string {
  const metaHtml = params.rows
    .map(
      (r) =>
        `<tr><th style="text-align:left;padding:8px 12px;border-bottom:1px solid #EDE6DF;color:#6F6562;font-weight:600;width:36%;">${escapeHtml(r.label)}</th><td style="padding:8px 12px;border-bottom:1px solid #EDE6DF;">${escapeHtml(r.value)}</td></tr>`,
    )
    .join("");

  const listHtml =
    params.items && params.items.length > 0
      ? `<h2 style="margin-top:24px;font-size:15px;">${escapeHtml(params.sectionTitle ?? "Details")}</h2>
         <table style="width:100%;border-collapse:collapse;font-size:13px;">
           <tbody>${params.items
             .map(
               (it) =>
                 `<tr><td style="padding:6px 8px;border-bottom:1px solid #EEE;">${escapeHtml(it.col1)}</td><td style="padding:6px 8px;border-bottom:1px solid #EEE;">${escapeHtml(it.col2)}</td><td style="padding:6px 8px;border-bottom:1px solid #EEE;">${escapeHtml(it.col3)}</td></tr>`,
             )
             .join("")}</tbody>
         </table>`
      : "";

  return `<!doctype html>
<html lang="en">
<head><meta charset="utf-8" /><title>${escapeHtml(params.title)}</title></head>
<body style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; background:#FBF8F3; color:#181211; padding:32px;">
  <div style="max-width:720px;margin:0 auto;background:#FFF;border:1px solid #EDE6DF;border-radius:8px;overflow:hidden;">
    <div style="background:#181211;color:#FBF8F3;padding:24px 28px;">
      <div style="font-size:11px;letter-spacing:2px;color:#D4A392;text-transform:uppercase;">ÉLÉGANS EVENTS STUDIO</div>
      <h1 style="margin:6px 0 0;font-size:20px;">${escapeHtml(params.title)}</h1>
      <p style="margin:4px 0 0;font-size:13px;color:#E2D5CF;">${escapeHtml(params.subtitle)}</p>
    </div>
    <div style="padding:24px 28px;">
      <table style="width:100%;border-collapse:collapse;font-size:14px;"><tbody>${metaHtml}</tbody></table>
      ${listHtml}
    </div>
  </div>
</body>
</html>`;
}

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
    const format = job.format;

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
    const recordId =
      typeof filters.recordId === "string" ? filters.recordId : undefined;
    const dateFrom =
      typeof filters.dateFrom === "string" ? filters.dateFrom : undefined;
    const dateTo = typeof filters.dateTo === "string" ? filters.dateTo : undefined;

    let fileBody = "";
    let contentType = format === "html_pdf" ? "text/html" : "text/csv";
    let ext = format === "html_pdf" ? "html" : "csv";
    let rowCount = 0;

    if (module === "clients") {
      const dataRows = await executeScopedQuery(
        "clients",
        scope ? scope.clientIds : null,
        (ids) => {
          let query = adminSupabase
            .from("clients")
            .select("client_code, full_name, email, phone, area, is_vip, created_at")
            .is("deleted_at", null);
          if (ids !== null) {
            query = query.in("id", ids);
          }
          return query.order("created_at", { ascending: false });
        },
      );
      rowCount = dataRows.length;
      fileBody = buildCsvContent(
        ["Client Code", "Full Name", "Email", "Phone", "Area", "VIP", "Created At"],
        dataRows.map((r) => [
          r.client_code,
          r.full_name,
          r.email,
          r.phone,
          r.area ?? "",
          r.is_vip ? "Yes" : "No",
          r.created_at,
        ]),
      );
    } else if (module === "enquiries") {
      const dataRows = await executeScopedQuery(
        "enquiries",
        scope ? scope.enquiryIds : null,
        (ids) => {
          let query = adminSupabase
            .from("enquiries")
            .select("enquiry_code, source, contact_name, contact_email, contact_phone, event_type, preferred_event_date, status, created_at")
            .is("deleted_at", null);
          if (ids !== null) {
            query = query.in("id", ids);
          }
          return query.order("created_at", { ascending: false });
        },
      );
      rowCount = dataRows.length;
      fileBody = buildCsvContent(
        ["Code", "Source", "Name", "Email", "Phone", "Event Type", "Preferred Date", "Status", "Created At"],
        dataRows.map((r) => [
          r.enquiry_code,
          r.source,
          r.contact_name,
          r.contact_email,
          r.contact_phone,
          r.event_type,
          r.preferred_event_date ?? "TBD",
          r.status,
          r.created_at,
        ]),
      );
    } else if (module === "bookings") {
      const dataRows = await executeScopedQuery(
        "bookings",
        scope ? scope.bookingIds : null,
        (ids) => {
          let query = adminSupabase
            .from("bookings")
            .select("booking_code, reference_id, title, event_type, event_date, venue, status, currency, agreed_amount, created_at")
            .is("deleted_at", null);
          if (ids !== null) {
            query = query.neq("status", "archived").in("id", ids);
          }
          return query.order("created_at", { ascending: false });
        },
      );
      rowCount = dataRows.length;
      fileBody = buildCsvContent(
        ["Booking Code", "Reference ID", "Title", "Type", "Date", "Venue", "Status", "Currency", "Agreed Amount", "Created At"],
        dataRows.map((r) => [
          r.booking_code,
          r.reference_id,
          r.title,
          r.event_type,
          r.event_date ?? "",
          r.venue ?? "",
          r.status,
          r.currency,
          isAdmin ? r.agreed_amount : "REDACTED",
          r.created_at,
        ]),
      );
    } else if (module === "payments") {
      let query = adminSupabase
        .from("payments")
        .select("payment_code, receipt_code, payment_type, currency, amount, payment_date, payment_method, reference_number, notes, created_at")
        .order("payment_date", { ascending: false });
      if (dateFrom) query = query.gte("payment_date", dateFrom);
      if (dateTo) query = query.lte("payment_date", dateTo);
      const dataRows =
        assertQuerySucceeded(
          await query,
          "Failed to query payments export rows",
        ) ?? [];
      rowCount = dataRows.length;
      fileBody = buildCsvContent(
        ["Payment Code", "Receipt Code", "Type", "Currency", "Amount", "Payment Date", "Method", "Reference", "Notes"],
        dataRows.map((r) => [
          r.payment_code,
          r.receipt_code,
          r.payment_type,
          r.currency,
          r.amount,
          r.payment_date,
          r.payment_method,
          r.reference_number ?? "",
          r.notes ?? "",
        ]),
      );
    } else if (module === "events") {
      const dataRows = await executeScopedQuery(
        "events",
        scope ? scope.eventIds : null,
        (ids) => {
          let query = adminSupabase
            .from("events")
            .select("event_code, title, event_type, event_date, venue, guest_count, status")
            .is("deleted_at", null);
          if (ids !== null) {
            query = query.in("id", ids);
          }
          return query.order("event_date", { ascending: true });
        },
      );
      rowCount = dataRows.length;
      fileBody = buildCsvContent(
        ["Event Code", "Title", "Type", "Event Date", "Venue", "Guest Count", "Status"],
        dataRows.map((r) => [
          r.event_code,
          r.title,
          r.event_type,
          r.event_date,
          r.venue,
          r.guest_count ?? "",
          r.status,
        ]),
      );
    } else if (module === "tasks") {
      let query = adminSupabase
        .from("tasks")
        .select("task_code, title, due_at, priority, status, completed_at")
        .is("deleted_at", null)
        .order("due_at", { ascending: true });
      if (!isAdmin) {
        query = query.eq("assigned_to", requester.id);
      }
      const dataRows =
        assertQuerySucceeded(
          await query,
          "Failed to query tasks export rows",
        ) ?? [];
      rowCount = dataRows.length;
      fileBody = buildCsvContent(
        ["Task Code", "Title", "Due At", "Priority", "Status", "Completed At"],
        dataRows.map((r) => [
          r.task_code,
          r.title,
          r.due_at,
          r.priority,
          r.status,
          r.completed_at ?? "",
        ]),
      );
    } else if (module === "staff_audit") {
      const dataRows =
        assertQuerySucceeded(
          await adminSupabase
            .from("audit_logs")
            .select("action, target_type, target_id, ip_address, request_id, created_at")
            .order("created_at", { ascending: false })
            .limit(1000),
          "Failed to query audit_logs export rows",
        ) ?? [];
      rowCount = dataRows.length;
      fileBody = buildCsvContent(
        ["Action", "Target Type", "Target ID", "IP Address", "Request ID", "Created At"],
        dataRows.map((r) => [
          r.action,
          r.target_type,
          r.target_id ?? "",
          r.ip_address ?? "",
          r.request_id ?? "",
          r.created_at,
        ]),
      );
    } else if (module === "receipt") {
      if (!recordId) {
        throw new Error("Receipt export requires filters.recordId.");
      }
      const payment = assertQuerySucceeded(
        await adminSupabase
          .from("payments")
          .select("*")
          .eq("id", recordId)
          .maybeSingle(),
        "Failed to query receipt payment record",
      );
      if (!payment) {
        throw new Error("Payment record for receipt was not found.");
      }
      rowCount = 1;
      contentType = "text/html";
      ext = "html";
      fileBody = renderPrintableHtml({
        title: `Official Payment Receipt — ${payment.receipt_code}`,
        subtitle: `Payment ${payment.payment_code} · Dated ${payment.payment_date}`,
        rows: [
          { label: "Receipt Code", value: payment.receipt_code },
          { label: "Payment Code", value: payment.payment_code },
          { label: "Type", value: payment.payment_type },
          { label: "Method", value: payment.payment_method },
          { label: "Currency & Amount", value: `${payment.currency} ${payment.amount}` },
          { label: "Reference Number", value: payment.reference_number ?? "—" },
          { label: "Notes", value: payment.notes ?? "—" },
        ],
      });
    } else if (module === "event_summary") {
      if (!recordId) {
        throw new Error("Event summary export requires filters.recordId.");
      }
      if (scope && !scope.eventIds.includes(recordId)) {
        throw new Error(
          "FORBIDDEN_SCOPE: Event is outside caller authorization scope.",
        );
      }
      const ev = assertQuerySucceeded(
        await adminSupabase
          .from("events")
          .select("*")
          .eq("id", recordId)
          .is("deleted_at", null)
          .maybeSingle(),
        "Failed to query event summary record",
      );
      if (!ev) {
        throw new Error("Event record was not found.");
      }
      const tasks =
        assertQuerySucceeded(
          await adminSupabase
            .from("tasks")
            .select("task_code, title, status")
            .eq("event_id", ev.id)
            .is("deleted_at", null),
          "Failed to query event summary tasks",
        ) ?? [];
      rowCount = 1;
      contentType = "text/html";
      ext = "html";
      fileBody = renderPrintableHtml({
        title: `Event Production Brief — ${ev.title}`,
        subtitle: `${ev.event_code} · ${ev.event_date} · ${ev.venue}`,
        rows: [
          { label: "Event Code", value: ev.event_code },
          { label: "Type", value: ev.event_type },
          { label: "Venue", value: ev.venue },
          { label: "Start Time", value: ev.start_time },
          { label: "End Time", value: ev.end_time },
          { label: "Status", value: ev.status },
          { label: "Guest Count", value: ev.guest_count ?? "TBD" },
          { label: "Notes", value: ev.description ?? "—" },
        ],
        sectionTitle: "Scheduled Event Tasks",
        items: (tasks ?? []).map((t) => ({
          col1: t.task_code,
          col2: t.title,
          col3: t.status,
        })),
      });
    }

    const storagePath = `${job.requested_by}/${job.export_code}.${ext}`;
    const bytes = new TextEncoder().encode(fileBody);

    const { error: uploadErr } = await adminSupabase.storage
      .from("exports")
      .upload(storagePath, bytes, {
        contentType,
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
        row_count: rowCount,
        error_message: null,
        expires_at: expiresAt,
      })
      .eq("id", job.id);

    await adminSupabase.from("notifications").insert({
      recipient_id: job.requested_by,
      actor_id: null,
      category: "booking_updated",
      title: `Export Ready: ${job.export_code}`,
      body: `Your ${module} (${ext.toUpperCase()}) export (${rowCount} rows) is ready to download.`,
      target_type: "export",
      target_id: job.id,
      target_code: job.export_code,
    });

    return {
      exportJobId: job.id,
      status: "completed",
      storagePath,
      downloadUrl: signed.signedUrl,
      rowCount,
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
