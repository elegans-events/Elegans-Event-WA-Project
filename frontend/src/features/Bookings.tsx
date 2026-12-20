"use client";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { RefreshCw } from "lucide-react";
import { api, Row } from "@/lib/api";
import { useApi, useDebounced, items } from "@/lib/hooks";
import { Badge, Card, CardHeader, Field, KV, PageHeader, Pager, Select, State, Stat, Table, Timeline, enumOpts, useToast } from "@/components/DashboardUi";
import { BOOKING_STATUSES, fmtDate, fmtMoney, label } from "@/lib/utils";

export function BookingsList({ base }: { base: "admin" | "staff" }) {
  const router = useRouter(); const [search, setSearch] = useState(""); const [status, setStatus] = useState("all"); const [page, setPage] = useState(1); const s = useDebounced(search);
  const { data, loading, error, reload } = useApi<any>("/bookings", { search: s, status, page, pageSize: 10 }); useEffect(() => setPage(1), [s, status]);
  return (<><PageHeader title="Bookings" sub="Confirmed and in-progress bookings across the studio." />
    <Card className="mb-6 flex flex-wrap gap-3 p-4"><input className="input max-w-sm flex-1" placeholder="Search bookings…" value={search} onChange={(e) => setSearch(e.target.value)} /><div className="w-56"><Select value={status} onChange={setStatus} options={[{ v: "all", l: "All statuses" }, ...enumOpts(BOOKING_STATUSES)]} /></div></Card>
    <Card><State loading={loading && !data} error={error} reload={reload}><Table rows={items(data)} onRow={(b) => router.push(`/${base}/bookings/${b.id}`)} empty="No bookings found" cols={[
      { h: "Booking", r: (b) => <><b>{b.title}</b><span className="block text-xs text-neutral-500">{b.bookingCode}</span></> }, { h: "Client", r: (b) => b.clientName }, { h: "Event type", r: (b) => b.eventType }, { h: "Event date", r: (b) => fmtDate(b.eventDate) }, { h: "Venue", r: (b) => b.venue }, { h: "Status", r: (b) => <Badge v={b.status} /> }]} /><Pager meta={data?.meta} onPage={setPage} /></State></Card></>);
}
export function BookingDetail({ base }: { base: "admin" | "staff" }) {
  const { id } = useParams<{ id: string }>(); const toast = useToast();
  const { data, loading, error, reload } = useApi<any>(`/bookings/${id}`);
  const b = data?.booking ?? data; const fo = data?.financialOverview; const [st, setSt] = useState(""); const [note, setNote] = useState(""); const [nt, setNt] = useState(""); const [busy, setBusy] = useState(false);
  useEffect(() => { if (b?.status) setSt(b.status); }, [b?.status]);
  async function updateStatus() { setBusy(true); try { await api(`/bookings/${id}/status`, { method: "PATCH", body: { status: st, note: note || undefined } }); toast.show("Status updated"); setNote(""); reload(); } catch (e: any) { toast.show(e.message, "err"); } finally { setBusy(false); } }
  async function addNote() { if (!nt.trim()) return; try { await api(`/bookings/${id}/notes`, { method: "POST", body: { title: "Booking note", body: nt } }); setNt(""); toast.show("Note added"); reload(); } catch (e: any) { toast.show(e.message, "err"); } }
  return (<State loading={loading && !data} error={error} reload={reload}>{b && <>
    <PageHeader back="Back to Bookings" backHref={`/${base}/bookings`} title={b.title} badge={<Badge v={b.status} />} sub={`${b.bookingCode} · Linked client: ${data.client?.fullName ?? b.clientName} · Event date: ${fmtDate(b.eventDate)}`}
      actions={base === "admin" && <Link href={`/admin/bookings/${id}/edit`} className="btn-primary">Edit Booking</Link>} />
    {fo && <div className="mb-6 grid gap-4 sm:grid-cols-3"><Stat title="Agreed amount" value={fmtMoney(fo.agreedAmount, fo.currency)} /><Stat title="Deposit received" tone="green" value={fmtMoney(fo.totalPaid ?? fo.netPaid, fo.currency)} /><Stat title="Outstanding balance" tone="rose" value={fmtMoney(fo.outstandingBalance ?? fo.remainingBalance, fo.currency)} /></div>}
    <div className="grid gap-6 lg:grid-cols-3"><div className="space-y-6 lg:col-span-2">
      <Card><CardHeader title="Client information" right={<Link className="text-xs text-rose-deep" href={`/${base}/clients/${data.client?.id ?? b.clientId}`}>View client profile</Link>} /><div className="grid gap-3 p-5 sm:grid-cols-3"><KV k="Client" v={data.client?.fullName} /><KV k="Email" v={data.client?.email} /><KV k="Phone" v={data.client?.phone} /></div></Card>
      <Card><CardHeader title="Event schedule & scope" /><div className="grid gap-3 p-5 sm:grid-cols-3"><KV k="Event type" v={b.eventType} /><KV k="Event date" v={fmtDate(b.eventDate)} /><KV k="Venue" v={b.venue} /><KV k="Guests" v={b.estimatedGuests} /><KV k="Package" v={b.bookingPackage} /><KV k="Catering partner" v={b.cateringPartner} /></div>{b.setupDetails && <p className="mx-5 mb-5 rounded-xl bg-sand/50 p-4 text-sm">{b.setupDetails}</p>}</Card>
      <Card><CardHeader title="Notes" /><div className="space-y-3 p-5">{b.notes && <p className="rounded-xl bg-sand/50 p-4 text-sm">{b.notes}</p>}{(data.notes || []).map((n: Row) => <div key={n.id} className="rounded-xl bg-sand/50 p-4 text-sm"><p className="font-medium">{n.title}</p><p>{n.body}</p><p className="mt-1 text-[11px] text-neutral-500">{n.authorName} · {fmtDate(n.createdAt)}</p></div>)}
        <div className="flex gap-2"><input className="input" placeholder="Add a note…" value={nt} onChange={(e) => setNt(e.target.value)} /><button className="btn-ghost" onClick={addNote}>Add note</button></div></div></Card></div>
      <div className="space-y-6"><Card><CardHeader title="Manage progress stage" right={<Badge v={b.status} />} /><div className="space-y-3 p-5"><Field label="Status"><Select value={st} onChange={setSt} options={enumOpts(BOOKING_STATUSES)} /></Field><Field label="Update note (optional)"><input className="input" value={note} onChange={(e) => setNote(e.target.value)} /></Field><button className="btn-primary w-full" disabled={busy || st === b.status} onClick={updateStatus}><RefreshCw size={14} />Update status</button></div></Card>
        <Card><CardHeader title="Booking timeline" /><Timeline rows={(data.timeline || []).map((t: Row) => ({ title: t.title, sub: t.description, at: `${fmtDate(t.createdAt)}${t.actorName ? " · " + t.actorName : ""}` }))} /></Card></div></div>{toast.node}</>}</State>);
}
export function BookingEdit() {
  const { id } = useParams<{ id: string }>(); const router = useRouter(); const toast = useToast();
  const { data, loading, error } = useApi<any>(`/bookings/${id}`); const b = data?.booking ?? data;
  const [f, setF] = useState<Row>({}); const [busy, setBusy] = useState(false);
  useEffect(() => { if (b) setF({ title: b.title, eventType: b.eventType, eventDate: b.eventDate, venue: b.venue ?? "", estimatedGuests: b.estimatedGuests ?? "", setupDetails: b.setupDetails ?? "", notes: b.notes ?? "", bookingPackage: b.bookingPackage ?? "" }); }, [b?.id]); // eslint-disable-line
  const set = (k: string) => (e: any) => setF({ ...f, [k]: e.target.value });
  async function save() { setBusy(true); try { await api(`/bookings/${id}`, { method: "PATCH", body: { ...f, estimatedGuests: f.estimatedGuests === "" ? null : Number(f.estimatedGuests), expected_updated_at: b.updatedAt } }); toast.show("Changes saved"); router.push(`/admin/bookings/${id}`); } catch (e: any) { toast.show(e.message, "err"); } finally { setBusy(false); } }
  return (<State loading={loading} error={error}>{b && <><PageHeader back="Back to booking" backHref={`/admin/bookings/${id}`} title="Edit Booking" badge={<Badge v={b.status} />} sub={`Update booking information for ${b.bookingCode}.`} />
    <Card className="max-w-3xl"><CardHeader title="Booking form" /><div className="grid gap-4 p-5 sm:grid-cols-2"><div className="sm:col-span-2"><Field label="Title"><input className="input" value={f.title ?? ""} onChange={set("title")} /></Field></div>
      <Field label="Event type"><input className="input" value={f.eventType ?? ""} onChange={set("eventType")} /></Field><Field label="Event date"><input type="date" className="input" value={f.eventDate ?? ""} onChange={set("eventDate")} /></Field>
      <Field label="Venue"><input className="input" value={f.venue ?? ""} onChange={set("venue")} /></Field><Field label="Estimated guests"><input className="input" inputMode="numeric" value={f.estimatedGuests ?? ""} onChange={set("estimatedGuests")} /></Field>
      <div className="sm:col-span-2"><Field label="Booking & setup details"><textarea className="input min-h-[96px]" value={f.setupDetails ?? ""} onChange={set("setupDetails")} /></Field></div><div className="sm:col-span-2"><Field label="Notes"><textarea className="input min-h-[80px]" value={f.notes ?? ""} onChange={set("notes")} /></Field></div></div>
      <div className="flex justify-end gap-3 border-t border-line p-5"><button className="btn-ghost" onClick={() => router.back()}>Cancel</button><button className="btn-primary" disabled={busy} onClick={save}>{busy ? "Saving…" : "Save Changes"}</button></div></Card>{toast.node}</>}</State>);
}
