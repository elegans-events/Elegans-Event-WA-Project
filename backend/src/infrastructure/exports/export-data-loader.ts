import type { ExportFormat, ExportModule } from "@elegans/shared";
import { buildCsvContent } from "../../domain/exports/csv.js";
import type { CoordinatorExportScope } from "../../domain/exports/scope.js";
import {
  assertQuerySucceeded,
  executeScopedQuery,
} from "../db/queries/coordinator-scope.js";
import type { TypedSupabaseClient } from "../db/supabase.js";
import { renderPrintablePdfBuffer } from "./pdf-renderer.js";

export interface GeneratedExportPayload {
  bytes: Uint8Array;
  contentType: string;
  ext: string;
  rowCount: number;
}

/** Loads scoped export rows and serializes them to CSV or PDF bytes. */
export async function buildExportPayload(params: {
  adminSupabase: TypedSupabaseClient;
  module: ExportModule;
  format: ExportFormat;
  isAdmin: boolean;
  requesterId: string;
  scope: CoordinatorExportScope | null;
  filters: Record<string, unknown>;
}): Promise<GeneratedExportPayload> {
  const { adminSupabase, module, format, isAdmin, requesterId, scope, filters } =
    params;

  const recordId =
    typeof filters.recordId === "string" ? filters.recordId : undefined;
  const dateFrom =
    typeof filters.dateFrom === "string" ? filters.dateFrom : undefined;
  const dateTo =
    typeof filters.dateTo === "string" ? filters.dateTo : undefined;

  let fileBody = "";
  let binaryBytes: Uint8Array | null = null;
  let contentType = format === "html_pdf" ? "application/pdf" : "text/csv";
  let ext = format === "html_pdf" ? "pdf" : "csv";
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
          .select(
            "enquiry_code, source, contact_name, contact_email, contact_phone, event_type, preferred_event_date, status, created_at",
          )
          .is("deleted_at", null);
        if (ids !== null) {
          query = query.in("id", ids);
        }
        return query.order("created_at", { ascending: false });
      },
    );
    rowCount = dataRows.length;
    fileBody = buildCsvContent(
      [
        "Code",
        "Source",
        "Name",
        "Email",
        "Phone",
        "Event Type",
        "Preferred Date",
        "Status",
        "Created At",
      ],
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
          .select(
            "booking_code, reference_id, title, event_type, event_date, venue, status, currency, agreed_amount, created_at",
          )
          .is("deleted_at", null);
        if (ids !== null) {
          query = query.neq("status", "archived").in("id", ids);
        }
        return query.order("created_at", { ascending: false });
      },
    );
    rowCount = dataRows.length;
    fileBody = buildCsvContent(
      [
        "Booking Code",
        "Reference ID",
        "Title",
        "Type",
        "Date",
        "Venue",
        "Status",
        "Currency",
        "Agreed Amount",
        "Created At",
      ],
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
      .select(
        "payment_code, receipt_code, payment_type, currency, amount, payment_date, payment_method, reference_number, notes, created_at",
      )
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
      [
        "Payment Code",
        "Receipt Code",
        "Type",
        "Currency",
        "Amount",
        "Payment Date",
        "Method",
        "Reference",
        "Notes",
      ],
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
          .select(
            "event_code, title, event_type, event_date, venue, guest_count, status",
          )
          .is("deleted_at", null);
        if (ids !== null) {
          query = query.in("id", ids);
        }
        return query.order("event_date", { ascending: true });
      },
    );
    rowCount = dataRows.length;
    fileBody = buildCsvContent(
      [
        "Event Code",
        "Title",
        "Type",
        "Event Date",
        "Venue",
        "Guest Count",
        "Status",
      ],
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
      query = query.eq("assigned_to", requesterId);
    }
    const dataRows =
      assertQuerySucceeded(await query, "Failed to query tasks export rows") ??
      [];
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
      [
        "Action",
        "Target Type",
        "Target ID",
        "IP Address",
        "Request ID",
        "Created At",
      ],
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
    contentType = "application/pdf";
    ext = "pdf";
    binaryBytes = await renderPrintablePdfBuffer({
      title: `Official Payment Receipt — ${payment.receipt_code}`,
      subtitle: `Payment ${payment.payment_code} · Dated ${payment.payment_date}`,
      rows: [
        { label: "Receipt Code", value: payment.receipt_code },
        { label: "Payment Code", value: payment.payment_code },
        { label: "Type", value: payment.payment_type },
        { label: "Method", value: payment.payment_method },
        {
          label: "Currency & Amount",
          value: `${payment.currency} ${payment.amount}`,
        },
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
    contentType = "application/pdf";
    ext = "pdf";
    binaryBytes = await renderPrintablePdfBuffer({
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

  return {
    bytes: binaryBytes ?? new TextEncoder().encode(fileBody),
    contentType,
    ext,
    rowCount,
  };
}
