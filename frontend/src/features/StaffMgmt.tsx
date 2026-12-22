"use client";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { useState } from "react";
import { UserPlus } from "lucide-react";
import { api, Row } from "@/lib/api";
import { useApi, items } from "@/lib/hooks";
import { Avatar, Badge, Card, CardHeader, Field, Pills, State, Stat, Table, useToast } from "@/components/DashboardUi";
import { fmtDate, label } from "@/lib/utils";
import { PasswordInput, PhoneInput } from "@/components/FormControls";

export function StaffList() {
  const [role, setRole] = useState("all"); const [search, setSearch] = useState(""); const { data, loading, error, reload } = useApi<any>("/staff", { roleTier: role, search, pageSize: 50 }); const k = data?.kpis ?? {}; const toast = useToast();
  async function resend(id: string) { try { await api(`/staff/${id}/resend-invite`, { method: "POST", body: {} }); toast.show("Invite sent"); } catch (e: any) { toast.show(e.message, "err"); } }
  return (<><PageHeader2 /><div className="mb-6 grid gap-4 sm:grid-cols-4"><Stat title="Team members" value={k.totalTeamMembers ?? "—"} /><Stat title="Administrators" value={k.administrators ?? "—"} /><Stat title="Event coordinators" value={k.eventCoordinators ?? "—"} /><Stat title="Active accounts" value={k.activeAccounts ?? "—"} sub={k.pendingInvites ? `${k.pendingInvites} pending invite` : undefined} /></div>
    <Card className="mb-6 flex flex-wrap items-center gap-3 p-4"><input className="input max-w-sm flex-1" placeholder="Search staff by name or email…" value={search} onChange={(e) => setSearch(e.target.value)} /><Pills value={role} onChange={setRole} options={[{ v: "all", l: "All roles" }, { v: "admin", l: "Administrator" }, { v: "coordinator", l: "Staff / Coordinator" }]} /></Card>
    <Card><CardHeader title="Staff directory & role assignments" /><State loading={loading && !data} error={error} reload={reload}><Table rows={items(data)} empty="No staff found" cols={[
      { h: "Staff", r: (s) => <div className="flex items-center gap-3"><Avatar name={s.fullName} src={s.avatarUrl} /><div><p className="font-medium">{s.fullName}</p><p className="text-xs text-neutral-500">{s.staffCode} · {s.specialtyTitle}</p></div></div> }, { h: "Email", r: (s) => <>{s.email}<span className="block text-xs text-neutral-500">{s.phone}</span></> },
      { h: "Role", r: (s) => <Badge text={s.roleTier === "admin" ? "Administrator / Business Owner" : "Staff / Event Coordinator"} /> }, { h: "Account", r: (s) => <><Badge v={s.status} /><span className="block text-xs text-neutral-500">Joined {fmtDate(s.joinedAt)} · {s.assignedEventsCount ?? 0} events</span></> },
      { h: "", right: true, r: (s) => s.status === "pending_invite" ? <button className="btn-ghost !py-1" onClick={() => resend(s.id)}>Resend invite</button> : null }]} /></State></Card>{toast.node}</>);
}
function PageHeader2() { return <div className="mb-6 flex flex-wrap items-start justify-between gap-3"><div><h1 className="text-2xl font-semibold tracking-tight">Staff Management <Badge text="Access control" /></h1><p className="mt-1 text-sm text-neutral-500">Create, view, edit and manage role permissions for your studio team.</p></div><Link href="/admin/staff/new" className="btn-primary"><UserPlus size={15} />Add Staff</Link></div>; }
export function StaffForm() {
  const router = useRouter(); const toast = useToast(); const [f, setF] = useState<Row>({ fullName: "", email: "", phone: "", specialtyTitle: "", roleTier: "coordinator", setupMode: "set_initial_password", password: "", confirmPassword: "", requirePasswordResetOnFirstLogin: true }); const [err, setErr] = useState<Record<string, string[]>>({}); const [busy, setBusy] = useState(false);
  const permissionOptions = [
    ["client:read_scoped", "Clients"], ["enquiry:read_scoped", "Enquiries"],
    ["booking:read_scoped", "Bookings"], ["event:read_scoped", "Events"],
    ["vendor:read_scoped", "Vendors"], ["payment:read_summary", "Payments"],
    ["task:read_own", "Tasks"], ["calendar:read", "Calendar"],
    ["notification:read", "Notifications"], ["staff:manage", "Staff Management"],
  ];
  const [permissions, setPermissions] = useState<string[]>([]);
  const set = (k: string) => (e: any) => setF({ ...f, [k]: e.target.type === "checkbox" ? e.target.checked : e.target.value }); const E = (k: string) => err[k]?.[0];
  async function save() { setBusy(true); setErr({}); try { const body = { ...f, permissions, password: f.setupMode === "set_initial_password" ? f.password : undefined, confirmPassword: f.setupMode === "set_initial_password" ? f.confirmPassword : undefined, phone: f.phone || undefined }; await api("/staff", { method: "POST", body }); toast.show("Account created"); router.refresh(); router.push("/admin/staff"); } catch (e: any) { setErr(e.fieldErrors || {}); toast.show(e.message, "err"); } finally { setBusy(false); } }
  return (<><div className="mb-6"><Link href="/admin/staff" className="text-xs text-neutral-500">← Back to Staff Management</Link><h1 className="mt-2 text-2xl font-semibold">Add Staff</h1><p className="text-sm text-neutral-500">Create a new team member account and assign their studio access role.</p></div>
    <div className="grid gap-6 lg:grid-cols-3"><Card className="lg:col-span-2"><CardHeader title="Staff information form" />    <div className="grid gap-4 p-5 sm:grid-cols-2"><Field label="Full name" error={E("fullName")}><input className="input" value={f.fullName} onChange={set("fullName")} /></Field><Field label="Email address" error={E("email")}><input className="input" type="email" value={f.email} onChange={set("email")} /></Field><Field label="Phone" error={E("phone")}><PhoneInput value={String(f.phone ?? "")} onChange={(value) => setF({ ...f, phone: value })} className="input" /></Field><Field label="Role title / specialty" error={E("specialtyTitle")}><input className="input" value={f.specialtyTitle} onChange={set("specialtyTitle")} placeholder="e.g. Lead Event Coordinator" /></Field>
      <div className="sm:col-span-2"><Pills value={f.setupMode} onChange={(v) => setF({ ...f, setupMode: v })} options={[{ v: "set_initial_password", l: "Set initial password" }, { v: "send_invite_link", l: "Send invite link" }]} /></div>
      {f.setupMode === "set_initial_password" && <><Field label="Password" error={E("password")} hint="8+ characters, 1 uppercase, 1 number"><PasswordInput className="input" value={f.password} onChange={(value) => setF({ ...f, password: value, confirmPassword: value })} autoComplete="new-password" /></Field><label className="mt-6 flex items-center gap-2 text-sm"><input type="checkbox" checked={f.requirePasswordResetOnFirstLogin} onChange={set("requirePasswordResetOnFirstLogin")} /> Require password update on first sign-in</label></>}
      <div className="sm:col-span-2"><label className="label">Assigned role</label><div className="grid gap-3 sm:grid-cols-2">{[["admin", "Administrator", "Full access to financials, payments, settings and staff management."], ["coordinator", "Staff", "Operational access to assigned events, clients, bookings and tasks."]].map(([v, t, d]) => <button type="button" key={v} onClick={() => setF({ ...f, roleTier: v })} className={`rounded-xl border p-4 text-left ${f.roleTier === v ? "border-rose bg-rose-soft" : "border-line bg-white"}`}><b className="text-sm">{t}</b><p className="mt-1 text-xs text-neutral-500">{d}</p></button>)}</div></div>
      <div className="sm:col-span-2 rounded-xl border border-line p-4">
        <div className="mb-3 flex items-center justify-between gap-3">
          <div><p className="text-sm font-semibold">Menu access</p><p className="mt-1 text-xs text-neutral-500">Choose the pages this staff member can access.</p></div>
          <button type="button" className="btn-ghost !py-1" onClick={() => setPermissions(["*"])}>Select all</button>
        </div>
        <div className="grid gap-2 sm:grid-cols-2">
          {permissionOptions.map(([key, label]) => (
            <label key={key} className="flex items-center gap-2 rounded-lg bg-sand/50 px-3 py-2 text-sm">
              <input type="checkbox" checked={permissions.includes(key)} onChange={(event) => setPermissions((current) => event.target.checked ? [...current, key] : current.filter((item) => item !== key))} />
              {label}
            </label>
          ))}
        </div>
      </div></div>
      <div className="flex justify-end gap-3 border-t border-line p-5"><button className="btn-ghost" onClick={() => router.back()}>Cancel</button><button className="btn-primary" disabled={busy} onClick={save}>{busy ? "Creating…" : "Create Account"}</button></div></Card>
      <Card className="h-fit bg-ink text-white"><div className="p-5 text-sm"><p className="font-semibold">Studio access policy</p><p className="mt-2 text-white/70">Only Administrators can view studio financial balances or create new staff credentials. Role assignments can be modified anytime from Staff Management.</p></div></Card></div>{toast.node}</>);
}
