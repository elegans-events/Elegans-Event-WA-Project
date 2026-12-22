"use client";
import Link from "next/link";
import { useMemo, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { useApi } from "@/lib/hooks";
import { Badge, Card, CardHeader, PageHeader, Pills, State, Empty } from "@/components/DashboardUi";
import { cx, fmtDate, fmtTime } from "@/lib/utils";

interface CalendarEvent {
  id: string;
  title: string;
  localDate: string;
  startTime: string;
  venue: string;
  status: string;
}

interface CalendarTask {
  id: string;
  title: string;
  localDate: string;
  dueAt: string;
  priority: string;
  status: string;
  isOverdue: boolean;
  assignedToName: string;
}

interface CalendarResponse {
  summary?: { eventsCount: number; tasksCount: number };
  events: CalendarEvent[];
  tasks: CalendarTask[];
}

type CalendarItem =
  | (CalendarEvent & { kind: "event"; at: string })
  | (CalendarTask & { kind: "task"; at: string });

const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const addDays = (d: Date, n: number) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
const startOfWeek = (d: Date) => addDays(d, -((d.getDay() + 6) % 7));

export default function CalendarPage({ base }: { base: "admin" | "staff" }) {
  const [view, setView] = useState<"month" | "week" | "day">("week");
  const [anchor, setAnchor] = useState(new Date());
  const { data, loading, error, reload } = useApi<CalendarResponse>("/calendar", { view, date: ymd(anchor), include: "all" });
  const events = data?.events || []; const tasks = data?.tasks || [];
  const step = (dir: number) => setAnchor(view === "month" ? new Date(anchor.getFullYear(), anchor.getMonth() + dir, 1) : addDays(anchor, dir * (view === "week" ? 7 : 1)));
  const days = useMemo(() => {
    if (view === "day") return [anchor];
    if (view === "week") return Array.from({ length: 7 }, (_, i) => addDays(startOfWeek(anchor), i));
    const first = new Date(anchor.getFullYear(), anchor.getMonth(), 1); const s = startOfWeek(first);
    return Array.from({ length: 42 }, (_, i) => addDays(s, i));
  }, [view, anchor]);
  const title = view === "month" ? anchor.toLocaleDateString("en-GB", { month: "long", year: "numeric" }) : view === "day" ? fmtDate(ymd(anchor), { weekday: "long", day: "numeric", month: "long", year: "numeric" }) : `${fmtDate(ymd(days[0]), { day: "numeric", month: "short" })} – ${fmtDate(ymd(days[6]))}`;
  const itemsFor = (d: Date): CalendarItem[] => {
    const k = ymd(d);
    return [
      ...events.filter((e) => e.localDate === k).map((e) => ({ ...e, kind: "event" as const, at: e.startTime })),
      ...tasks.filter((t) => t.localDate === k).map((t) => ({ ...t, kind: "task" as const, at: t.dueAt })),
    ].sort((a, b) => +new Date(a.at) - +new Date(b.at));
  };
  const chip = (it: CalendarItem) => (<Link key={it.kind + it.id} href={`/${base}/${it.kind === "event" ? "events" : "tasks"}/${it.id}`}
    className={cx("block rounded-lg border p-2 text-[11px] leading-snug", it.kind === "event" ? "border-rose/30 bg-rose-soft text-ink" : it.isOverdue ? "border-red-200 bg-red-50" : "border-amber-200 bg-amber-50")}>
    <span className="block font-semibold">{it.title}</span><span className="text-neutral-600">{it.kind === "event" ? `${fmtTime(it.startTime)} · ${it.venue}` : `Due ${fmtTime(it.dueAt)}${base === "admin" ? " · " + it.assignedToName : ""}`}</span></Link>);
  return (<>
    <PageHeader title={view === "month" ? "Calendar" : view === "week" ? "Weekly Calendar" : "Daily Calendar"} sub={view === "month" ? "Monthly schedule of events and task deadlines." : view === "week" ? "7-day view for event coordination." : "Hourly event schedule and task deadlines for the selected day."} />
    <Card className="mb-6 flex flex-wrap items-center justify-between gap-3 p-4">
      <div><p className="font-semibold">{title}</p><p className="text-xs text-neutral-500">{data?.summary ? `${data.summary.eventsCount} events · ${data.summary.tasksCount} tasks in view` : "Scheduled events & operational tasks"}</p></div>
      <div className="flex items-center gap-2"><button className="btn-ghost" onClick={() => setAnchor(new Date())}>Today</button>
        <button className="btn-ghost !p-2" onClick={() => step(-1)}><ChevronLeft size={15} /></button><button className="btn-ghost !p-2" onClick={() => step(1)}><ChevronRight size={15} /></button>
        <Pills value={view} onChange={(v) => setView(v as "month" | "week" | "day")} options={[{ v: "month", l: "Month" }, { v: "week", l: "Week" }, { v: "day", l: "Day" }]} /></div></Card>
    <State loading={loading && !data} error={error} reload={reload}>
      <Card className="overflow-x-auto">
        {view === "day" ? <div className="p-5">{itemsFor(anchor).length === 0 ? <Empty title="Nothing scheduled" sub="No events or tasks fall on this day." /> :
          <ul className="space-y-3">{itemsFor(anchor).map((it) => <li key={it.kind + it.id} className="flex gap-4"><span className="w-20 pt-2 text-xs font-medium text-neutral-500">{fmtTime(it.at)}</span><div className="flex-1">{chip(it)}</div><Badge v={it.kind === "event" ? it.status : it.priority} /></li>)}</ul>}</div>
        : <div className="min-w-[720px]"><div className="grid grid-cols-7 border-b border-line bg-sand/50 text-center text-[11px] uppercase tracking-wide text-neutral-500">{days.slice(0, 7).map((d) => <div key={+d} className="py-2">{d.toLocaleDateString("en-GB", { weekday: "short" })}</div>)}</div>
          <div className="grid grid-cols-7">{days.map((d) => { const its = itemsFor(d); const out = view === "month" && d.getMonth() !== anchor.getMonth(); const today = ymd(d) === ymd(new Date());
            return <div key={+d} className={cx("border-b border-r border-line p-2", view === "week" ? "min-h-[260px]" : "min-h-[110px]", out && "bg-sand/40 text-neutral-400")}>
              <p className={cx("mb-2 text-xs font-semibold", today && "inline-grid h-6 w-6 place-items-center rounded-full bg-rose text-white")}>{d.getDate()}</p>
              <div className="space-y-1.5">{its.slice(0, view === "month" ? 3 : 10).map(chip)}{view === "month" && its.length > 3 && <p className="text-[10px] text-neutral-500">+{its.length - 3} more</p>}</div></div>; })}</div></div>}
      </Card>
      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <Card><CardHeader title="Scheduled events" right={<Badge text={`${events.length} in view`} />} />{events.length === 0 ? <Empty title="No events in this period" /> : <ul className="space-y-2 p-4">{events.map((e) => <li key={e.id}><Link href={`/${base}/events/${e.id}`} className="flex items-center justify-between rounded-xl border border-line bg-sand/40 p-3 text-sm"><span><b>{e.title}</b><span className="block text-xs text-neutral-500">{fmtDate(e.localDate)} · {fmtTime(e.startTime)}</span></span><Badge v={e.status} /></Link></li>)}</ul>}</Card>
        <Card><CardHeader title="Task deadlines" right={<Badge text={`${tasks.length} in view`} />} />{tasks.length === 0 ? <Empty title="No task deadlines in this period" /> : <ul className="space-y-2 p-4">{tasks.map((t) => <li key={t.id}><Link href={`/${base}/tasks/${t.id}`} className="flex items-center justify-between rounded-xl border border-line bg-sand/40 p-3 text-sm"><span><b>{t.title}</b><span className="block text-xs text-neutral-500">Due {fmtDate(t.localDate)} · {t.assignedToName}</span></span><Badge v={t.isOverdue ? "overdue" : t.status} /></Link></li>)}</ul>}</Card></div>
    </State></>);
}
