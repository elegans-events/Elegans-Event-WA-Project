"use client";
import Link from "next/link";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { useState, type ChangeEvent } from "react";
import { Plus } from "lucide-react";
import { api, ApiError, errMsg } from "@/lib/api";
import { useApi, useDebounced, items } from "@/lib/hooks";
import type { BookingItem, ClientItem, EnquiryItem, EventItem, FinancialOverview, PageMeta } from "@/lib/types";
import { Avatar, Badge, Card, CardHeader, Field, KV, PageHeader, Pager, Select, State, Stat, Table, useToast } from "@/components/DashboardUi";
import { fmtDate, fmtMoney, label } from "@/lib/utils";
import { PhoneInput } from "@/components/FormControls";

interface ClientsListResponse {
  items: ClientItem[];
  meta: PageMeta;
  kpis?: { totalClients: number; activeBookingClients: number; repeatVipClients: number };
}

interface ClientDetailResponse {
  client: ClientItem;
  financialOverview: FinancialOverview | null;
  paymentSummary: { depositStatus: string; paidPercentage: number; balanceDueDate: string | null } | null;
  paymentHistory: { id: string; receiptCode: string; bookingTitle: string; paymentDate: string; method: string; amount: string; currency: string }[];
  relatedEnquiries: EnquiryItem[];
  relatedBookings: BookingItem[];
  relatedEvents: EventItem[];
}

export function ClientsList({ base }: { base: "admin" | "staff" }) {
  const sp = useSearchParams(); const router = useRouter();
  const [search, setSearch] = useState(sp.get("search") || ""); const [filter, setFilter] = useState("all"); const [page, setPage] = useState(1);
  const s = useDebounced(search);
  const { data, loading, error, reload } = useApi<ClientsListResponse>("/clients", { search: s, bookingFilter: filter, page, pageSize: 10 });
  const k = data?.kpis;
  return (<><PageHeader title="Clients" sub={base === "admin" ? "Manage client profiles, contact records, and event booking histories in one place." : "Client profiles linked to your assigned events and coordination schedule."}
    actions={base === "admin" && <Link href="/admin/clients/new" className="btn-primary"><Plus size={15} />Add Client</Link>} />
    <div className="mb-6 grid gap-4 sm:grid-cols-3"><Stat title="Total Clients" value={k?.totalClients ?? "—"} /><Stat title="Active Booking Clients" value={k?.activeBookingClients ?? "—"} /><Stat title="Repeat / VIP Clients" value={k?.repeatVipClients ?? "—"} /></div>
    <Card className="mb-6 flex flex-wrap gap-3 p-4"><input className="input max-w-sm flex-1" placeholder="Search by client name, email, or phone…" value={search} onChange={(e) => { setSearch(e.target.value); setPage(1); }} />
      <div className="w-56"><Select value={filter} onChange={(v) => { setFilter(v); setPage(1); }} options={[{ v: "all", l: "Bookings: All Clients" }, { v: "with_bookings", l: "With bookings" }, { v: "no_bookings", l: "No bookings yet" }, { v: "vip", l: "Repeat / VIP" }]} /></div></Card>
    <Card><CardHeader title="Client directory" right={<span className="text-xs text-neutral-500">Sorted by recently added</span>} />
      <State loading={loading && !data} error={error} reload={reload}><Table rows={items(data)} onRow={(c) => router.push(`/${base}/clients/${c.id}`)} empty="No clients match your search" cols={[
        { h: "Client", r: (c) => <div className="flex items-center gap-3"><Avatar name={c.fullName} /><div><p className="font-medium">{c.fullName}{c.isVip && <Badge text="VIP" className="ml-2" />}</p><p className="text-xs text-neutral-500">{c.clientCode}{c.latestBookingTitle ? ` · ${c.latestBookingTitle}` : ""}</p></div></div> },
        { h: "Email", r: (c) => c.email }, { h: "Phone", r: (c) => c.phone }, { h: "Address", r: (c) => <span className="line-clamp-1 max-w-[220px]">{c.address || c.area || "—"}</span> },
        { h: "Bookings", r: (c) => <Badge v={c.relatedBookingsCount > 0 ? "confirmed" : "pending"} text={`${c.relatedBookingsCount} booking${c.relatedBookingsCount === 1 ? "" : "s"}`} /> }]} />
        <Pager meta={data?.meta} onPage={setPage} /></State></Card></>);
}

function ClientFormInner({ id, existing }: { id?: string; existing?: ClientDetailResponse | null }) {
  const router = useRouter(); const toast = useToast();
  const c = existing?.client;
  const [f, setF] = useState({
    fullName: c?.fullName ?? "",
    email: c?.email ?? "",
    phone: c?.phone ?? "",
    address: c?.address ?? "",
    area: c?.area ?? "",
    notes: c?.notes ?? "",
    isVip: Boolean(c?.isVip),
  });
  const [err, setErr] = useState<Record<string, string[]>>({}); const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof f) => (e: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
    setF((prev) => ({ ...prev, [k]: e.target instanceof HTMLInputElement && e.target.type === "checkbox" ? e.target.checked : e.target.value }));
  async function save() {
    setBusy(true); setErr({});
    try {
      const body = id
        ? { ...f, address: f.address || null, area: f.area || null, notes: f.notes || null }
        : {
            fullName: f.fullName.trim(),
            email: f.email.trim(),
            phone: f.phone.trim(),
            isVip: Boolean(f.isVip),
            ...(f.address.trim() ? { address: f.address.trim() } : {}),
            ...(f.area.trim() ? { area: f.area.trim() } : {}),
            ...(f.notes.trim() ? { notes: f.notes.trim() } : {}),
          };
      const r = id ? await api<ClientItem>(`/clients/${id}`, { method: "PATCH", body: { ...body, expected_updated_at: c?.updatedAt } }) : await api<ClientItem>("/clients", { method: "POST", body });
      toast.show(id ? "Changes saved" : "Client created"); router.push(`/admin/clients/${r.id ?? id}`);
    } catch (e: unknown) {
      if (e instanceof ApiError) { setErr(e.fieldErrors || {}); toast.show(e.message, "err"); }
      else toast.show(errMsg(e), "err");
    } finally { setBusy(false); }
  }
  const E = (k: string) => err[k]?.[0];
  return (<><div className="grid gap-6 lg:grid-cols-3">
    <Card className="lg:col-span-2"><CardHeader title="Client information" sub="All fields apart from notes are required." />
      <div className="grid gap-4 p-5 sm:grid-cols-2">
        <div className="sm:col-span-2"><Field label="Full name" error={E("fullName")}><input className="input" value={f.fullName} onChange={set("fullName")} placeholder="e.g. Zara & Bilal or Siddiqui Family" /></Field></div>
        <Field label="Email address" error={E("email")}><input className="input" type="email" value={f.email} onChange={set("email")} /></Field>
        <Field label="Phone number" error={E("phone")}><input className="input" value={f.phone} onChange={set("phone")} placeholder="+92 300 1234567" /></Field>
        <Field label="Address" error={E("address")}><input className="input" value={f.address} onChange={set("address")} /></Field>
        <Field label="Area" error={E("area")}><input className="input" value={f.area} onChange={set("area")} placeholder="e.g. DHA Phase 6" /></Field>
        <div className="sm:col-span-2"><Field label={`Notes (${f.notes.length}/400)`} error={E("notes")}><textarea className="input min-h-[96px]" maxLength={400} value={f.notes} onChange={set("notes")} /></Field></div>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={f.isVip} onChange={set("isVip")} /> Mark as VIP client</label></div>
      <div className="flex justify-end gap-3 border-t border-line p-5"><button className="btn-ghost" onClick={() => router.back()}>Cancel</button><button className="btn-dark" disabled={busy} onClick={save}>{busy ? "Saving…" : id ? "Save Changes" : "Save Client"}</button></div></Card>
    <div className="space-y-6"><Card><CardHeader title="Live record preview" /><div className="space-y-3 p-5 text-sm"><div className="flex items-center gap-3"><Avatar name={f.fullName} size={44} /><div><p className="font-semibold">{f.fullName || "New Client Name"}</p><p className="text-xs text-neutral-500">{f.email || "client@example.com"}</p></div></div>
      <KV k="Phone" v={f.phone || "—"} /><KV k="Address" v={f.address || f.area || "—"} /></div></Card>
      {id && (existing?.relatedBookings?.length ?? 0) > 0 && <Card><CardHeader title="Linked bookings" /><ul className="space-y-2 p-4">{existing?.relatedBookings.map((b) => <li key={b.id} className="flex items-center justify-between rounded-xl bg-sand/50 p-3 text-sm"><span>{b.title}<span className="block text-xs text-neutral-500">{fmtDate(b.eventDate)}</span></span><Badge v={b.status} /></li>)}</ul></Card>}</div></div>{toast.node}</>);
}

export function ClientForm({ id }: { id?: string }) {
  const existing = useApi<ClientDetailResponse>(id ? `/clients/${id}` : null);
  return (<><PageHeader back="Back to Clients" backHref="/admin/clients" title={id ? "Edit Client" : "Add New Client"} sub="Changes reflect across linked enquiries, bookings and events." />
    <State loading={Boolean(id && existing.loading)} error={existing.error} reload={existing.reload}>
      <ClientFormInner key={existing.data?.client?.id ?? "new"} id={id} existing={existing.data} />
    </State></>);
}

function ClientDetailInner({ base, id, d, reload }: { base: "admin" | "staff"; id: string; d: ClientDetailResponse; reload: () => void }) {
  const router = useRouter(); const toast = useToast();
  const c = d.client; const fo = d.financialOverview;
  const [notes, setNotes] = useState(c.notes ?? ""); const [busy, setBusy] = useState(false);
  async function saveNotes() { setBusy(true); try { await api(`/clients/${id}`, { method: "PATCH", body: { notes, expected_updated_at: c.updatedAt } }); toast.show("Notes saved"); reload(); } catch (e: unknown) { toast.show(errMsg(e), "err"); } finally { setBusy(false); } }
  async function remove() { if (!confirm("Delete this client? This cannot be undone if they have no active bookings.")) return; try { await api(`/clients/${id}`, { method: "DELETE" }); router.push("/admin/clients"); } catch (e: unknown) { toast.show(errMsg(e), "err"); } }
  return (<>
    <PageHeader back="Back to Clients" backHref={`/${base}/clients`} title={c.fullName} badge={<Badge text={c.clientCode} className="bg-sand text-neutral-600" />} sub={`Client since ${fmtDate(c.createdAt)}`}
      actions={base === "admin" && <><Link href={`/admin/clients/${id}/edit`} className="btn-primary">Edit Client</Link><button className="btn-danger" onClick={remove}>Delete</button></>} />
    <div className="grid gap-6 xl:grid-cols-3"><div className="space-y-6 xl:col-span-1">
      <Card><CardHeader title="Client information" /><div className="space-y-3 p-5"><KV k="Email" v={c.email} /><KV k="Phone" v={c.phone} /><KV k="Address" v={c.address || c.area} />
        <Field label="Coordination notes"><textarea className="input min-h-[100px]" value={notes} onChange={(e) => setNotes(e.target.value)} /></Field><button className="btn-primary w-full" disabled={busy || notes === (c.notes ?? "")} onClick={saveNotes}>Save notes</button></div></Card>
      {d.paymentSummary && <Card><CardHeader title="Payment information" right={<Badge text="View only" className="bg-sand text-neutral-600" />} /><div className="space-y-3 p-5"><KV k="Booking payment status" v={label(d.paymentSummary.depositStatus)} /><KV k="Paid" v={`${d.paymentSummary.paidPercentage}%`} /><KV k="Balance due date" v={fmtDate(d.paymentSummary.balanceDueDate)} /></div></Card>}</div>
      <div className="space-y-6 xl:col-span-2">
        {fo && <div className="grid gap-4 sm:grid-cols-3"><Stat title="Agreed amount" value={fmtMoney(fo.agreedAmount, fo.currency)} /><Stat title="Total paid" tone="green" value={fmtMoney(fo.totalPaid, fo.currency)} sub={`${fo.paidPercentage}% settled`} /><Stat title="Outstanding balance" tone="rose" value={fmtMoney(fo.outstandingBalance, fo.currency)} /></div>}
        {base === "admin" && <Card><CardHeader title="Payment history" right={<Badge text={`${d.paymentHistory.length} transactions`} />} /><Table rows={d.paymentHistory} empty="No payments recorded" cols={[{ h: "Receipt", r: (p) => p.receiptCode }, { h: "Booking", r: (p) => p.bookingTitle }, { h: "Date", r: (p) => fmtDate(p.paymentDate) }, { h: "Method", r: (p) => label(p.method) }, { h: "Amount", right: true, r: (p) => <b className="text-emerald-700">{fmtMoney(p.amount, p.currency)}</b> }]} /></Card>}
        <div className="grid gap-6 lg:grid-cols-2">
          <Card><CardHeader title="Related enquiries" /><Table rows={d.relatedEnquiries} empty="No enquiries" cols={[{ h: "Enquiry", r: (e) => <>{e.enquiryCode}<span className="block text-xs text-neutral-500">{e.eventType}</span></> }, { h: "Status", r: (e) => <Badge v={e.status} /> }]} /></Card>
          <Card><CardHeader title="Related bookings" /><Table rows={d.relatedBookings} empty="No bookings" onRow={(b) => router.push(`/${base}/bookings/${b.id}`)} cols={[{ h: "Booking", r: (b) => <>{b.title}<span className="block text-xs text-neutral-500">{b.bookingCode}</span></> }, { h: "Status", r: (b) => <Badge v={b.status} /> }]} /></Card></div>
        <Card><CardHeader title="Related events" /><Table rows={d.relatedEvents} empty="No events" onRow={(e) => router.push(`/${base}/events/${e.id}`)} cols={[{ h: "Event", r: (e) => e.title }, { h: "Date", r: (e) => fmtDate(e.eventDate) }, { h: "Venue", r: (e) => e.venue }, { h: "Guests", r: (e) => e.guestCount }, { h: "Status", r: (e) => <Badge v={e.status} /> }]} /></Card></div></div>{toast.node}</>);
}

export function ClientDetail({ base }: { base: "admin" | "staff" }) {
  const { id } = useParams<{ id: string }>();
  const { data: d, loading, error, reload } = useApi<ClientDetailResponse>(`/clients/${id}`);
  return (<State loading={loading && !d} error={error} reload={reload}>{d?.client && <ClientDetailInner key={d.client.id + d.client.updatedAt} base={base} id={id} d={d} reload={reload} />}</State>);
}
