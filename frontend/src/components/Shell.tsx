"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { ReactNode, useEffect, useState } from "react";
import { Bell, Bookmark, Calendar, CalendarDays, CreditCard, Download, Image as ImageIcon, LayoutGrid, ListChecks, MessageSquare, Settings, ShieldCheck, UserCog, Users, Layers, Search, Menu } from "lucide-react";
import type { PageMeta } from "@/lib/types";
import { useApi, useMe } from "@/lib/hooks";
import { cx, label } from "@/lib/utils";
import { resolveAvatarUrl } from "@/lib/avatars";
import { Avatar, Spinner } from "./DashboardUi";

const ADMIN_NAV = [
  ["Dashboard", "/admin", LayoutGrid], ["Calendar", "/admin/calendar", Calendar], ["Spaces", "/admin/spaces", Layers], ["Clients", "/admin/clients", Users], ["Enquiries", "/admin/enquiries", MessageSquare],
  ["Events", "/admin/events", CalendarDays], ["Bookings", "/admin/bookings", Bookmark], ["Vendors", "/admin/vendors", Layers], ["Payments", "/admin/payments", CreditCard],
  ["Tasks", "/admin/tasks", ListChecks], ["Gallery", "/admin/gallery", ImageIcon], ["Staff Management", "/admin/staff", UserCog], ["Exports", "/admin/exports", Download], ["Audit Logs", "/admin/audit-logs", ShieldCheck], ["Notifications", "/admin/notifications", Bell], ["Settings", "/admin/settings", Settings],
] as const;
const STAFF_NAV = [
  ["Dashboard", "/staff", LayoutGrid], ["Calendar", "/staff/calendar", Calendar], ["Spaces", "/staff/spaces", Layers], ["Clients", "/staff/clients", Users], ["Events", "/staff/events", CalendarDays],
  ["Bookings", "/staff/bookings", Bookmark], ["My Tasks", "/staff/tasks", ListChecks], ["Notifications", "/staff/notifications", Bell], ["Settings", "/staff/settings", Settings],
] as const;

export function Shell({ role, children }: { role: "admin" | "staff"; children: ReactNode }) {
  const path = usePathname(); const router = useRouter();
  const { me, loading, error, reload: reloadMe } = useMe();
  const canPoll = Boolean(me && !me.mustChangePassword);
  const unread = useApi<{ unreadCount?: number; meta?: PageMeta }>(canPoll ? "/notifications" : null, { filter: "unread", pageSize: 1 });
  const [open, setOpen] = useState(false); const [q, setQ] = useState("");
  const [avatarUrl, setAvatarUrl] = useState<string | null>(null);
  const [avatarError, setAvatarError] = useState("");
  const tier = me?.roleTier;
  useEffect(() => {
    if (me?.mustChangePassword) {
      router.replace("/complete-first-login");
      return;
    }
    if (tier) {
      const want = tier === "admin" ? "admin" : "staff";
      if (want !== role) router.replace(want === "admin" ? "/admin" : "/staff");
    }
  }, [me?.mustChangePassword, tier, role, router]);
  useEffect(() => {
    if (!error) return;
    if (error.toLowerCase().includes("staff profile was not found")) {
      router.replace("/spaces");
    }
  }, [error, router]);
  useEffect(() => {
    const refreshProfile = () => { void reloadMe(); };
    window.addEventListener("profile-updated", refreshProfile);
    return () => window.removeEventListener("profile-updated", refreshProfile);
  }, [reloadMe]);
  useEffect(() => {
    let active = true;
    resolveAvatarUrl(me?.avatarUrl)
      .then((url) => {
        if (active) {
          setAvatarUrl(url);
          setAvatarError("");
        }
      })
      .catch((cause: unknown) => {
        if (active) {
          setAvatarUrl(null);
          setAvatarError(cause instanceof Error ? cause.message : "Unable to load profile photo.");
        }
      });
    return () => { active = false; };
  }, [me?.avatarUrl]);
  if (loading || me?.mustChangePassword) return <div className="min-h-screen"><Spinner /></div>;
  if (error || !me) return <div className="grid min-h-screen place-items-center p-6 text-sm text-red-700">{error || "Could not load your account."}</div>;
  const nav = role === "admin" ? ADMIN_NAV : STAFF_NAV; const base = `/${role}`;
  const unreadCount = unread.data?.unreadCount ?? unread.data?.meta?.total ?? 0;
  const active = (href: string) => (href === base ? path === base : path.startsWith(href));
  return (<div className="dashboard-shell min-h-screen lg:flex">
    <aside className={cx("fixed inset-y-0 left-0 z-40 flex w-64 flex-col bg-ink text-white transition-transform lg:static lg:translate-x-0", open ? "translate-x-0" : "-translate-x-full")}>
      <div className="border-b border-white/10 px-6 py-7 text-center"><p className="text-[9px] tracking-[0.4em] text-rose">EVENTS</p><p className="font-serif text-2xl tracking-wide text-rose">ÉLEGANS</p></div>
      <nav className="flex-1 space-y-1 overflow-y-auto p-4">{nav.map(([n, href, Icon]) => (
        <Link key={href} href={href} onClick={() => setOpen(false)} className={cx("flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm transition", active(href) ? "bg-white/10 text-rose ring-1 ring-white/10" : "text-white/70 hover:bg-white/5 hover:text-white")}>
          <Icon size={16} /><span className="flex-1">{n}</span>{n === "Notifications" && unreadCount > 0 && <span className="h-2 w-2 rounded-full bg-rose" />}</Link>))}</nav>
      <div className="border-t border-white/10 p-5 text-[11px] text-white/50">{role === "staff" && <p className="mb-1 text-emerald-400">● Event Coordinator Portal</p>}Élégans Studio {me.studio?.studioVersion || ""}<br />{me.studio?.officeLabel || "Luxury Events"}</div>
    </aside>
    {open && <div className="fixed inset-0 z-30 bg-black/40 lg:hidden" onClick={() => setOpen(false)} />}
    <div className="min-w-0 flex-1">
      <header className="flex items-center justify-end gap-3 px-4 pt-5 sm:px-8">
        <button className="btn-ghost mr-auto !p-2 lg:hidden" onClick={() => setOpen(true)}><Menu size={16} /></button>
        <form className="relative hidden sm:block" onSubmit={(e) => { e.preventDefault(); router.push(`${base}/clients?search=${encodeURIComponent(q)}`); }}>
          <Search size={14} className="absolute left-3 top-2.5 text-neutral-400" /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search events, clients…" className="w-64 rounded-full border border-line bg-white py-2 pl-9 pr-4 text-sm outline-none focus:border-rose" /></form>
        <Link href={`${base}/notifications`} className="relative grid h-9 w-9 place-items-center rounded-full border border-line bg-white"><Bell size={15} />{unreadCount > 0 && <span className="absolute right-2 top-2 h-2 w-2 rounded-full bg-rose" />}</Link>
        <Link href={`${base}/settings`} className="flex items-center gap-2 rounded-full border border-line bg-white py-1 pl-1 pr-4"><Avatar name={me.fullName} src={avatarUrl} size={30} />
          <span className="text-left leading-tight"><span className="block text-xs font-semibold">{me.fullName}</span><span className="block text-[10px] text-neutral-500">{me.roleTier === "admin" ? "Business Owner" : label(me.specialtyTitle) || "Coordinator"}</span></span></Link>
      </header>
      {avatarError && <p role="alert" className="px-4 pt-2 text-xs text-red-700 sm:px-8">Profile photo unavailable: {avatarError}</p>}
      <main className="px-4 pb-12 pt-6 sm:px-8">{children}</main>
    </div></div>);
}
