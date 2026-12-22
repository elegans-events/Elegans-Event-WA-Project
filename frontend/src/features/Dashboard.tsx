"use client";
import Link from "next/link";
import { useState } from "react";
import { Bookmark, CalendarDays, CheckCircle2, ClipboardList, Clock, DollarSign, MessageSquare, Pencil, Plus, Users } from "lucide-react";
import { useApi, useMe } from "@/lib/hooks";
import { Badge, Card, CardHeader, Pills, Stat, State, Table, taskBadge, PageHeader, useToast } from "@/components/DashboardUi";
import { fmtDate, fmtMoney, fmtTime } from "@/lib/utils";
import { api, errMsg } from "@/lib/api";

interface ActivityEntry {
  id: string;
  kind?: string;
  title: string;
  subtitle: string;
  createdAt: string;
}

interface DashboardEvent {
  id: string;
  title: string;
  clientName: string;
  eventDate: string;
  startTime: string;
  venue: string;
  status: string;
}

interface DashboardTask {
  id: string;
  title: string;
  eventTitle: string;
  assignedTo?: string;
  assignedToName?: string;
  dueAt: string;
  priority: string;
  status: string;
  isOverdue?: boolean;
}

interface DashboardResponse {
  kpis?: {
    totalClients?: number;
    totalEnquiries?: number;
    upcomingEvents?: number;
    confirmedBookings?: number;
    pendingPayments?: number;
    outstandingBalances?: string;
    primaryCurrency?: string;
    assignedTasksTotal?: number;
    pendingCount?: number;
    inProgressCount?: number;
    completedCount?: number;
  };
  upcomingEvents?: DashboardEvent[];
  upcomingAssignedEvents?: DashboardEvent[];
  recentActivity?: ActivityEntry[];
  attentionTasks?: DashboardTask[];
}

function Activity({ rows }: { rows: ActivityEntry[] }) {
  return (<Card><CardHeader title="Recent activity" />
    <ul className="divide-y divide-line px-5">{rows.length === 0 && <li className="py-8 text-center text-sm text-neutral-500">No recent activity</li>}
      {rows.map((a) => <li key={a.id} className="flex gap-3 py-3"><span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-sand text-rose-deep">{a.kind?.includes("payment") ? <DollarSign size={14} /> : a.kind?.includes("update") ? <Pencil size={14} /> : <Plus size={14} />}</span>
        <div className="min-w-0"><p className="truncate text-sm font-medium">{a.title}</p><p className="truncate text-xs text-neutral-500">{a.subtitle} · {fmtDate(a.createdAt)}</p></div></li>)}</ul></Card>);
}

export default function Dashboard({ base }: { base: "admin" | "staff" }) {
  const { me } = useMe(); const admin = base === "admin";
  const [tab, setTab] = useState("all");
  const toast = useToast();
  const [queryTask, setQueryTask] = useState<DashboardTask | null>(null);
  const [queryMessage, setQueryMessage] = useState("");
  const [querySending, setQuerySending] = useState(false);
  const { data, loading, error, reload } = useApi<DashboardResponse>(admin ? "/dashboard/admin" : "/dashboard/coordinator", admin ? {} : { tab });
  const k = data?.kpis || {}; const cur = k.primaryCurrency || "USD";
  async function sendQuery() {
    if (!queryTask) return;
    const message = queryMessage.trim();
    if (message.length < 2) {
      toast.show("Enter a query message.", "err");
      return;
    }
    setQuerySending(true);
    try {
      await api(`/tasks/${queryTask.id}/query`, { method: "POST", body: { message } });
      toast.show(`Query sent to ${queryTask.assignedToName || "the assigned staff member"}`);
      setQueryTask(null);
      setQueryMessage("");
    } catch (e: unknown) {
      toast.show(errMsg(e), "err");
    } finally {
      setQuerySending(false);
    }
  }
  return (<>
    <PageHeader title={`Welcome back, ${me?.fullName?.split(" ")[0] || ""}`} sub={admin ? "Here is what is happening across your business today." : "Here is an overview of your assigned tasks, upcoming events, and schedule updates today."} />
    <State loading={loading && !data} error={error} reload={reload}>{data && <div className="space-y-6">
      {admin ? <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        <Stat title="Total Clients" value={k.totalClients} detail="All registered client profiles in the business." icon={<Users size={15} />} />
        <Stat title="Total Enquiries" value={k.totalEnquiries} sub="Open and awaiting reply" detail="Event enquiries currently open and waiting for a response." icon={<MessageSquare size={15} />} />
        <Stat title="Upcoming Events" value={k.upcomingEvents} detail="Confirmed events scheduled on future dates." icon={<CalendarDays size={15} />} />
        <Stat title="Confirmed Bookings" value={k.confirmedBookings} detail="Bookings with confirmed contracts and active status." icon={<Bookmark size={15} />} />
        <Stat title="Pending Payments" value={k.pendingPayments} tone="rose" sub="Bookings with a balance due" detail="Bookings that still have an unpaid balance." icon={<DollarSign size={15} />} />
        <Stat title="Outstanding Balances" value={fmtMoney(k.outstandingBalances, cur)} tone="rose" detail="Total unpaid booking balance across the business." icon={<DollarSign size={15} />} /></div>
      : <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Stat title="Assigned Tasks" value={k.assignedTasksTotal} sub="Total tasks assigned to you" icon={<ClipboardList size={15} />} />
        <Stat title="Pending Tasks" value={k.pendingCount} sub="Awaiting kickoff" icon={<Clock size={15} />} />
        <Stat title="In Progress Tasks" value={k.inProgressCount} tone="rose" sub="Currently active" icon={<Clock size={15} />} />
        <Stat title="Completed Tasks" value={k.completedCount} tone="green" sub="Finished" icon={<CheckCircle2 size={15} />} /></div>}
      <div className="grid gap-6 xl:grid-cols-3">
        <Card className="xl:col-span-2"><CardHeader title={admin ? "Upcoming events & schedules" : "Upcoming assigned events"} right={<Link className="text-xs text-rose-deep" href={`/${base}/events`}>View all</Link>} />
          <Table rows={(data.upcomingEvents || data.upcomingAssignedEvents) ?? []} empty="No upcoming events" onRow={() => {}} cols={[
            { h: "Event", r: (e) => <Link href={`/${base}/events/${e.id}`} className="font-medium hover:text-rose-deep">{e.title}<span className="block text-xs font-normal text-neutral-500">{e.clientName}</span></Link> },
            { h: "Date & time", r: (e) => <>{fmtDate(e.eventDate)}<span className="block text-xs text-neutral-500">{fmtTime(e.startTime)}</span></> },
            { h: "Venue", r: (e) => e.venue }, { h: "Status", r: (e) => <Badge v={e.status} /> }]} /></Card>
        <Activity rows={data.recentActivity || []} /></div>
      <Card><CardHeader title="Tasks requiring attention" right={admin ? <Link className="text-xs text-rose-deep" href="/admin/tasks">View all</Link> : <div className="flex items-center gap-3"><Pills value={tab} onChange={setTab} options={[{ v: "all", l: "All" }, { v: "overdue", l: "Overdue" }, { v: "due_soon", l: "Due soon" }, { v: "completed", l: "Completed" }]} /><Link className="text-xs text-rose-deep" href="/staff/tasks">View all</Link></div>} />
        <Table rows={data.attentionTasks || []} empty="Nothing needs attention" cols={[
          { h: "Task", r: (t) => <Link href={`/${base}/tasks/${t.id}`} className="font-medium hover:text-rose-deep">{t.title}<span className="block text-xs font-normal text-neutral-500">{t.eventTitle}</span></Link> },
          ...(admin ? [{ h: "Assigned staff", r: (t: DashboardTask) => t.assignedToName }] : []),
          { h: "Due date", r: (t) => fmtDate(t.dueAt) }, { h: "Priority", r: (t) => <Badge v={t.priority} /> }, { h: "Status", r: (t) => taskBadge(t) },
          ...(admin ? [{ h: "", right: true, r: (t: DashboardTask) => <button type="button" className="btn-ghost !py-1" onClick={() => { setQueryTask(t); setQueryMessage(""); }}>Query</button> }] : [])]} /></Card>
    </div>}</State>
    {queryTask && <div className="fixed inset-0 z-[80] flex items-center justify-center bg-black/50 p-4" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget && !querySending) setQueryTask(null); }}>
      <section role="dialog" aria-modal="true" aria-labelledby="task-query-title" className="w-full max-w-lg rounded-2xl border border-line bg-white p-6 text-ink shadow-2xl">
        <div className="flex items-start justify-between gap-4">
          <div><p className="eyebrow">Task query</p><h2 id="task-query-title" className="mt-2 text-xl font-semibold">{queryTask.title}</h2><p className="mt-1 text-xs text-neutral-500">Send a message to {queryTask.assignedToName || "the assigned staff member"}.</p></div>
          <button type="button" aria-label="Close query" className="rounded-full px-2 py-1 text-xl text-neutral-500" disabled={querySending} onClick={() => setQueryTask(null)}>×</button>
        </div>
        <label className="mt-5 block text-xs font-medium">Message<textarea className="input mt-2 min-h-[120px] resize-y" maxLength={500} value={queryMessage} onChange={(event) => setQueryMessage(event.target.value)} placeholder="Ask for an update or clarify what you need…" autoFocus /></label>
        <div className="mt-2 flex justify-between text-[11px] text-neutral-400"><span>The message will appear in staff notifications.</span><span>{queryMessage.length}/500</span></div>
        <div className="mt-5 flex justify-end gap-3"><button type="button" className="btn-ghost" disabled={querySending} onClick={() => setQueryTask(null)}>Cancel</button><button type="button" className="btn-primary" disabled={querySending} onClick={sendQuery}>{querySending ? "Sending…" : "Send query"}</button></div>
      </section>
    </div>}
    {toast.node}</>);
}
