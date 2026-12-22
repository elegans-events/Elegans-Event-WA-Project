"use client";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useState, type ChangeEvent } from "react";
import { Plus, Trash2 } from "lucide-react";
import { api, ApiError, errMsg } from "@/lib/api";
import { useApi, useDebounced, items } from "@/lib/hooks";
import type { EventItem, ListResponse, StaffItem, TaskChecklistItem, TaskItem } from "@/lib/types";
import { Avatar, Badge, Card, CardHeader, Field, KV, PageHeader, Pager, Pills, Select, State, Stat, Table, Timeline, enumOpts, taskBadge, useToast } from "@/components/DashboardUi";
import { PRIORITIES, TASK_STATUSES, fmtDate, fmtTime, label, toIso } from "@/lib/utils";

interface TasksListResponse extends ListResponse<TaskItem> {
  kpis?: { totalTasks?: number; overdueTasks?: number; dueSoonTasks?: number; completedTasks?: number };
}

interface TaskLogItem {
  toStatus?: string | null;
  note?: string | null;
  actorName?: string | null;
  createdAt: string;
}

interface TaskDetailResponse {
  task?: TaskItem;
  logs?: TaskLogItem[];
  activity?: TaskLogItem[];
  event?: { id: string; title: string } | null;
  assignee?: { fullName: string; specialtyTitle?: string | null; email?: string | null } | null;
  assignedStaff?: { fullName: string; specialtyTitle?: string | null; email?: string | null } | null;
}

interface TaskFormValues {
  title: string;
  description: string;
  eventId: string;
  assignedTo: string;
  date: string;
  priority: string;
  status: string;
}

export function TasksList({ base }: { base: "admin" | "staff" }) {
  const router = useRouter();
  const admin = base === "admin";
  const [urgency, setUrgency] = useState("all");
  const [f, setF] = useState({ search: "", assignedTo: "all", status: "all", priority: "all", dueDate: "" });
  const [page, setPage] = useState(1);
  const s = useDebounced(f.search);
  const staff = items(useApi<ListResponse<StaffItem>>(admin ? "/staff" : null, { pageSize: 100 }).data);
  const { data, loading, error, reload } = useApi<TasksListResponse>("/tasks", {
    view: admin ? "list" : "my_tasks",
    urgency,
    search: s,
    assignedTo: admin ? f.assignedTo : undefined,
    status: f.status,
    priority: f.priority,
    dueDate: f.dueDate || undefined,
    page,
    pageSize: 10,
  });
  const rows = items(data);
  const k = data?.kpis ?? {};
  const set = (key: keyof typeof f, v: string) => { setF({ ...f, [key]: v }); setPage(1); };

  return (<><PageHeader title={admin ? "Tasks" : "My Tasks"} sub={admin ? "Filter, inspect, and manage all event tasks in one directory." : "Coordination deliverables assigned to you across events."} actions={admin && <Link href="/admin/tasks/new" className="btn-primary"><Plus size={15} />Create Task</Link>} />
    <div className="mb-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
      <Stat title="Total tasks" value={k.totalTasks ?? data?.meta?.total ?? rows.length} />
      <Stat title="Overdue" tone="red" value={k.overdueTasks ?? 0} />
      <Stat title="Due soon" tone="rose" value={k.dueSoonTasks ?? 0} />
      <Stat title="Completed" tone="green" value={k.completedTasks ?? 0} />
    </div>
    <div className="mb-4"><Pills value={urgency} onChange={(v) => { setUrgency(v); setPage(1); }} options={[{ v: "all", l: "All tasks" }, { v: "overdue", l: "Overdue" }, { v: "due_soon", l: "Due soon" }, { v: "completed", l: "Completed" }]} /></div>
    <Card className="mb-6 grid gap-3 p-4 sm:grid-cols-5"><input className="input sm:col-span-2" placeholder="Search by task title…" value={f.search} onChange={(e) => set("search", e.target.value)} />
      {admin && <Select value={f.assignedTo} onChange={(v) => set("assignedTo", v)} options={[{ v: "all", l: "All staff" }, ...staff.map((x) => ({ v: x.id, l: x.fullName }))]} />}
      <Select value={f.status} onChange={(v) => set("status", v)} options={[{ v: "all", l: "All statuses" }, ...enumOpts(TASK_STATUSES)]} /><Select value={f.priority} onChange={(v) => set("priority", v)} options={[{ v: "all", l: "All priorities" }, ...enumOpts(PRIORITIES)]} />
      <input type="date" className="input" value={f.dueDate} onChange={(e) => set("dueDate", e.target.value)} aria-label="Filter by due date" /></Card>
    <Card><State loading={loading && !data} error={error} reload={reload}><Table rows={rows} onRow={(t) => router.push(`/${base}/tasks/${t.id}`)} empty="No tasks match your filters" cols={[
      { h: "Task", r: (t) => <><b>{t.title}</b><span className="block text-xs text-neutral-500">{t.taskCode}</span></> },
      { h: "Related event", r: (t) => t.eventTitle },
      ...(admin ? [{ h: "Assigned staff", r: (t: TaskItem) => t.assignedToName }] : []),
      { h: "Due date", r: (t) => fmtDate(t.dueAt) },
      { h: "Priority", r: (t) => <Badge v={t.priority} /> },
      { h: "Status", r: (t) => taskBadge(t) },
    ]} /><Pager meta={data?.meta} onPage={setPage} /></State></Card></>);
}

export function TaskDetail({ base }: { base: "admin" | "staff" }) {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const toast = useToast();
  const { data, loading, error, reload } = useApi<TaskDetailResponse>(`/tasks/${id}`);
  const t = data?.task;
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const log = data?.logs ?? data?.activity ?? [];
  const ev = data?.event;
  const asg = data?.assignee ?? data?.assignedStaff;

  async function setStatus(status: string, checklist?: TaskChecklistItem[]) {
    setBusy(true);
    try {
      await api(`/tasks/${id}/status`, { method: "PATCH", body: { status, ...(note.trim() ? { note: note.trim() } : {}), ...(checklist ? { checklist } : {}) } });
      setNote("");
      toast.show("Task updated");
      reload();
    } catch (e: unknown) {
      toast.show(errMsg(e), "err");
    } finally {
      setBusy(false);
    }
  }

  async function toggleCheck(idx: number) {
    if (!t || !Array.isArray(t.checklist)) return;
    const next = t.checklist.map((c, i) => (i === idx ? { id: String(c.id ?? idx + 1), label: String(c.label ?? ""), done: !c.done } : { id: String(c.id ?? i + 1), label: String(c.label ?? ""), done: Boolean(c.done) }));
    await setStatus(t.status, next);
  }

  async function remove() {
    if (!confirm("Archive this task?")) return;
    try {
      await api(`/tasks/${id}`, { method: "DELETE" });
      router.push("/admin/tasks");
    } catch (e: unknown) {
      toast.show(errMsg(e), "err");
    }
  }

  return (<State loading={loading && !data} error={error} reload={reload}>{t && <><PageHeader back={base === "admin" ? "Back to Tasks" : "Back to My Tasks"} backHref={`/${base}/tasks`} title={t.title} badge={taskBadge(t)} sub={`${t.taskCode} · Due ${fmtDate(t.dueAt)} ${fmtTime(t.dueAt)}`} actions={base === "admin" && <><Link href={`/admin/tasks/${id}/edit`} className="btn-primary">Edit Task</Link><button className="btn-danger" onClick={remove}><Trash2 size={14} />Delete</button></>} />
    <div className="grid gap-6 lg:grid-cols-3"><div className="space-y-6 lg:col-span-2"><Card><CardHeader title="Task information" /><div className="space-y-4 p-5"><p className="rounded-xl bg-sand/50 p-4 text-sm">{t.description || "No description provided."}</p>
      <div className="grid gap-3 sm:grid-cols-2"><KV k="Related event" v={<Link className="text-rose-deep" href={`/${base}/events/${t.eventId}`}>{t.eventTitle ?? ev?.title}</Link>} /><KV k="Due date" v={fmtDate(t.dueAt)} /></div>
      {Array.isArray(t.checklist) && t.checklist.length > 0 && <ul className="space-y-2 text-sm">{t.checklist.map((c, i) => <li key={c.id ?? i}><label className="flex cursor-pointer items-center gap-2"><input type="checkbox" disabled={busy} checked={Boolean(c.done)} onChange={() => toggleCheck(i)} /><span className={c.done ? "line-through text-neutral-400" : ""}>{c.label}</span></label></li>)}</ul>}</div></Card>
      <Card><CardHeader title="Assignment information" /><div className="flex items-center gap-3 p-5"><Avatar name={asg?.fullName ?? t.assignedToName} /><div className="text-sm"><b>{asg?.fullName ?? t.assignedToName}</b><p className="text-xs text-neutral-500">{asg?.specialtyTitle} {asg?.email}</p></div></div></Card></div>
      <div className="space-y-6"><Card><CardHeader title="Priority & status" right={<Badge v={t.priority} />} /><div className="space-y-2 p-5"><input className="input" placeholder="Optional progress note" value={note} onChange={(e) => setNote(e.target.value)} />{TASK_STATUSES.map((s) => <button key={s} onClick={() => setStatus(s)} disabled={busy || t.status === s} className={`w-full rounded-lg border px-3 py-2 text-left text-sm ${t.status === s ? "border-rose bg-rose-soft" : "border-line bg-white hover:bg-sand"}`}>{label(s)}{t.status === s && " ✓"}</button>)}{base === "staff" && <p className="text-[11px] text-neutral-500">Priority is set by the Event Lead / Administrator.</p>}</div></Card>
        <Card><CardHeader title="Task activity" /><Timeline rows={log.map((l) => ({ title: l.toStatus ? `Status updated to ${label(l.toStatus)}` : l.note ?? "Update", sub: l.note ?? undefined, at: `${fmtDate(l.createdAt)}${l.actorName ? " · " + l.actorName : ""}` }))} /></Card></div></div>{toast.node}</>}</State>);
}

function TaskFormInner({ id, t, events, staff }: { id?: string; t?: TaskItem; events: EventItem[]; staff: StaffItem[] }) {
  const router = useRouter();
  const toast = useToast();
  const [f, setF] = useState<TaskFormValues>(() =>
    t
      ? {
          title: t.title,
          description: t.description ?? "",
          eventId: t.eventId,
          assignedTo: t.assignedTo,
          date: (t.dueAt || "").slice(0, 10),
          priority: t.priority,
          status: t.status,
        }
      : { title: "", description: "", eventId: "", assignedTo: "", date: "", priority: "medium", status: "pending" },
  );
  const [err, setErr] = useState<Record<string, string[]>>({});
  const [busy, setBusy] = useState(false);

  const set = (k: keyof TaskFormValues) => (e: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setF({ ...f, [k]: e.target.value });
  const E = (k: string) => err[k]?.[0];

  async function save() {
    const nextErr: Record<string, string[]> = {};
    if (!f.title.trim() || f.title.trim().length < 2) nextErr.title = ["Task title is required"];
    if (!f.eventId) nextErr.eventId = ["Related event is required"];
    if (!f.assignedTo) nextErr.assignedTo = ["Assigned staff member is required"];
    if (!f.date) nextErr.dueAt = ["Due date is required"];
    if (Object.keys(nextErr).length > 0) {
      setErr(nextErr);
      toast.show("Please fill out the required fields.", "err");
      return;
    }
    setBusy(true);
    setErr({});
    try {
      const body = {
        title: f.title.trim(),
        ...(f.description.trim() ? { description: f.description.trim() } : id ? { description: null } : {}),
        eventId: f.eventId,
        assignedTo: f.assignedTo,
        dueAt: toIso(f.date, "17:00"),
        priority: f.priority,
        status: f.status,
      };
      const r = id && t ? await api<{ id?: string }>(`/tasks/${id}`, { method: "PATCH", body: { ...body, expected_updated_at: t.updatedAt } }) : await api<{ id?: string }>("/tasks", { method: "POST", body });
      toast.show("Task saved");
      router.push(`/admin/tasks/${r.id ?? id}`);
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

  return (<><PageHeader back="Back to Tasks" backHref="/admin/tasks" title={id ? "Edit Task" : "Create Task"} sub="Link the task to an event and assign a staff member." />
    <Card className="max-w-3xl"><CardHeader title="Task details & assignment" /><div className="grid gap-4 p-5 sm:grid-cols-2"><div className="sm:col-span-2"><Field label="Task title" error={E("title")}><input className="input" value={f.title} onChange={set("title")} placeholder="e.g. Confirm floral stage arch & entrance decor" /></Field></div><div className="sm:col-span-2"><Field label="Description" error={E("description")}><textarea className="input min-h-[96px]" value={f.description} onChange={set("description")} /></Field></div>
      <Field label="Related event" error={E("eventId")}><Select value={f.eventId} onChange={(v) => setF({ ...f, eventId: v })} placeholder="Select event…" options={events.map((e) => ({ v: e.id, l: `${e.title} (${fmtDate(e.eventDate)})` }))} /></Field><Field label="Assigned staff" error={E("assignedTo")}><Select value={f.assignedTo} onChange={(v) => setF({ ...f, assignedTo: v })} placeholder="Select staff…" options={staff.map((s) => ({ v: s.id, l: s.fullName }))} /></Field>
      <Field label="Due date" error={E("dueAt")}><input type="date" className="input" value={f.date} onChange={set("date")} /></Field><Field label="Priority"><Select value={f.priority} onChange={(v) => setF({ ...f, priority: v })} options={enumOpts(PRIORITIES)} /></Field><Field label="Status"><Select value={f.status} onChange={(v) => setF({ ...f, status: v })} options={enumOpts(TASK_STATUSES)} /></Field></div>
      <div className="flex justify-end gap-3 border-t border-line p-5"><button className="btn-ghost" onClick={() => router.back()}>Cancel</button><button className="btn-primary" disabled={busy} onClick={save}>{busy ? "Saving…" : "Save Task"}</button></div></Card>{toast.node}</>);
}

export function TaskForm({ id }: { id?: string }) {
  const ex = useApi<TaskDetailResponse>(id ? `/tasks/${id}` : null);
  const t = ex.data?.task;
  const events = items(useApi<ListResponse<EventItem>>("/events", { pageSize: 100 }).data);
  const staff = items(useApi<ListResponse<StaffItem>>("/staff", { pageSize: 100 }).data);

  return (
    <State loading={Boolean(id) && ex.loading} error={ex.error} reload={ex.reload}>
      {(!id || t) && <TaskFormInner key={t ? `${t.id}:${t.updatedAt}` : "new"} id={id} t={t} events={events} staff={staff} />}
    </State>
  );
}
