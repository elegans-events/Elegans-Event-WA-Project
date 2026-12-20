"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Plus } from "lucide-react";
import { api, ApiError, Row } from "@/lib/api";
import { useApi, useDebounced, items } from "@/lib/hooks";
import { Avatar, Badge, Card, CardHeader, Field, KV, PageHeader, Pager, Pills, Select, State, Stat, Table, enumOpts, useToast } from "@/components/DashboardUi";
import { BOOKING_STATUSES, EVENT_TYPES, fmtDate, label } from "@/lib/utils";

const STAGES = ["new_enquiry","awaiting_response","proposal_sent","awaiting_deposit","confirmed","in_progress","completed","cancelled"];
export function EnquiriesList() {
  const router = useRouter(); const toast = useToast();
  const [status, setStatus] = useState("all"); const [search, setSearch] = useState(""); const [page, setPage] = useState(1); const s = useDebounced(search);
  const [convert, setConvert] = useState<Row | null>(null);
  const { data, loading, error, reload } = useApi<any>("/enquiries", { status, search: s, page, pageSize: 10 });
  useEffect(() => setPage(1), [status, s]);
  const rows = items(data); const total = data?.meta?.total ?? rows.length;
  async function setSt(e: Row, v: string) { try { await api(`/enquiries/${e.id}`, { method: "PATCH", body: { status: v, expected_updated_at: e.updatedAt } }); toast.show("Status updated"); reload(); } catch (x: any) { toast.show(x.message, "err"); } }
  return (<><PageHeader title="Enquiries & Bookings" sub="Track incoming client enquiries, active proposals, and event bookings across every stage." actions={<Link href="/admin/enquiries/new" className="btn-primary"><Plus size={15} />Create Enquiry</Link>} />
    <div className="mb-4 overflow-x-auto"><Pills value={status} onChange={setStatus} options={[{ v: "all", l: "All" }, ...STAGES.map((v) => ({ v, l: label(v) }))]} /></div>
    <div className="mb-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4"><Stat title="Total enquiries & bookings" value={total} /><Stat title="Open enquiries" value={data?.kpis?.openEnquiries ?? rows.filter((r) => ["new_enquiry", "awaiting_response", "proposal_sent"].includes(r.status)).length} /><Stat title="Confirmed & active" value={data?.kpis?.confirmedActive ?? rows.filter((r) => ["confirmed", "in_progress", "ready_for_setup"].includes(r.status)).length} /><Stat title="Awaiting deposit" value={data?.kpis?.awaitingDeposit ?? rows.filter((r) => r.status === "awaiting_deposit").length} /></div>
    <Card className="mb-6 p-4"><input className="input max-w-md" placeholder="Search by client name, email, or phone…" value={search} onChange={(e) => setSearch(e.target.value)} /></Card>
    <Card><CardHeader title="Enquiries & bookings register" /><State loading={loading && !data} error={error} reload={reload}>
      <Table rows={rows} empty="No enquiries found" cols={[
        { h: "Client", r: (e) => <div className="flex items-center gap-3"><Avatar name={e.clientName} size={30} /><div><p className="font-medium">{e.clientName}</p><p className="text-xs text-neutral-500">{e.bookingCode || e.enquiryCode}</p></div></div> },
        { h: "Event type", r: (e) => e.eventType }, { h: "Enquiry date", r: (e) => fmtDate(e.createdAt) },
        { h: "Event date", r: (e) => e.isDateTbd ? "TBD" : fmtDate(e.eventDate || e.preferredEventDate) },
        { h: "Status", r: (e) => <div className="w-44"><Select value={e.status} onChange={(v) => setSt(e, v)} options={enumOpts(BOOKING_STATUSES)} /></div> },
        { h: "Actions", right: true, r: (e) => <div className="flex justify-end gap-2">{e.bookingId ? <Link className="btn-ghost !py-1" href={`/admin/bookings/${e.bookingId}`}>View</Link> : <button className="btn-primary !py-1" onClick={() => setConvert(e)}>Convert</button>}</div> }]} />
      <Pager meta={data?.meta} onPage={setPage} /></State></Card>
    {convert && <ConvertModal e={convert} onClose={() => setConvert(null)} onDone={(id) => router.push(`/admin/bookings/${id}`)} />}{toast.node}</>);
}
function ConvertModal({ e, onClose, onDone }: { e: Row; onClose: () => void; onDone: (id: string) => void }) {
  const [f, setF] = useState<Row>({ title: `${e.eventType || "Event"} – ${e.clientName}`, eventDate: (e.preferredEventDate || e.eventDate || "").slice(0, 10), venue: "", agreedAmount: "", currency: "USD", estimatedGuests: "" });
  const [err, setErr] = useState(""); const [busy, setBusy] = useState(false);
  const set = (k: string) => (ev: any) => setF({ ...f, [k]: ev.target.value });
  async function go() { setBusy(true); setErr(""); try { const r = await api<Row>(`/enquiries/${e.id}/convert`, { method: "POST", body: { ...f, agreedAmount: String(f.agreedAmount), estimatedGuests: f.estimatedGuests ? Number(f.estimatedGuests) : undefined } }); onDone(r.bookingId); } catch (x: any) { setErr(x.message + (x.fieldErrors ? " — " + Object.keys(x.fieldErrors).join(", ") : "")); } finally { setBusy(false); } }
  return <div className="fixed inset-0 z-50 grid place-items-center bg-black/40 p-4"><Card className="w-full max-w-lg"><CardHeader title="Convert enquiry to booking" sub={e.enquiryCode} />
    <div className="grid gap-4 p-5 sm:grid-cols-2"><div className="sm:col-span-2"><Field label="Booking title"><input className="input" value={f.title} onChange={set("title")} /></Field></div>
      <Field label="Event date"><input type="date" className="input" value={f.eventDate} onChange={set("eventDate")} /></Field><Field label="Venue"><input className="input" value={f.venue} onChange={set("venue")} /></Field>
      <Field label="Agreed amount"><input className="input" inputMode="decimal" value={f.agreedAmount} onChange={set("agreedAmount")} /></Field><Field label="Currency"><Select value={f.currency} onChange={(v) => setF({ ...f, currency: v })} options={["USD", "PKR", "GBP"].map((v) => ({ v, l: v }))} /></Field>
      <Field label="Estimated guests"><input className="input" inputMode="numeric" value={f.estimatedGuests} onChange={set("estimatedGuests")} /></Field></div>
    {err && <p className="px-5 text-xs text-red-600">{err}</p>}<div className="flex justify-end gap-3 border-t border-line p-5"><button className="btn-ghost" onClick={onClose}>Cancel</button><button className="btn-primary" disabled={busy} onClick={go}>{busy ? "Converting…" : "Create booking"}</button></div></Card></div>;
}
export function EnquiryForm() {
  const router = useRouter(); const toast = useToast();
  const clients = useApi<any>("/clients", { pageSize: 100 }); const list = items(clients.data);
  const [f, setF] = useState<Row>({ clientId: "", eventType: "", preferredEventDate: "", isDateTbd: false, eventInformation: "", relevantNotes: "", initialStatus: "new_enquiry" });
  const [err, setErr] = useState<Record<string, string[]>>({}); const [busy, setBusy] = useState(false);
  const c = list.find((x) => x.id === f.clientId); const set = (k: string) => (e: any) => setF({ ...f, [k]: e.target.type === "checkbox" ? e.target.checked : e.target.value });
  async function save() { setBusy(true); setErr({}); try { await api("/enquiries", { method: "POST", body: { ...f, preferredEventDate: f.isDateTbd || !f.preferredEventDate ? null : f.preferredEventDate } }); toast.show("Enquiry saved"); router.push("/admin/enquiries"); } catch (e: any) { if (e instanceof ApiError) { setErr(e.fieldErrors || {}); toast.show(e.message, "err"); } } finally { setBusy(false); } }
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
        <Field label="Initial lifecycle status"><Select value={f.initialStatus} onChange={(v) => setF({ ...f, initialStatus: v })} options={enumOpts(STAGES)} /></Field></div>
        <div className="flex justify-end gap-3 border-t border-line p-5"><button className="btn-ghost" onClick={() => router.back()}>Cancel</button><button className="btn-primary" disabled={busy} onClick={save}>{busy ? "Saving…" : "Save Enquiry"}</button></div></Card></div>
      <Card className="h-fit"><CardHeader title="Booking lifecycle stages" /><div className="flex flex-wrap gap-2 p-5">{STAGES.map((s) => <Badge key={s} v={s} />)}</div></Card></div>{toast.node}</>);
}
