import type { Database, PaymentRecordSchema } from "@elegans/shared";
import type { z } from "zod";
import type { TypedSupabaseClient } from "../supabase.js";

export type PaymentRecord = z.infer<typeof PaymentRecordSchema>;

/** Hydrates raw payment rows with booking, event, client, and recorder names. */
export async function hydratePayments(
  admin: TypedSupabaseClient,
  rows: Database["public"]["Tables"]["payments"]["Row"][],
): Promise<PaymentRecord[]> {
  if (rows.length === 0) return [];

  const bookingIds = [...new Set(rows.map((r) => r.booking_id))];
  const eventIds = [
    ...new Set(rows.map((r) => r.event_id).filter((v): v is string => v !== null)),
  ];
  const clientIds = [...new Set(rows.map((r) => r.client_id))];
  const staffIds = [...new Set(rows.map((r) => r.recorded_by))];

  const [
    { data: bookings },
    { data: events },
    { data: clients },
    { data: staff },
  ] = await Promise.all([
    admin.from("bookings").select("id, booking_code, title").in("id", bookingIds),
    eventIds.length > 0
      ? admin.from("events").select("id, event_code, title").in("id", eventIds)
      : Promise.resolve({ data: [] }),
    admin.from("clients").select("id, full_name").in("id", clientIds),
    admin.from("staff_profiles").select("id, full_name").in("id", staffIds),
  ]);

  const bookingMap = new Map((bookings ?? []).map((b) => [b.id, b]));
  const eventMap = new Map((events ?? []).map((e) => [e.id, e]));
  const clientMap = new Map((clients ?? []).map((c) => [c.id, c.full_name]));
  const staffMap = new Map((staff ?? []).map((s) => [s.id, s.full_name]));

  return rows.map((row) => {
    const b = bookingMap.get(row.booking_id);
    const e = row.event_id ? eventMap.get(row.event_id) : undefined;
    return {
      id: row.id,
      paymentCode: row.payment_code,
      receiptCode: row.receipt_code,
      bookingId: row.booking_id,
      bookingCode: b?.booking_code ?? "",
      bookingTitle: b?.title ?? "Booking",
      eventId: row.event_id,
      eventCode: e?.event_code ?? null,
      eventTitle: e?.title ?? null,
      clientId: row.client_id,
      clientName: clientMap.get(row.client_id) ?? "Client",
      paymentType: row.payment_type,
      currency: row.currency,
      amount: Number(row.amount).toFixed(2),
      paymentDate: row.payment_date,
      paymentMethod: row.payment_method,
      referenceNumber: row.reference_number,
      notes: row.notes,
      recordedBy: row.recorded_by,
      recordedByName: staffMap.get(row.recorded_by) ?? "Administrator",
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  });
}
