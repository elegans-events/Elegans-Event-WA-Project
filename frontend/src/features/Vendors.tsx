"use client";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useState, type ChangeEvent } from "react";
import { Plus } from "lucide-react";
import { api, ApiError, errMsg } from "@/lib/api";
import { useApi, useDebounced, items } from "@/lib/hooks";
import type { EventItem, ListResponse, VendorItem } from "@/lib/types";
import { Badge, Card, CardHeader, Field, KV, PageHeader, Pager, Select, State, Table, enumOpts, useToast } from "@/components/DashboardUi";
import { VENDOR_CATEGORIES, fmtDate, label } from "@/lib/utils";
import { PhoneInput } from "@/components/FormControls";

interface VendorAssociatedEvent {
  linkId: string;
  eventId: string;
  title: string;
  eventDate: string;
  venue: string;
  eventStatus: string;
  vendorLinkStatus: string;
}

interface VendorDetailResponse {
  vendor: VendorItem;
  associatedEvents?: VendorAssociatedEvent[];
}

export function VendorsList() {
  const router = useRouter(); const [sv, setSv] = useState(""); const [sc, setSc] = useState(""); const [cat, setCat] = useState("all"); const [page, setPage] = useState(1); const a = useDebounced(sv), b = useDebounced(sc);
  const { data, loading, error, reload } = useApi<ListResponse<VendorItem>>("/vendors", { searchVendor: a, searchContact: b, category: cat, page, pageSize: 10 });
  return (<><PageHeader title="Vendors" sub="Directory of registered event vendors and partners." actions={<Link href="/admin/vendors/new" className="btn-primary"><Plus size={15} />Add Vendor</Link>} />
    <Card className="mb-6 grid gap-3 p-4 sm:grid-cols-3"><Field label="Search vendor name"><input className="input" value={sv} onChange={(e) => { setSv(e.target.value); setPage(1); }} /></Field><Field label="Search contact person"><input className="input" value={sc} onChange={(e) => { setSc(e.target.value); setPage(1); }} /></Field><Field label="Service category"><Select value={cat} onChange={(v) => { setCat(v); setPage(1); }} options={[{ v: "all", l: "All service categories" }, ...enumOpts(VENDOR_CATEGORIES)]} /></Field></Card>
    <Card><CardHeader title="Vendor directory" sub={`Showing ${data?.meta?.total ?? 0} registered vendors`} /><State loading={loading && !data} error={error} reload={reload}><Table rows={items(data)} empty="No vendors found" onRow={(v) => router.push(`/admin/vendors/${v.id}`)} cols={[
      { h: "Vendor", r: (v) => <b>{v.businessName}</b> }, { h: "Contact", r: (v) => v.contactPerson }, { h: "Phone", r: (v) => v.phone }, { h: "Email", r: (v) => v.email }, { h: "Category", r: (v) => <Badge text={label(v.serviceCategory)} /> }, { h: "Address", r: (v) => <span className="line-clamp-1 max-w-[200px]">{v.address}</span> }]} /><Pager meta={data?.meta} onPage={setPage} /></State></Card></>);
}

function VendorDetailInner({ id, v, linked, reload }: { id: string; v: VendorItem; linked: VendorAssociatedEvent[]; reload: () => void }) {
  const toast = useToast(); const router = useRouter();
  const events = items(useApi<ListResponse<EventItem>>("/events", { pageSize: 100 }).data);
  const [pick, setPick] = useState(""); const [notes, setNotes] = useState(v.notes ?? "");
  async function link() { try { await api(`/vendors/${id}/events`, { method: "POST", body: { eventId: pick } }); setPick(""); toast.show("Vendor associated"); reload(); } catch (e: unknown) { toast.show(errMsg(e), "err"); } }
  async function saveNotes() { try { await api(`/vendors/${id}`, { method: "PATCH", body: { notes, expected_updated_at: v.updatedAt } }); toast.show("Notes saved"); reload(); } catch (e: unknown) { toast.show(errMsg(e), "err"); } }
  async function del() { if (!confirm("Delete this vendor?")) return; try { await api(`/vendors/${id}`, { method: "DELETE" }); router.push("/admin/vendors"); } catch (e: unknown) { toast.show(errMsg(e), "err"); } }
  return (<><PageHeader back="Back to Vendors" backHref="/admin/vendors" title={v.businessName} badge={<Badge text={label(v.serviceCategory)} />} sub={v.vendorCode ? `Vendor ID: ${v.vendorCode}` : undefined} actions={<><Link href={`/admin/vendors/${id}/edit`} className="btn-primary">Edit Vendor</Link><button className="btn-danger" onClick={del}>Delete</button></>} />
    <div className="grid gap-6 lg:grid-cols-2"><div className="space-y-6"><Card><CardHeader title="Contact information" /><div className="space-y-3 p-5"><KV k="Contact person" v={v.contactPerson} /><KV k="Phone" v={v.phone} /><KV k="Email" v={v.email} /><KV k="Address" v={v.address} /></div></Card>
      <Card><CardHeader title="Service information" /><div className="space-y-3 p-5"><KV k="Service category" v={label(v.serviceCategory)} /><KV k="Specialties" v={v.specialties} /></div></Card></div>
      <div className="space-y-6"><Card><CardHeader title="Vendor-related notes" /><div className="space-y-3 p-5"><textarea className="input min-h-[110px]" value={notes} onChange={(e) => setNotes(e.target.value)} /><button className="btn-ghost" onClick={saveNotes}>Save notes</button></div></Card>
        <Card><CardHeader title="Associated events" right={<Badge text={`${linked.length} associated`} />} /><div className="space-y-3 p-5"><div className="flex gap-2"><Select value={pick} onChange={setPick} placeholder="Select an event…" options={events.map((e) => ({ v: e.id, l: `${e.title} (${fmtDate(e.eventDate)})` }))} /><button className="btn-primary" disabled={!pick} onClick={link}>Associate</button></div>
          {linked.map((e) => <Link key={e.eventId ?? e.linkId} href={`/admin/events/${e.eventId}`} className="flex items-center justify-between rounded-xl bg-sand/50 p-3 text-sm"><span><b>{e.title}</b><span className="block text-xs text-neutral-500">{fmtDate(e.eventDate)} · {e.venue}</span></span><Badge v={e.vendorLinkStatus ?? e.eventStatus} /></Link>)}</div></Card></div></div>{toast.node}</>);
}

export function VendorDetail() {
  const { id } = useParams<{ id: string }>();
  const { data, loading, error, reload } = useApi<VendorDetailResponse>(`/vendors/${id}`);
  const v = data?.vendor;
  return (<State loading={loading && !data} error={error} reload={reload}>{v && <VendorDetailInner key={v.id + v.updatedAt} id={id} v={v} linked={data?.associatedEvents ?? []} reload={reload} />}</State>);
}

function VendorFormInner({ id, v }: { id?: string; v?: VendorItem | null }) {
  const router = useRouter(); const toast = useToast();
  const [f, setF] = useState({
    businessName: v?.businessName ?? "",
    contactPerson: v?.contactPerson ?? "",
    phone: v?.phone ?? "",
    email: v?.email ?? "",
    serviceCategory: v?.serviceCategory ?? "catering_food",
    address: v?.address ?? "",
    notes: v?.notes ?? "",
    specialties: v?.specialties ?? "",
    status: v?.status ?? "active",
  });
  const [err, setErr] = useState<Record<string, string[]>>({}); const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof f) => (e: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setF((prev) => ({ ...prev, [k]: e.target.value }));
  const E = (k: string) => err[k]?.[0];
  async function save() {
    setBusy(true); setErr({});
    try {
      const r = id
        ? await api<VendorItem>(`/vendors/${id}`, {
            method: "PATCH",
            body: {
              businessName: f.businessName,
              contactPerson: f.contactPerson,
              serviceCategory: f.serviceCategory,
              status: f.status,
              email: f.email || null,
              phone: f.phone || null,
              address: f.address || null,
              notes: f.notes || null,
              specialties: f.specialties || null,
              expected_updated_at: v?.updatedAt,
            },
          })
        : await api<VendorItem>("/vendors", {
            method: "POST",
            body: {
              businessName: f.businessName,
              contactPerson: f.contactPerson,
              serviceCategory: f.serviceCategory,
              ...(f.email.trim() ? { email: f.email.trim() } : {}),
              ...(f.phone.trim() ? { phone: f.phone.trim() } : {}),
              ...(f.address.trim() ? { address: f.address.trim() } : {}),
              ...(f.notes.trim() ? { notes: f.notes.trim() } : {}),
              ...(f.specialties.trim() ? { specialties: f.specialties.trim() } : {}),
            },
          });
      toast.show("Vendor saved"); router.push(`/admin/vendors/${r.id ?? id}`);
    } catch (e: unknown) {
      if (e instanceof ApiError) { setErr(e.fieldErrors || {}); toast.show(e.message, "err"); }
      else toast.show(errMsg(e), "err");
    } finally { setBusy(false); }
  }
  return (<><Card className="max-w-3xl"><CardHeader title="Vendor information" /><div className="grid gap-4 p-5 sm:grid-cols-2"><div className="sm:col-span-2"><Field label="Vendor / business name" error={E("businessName")}><input className="input" value={f.businessName} onChange={set("businessName")} /></Field></div>
    <Field label="Contact person" error={E("contactPerson")}><input className="input" value={f.contactPerson} onChange={set("contactPerson")} /></Field><Field label="Phone" error={E("phone")}><input className="input" value={f.phone} onChange={set("phone")} /></Field><Field label="Email" error={E("email")}><input className="input" value={f.email} onChange={set("email")} /></Field>
    <Field label="Service category"><Select value={f.serviceCategory} onChange={(x) => setF({ ...f, serviceCategory: x })} options={enumOpts(VENDOR_CATEGORIES)} /></Field>
    {id && <Field label="Status"><Select value={f.status} onChange={(x) => setF({ ...f, status: x })} options={[{ v: "active", l: "Active" }, { v: "inactive", l: "Inactive" }]} /></Field>}
    <div className="sm:col-span-2"><Field label="Address"><input className="input" value={f.address} onChange={set("address")} /></Field></div>
    <div className="sm:col-span-2"><Field label="Specialties"><input className="input" value={f.specialties} onChange={set("specialties")} /></Field></div><div className="sm:col-span-2"><Field label="Notes"><textarea className="input min-h-[90px]" value={f.notes} onChange={set("notes")} /></Field></div></div>
    <div className="flex justify-end gap-3 border-t border-line p-5"><button className="btn-ghost" onClick={() => router.back()}>Cancel</button><button className="btn-primary" disabled={busy} onClick={save}>{busy ? "Saving…" : id ? "Save Changes" : "Save Vendor"}</button></div></Card>{toast.node}</>);
}

export function VendorForm({ id }: { id?: string }) {
  const ex = useApi<VendorDetailResponse>(id ? `/vendors/${id}` : null);
  return (<State loading={Boolean(id && ex.loading)} error={ex.error} reload={ex.reload}><PageHeader back="Back to Vendors" backHref="/admin/vendors" title={id ? "Edit Vendor" : "Add Vendor"} sub="Business contact details, service category and notes." />
    <VendorFormInner key={ex.data?.vendor?.id ?? "new"} id={id} v={ex.data?.vendor} /></State>);
}
