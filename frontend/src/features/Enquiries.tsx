"use client";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useMemo, useState, type ChangeEvent } from "react";
import { Plus, Trash2 } from "lucide-react";
import { api, ApiError, errMsg } from "@/lib/api";
import { useApi, useDebounced, items } from "@/lib/hooks";
import type { ClientItem, EnquiryItem, ListResponse, StaffItem } from "@/lib/types";
import { Avatar, Badge, Card, CardHeader, Field, KV, PageHeader, Pager, Pills, Select, State, Stat, Table, enumOpts, useToast } from "@/components/DashboardUi";
import { ADMIN_BOOKING_TRANSITIONS, BOOKING_STATUSES, EVENT_TYPES, fmtDate, label } from "@/lib/utils";

const STAGES = ["new_enquiry", "awaiting_response", "proposal_sent", "awaiting_deposit", "confirmed", "ready_for_setup", "in_progress", "completed", "cancelled"];

interface EnquiriesListResponse extends ListResponse<EnquiryItem> {
  statusCounts?: Record<string, number>;
}

interface ConvertForm {
  title: string;
  eventDate: string;
  venue: string;
  agreedAmount: string;
  currency: string;
  estimatedGuests: string;
  assignedCoordinatorId: string;
}

interface EnquiryEditForm {
  eventType: string;
  preferredEventDate: string;
  isDateTbd: boolean;
  eventInformation: string;
  relevantNotes: string;
  assignedCoordinatorId: string;
  status: string;
}

interface EnquiryCreateForm {
  clientId: string;
  eventType: string;
  preferredEventDate: string;
  isDateTbd: boolean;
  eventInformation: string;
  relevantNotes: string;
  assignedCoordinatorId: string;
  initialStatus: string;
}

export function EnquiriesList() {
  const router = useRouter();
  const toast = useToast();
  const [status, setStatus] = useState("all");
  const [source, setSource] = useState("all");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const s = useDebounced(search);
  const [convertId, setConvertId] = useState<string | null>(null);
  const { data, loading, error, reload } = useApi<EnquiriesListResponse>("/enquiries", { status, source, search: s, page, pageSize: 10 });
  const rows = items(data);
  const convertTarget = useMemo(() => rows.find((r) => r.id === convertId) ?? null, [rows, convertId]);
  const sc = data?.statusCounts ?? {};
  const totalAll = Object.values(sc).reduce((a, b) => a + Number(b || 0), 0) || (data?.meta?.total ?? rows.length);
  const openEnquiries = (sc.new_enquiry ?? 0) + (sc.awaiting_response ?? 0) + (sc.proposal_sent ?? 0);
  const confirmedActive = (sc.confirmed ?? 0) + (sc.ready_for_setup ?? 0) + (sc.in_progress ?? 0);
  const awaitingDeposit = sc.awaiting_deposit ?? 0;

  async function setSt(e: EnquiryItem, v: string) {
    try {
      await api(`/enquiries/${e.id}`, { method: "PATCH", body: { status: v, expected_updated_at: e.updatedAt } });
      toast.show("Status updated");
      reload();
    } catch (x: unknown) {
      toast.show(errMsg(x), "err");
    }
  }

  async function remove(e: EnquiryItem) {
    if (!confirm(`Archive unconverted enquiry ${e.enquiryCode}?`)) return;
    try {
      await api(`/enquiries/${e.id}`, { method: "DELETE" });
      toast.show("Enquiry archived");
      reload();
    } catch (x: unknown) {
      toast.show(errMsg(x), "err");
    }
  }

  return (<><PageHeader title="Enquiries & Bookings" sub="Track incoming client enquiries, active proposals, and event bookings across every stage." actions={<Link href="/admin/enquiries/new" className="btn-primary"><Plus size={15} />Create Enquiry</Link>} />
    <div className="mb-4 overflow-x-auto"><Pills value={status} onChange={(v) => { setStatus(v); setPage(1); }} options={[{ v: "all", l: "All" }, ...STAGES.map((v) => ({ v, l: label(v), n: sc[v] }))]} /></div>
    <div className="mb-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4"><Stat title="Total enquiries" value={totalAll} /><Stat title="Open enquiries" value={openEnquiries} /><Stat title="Confirmed & active" value={confirmedActive} /><Stat title="Awaiting deposit" value={awaitingDeposit} /></div>
    <Card className="mb-6 flex flex-wrap gap-3 p-4">
      <input className="input max-w-md flex-1" placeholder="Search by client name, email, code, or event…" value={search} onChange={(e) => { setSearch(e.target.value); setPage(1); }} />
      <div className="w-48"><Select value={source} onChange={(v) => { setSource(v); setPage(1); }} options={[{ v: "all", l: "All sources" }, { v: "public_web", l: "Public website" }, { v: "internal_portal", l: "Internal portal" }]} /></div>
    </Card>
    <Card><CardHeader title="Enquiries & bookings register" /><State loading={loading && !data} error={error} reload={reload}>
      <Table rows={rows} empty="No enquiries found" onRow={(e) => router.push(`/admin/enquiries/${e.id}`)} cols={[
        { h: "Client", r: (e) => <div className="flex items-center gap-3"><Avatar name={e.contactName} size={30} /><div><p className="font-medium">{e.contactName}</p><p className="text-xs text-neutral-500">{e.enquiryCode} · {e.contactEmail}</p></div></div> },
        { h: "Event type", r: (e) => <>{e.eventType}<span className="block text-[11px] text-neutral-400">{label(e.source)}</span></> },
        { h: "Enquiry date", r: (e) => fmtDate(e.createdAt) },
        { h: "Event date", r: (e) => (e.isDateTbd ? "TBD" : fmtDate(e.preferredEventDate)) },
        {
          h: "Status",
          r: (e) => {
            const targets = [e.status, ...(ADMIN_BOOKING_TRANSITIONS[e.status] ?? [])];
            return <div className="w-44" onClick={(ev) => ev.stopPropagation()}><Select value={e.status} onChange={(v) => setSt(e, v)} options={enumOpts(targets)} /></div>;
          },
        },
        {
          h: "Actions",
          right: true,
          r: (e) => <div className="flex justify-end gap-2" onClick={(ev) => ev.stopPropagation()}>
            <Link className="btn-ghost !py-1" href={`/admin/enquiries/${e.id}`}>Details</Link>
            {e.convertedBookingId ? <Link className="btn-ghost !py-1" href={`/admin/bookings/${e.convertedBookingId}`}>Booking</Link> : <>
              <button className="btn-primary !py-1" onClick={() => setConvertId(e.id)}>Convert</button>
              <button className="btn-danger !py-1" aria-label={`Archive ${e.enquiryCode}`} onClick={() => remove(e)}><Trash2 size={13} /></button>
            </>}
          </div>,
        },
      ]} />
      <Pager meta={data?.meta} onPage={setPage} /></State></Card>
    {convertTarget && <ConvertModal e={convertTarget} onClose={() => setConvertId(null)} onDone={(id) => router.push(`/admin/bookings/${id}`)} />}{toast.node}</>);
}

export function ConvertModal({ e, onClose, onDone }: { e: EnquiryItem; onClose: () => void; onDone: (id: string) => void }) {
  const staff = items(useApi<ListResponse<StaffItem>>("/staff", { status: "active", pageSize: 100 }).data);
  const [f, setF] = useState<ConvertForm>({
    title: `${e.eventType || "Event"} – ${e.contactName || "Client"}`,
    eventDate: (e.preferredEventDate || "").slice(0, 10),
    venue: "",
    agreedAmount: "0",
    currency: "USD",
    estimatedGuests: "",
    assignedCoordinatorId: e.assignedCoordinatorId ?? "",
  });
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);

  const set = (k: keyof ConvertForm) => (ev: ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: ev.target.value });

  async function go() {
    const amountNum = Number(f.agreedAmount || 0);
    if (!Number.isFinite(amountNum) || amountNum < 0) {
      setErr("Enter a valid non-negative agreed amount.");
      return;
    }
    setBusy(true);
    setErr("");
    try {
      const r = await api<{ bookingId: string }>(`/enquiries/${e.id}/convert`, {
        method: "POST",
        body: {
          title: f.title.trim(),
          currency: f.currency,
          agreedAmount: Math.round(amountNum * 100) / 100,
          ...(f.eventDate ? { eventDate: f.eventDate } : {}),
          ...(f.venue.trim() ? { venue: f.venue.trim() } : {}),
          ...(f.estimatedGuests !== "" ? { estimatedGuests: Number(f.estimatedGuests) } : {}),
          ...(f.assignedCoordinatorId ? { assignedCoordinatorId: f.assignedCoordinatorId } : {}),
        },
      });
      onDone(r.bookingId);
    } catch (x: unknown) {
      if (x instanceof ApiError) {
        setErr(x.message + (x.fieldErrors ? " — " + Object.keys(x.fieldErrors).join(", ") : ""));
      } else {
        setErr(errMsg(x));
      }
    } finally {
      setBusy(false);
    }
  }

  return <div className="fixed inset-0 z-50 grid place-items-center bg-black/40 p-4"><Card className="w-full max-w-lg"><CardHeader title="Convert enquiry to booking" sub={`${e.enquiryCode} · ${e.contactName}`} />
    <div className="grid gap-4 p-5 sm:grid-cols-2"><div className="sm:col-span-2"><Field label="Booking title"><input className="input" value={f.title} onChange={set("title")} /></Field></div>
      <Field label="Event date"><input type="date" className="input" value={f.eventDate} onChange={set("eventDate")} /></Field><Field label="Venue"><input className="input" value={f.venue} onChange={set("venue")} /></Field>
      <Field label="Agreed amount"><input className="input" inputMode="decimal" value={f.agreedAmount} onChange={set("agreedAmount")} /></Field><Field label="Currency"><Select value={f.currency} onChange={(v) => setF({ ...f, currency: v })} options={["USD", "PKR", "GBP"].map((v) => ({ v, l: v }))} /></Field>
      <Field label="Estimated guests"><input className="input" inputMode="numeric" value={f.estimatedGuests} onChange={set("estimatedGuests")} /></Field>
      <Field label="Assigned coordinator"><Select value={f.assignedCoordinatorId} onChange={(v) => setF({ ...f, assignedCoordinatorId: v })} placeholder="Unassigned" options={staff.map((s) => ({ v: s.id, l: s.fullName }))} /></Field></div>
    {err && <p className="px-5 text-xs text-red-600">{err}</p>}<div className="flex justify-end gap-3 border-t border-line p-5"><button className="btn-ghost" onClick={onClose}>Cancel</button><button className="btn-primary" disabled={busy} onClick={go}>{busy ? "Converting…" : "Create booking"}</button></div></Card></div>;
}

function EnquiryDetailInner({ e, staff, reload }: { e: EnquiryItem; staff: StaffItem[]; reload: () => void }) {
  const router = useRouter();
  const toast = useToast();
  const [f, setF] = useState<EnquiryEditForm>({
    eventType: e.eventType,
    preferredEventDate: (e.preferredEventDate || "").slice(0, 10),
    isDateTbd: Boolean(e.isDateTbd),
    eventInformation: e.eventInformation ?? "",
    relevantNotes: e.relevantNotes ?? "",
    assignedCoordinatorId: e.assignedCoordinatorId ?? "",
    status: e.status,
  });
  const [showConvert, setShowConvert] = useState(false);
  const [busy, setBusy] = useState(false);

  async function save() {
    setBusy(true);
    try {
      await api(`/enquiries/${e.id}`, {
        method: "PATCH",
        body: {
          eventType: f.eventType,
          isDateTbd: Boolean(f.isDateTbd),
          preferredEventDate: f.isDateTbd || !f.preferredEventDate ? null : f.preferredEventDate,
          eventInformation: f.eventInformation,
          relevantNotes: f.relevantNotes.trim() ? f.relevantNotes.trim() : null,
          assignedCoordinatorId: f.assignedCoordinatorId || null,
          status: f.status,
          expected_updated_at: e.updatedAt,
        },
      });
      toast.show("Enquiry updated");
      reload();
    } catch (x: unknown) {
      toast.show(errMsg(x), "err");
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (!confirm("Archive this enquiry?")) return;
    try {
      await api(`/enquiries/${e.id}`, { method: "DELETE" });
      router.push("/admin/enquiries");
    } catch (x: unknown) {
      toast.show(errMsg(x), "err");
    }
  }

  const targets = [e.status, ...(ADMIN_BOOKING_TRANSITIONS[e.status] ?? [])];

  return (<>
    <PageHeader back="Back to Enquiries" backHref="/admin/enquiries" title={`${e.contactName} · ${e.eventType}`} badge={<Badge v={e.status} />} sub={`${e.enquiryCode} · ${label(e.source)} · Received ${fmtDate(e.createdAt)}`}
      actions={e.convertedBookingId ? <Link href={`/admin/bookings/${e.convertedBookingId}`} className="btn-primary">Open Booking</Link> : <><button className="btn-primary" onClick={() => setShowConvert(true)}>Convert to Booking</button><button className="btn-danger" onClick={remove}><Trash2 size={14} />Archive</button></>} />
    <div className="grid gap-6 lg:grid-cols-3"><Card className="lg:col-span-2"><CardHeader title="Enquiry details" /><div className="grid gap-4 p-5 sm:grid-cols-2">
      <Field label="Event type"><Select value={f.eventType} onChange={(v) => setF({ ...f, eventType: v })} options={EVENT_TYPES.map((v) => ({ v, l: v }))} /></Field>
      <Field label="Status"><Select value={f.status} onChange={(v) => setF({ ...f, status: v })} options={enumOpts(targets.length > 0 ? targets : BOOKING_STATUSES)} /></Field>
      <Field label="Preferred event date"><input type="date" className="input" disabled={f.isDateTbd} value={f.preferredEventDate} onChange={(ev) => setF({ ...f, preferredEventDate: ev.target.value })} /><label className="mt-2 flex items-center gap-2 text-xs"><input type="checkbox" checked={f.isDateTbd} onChange={(ev) => setF({ ...f, isDateTbd: ev.target.checked })} /> TBD</label></Field>
      <Field label="Assigned coordinator"><Select value={f.assignedCoordinatorId} onChange={(v) => setF({ ...f, assignedCoordinatorId: v })} placeholder="Unassigned" options={staff.map((s) => ({ v: s.id, l: s.fullName }))} /></Field>
      <div className="sm:col-span-2"><Field label="Event information"><textarea className="input min-h-[100px]" value={f.eventInformation} onChange={(ev) => setF({ ...f, eventInformation: ev.target.value })} /></Field></div>
      <div className="sm:col-span-2"><Field label="Internal notes"><textarea className="input min-h-[80px]" value={f.relevantNotes} onChange={(ev) => setF({ ...f, relevantNotes: ev.target.value })} /></Field></div>
    </div><div className="flex justify-end border-t border-line p-5"><button className="btn-primary" disabled={busy} onClick={save}>{busy ? "Saving…" : "Save Changes"}</button></div></Card>
      <Card className="h-fit"><CardHeader title="Contact details" /><div className="space-y-3 p-5"><KV k="Contact name" v={e.contactName} /><KV k="Email" v={e.contactEmail} /><KV k="Phone" v={e.contactPhone} />{e.clientId && <Link href={`/admin/clients/${e.clientId}`} className="btn-ghost w-full">View Client Profile</Link>}</div></Card></div>
    {showConvert && <ConvertModal e={e} onClose={() => setShowConvert(false)} onDone={(bid) => router.push(`/admin/bookings/${bid}`)} />}{toast.node}
  </>);
}

export function EnquiryDetail() {
  const { id } = useParams<{ id: string }>();
  const { data, loading, error, reload } = useApi<EnquiriesListResponse>("/enquiries", { pageSize: 100 });
  const staff = items(useApi<ListResponse<StaffItem>>("/staff", { status: "active", pageSize: 100 }).data);
  const e = useMemo(() => items(data).find((x) => x.id === id) ?? null, [data, id]);

  return (
    <State loading={loading && !data} error={error} reload={reload}>
      {!e ? <PageHeader back="Back to Enquiries" backHref="/admin/enquiries" title="Enquiry not found" /> : <EnquiryDetailInner key={`${e.id}:${e.updatedAt}`} e={e} staff={staff} reload={reload} />}
    </State>
  );
}

export function EnquiryForm() {
  const router = useRouter();
  const toast = useToast();
  const clients = useApi<ListResponse<ClientItem>>("/clients", { pageSize: 100 });
  const list = items(clients.data);
  const staff = items(useApi<ListResponse<StaffItem>>("/staff", { status: "active", pageSize: 100 }).data);
  const [f, setF] = useState<EnquiryCreateForm>({ clientId: "", eventType: "", preferredEventDate: "", isDateTbd: false, eventInformation: "", relevantNotes: "", assignedCoordinatorId: "", initialStatus: "new_enquiry" });
  const [err, setErr] = useState<Record<string, string[]>>({});
  const [busy, setBusy] = useState(false);
  const c = list.find((x) => x.id === f.clientId);

  const set = (k: keyof EnquiryCreateForm) => (e: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    const val = e.target instanceof HTMLInputElement && e.target.type === "checkbox" ? e.target.checked : e.target.value;
    setF({ ...f, [k]: val });
  };

  async function save() {
    setBusy(true);
    setErr({});
    try {
      await api("/enquiries", {
        method: "POST",
        body: {
          clientId: f.clientId,
          eventType: f.eventType,
          isDateTbd: f.isDateTbd,
          ...(!f.isDateTbd && f.preferredEventDate ? { preferredEventDate: f.preferredEventDate } : {}),
          eventInformation: f.eventInformation.trim(),
          ...(f.relevantNotes.trim() ? { relevantNotes: f.relevantNotes.trim() } : {}),
          ...(f.assignedCoordinatorId ? { assignedCoordinatorId: f.assignedCoordinatorId } : {}),
          initialStatus: f.initialStatus,
        },
      });
      toast.show("Enquiry saved");
      router.push("/admin/enquiries");
    } catch (e: unknown) {
      if (e instanceof ApiError) {
        setErr(e.fieldErrors || {});
        toast.show(e.message, "err");
      } else {
        toast.show(errMsg(e), "err");
      }
    } finally {
      setBusy(false);
    }
  }

  const E = (k: string) => err[k]?.[0];
  return (<><PageHeader back="Back to Enquiries & Bookings" backHref="/admin/enquiries" title="Create Enquiry" sub="Record a new client enquiry linked to an existing client and manage its booking lifecycle." />
    <div className="grid gap-6 lg:grid-cols-3"><div className="space-y-6 lg:col-span-2">
      <Card><CardHeader title="Select existing client" /><div className="space-y-4 p-5"><Field label="Client" error={E("clientId")}><Select value={f.clientId} onChange={(v) => setF({ ...f, clientId: v })} placeholder="Select a client…" options={list.map((x) => ({ v: x.id, l: `${x.fullName} (${x.clientCode})` }))} /></Field>
        {c && <div className="grid gap-3 sm:grid-cols-2"><KV k="Email" v={c.email} /><KV k="Phone" v={c.phone} /></div>}</div></Card>
      <Card><CardHeader title="Event & enquiry details" /><div className="grid gap-4 p-5 sm:grid-cols-2">
        <Field label="Event type" error={E("eventType")}><Select value={f.eventType} onChange={(v) => setF({ ...f, eventType: v })} placeholder="Select event type…" options={EVENT_TYPES.map((v) => ({ v, l: v }))} /></Field>
        <Field label="Event date" error={E("preferredEventDate")}><input type="date" className="input" disabled={f.isDateTbd} value={f.preferredEventDate} onChange={set("preferredEventDate")} /><label className="mt-2 flex items-center gap-2 text-xs"><input type="checkbox" checked={f.isDateTbd} onChange={set("isDateTbd")} /> Not applicable / TBD</label></Field>
        <div className="sm:col-span-2"><Field label="Event information" error={E("eventInformation")}><textarea className="input min-h-[96px]" value={f.eventInformation} onChange={set("eventInformation")} placeholder="Occasion scope, venue preference, schedule details…" /></Field></div>
        <div className="sm:col-span-2"><Field label="Relevant notes" error={E("relevantNotes")}><textarea className="input min-h-[80px]" value={f.relevantNotes} onChange={set("relevantNotes")} /></Field></div>
        <Field label="Initial lifecycle status"><Select value={f.initialStatus} onChange={(v) => setF({ ...f, initialStatus: v })} options={enumOpts(STAGES)} /></Field>
        <Field label="Assign coordinator (optional)"><Select value={f.assignedCoordinatorId} onChange={(v) => setF({ ...f, assignedCoordinatorId: v })} placeholder="Unassigned" options={staff.map((s) => ({ v: s.id, l: s.fullName }))} /></Field></div>
        <div className="flex justify-end gap-3 border-t border-line p-5"><button className="btn-ghost" onClick={() => router.back()}>Cancel</button><button className="btn-primary" disabled={busy} onClick={save}>{busy ? "Saving…" : "Save Enquiry"}</button></div></Card></div>
      <Card className="h-fit"><CardHeader title="Booking lifecycle stages" /><div className="flex flex-wrap gap-2 p-5">{STAGES.map((s) => <Badge key={s} v={s} />)}</div></Card></div>{toast.node}</>);
}
