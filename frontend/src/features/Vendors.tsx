"use client";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Plus } from "lucide-react";
import { api, Row } from "@/lib/api";
import { useApi, useDebounced, items } from "@/lib/hooks";
import { Badge, Card, CardHeader, Field, KV, PageHeader, Pager, Select, State, Table, enumOpts, useToast } from "@/components/DashboardUi";
import { VENDOR_CATEGORIES, fmtDate, label } from "@/lib/utils";
import { PhoneInput } from "@/components/FormControls";

export function VendorsList() {
  const router = useRouter(); const [sv, setSv] = useState(""); const [sc, setSc] = useState(""); const [cat, setCat] = useState("all"); const [page, setPage] = useState(1); const a = useDebounced(sv), b = useDebounced(sc);
  const { data, loading, error, reload } = useApi<any>("/vendors", { searchVendor: a, searchContact: b, serviceCategory: cat, page, pageSize: 10 }); useEffect(() => setPage(1), [a, b, cat]);
  return (<><PageHeader title="Vendors" sub="Directory of registered event vendors and partners." actions={<Link href="/admin/vendors/new" className="btn-primary"><Plus size={15} />Add Vendor</Link>} />
    <Card className="mb-6 grid gap-3 p-4 sm:grid-cols-3"><Field label="Search vendor name"><input className="input" value={sv} onChange={(e) => setSv(e.target.value)} /></Field><Field label="Search contact person"><input className="input" value={sc} onChange={(e) => setSc(e.target.value)} /></Field><Field label="Service category"><Select value={cat} onChange={setCat} options={[{ v: "all", l: "All service categories" }, ...enumOpts(VENDOR_CATEGORIES)]} /></Field></Card>
    <Card><CardHeader title="Vendor directory" sub={`Showing ${data?.meta?.total ?? 0} registered vendors`} /><State loading={loading && !data} error={error} reload={reload}><Table rows={items(data)} empty="No vendors found" onRow={(v) => router.push(`/admin/vendors/${v.id}`)} cols={[
      { h: "Vendor", r: (v) => <b>{v.businessName}</b> }, { h: "Contact", r: (v) => v.contactPerson }, { h: "Phone", r: (v) => v.phone }, { h: "Email", r: (v) => v.email }, { h: "Category", r: (v) => <Badge text={label(v.serviceCategory)} /> }, { h: "Address", r: (v) => <span className="line-clamp-1 max-w-[200px]">{v.address}</span> }]} /><Pager meta={data?.meta} onPage={setPage} /></State></Card></>);
}
export function VendorDetail() {
  const { id } = useParams<{ id: string }>(); const toast = useToast(); const { data, loading, error, reload } = useApi<any>(`/vendors/${id}`); const v = data?.vendor ?? data;
  const events = items(useApi<any>("/events", { pageSize: 100 }).data); const linked: Row[] = data?.events ?? data?.associatedEvents ?? []; const [pick, setPick] = useState(""); const [notes, setNotes] = useState("");
  useEffect(() => { if (v) setNotes(v.notes ?? ""); }, [v?.id]); // eslint-disable-line
  const router = useRouter();
  async function link() { try { await api(`/vendors/${id}/events`, { method: "POST", body: { eventId: pick } }); setPick(""); toast.show("Vendor associated"); reload(); } catch (e: any) { toast.show(e.message, "err"); } }
  async function saveNotes() { try { await api(`/vendors/${id}`, { method: "PATCH", body: { notes, expected_updated_at: v.updatedAt } }); toast.show("Notes saved"); reload(); } catch (e: any) { toast.show(e.message, "err"); } }
  async function del() { if (!confirm("Delete this vendor?")) return; try { await api(`/vendors/${id}`, { method: "DELETE" }); router.push("/admin/vendors"); } catch (e: any) { toast.show(e.message, "err"); } }
  return (<State loading={loading && !data} error={error} reload={reload}>{v && <><PageHeader back="Back to Vendors" backHref="/admin/vendors" title={v.businessName} badge={<Badge text={label(v.serviceCategory)} />} sub={v.vendorCode ? `Vendor ID: ${v.vendorCode}` : undefined} actions={<><Link href={`/admin/vendors/${id}/edit`} className="btn-primary">Edit Vendor</Link><button className="btn-danger" onClick={del}>Delete</button></>} />
    <div className="grid gap-6 lg:grid-cols-2"><div className="space-y-6"><Card><CardHeader title="Contact information" /><div className="space-y-3 p-5"><KV k="Contact person" v={v.contactPerson} /><KV k="Phone" v={v.phone} /><KV k="Email" v={v.email} /><KV k="Address" v={v.address} /></div></Card>
      <Card><CardHeader title="Service information" /><div className="space-y-3 p-5"><KV k="Service category" v={label(v.serviceCategory)} /><KV k="Specialties" v={v.specialties} /></div></Card></div>
      <div className="space-y-6"><Card><CardHeader title="Vendor-related notes" /><div className="space-y-3 p-5"><textarea className="input min-h-[110px]" value={notes} onChange={(e) => setNotes(e.target.value)} /><button className="btn-ghost" onClick={saveNotes}>Save notes</button></div></Card>
        <Card><CardHeader title="Associated events" right={<Badge text={`${linked.length} associated`} />} /><div className="space-y-3 p-5"><div className="flex gap-2"><Select value={pick} onChange={setPick} placeholder="Select an event…" options={events.map((e) => ({ v: e.id, l: `${e.title} (${fmtDate(e.eventDate)})` }))} /><button className="btn-primary" disabled={!pick} onClick={link}>Associate</button></div>
          {linked.map((e) => <Link key={e.eventId ?? e.id} href={`/admin/events/${e.eventId ?? e.id}`} className="flex items-center justify-between rounded-xl bg-sand/50 p-3 text-sm"><span><b>{e.title}</b><span className="block text-xs text-neutral-500">{fmtDate(e.eventDate)} · {e.venue}</span></span><Badge v={e.vendorLinkStatus ?? e.eventStatus ?? e.status} /></Link>)}</div></Card></div></div>{toast.node}</>}</State>);
}
export function VendorForm({ id }: { id?: string }) {
  const router = useRouter(); const toast = useToast(); const ex = useApi<any>(id ? `/vendors/${id}` : null); const v = ex.data?.vendor ?? ex.data;
  const [f, setF] = useState<Row>({ businessName: "", contactPerson: "", phone: "", email: "", serviceCategory: "catering_food", address: "", notes: "", specialties: "" }); const [err, setErr] = useState<Record<string, string[]>>({}); const [busy, setBusy] = useState(false);
  useEffect(() => { if (v?.id) setF({ businessName: v.businessName, contactPerson: v.contactPerson, phone: v.phone ?? "", email: v.email ?? "", serviceCategory: v.serviceCategory, address: v.address ?? "", notes: v.notes ?? "", specialties: v.specialties ?? "" }); }, [v?.id]); // eslint-disable-line
  const set = (k: string) => (e: any) => setF({ ...f, [k]: e.target.value }); const E = (k: string) => err[k]?.[0];
  async function save() { setBusy(true); setErr({}); try { const body = { ...f, email: f.email || null, phone: f.phone || null, address: f.address || null, notes: f.notes || null, specialties: f.specialties || null }; const r = id ? await api<Row>(`/vendors/${id}`, { method: "PATCH", body: { ...body, expected_updated_at: v.updatedAt } }) : await api<Row>("/vendors", { method: "POST", body }); toast.show("Vendor saved"); router.push(`/admin/vendors/${r.id ?? id}`); } catch (e: any) { setErr(e.fieldErrors || {}); toast.show(e.message, "err"); } finally { setBusy(false); } }
  return (<State loading={!!id && ex.loading} error={ex.error}><PageHeader back="Back to Vendors" backHref="/admin/vendors" title={id ? "Edit Vendor" : "Add Vendor"} sub="Business contact details, service category and notes." />
    <Card className="max-w-3xl"><CardHeader title="Vendor information" /><div className="grid gap-4 p-5 sm:grid-cols-2"><div className="sm:col-span-2"><Field label="Vendor / business name" error={E("businessName")}><input className="input" value={f.businessName} onChange={set("businessName")} /></Field></div>
      <Field label="Contact person" error={E("contactPerson")}><input className="input" value={f.contactPerson} onChange={set("contactPerson")} /></Field><Field label="Phone" error={E("phone")}><PhoneInput value={String(f.phone ?? "")} onChange={(value) => setF({ ...f, phone: value })} className="input" /></Field><Field label="Email" error={E("email")}><input className="input" value={f.email} onChange={set("email")} /></Field>
      <Field label="Service category"><Select value={f.serviceCategory} onChange={(x) => setF({ ...f, serviceCategory: x })} options={enumOpts(VENDOR_CATEGORIES)} /></Field><div className="sm:col-span-2"><Field label="Address"><input className="input" value={f.address} onChange={set("address")} /></Field></div>
      <div className="sm:col-span-2"><Field label="Specialties"><input className="input" value={f.specialties} onChange={set("specialties")} /></Field></div><div className="sm:col-span-2"><Field label="Notes"><textarea className="input min-h-[90px]" value={f.notes} onChange={set("notes")} /></Field></div></div>
      <div className="flex justify-end gap-3 border-t border-line p-5"><button className="btn-ghost" onClick={() => router.back()}>Cancel</button><button className="btn-primary" disabled={busy} onClick={save}>{busy ? "Saving…" : id ? "Save Changes" : "Save Vendor"}</button></div></Card>{toast.node}</State>);
}
