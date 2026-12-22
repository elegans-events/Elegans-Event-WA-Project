"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { api, errMsg } from "@/lib/api";
import { useApi, items } from "@/lib/hooks";
import type { NotificationItem, PageMeta } from "@/lib/types";
import { Avatar, Badge, Card, CardHeader, Empty, PageHeader, Pager, Pills, State, useToast } from "@/components/DashboardUi";
import { fmtDate, fmtTime, label } from "@/lib/utils";

const ROUTE: Record<string, string> = { client: "clients", booking: "bookings", event: "events", task: "tasks", payment: "payments", enquiry: "enquiries", staff: "staff" };
const STAFF_ALLOWED = new Set(["clients", "bookings", "events", "tasks"]);

export default function Notifications({ base }: { base: "admin" | "staff" }) {
  const router = useRouter(); const toast = useToast(); const [filter, setFilter] = useState("all"); const [page, setPage] = useState(1);
  const { data, loading, error, reload } = useApi<{ items: NotificationItem[]; unreadCount?: number; meta: PageMeta }>("/notifications", { filter, page, pageSize: 15 });
  const rows = items(data); const unread = data?.unreadCount ?? rows.filter((r) => !r.isRead).length;
  async function mark(n: NotificationItem) { try { await api(`/notifications/${n.id}/read`, { method: "PATCH", body: { isRead: !n.isRead } }); reload(); } catch (e: unknown) { toast.show(errMsg(e), "err"); } }
  async function all() { try { await api("/notifications/read-all", { method: "POST", body: {} }); reload(); } catch (e: unknown) { toast.show(errMsg(e), "err"); } }
  const canOpen = (n: NotificationItem) => {
    if (!n.targetType || !n.targetId || n.isRestrictedArchive) return false;
    const seg = ROUTE[n.targetType];
    if (!seg) return false;
    if (base === "staff" && !STAFF_ALLOWED.has(seg)) return false;
    return true;
  };
  const open = (n: NotificationItem) => {
    if (!canOpen(n) || !n.targetType || !n.targetId) return;
    const seg = ROUTE[n.targetType];
    router.push(`/${base}/${seg}/${n.targetId}`);
  };
  return (<><PageHeader title="Notifications / Activity" badge={unread ? <Badge text={`${unread} unread`} /> : undefined} sub="Important client, booking, event, and task updates across Élégans Events." actions={<button className="btn-ghost" onClick={all}>Mark all read</button>} />
    <div className="mb-4"><Pills value={filter} onChange={(v) => { setFilter(v); setPage(1); }} options={[{ v: "all", l: "All activity" }, { v: "unread", l: "Unread" }]} /></div>
    <Card><CardHeader title="Activity & notification stream" /><State loading={loading && !data} error={error} reload={reload}>{rows.length === 0 ? <Empty title="No notifications" sub="You’re all caught up." /> : <ul className="divide-y divide-line">{rows.map((n) => <li key={n.id} className="flex items-start gap-4 px-5 py-4"><Avatar name={label(n.category)} size={34} />
      <div className="min-w-0 flex-1"><p className="text-sm font-semibold">{n.title} <Badge v={n.isRead ? "read" : "unread"} className="ml-1" /></p><p className="mt-0.5 text-sm text-neutral-600">{n.body}</p><p className="mt-1 text-[11px] text-neutral-400">{fmtDate(n.createdAt)} · {fmtTime(n.createdAt)}{n.targetCode ? ` · ${n.targetCode}` : ""}</p></div>
      <div className="flex gap-2"><button className="btn-ghost !py-1" onClick={() => mark(n)}>{n.isRead ? "Mark unread" : "Mark read"}</button>{canOpen(n) && <button className="btn-primary !py-1" onClick={() => open(n)}>Open</button>}</div></li>)}</ul>}<Pager meta={data?.meta} onPage={setPage} /></State></Card>{toast.node}</>);
}
