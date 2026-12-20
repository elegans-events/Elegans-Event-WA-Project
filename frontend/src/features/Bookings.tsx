"use client";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useState, type ChangeEvent } from "react";
import { RefreshCw } from "lucide-react";
import { api, errMsg } from "@/lib/api";
import { useApi, useDebounced, items } from "@/lib/hooks";
import type { BookingItem, EventItem, FinancialOverview, ListResponse, StaffItem } from "@/lib/types";
import { Badge, Card, CardHeader, Field, KV, PageHeader, Pager, Select, State, Stat, Table, Timeline, enumOpts, useToast } from "@/components/DashboardUi";
import { ADMIN_BOOKING_TRANSITIONS, BOOKING_STATUSES, COORDINATOR_BOOKING_TRANSITIONS, fmtDate, fmtMoney, label } from "@/lib/utils";

interface BookingNoteItem {
  id: string;
  title: string;
  body: string;
  authorName?: string | null;
  createdAt: string;
}

interface BookingTimelineItem {
  title: string;
  description?: string;
  createdAt: string;
  actorName?: string | null;
}

interface BookingDetailResponse {
  booking?: BookingItem & { clientName?: string };
  client?: { id: string; fullName: string; email: string; phone: string } | null;
  financialOverview?: FinancialOverview | null;
  paymentSummary?: { depositStatus: string; paidPercentage: number; balanceDueDate: string | null } | null;
  notesLog?: BookingNoteItem[];
  notes?: BookingNoteItem[];
  linkedEvents?: EventItem[];
  timeline?: BookingTimelineItem[];
}

interface BookingEditForm {
  title: string;
  eventType: string;
  eventDate: string;
  venue: string;
  area: string;
  estimatedGuests: string;
  cateringPartner: string;
  setupDetails: string;
  notes: string;
  bookingPackage: string;
  agreedAmount: string;
  currency: string;
  paymentTerm: string;
  balanceDueDate: string;
  assignedCoordinatorId: string;
}

export function BookingsList({ base }: { base: "admin" | "staff" }) {
  const router = useRouter();
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("all");
  const [page, setPage] = useState(1);
  const s = useDebounced(search);
  const { data, loading, error, reload } = useApi<ListResponse<BookingItem>>("/bookings", { search: s, status, page, pageSize: 10 });

  return (<><PageHeader title="Bookings" sub="Confirmed and in-progress bookings across the studio." />
    <Card className="mb-6 flex flex-wrap gap-3 p-4">
      <input className="input max-w-sm flex-1" placeholder="Search bookings…" value={search} onChange={(e) => { setSearch(e.target.value); setPage(1); }} />
      <div className="w-56"><Select value={status} onChange={(v) => { setStatus(v); setPage(1); }} options={[{ v: "all", l: "All statuses" }, ...enumOpts(BOOKING_STATUSES)]} /></div>
    </Card>
    <Card><State loading={loading && !data} error={error} reload={reload}><Table rows={items(data)} onRow={(b) => router.push(`/${base}/bookings/${b.id}`)} empty="No bookings found" cols={[
      { h: "Booking", r: (b) => <><b>{b.title}</b><span className="block text-xs text-neutral-500">{b.bookingCode}</span></> },
      { h: "Client", r: (b) => b.clientName },
      { h: "Event type", r: (b) => b.eventType },
      { h: "Event date", r: (b) => fmtDate(b.eventDate) },
      { h: "Venue", r: (b) => b.venue },
      { h: "Status", r: (b) => <Badge v={b.status} /> },
    ]} /><Pager meta={data?.meta} onPage={setPage} /></State></Card></>);
}

export function BookingDetail({ base }: { base: "admin" | "staff" }) {
  const { id } = useParams<{ id: string }>();
  const toast = useToast();
  const { data, loading, error, reload } = useApi<BookingDetailResponse>(`/bookings/${id}`);
  const b = data?.booking;
  const fo = data?.financialOverview;
  const ps = data?.paymentSummary;
  const notesLog = data?.notesLog ?? [];
  const linkedEvents = data?.linkedEvents ?? [];
  const [stOverride, setStOverride] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const [nt, setNt] = useState("");
  const [busy, setBusy] = useState(false);

  const st = stOverride ?? b?.status ?? "";
  const allowedTransitions = b?.status
    ? [b.status, ...((base === "admin" ? ADMIN_BOOKING_TRANSITIONS : COORDINATOR_BOOKING_TRANSITIONS)[b.status] ?? [])]
    : [...BOOKING_STATUSES];

  async function updateStatus() {
    setBusy(true);
    try {
      await api(`/bookings/${id}/status`, { method: "PATCH", body: { status: st, ...(note.trim() ? { note: note.trim() } : {}) } });
      toast.show("Status updated");
      setNote("");
      setStOverride(null);
      reload();
    } catch (e: unknown) {
      toast.show(errMsg(e), "err");
    } finally {
      setBusy(false);
    }
  }

  async function addNote() {
    if (nt.trim().length < 2) {
      toast.show("Enter at least 2 characters for the note", "err");
      return;
    }
    try {
      await api(`/bookings/${id}/notes`, { method: "POST", body: { title: "Booking note", body: nt.trim() } });
      setNt("");
      toast.show("Note added");
      reload();
    } catch (e: unknown) {
      toast.show(errMsg(e), "err");
    }
  }

  async function toggleReadiness(idx: number) {
    if (!Array.isArray(b?.readinessChecklist)) return;
    const next = b.readinessChecklist.map((item, i) => (i === idx ? { ...item, done: !item.done } : item));
    try {
      await api(`/bookings/${id}/readiness`, { method: "PATCH", body: { items: next } });
      toast.show("Checklist updated");
      reload();
    } catch (e: unknown) {
      toast.show(errMsg(e), "err");
    }
  }

  return (<State loading={loading && !data} error={error} reload={reload}>{b && data && <>
    <PageHeader back="Back to Bookings" backHref={`/${base}/bookings`} title={b.title} badge={<Badge v={b.status} />} sub={`${b.bookingCode} · Linked client: ${data.client?.fullName ?? b.clientName} · Event date: ${fmtDate(b.eventDate)}`}
      actions={base === "admin" && <Link href={`/admin/bookings/${id}/edit`} className="btn-primary">Edit Booking</Link>} />
    {fo && <div className="mb-6 grid gap-4 sm:grid-cols-3"><Stat title="Agreed amount" value={fmtMoney(fo.agreedAmount, fo.currency)} /><Stat title="Deposit received" tone="green" value={fmtMoney(fo.totalPaid ?? fo.netPaid, fo.currency)} /><Stat title="Outstanding balance" tone="rose" value={fmtMoney(fo.outstandingBalance ?? fo.remainingBalance, fo.currency)} /></div>}
    {!fo && ps && <div className="mb-6 grid gap-4 sm:grid-cols-3"><Stat title="Payment status" value={label(ps.depositStatus)} /><Stat title="Settled" tone="green" value={`${ps.paidPercentage}%`} /><Stat title="Balance due date" value={fmtDate(ps.balanceDueDate)} /></div>}
    <div className="grid gap-6 lg:grid-cols-3"><div className="space-y-6 lg:col-span-2">
      <Card><CardHeader title="Client information" right={<Link className="text-xs text-rose-deep" href={`/${base}/clients/${data.client?.id ?? b.clientId}`}>View client profile</Link>} /><div className="grid gap-3 p-5 sm:grid-cols-3"><KV k="Client" v={data.client?.fullName} /><KV k="Email" v={data.client?.email} /><KV k="Phone" v={data.client?.phone} /></div></Card>
      <Card><CardHeader title="Event schedule & scope" /><div className="grid gap-3 p-5 sm:grid-cols-3"><KV k="Event type" v={b.eventType} /><KV k="Event date" v={fmtDate(b.eventDate)} /><KV k="Venue" v={b.venue} /><KV k="Guests" v={b.estimatedGuests} /><KV k="Package" v={b.bookingPackage} /><KV k="Catering partner" v={b.cateringPartner} /></div>{b.setupDetails && <p className="mx-5 mb-5 rounded-xl bg-sand/50 p-4 text-sm">{b.setupDetails}</p>}</Card>
      {Array.isArray(b.readinessChecklist) && b.readinessChecklist.length > 0 && <Card><CardHeader title="Readiness checklist" /><ul className="space-y-2 p-5 text-sm">{b.readinessChecklist.map((item, idx) => <li key={item.id ?? idx}><label className="flex cursor-pointer items-center gap-2"><input type="checkbox" checked={Boolean(item.done)} onChange={() => toggleReadiness(idx)} /><span className={item.done ? "line-through text-neutral-400" : ""}>{item.label}</span></label></li>)}</ul></Card>}
      <Card><CardHeader title="Linked events" right={<Badge text={`${linkedEvents.length}`} />} /><Table rows={linkedEvents} empty="No events created from this booking yet" cols={[{ h: "Event", r: (e) => <Link className="font-medium hover:text-rose-deep" href={`/${base}/events/${e.id}`}>{e.title}</Link> }, { h: "Date", r: (e) => fmtDate(e.eventDate) }, { h: "Venue", r: (e) => e.venue }, { h: "Status", r: (e) => <Badge v={e.status} /> }]} /></Card>
      <Card><CardHeader title="Notes" /><div className="space-y-3 p-5">{b.notes && <p className="rounded-xl bg-sand/50 p-4 text-sm">{b.notes}</p>}{notesLog.map((n) => <div key={n.id} className="rounded-xl bg-sand/50 p-4 text-sm"><p className="font-medium">{n.title}</p><p>{n.body}</p><p className="mt-1 text-[11px] text-neutral-500">{n.authorName || "Staff"} · {fmtDate(n.createdAt)}</p></div>)}
        <div className="flex gap-2"><input className="input" placeholder="Add a note…" value={nt} onChange={(e) => setNt(e.target.value)} /><button className="btn-ghost" onClick={addNote}>Add note</button></div></div></Card></div>
      <div className="space-y-6"><Card><CardHeader title="Manage progress stage" right={<Badge v={b.status} />} /><div className="space-y-3 p-5"><Field label="Status"><Select value={st} onChange={setStOverride} options={enumOpts(allowedTransitions)} /></Field><Field label="Update note (optional)"><input className="input" value={note} onChange={(e) => setNote(e.target.value)} /></Field><button className="btn-primary w-full" disabled={busy || st === b.status} onClick={updateStatus}><RefreshCw size={14} />Update status</button></div></Card>
        <Card><CardHeader title="Booking timeline" /><Timeline rows={(data.timeline || []).map((t) => ({ title: t.title, sub: t.description, at: `${fmtDate(t.createdAt)}${t.actorName ? " · " + t.actorName : ""}` }))} /></Card></div></div>{toast.node}</>}</State>);
}

function BookingEditInner({ id, b, fo, staff }: { id: string; b: BookingItem; fo: FinancialOverview | null | undefined; staff: StaffItem[] }) {
  const router = useRouter();
  const toast = useToast();
  const [f, setF] = useState<BookingEditForm>({
    title: b.title,
    eventType: b.eventType,
    eventDate: (b.eventDate ?? "").slice(0, 10),
    venue: b.venue ?? "",
    area: b.area ?? "",
    estimatedGuests: b.estimatedGuests !== null && b.estimatedGuests !== undefined ? String(b.estimatedGuests) : "",
    cateringPartner: b.cateringPartner ?? "",
    setupDetails: b.setupDetails ?? "",
    notes: b.notes ?? "",
    bookingPackage: b.bookingPackage ?? "",
    agreedAmount: fo?.agreedAmount ?? "",
    currency: fo?.currency ?? "USD",
    paymentTerm: b.paymentTerm ?? "",
    balanceDueDate: (b.balanceDueDate ?? "").slice(0, 10),
    assignedCoordinatorId: b.assignedCoordinatorId ?? "",
  });
  const [busy, setBusy] = useState(false);

  const set = (k: keyof BookingEditForm) => (e: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setF({ ...f, [k]: e.target.value });

  async function save() {
    setBusy(true);
    try {
      await api(`/bookings/${id}`, {
        method: "PATCH",
        body: {
          title: f.title,
          eventType: f.eventType,
          eventDate: f.eventDate ? f.eventDate : null,
          venue: f.venue.trim() ? f.venue.trim() : null,
          area: f.area.trim() ? f.area.trim() : null,
          estimatedGuests: f.estimatedGuests === "" ? null : Number(f.estimatedGuests),
          cateringPartner: f.cateringPartner.trim() ? f.cateringPartner.trim() : null,
          setupDetails: f.setupDetails.trim() ? f.setupDetails.trim() : null,
          notes: f.notes.trim() ? f.notes.trim() : null,
          bookingPackage: f.bookingPackage.trim() ? f.bookingPackage.trim() : null,
          ...(f.agreedAmount !== "" ? { agreedAmount: Number(f.agreedAmount) } : {}),
          currency: f.currency,
          paymentTerm: f.paymentTerm.trim() ? f.paymentTerm.trim() : null,
          balanceDueDate: f.balanceDueDate ? f.balanceDueDate : null,
          assignedCoordinatorId: f.assignedCoordinatorId ? f.assignedCoordinatorId : null,
          expected_updated_at: b.updatedAt,
        },
      });
      toast.show("Changes saved");
      router.push(`/admin/bookings/${id}`);
    } catch (e: unknown) {
      toast.show(errMsg(e), "err");
    } finally {
      setBusy(false);
    }
  }

  return (<>
    <PageHeader back="Back to booking" backHref={`/admin/bookings/${id}`} title="Edit Booking" badge={<Badge v={b.status} />} sub={`Update booking information for ${b.bookingCode}.`} />
    <Card className="max-w-3xl"><CardHeader title="Booking form" /><div className="grid gap-4 p-5 sm:grid-cols-2">
      <div className="sm:col-span-2"><Field label="Title"><input className="input" value={f.title} onChange={set("title")} /></Field></div>
      <Field label="Event type"><input className="input" value={f.eventType} onChange={set("eventType")} /></Field>
      <Field label="Event date"><input type="date" className="input" value={f.eventDate} onChange={set("eventDate")} /></Field>
      <Field label="Venue"><input className="input" value={f.venue} onChange={set("venue")} /></Field>
      <Field label="Area"><input className="input" value={f.area} onChange={set("area")} /></Field>
      <Field label="Estimated guests"><input className="input" inputMode="numeric" value={f.estimatedGuests} onChange={set("estimatedGuests")} /></Field>
      <Field label="Package"><input className="input" value={f.bookingPackage} onChange={set("bookingPackage")} /></Field>
      <Field label="Catering partner"><input className="input" value={f.cateringPartner} onChange={set("cateringPartner")} /></Field>
      <Field label="Assigned coordinator"><Select value={f.assignedCoordinatorId} onChange={(v) => setF({ ...f, assignedCoordinatorId: v })} placeholder="Unassigned" options={staff.map((s) => ({ v: s.id, l: s.fullName }))} /></Field>
      <Field label="Agreed amount"><input className="input" inputMode="decimal" value={f.agreedAmount} onChange={set("agreedAmount")} /></Field>
      <Field label="Currency"><Select value={f.currency} onChange={(v) => setF({ ...f, currency: v })} options={["USD", "PKR", "GBP"].map((v) => ({ v, l: v }))} /></Field>
      <Field label="Payment term"><input className="input" value={f.paymentTerm} onChange={set("paymentTerm")} /></Field>
      <Field label="Balance due date"><input type="date" className="input" value={f.balanceDueDate} onChange={set("balanceDueDate")} /></Field>
      <div className="sm:col-span-2"><Field label="Booking & setup details"><textarea className="input min-h-[96px]" value={f.setupDetails} onChange={set("setupDetails")} /></Field></div>
      <div className="sm:col-span-2"><Field label="Notes"><textarea className="input min-h-[80px]" value={f.notes} onChange={set("notes")} /></Field></div>
    </div>
    <div className="flex justify-end gap-3 border-t border-line p-5"><button className="btn-ghost" onClick={() => router.back()}>Cancel</button><button className="btn-primary" disabled={busy} onClick={save}>{busy ? "Saving…" : "Save Changes"}</button></div></Card>
    {toast.node}
  </>);
}

export function BookingEdit() {
  const { id } = useParams<{ id: string }>();
  const { data, loading, error } = useApi<BookingDetailResponse>(`/bookings/${id}`);
  const b = data?.booking;
  const fo = data?.financialOverview;
  const staff = items(useApi<ListResponse<StaffItem>>("/staff", { status: "active", pageSize: 100 }).data);

  return (
    <State loading={loading} error={error}>
      {b && <BookingEditInner key={`${b.id}:${b.updatedAt}:${fo?.agreedAmount ?? ""}`} id={id} b={b} fo={fo} staff={staff} />}
    </State>
  );
}
