"use client";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useState, type ChangeEvent } from "react";
import { Plus, Trash2 } from "lucide-react";
import { api, ApiError, errMsg } from "@/lib/api";
import { useApi, items } from "@/lib/hooks";
import type { BookingItem, ClientItem, EventItem, FinancialOverview, ListResponse, StaffItem, TaskItem, VendorItem } from "@/lib/types";
import { Avatar, Badge, Card, CardHeader, Field, KV, PageHeader, Pager, Select, State, Stat, Table, enumOpts, taskBadge, useToast } from "@/components/DashboardUi";
import { EVENT_STATUSES, EVENT_TYPES, PRIORITIES, fmtDate, fmtMoney, fmtTime, label, timeOf, toIso } from "@/lib/utils";

interface EventsListResponse extends ListResponse<EventItem> {
  kpis?: { totalEvents?: number; confirmed?: number; inPlanning?: number; completed?: number };
}

interface EventAssignedStaff {
  assignmentId?: string;
  staffId: string;
  fullName?: string;
  staffName?: string;
  specialtyTitle?: string | null;
  assignmentRole?: string | null;
  accessTier?: string | null;
}

interface EventLinkedVendor {
  linkId?: string;
  vendorId?: string;
  id?: string;
  businessName: string;
  status?: string;
  vendorLinkStatus?: string;
  serviceCategory?: string;
  contactPerson?: string;
  phone?: string | null;
  email?: string | null;
}

interface EventDetailResponse {
  event?: EventItem;
  assignedStaff?: EventAssignedStaff[];
  staff?: EventAssignedStaff[];
  relatedVendors?: EventLinkedVendor[];
  vendors?: EventLinkedVendor[];
  relatedTasks?: TaskItem[];
  tasks?: TaskItem[];
  financialOverview?: FinancialOverview | null;
  client?: { id: string; fullName: string; email: string; phone: string } | null;
  booking?: { id: string; bookingCode: string; status: string } | null;
}

interface EventFormValues {
  title: string;
  eventType: string;
  clientId: string;
  bookingId: string;
  eventDate: string;
  startTime: string;
  endTime: string;
  venue: string;
  area: string;
  guestCount: string;
  status: string;
  description: string;
}

interface EventStaffDraft {
  staffId: string;
  assignmentRole: string;
  accessTier: string;
}

interface EventTaskDraft {
  title: string;
  assignedTo: string;
  priority: string;
  due: string;
}

export function EventsList({ base }: { base: "admin" | "staff" }) {
  const router = useRouter();
  const [f, setF] = useState({ searchEvent: "", searchClient: "", eventType: "all", eventDate: "", status: "all", accessScope: "all_authorized" });
  const [page, setPage] = useState(1);
  const q = { ...f, eventType: f.eventType === "all" ? undefined : f.eventType, eventDate: f.eventDate || undefined, page, pageSize: 10 };
  const { data, loading, error, reload } = useApi<EventsListResponse>("/events", q);
  const rows = items(data);
  const k = data?.kpis ?? {};
  const set = (key: keyof typeof f, v: string) => { setF({ ...f, [key]: v }); setPage(1); };

  return (<><PageHeader title="Events" sub={base === "admin" ? "View and manage all scheduled, active, and completed business events in one place." : "Schedules, venues, and operational details for events assigned to you."} actions={base === "admin" && <Link href="/admin/events/new" className="btn-primary"><Plus size={15} />Create Event</Link>} />
    <div className="mb-6 grid gap-4 sm:grid-cols-4"><Stat title="Total events" value={k.totalEvents ?? data?.meta?.total ?? rows.length} /><Stat title="Confirmed" value={k.confirmed ?? 0} /><Stat title="In planning" value={k.inPlanning ?? 0} /><Stat title="Completed" value={k.completed ?? 0} /></div>
    <Card className="mb-6 grid gap-3 p-4 sm:grid-cols-5"><input className="input" placeholder="Search by event name" value={f.searchEvent} onChange={(e) => set("searchEvent", e.target.value)} /><input className="input" placeholder="Search by client" value={f.searchClient} onChange={(e) => set("searchClient", e.target.value)} />
      <Select value={f.eventType} onChange={(v) => set("eventType", v)} options={[{ v: "all", l: "All event types" }, ...EVENT_TYPES.map((v) => ({ v, l: v }))]} />
      <Select value={f.status} onChange={(v) => set("status", v)} options={[{ v: "all", l: "All statuses" }, ...enumOpts(EVENT_STATUSES)]} />
      <input type="date" className="input" value={f.eventDate} onChange={(e) => set("eventDate", e.target.value)} /></Card>
    <Card><CardHeader title="All business events" /><State loading={loading && !data} error={error} reload={reload}><Table rows={rows} empty="No events match your filters" onRow={(e) => router.push(`/${base}/events/${e.id}`)} cols={[
      { h: "Event", r: (e) => <><b>{e.title}</b><span className="block text-xs text-neutral-500">{e.eventCode}</span></> }, { h: "Client", r: (e) => e.clientName }, { h: "Type", r: (e) => e.eventType }, { h: "Date", r: (e) => <>{fmtDate(e.eventDate)}<span className="block text-xs text-neutral-500">{fmtTime(e.startTime)}</span></> }, { h: "Venue", r: (e) => e.venue }, { h: "Status", r: (e) => <Badge v={e.status} /> },
      { h: "Actions", right: true, r: (e) => <div className="flex justify-end gap-2"><Link className="btn-ghost !py-1" href={`/${base}/events/${e.id}`} onClick={(x) => x.stopPropagation()}>View</Link>{base === "admin" && <Link className="btn-ghost !py-1" href={`/admin/events/${e.id}/edit`} onClick={(x) => x.stopPropagation()}>Edit</Link>}</div> }]} /><Pager meta={data?.meta} onPage={setPage} /></State></Card></>);
}

export function EventDetail({ base }: { base: "admin" | "staff" }) {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const toast = useToast();
  const { data, loading, error, reload } = useApi<EventDetailResponse>(`/events/${id}`);
  const e = data?.event;
  const staff = data?.assignedStaff ?? data?.staff ?? [];
  const vendors = data?.relatedVendors ?? data?.vendors ?? [];
  const tasks = data?.relatedTasks ?? data?.tasks ?? [];
  const fo = data?.financialOverview;
  const client = data?.client;
  const booking = data?.booking;

  async function remove() {
    if (!confirm("Archive this event?")) return;
    try {
      await api(`/events/${id}`, { method: "DELETE" });
      router.push("/admin/events");
    } catch (x: unknown) {
      toast.show(errMsg(x), "err");
    }
  }

  return (<State loading={loading && !data} error={error} reload={reload}>{e && <>
    <PageHeader back="Back to Events" backHref={`/${base}/events`} title={e.title} badge={<Badge v={e.status} />} sub={`${e.eventCode} · ${fmtDate(e.eventDate, { weekday: "long", day: "numeric", month: "long", year: "numeric" })}`} actions={base === "admin" && <><Link href={`/admin/events/${id}/edit`} className="btn-primary">Edit Event</Link><button className="btn-danger" onClick={remove}><Trash2 size={14} />Delete</button></>} />
    <div className="grid gap-6 xl:grid-cols-3"><div className="space-y-6 xl:col-span-2">
      <Card><CardHeader title="Event information" /><div className="grid gap-3 p-5 sm:grid-cols-3"><KV k="Start time" v={fmtTime(e.startTime)} /><KV k="End time" v={fmtTime(e.endTime)} /><KV k="Guest count" v={e.guestCount ? `${e.guestCount} guests` : "—"} /><div className="sm:col-span-3"><KV k="Venue" v={e.venue} /></div>{e.description && <div className="sm:col-span-3"><KV k="Description & requirements" v={e.description} /></div>}</div></Card>
      <Card><CardHeader title="Related tasks" right={<Badge text={`${tasks.length} tasks`} />} /><Table rows={tasks} empty="No tasks linked" cols={[{ h: "Task", r: (t) => <Link className="font-medium hover:text-rose-deep" href={`/${base}/tasks/${t.id}`}>{t.title}</Link> }, { h: "Assignee", r: (t) => t.assignedToName }, { h: "Due", r: (t) => fmtDate(t.dueAt) }, { h: "Priority", r: (t) => <Badge v={t.priority} /> }, { h: "Status", r: (t) => taskBadge(t) }]} /></Card>
      <Card><CardHeader title="Related vendors" right={<Badge text={`${vendors.length} partners`} />} />{vendors.length === 0 ? <p className="p-6 text-center text-sm text-neutral-500">No vendors linked</p> : <div className="grid gap-3 p-5 sm:grid-cols-2">{vendors.map((v) => <div key={v.linkId ?? v.vendorId ?? v.id} className="rounded-xl border border-line bg-sand/40 p-4 text-sm"><div className="flex justify-between"><b>{v.businessName}</b><Badge v={v.status ?? v.vendorLinkStatus} /></div><p className="text-xs text-neutral-500">{label(v.serviceCategory ?? "")} · {v.contactPerson}</p><p className="text-xs">{v.phone} {v.email}</p></div>)}</div>}</Card>
      {fo && <Card><CardHeader title="Payment information" /><div className="grid gap-3 p-5 sm:grid-cols-3"><KV k="Agreed" v={fmtMoney(fo.agreedAmount, fo.currency)} /><KV k="Paid" v={fmtMoney(fo.totalPaid, fo.currency)} /><KV k="Outstanding" v={fmtMoney(fo.outstandingBalance, fo.currency)} /></div></Card>}</div>
      <div className="space-y-6"><Card><CardHeader title="Client" /><div className="space-y-3 p-5"><div className="flex items-center gap-3"><Avatar name={client?.fullName ?? e.clientName} /><b className="text-sm">{client?.fullName ?? e.clientName}</b></div>{client && <><p className="text-xs">{client.email}</p><p className="text-xs">{client.phone}</p><Link href={`/${base}/clients/${client.id ?? e.clientId}`} className="btn-ghost w-full">Open client profile</Link></>}</div></Card>
        <Card><CardHeader title="Booking" /><div className="space-y-3 p-5"><KV k="Linked booking" v={booking ? <Link className="text-rose-deep" href={`/${base}/bookings/${booking.id ?? e.bookingId}`}>{booking.bookingCode}</Link> : "—"} />{booking && <KV k="Booking status" v={<Badge v={booking.status} />} />}</div></Card>
        <Card><CardHeader title="Assigned staff" right={<Badge text={`${staff.length} members`} />} /><ul className="space-y-2 p-4">{staff.length === 0 && <li className="p-3 text-sm text-neutral-500">No staff assigned</li>}{staff.map((s) => <li key={s.assignmentId ?? s.staffId} className="flex items-center gap-3 rounded-xl bg-sand/50 p-3"><Avatar name={s.fullName ?? s.staffName} size={32} /><div className="text-sm"><b>{s.fullName ?? s.staffName}</b><p className="text-xs text-neutral-500">{s.specialtyTitle || label(s.assignmentRole ?? "")} · {label(s.accessTier ?? "")}</p></div></li>)}</ul></Card></div></div>{toast.node}</>}</State>);
}

function EventFormInner({
  id,
  e,
  existingStaff,
  existingVendors,
  reloadExisting,
  clients,
  staffAll,
  vendorsAll,
}: {
  id?: string;
  e?: EventItem;
  existingStaff: EventAssignedStaff[];
  existingVendors: EventLinkedVendor[];
  reloadExisting: () => void;
  clients: ClientItem[];
  staffAll: StaffItem[];
  vendorsAll: VendorItem[];
}) {
  const router = useRouter();
  const toast = useToast();
  const [f, setF] = useState<EventFormValues>(() =>
    e
      ? {
          title: e.title,
          eventType: e.eventType,
          clientId: e.clientId,
          bookingId: e.bookingId ?? "",
          eventDate: e.eventDate,
          startTime: timeOf(e.startTime),
          endTime: timeOf(e.endTime),
          venue: e.venue ?? "",
          area: e.area ?? "",
          guestCount: e.guestCount !== null && e.guestCount !== undefined ? String(e.guestCount) : "",
          status: e.status ?? "in_planning",
          description: e.description ?? "",
        }
      : {
          title: "",
          eventType: "Wedding",
          clientId: "",
          bookingId: "",
          eventDate: "",
          startTime: "10:00",
          endTime: "18:00",
          venue: "",
          area: "",
          guestCount: "",
          status: "in_planning",
          description: "",
        },
  );
  const bookings = items(useApi<ListResponse<BookingItem>>(f.clientId ? "/bookings" : null, { clientId: f.clientId, pageSize: 100 }).data);
  const [staffSel, setStaffSel] = useState<EventStaffDraft[]>([]);
  const [vendorSel, setVendorSel] = useState<string[]>([]);
  const [taskRows, setTaskRows] = useState<EventTaskDraft[]>([]);
  const [pickStaff, setPickStaff] = useState("");
  const [pickVendor, setPickVendor] = useState("");
  const [busy, setBusy] = useState(false);

  const set = (k: keyof EventFormValues) => (ev: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setF({ ...f, [k]: ev.target.value });

  async function save() {
    if (!f.title.trim() || !f.clientId || !f.eventDate || !f.startTime || !f.endTime || !f.venue.trim()) {
      toast.show("Event name, client, date, start/end time, and venue are required.", "err");
      return;
    }
    const invalidTask = taskRows.find((t) => t.title.trim() && (!t.assignedTo || !t.due));
    if (invalidTask) {
      toast.show("Every added task needs an assignee and a due date.", "err");
      return;
    }
    setBusy(true);
    try {
      const baseBody = {
        title: f.title.trim(),
        eventType: f.eventType,
        clientId: f.clientId,
        eventDate: f.eventDate,
        startTime: toIso(f.eventDate, f.startTime),
        endTime: toIso(f.eventDate, f.endTime),
        venue: f.venue.trim(),
        status: f.status,
      };
      if (id && e) {
        await api(`/events/${id}`, {
          method: "PATCH",
          body: {
            ...baseBody,
            bookingId: f.bookingId ? f.bookingId : null,
            area: f.area.trim() ? f.area.trim() : null,
            guestCount: f.guestCount === "" ? null : Number(f.guestCount),
            description: f.description.trim() ? f.description.trim() : null,
            expected_updated_at: e.updatedAt,
          },
        });
        toast.show("Event saved");
        router.push(`/admin/events/${id}`);
      } else {
        const r = await api<{ eventId?: string; id?: string; event?: { id: string } }>("/events", {
          method: "POST",
          body: {
            ...baseBody,
            ...(f.bookingId ? { bookingId: f.bookingId } : {}),
            ...(f.area.trim() ? { area: f.area.trim() } : {}),
            ...(f.guestCount !== "" ? { guestCount: Number(f.guestCount) } : {}),
            ...(f.description.trim() ? { description: f.description.trim() } : {}),
            staffAssignments: staffSel,
            vendorLinks: vendorSel.map((vendorId) => ({ vendorId })),
            tasks: taskRows.filter((t) => t.title.trim()).map((t) => ({ title: t.title.trim(), assignedTo: t.assignedTo, priority: t.priority, dueAt: toIso(t.due, "12:00") })),
          },
        });
        toast.show("Event created");
        router.push(`/admin/events/${r.eventId ?? r.id ?? r.event?.id}`);
      }
    } catch (x: unknown) {
      if (x instanceof ApiError) {
        toast.show(x.message + (x.fieldErrors ? ` (${Object.keys(x.fieldErrors).join(", ")})` : ""), "err");
      } else {
        toast.show(errMsg(x), "err");
      }
    } finally {
      setBusy(false);
    }
  }

  async function addStaff() {
    if (!pickStaff) return;
    if (id) {
      try {
        await api(`/events/${id}/staff`, { method: "POST", body: { staffId: pickStaff, assignmentRole: "Coordinator", accessTier: "support" } });
        reloadExisting();
      } catch (x: unknown) {
        toast.show(errMsg(x), "err");
      }
    } else {
      setStaffSel([...staffSel, { staffId: pickStaff, assignmentRole: "Coordinator", accessTier: "support" }]);
    }
    setPickStaff("");
  }

  async function rmStaff(sid: string) {
    if (id) {
      await api(`/events/${id}/staff/${sid}`, { method: "DELETE" }).catch((x: unknown) => toast.show(errMsg(x), "err"));
      reloadExisting();
    } else {
      setStaffSel(staffSel.filter((s) => s.staffId !== sid));
    }
  }

  async function addVendor() {
    if (!pickVendor) return;
    if (id) {
      try {
        await api(`/events/${id}/vendors`, { method: "POST", body: { vendorId: pickVendor } });
        reloadExisting();
      } catch (x: unknown) {
        toast.show(errMsg(x), "err");
      }
    } else {
      setVendorSel([...vendorSel, pickVendor]);
    }
    setPickVendor("");
  }

  async function rmVendor(vid: string) {
    if (id) {
      await api(`/events/${id}/vendors/${vid}`, { method: "DELETE" }).catch((x: unknown) => toast.show(errMsg(x), "err"));
      reloadExisting();
    } else {
      setVendorSel(vendorSel.filter((v) => v !== vid));
    }
  }

  const nm = (sid: string) => staffAll.find((s) => s.id === sid)?.fullName ?? "Staff";
  const vn = (vid: string) => vendorsAll.find((v) => v.id === vid)?.businessName ?? "Vendor";
  const shownStaff = id ? existingStaff.map((s) => ({ id: s.staffId, name: s.fullName ?? s.staffName ?? "Staff" })) : staffSel.map((s) => ({ id: s.staffId, name: nm(s.staffId) }));
  const shownVendors = id ? existingVendors.map((v) => ({ id: v.vendorId ?? v.id ?? "", name: v.businessName })) : vendorSel.map((v) => ({ id: v, name: vn(v) }));

  return (<><PageHeader back="Back to Events" backHref="/admin/events" title={id ? "Edit Event" : "Create Event"} sub="Set up event details, staff assignments and vendor links." actions={<><button className="btn-ghost" onClick={() => router.back()}>Cancel</button><button className="btn-primary" disabled={busy} onClick={save}>{busy ? "Saving…" : id ? "Save Event" : "Save & Link Event"}</button></>} />
    <div className="space-y-6"><Card><CardHeader title="Event information" /><div className="grid gap-4 p-5 sm:grid-cols-3"><div className="sm:col-span-2"><Field label="Event name"><input className="input" value={f.title} onChange={set("title")} /></Field></div>
      <Field label="Event type"><Select value={f.eventType} onChange={(v) => setF({ ...f, eventType: v })} options={EVENT_TYPES.map((v) => ({ v, l: v }))} /></Field>
      <Field label="Linked client"><Select value={f.clientId} onChange={(v) => setF({ ...f, clientId: v, bookingId: "" })} placeholder="Select client…" options={clients.map((c) => ({ v: c.id, l: c.fullName }))} /></Field>
      <Field label="Linked booking"><Select value={f.bookingId} onChange={(v) => setF({ ...f, bookingId: v })} placeholder="Optional booking…" options={bookings.map((b) => ({ v: b.id, l: `${b.bookingCode} – ${b.title}` }))} /></Field>
      <Field label="Status"><Select value={f.status} onChange={(v) => setF({ ...f, status: v })} options={enumOpts(EVENT_STATUSES)} /></Field>
      <Field label="Event date"><input type="date" className="input" value={f.eventDate} onChange={set("eventDate")} /></Field><Field label="Start time"><input type="time" className="input" value={f.startTime} onChange={set("startTime")} /></Field><Field label="End time"><input type="time" className="input" value={f.endTime} onChange={set("endTime")} /></Field>
      <Field label="Guest count"><input className="input" inputMode="numeric" value={f.guestCount} onChange={set("guestCount")} /></Field>
      <Field label="Area"><input className="input" value={f.area} onChange={set("area")} /></Field>
      <Field label="Venue / location"><input className="input" value={f.venue} onChange={set("venue")} /></Field>
      <div className="sm:col-span-3"><Field label="Description & requirements"><textarea className="input min-h-[96px]" value={f.description} onChange={set("description")} /></Field></div></div></Card>
      <div className="grid gap-6 lg:grid-cols-2">
        <Card><CardHeader title="Staff assignment" /><div className="space-y-3 p-5"><div className="flex gap-2"><Select value={pickStaff} onChange={setPickStaff} placeholder="Select staff member…" options={staffAll.map((s) => ({ v: s.id, l: s.fullName }))} /><button className="btn-primary" onClick={addStaff}>Add</button></div>
          {shownStaff.map((s) => <div key={s.id} className="flex items-center justify-between rounded-xl bg-sand/50 p-3 text-sm"><span className="flex items-center gap-2"><Avatar name={s.name} size={28} />{s.name}</span><button onClick={() => rmStaff(s.id)} className="text-neutral-400 hover:text-red-600"><Trash2 size={14} /></button></div>)}</div></Card>
        <Card><CardHeader title="Related vendors" /><div className="space-y-3 p-5"><div className="flex gap-2"><Select value={pickVendor} onChange={setPickVendor} placeholder="Select vendor…" options={vendorsAll.map((v) => ({ v: v.id, l: v.businessName }))} /><button className="btn-primary" onClick={addVendor}>Link</button></div>
          {shownVendors.map((v) => <div key={v.id} className="flex items-center justify-between rounded-xl bg-sand/50 p-3 text-sm"><span>{v.name}</span><button onClick={() => rmVendor(v.id)} className="text-neutral-400 hover:text-red-600"><Trash2 size={14} /></button></div>)}</div></Card></div>
      {!id && <Card><CardHeader title="Related tasks" right={<button className="btn-ghost !py-1" onClick={() => setTaskRows([...taskRows, { title: "", assignedTo: "", priority: "medium", due: f.eventDate }])}>+ Add task</button>} /><div className="space-y-3 p-5">{taskRows.length === 0 && <p className="text-sm text-neutral-500">No tasks yet. You can also add tasks after saving.</p>}
        {taskRows.map((t, i) => <div key={i} className="grid gap-2 sm:grid-cols-4"><input className="input" placeholder="Task" value={t.title} onChange={(e) => setTaskRows(taskRows.map((x, j) => (j === i ? { ...x, title: e.target.value } : x)))} /><Select value={t.assignedTo} onChange={(v) => setTaskRows(taskRows.map((x, j) => (j === i ? { ...x, assignedTo: v } : x)))} placeholder="Assignee" options={staffAll.map((s) => ({ v: s.id, l: s.fullName }))} /><Select value={t.priority} onChange={(v) => setTaskRows(taskRows.map((x, j) => (j === i ? { ...x, priority: v } : x)))} options={enumOpts(PRIORITIES)} /><input type="date" className="input" value={t.due} onChange={(e) => setTaskRows(taskRows.map((x, j) => (j === i ? { ...x, due: e.target.value } : x)))} /></div>)}</div></Card>}
    </div>{toast.node}</>);
}

export function EventForm({ id }: { id?: string }) {
  const existing = useApi<EventDetailResponse>(id ? `/events/${id}` : null);
  const clients = items(useApi<ListResponse<ClientItem>>("/clients", { pageSize: 100 }).data);
  const staffAll = items(useApi<ListResponse<StaffItem>>("/staff", { status: "active", pageSize: 100 }).data);
  const vendorsAll = items(useApi<ListResponse<VendorItem>>("/vendors", { pageSize: 100 }).data);
  const detail = existing.data;
  const e = detail?.event;

  return (
    <State loading={Boolean(id) && existing.loading} error={existing.error} reload={existing.reload}>
      {(!id || e) && (
        <EventFormInner
          key={e ? `${e.id}:${e.updatedAt}` : "new"}
          id={id}
          e={e}
          existingStaff={detail?.assignedStaff ?? detail?.staff ?? []}
          existingVendors={detail?.relatedVendors ?? detail?.vendors ?? []}
          reloadExisting={existing.reload}
          clients={clients}
          staffAll={staffAll}
          vendorsAll={vendorsAll}
        />
      )}
    </State>
  );
}
