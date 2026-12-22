"use client";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import { useState, type ChangeEvent } from "react";
import { UserPlus } from "lucide-react";
import { api, ApiError, errMsg } from "@/lib/api";
import { useApi, items } from "@/lib/hooks";
import type { PageMeta, StaffItem } from "@/lib/types";
import { Avatar, Badge, Card, CardHeader, Field, KV, PageHeader, Pills, Select, State, Stat, Table, useToast } from "@/components/DashboardUi";
import { fmtDate, label } from "@/lib/utils";
import { PasswordInput, PhoneInput } from "@/components/FormControls";

interface StaffListResponse {
  items: StaffItem[];
  meta: PageMeta;
  kpis?: {
    totalTeamMembers: number;
    administrators: number;
    eventCoordinators: number;
    activeAccounts: number;
    pendingInvites: number;
  };
}

export function StaffList() {
  const router = useRouter();
  const [role, setRole] = useState("all"); const [search, setSearch] = useState("");
  const { data, loading, error, reload } = useApi<StaffListResponse>("/staff", { roleTier: role, search, pageSize: 50 });
  const k = data?.kpis; const toast = useToast();
  async function resend(id: string) { try { await api(`/staff/${id}/resend-invite`, { method: "POST", body: {} }); toast.show("Invite sent"); } catch (e: unknown) { toast.show(errMsg(e), "err"); } }
  return (<><PageHeader2 /><div className="mb-6 grid gap-4 sm:grid-cols-4"><Stat title="Team members" value={k?.totalTeamMembers ?? "—"} /><Stat title="Administrators" value={k?.administrators ?? "—"} /><Stat title="Event coordinators" value={k?.eventCoordinators ?? "—"} /><Stat title="Active accounts" value={k?.activeAccounts ?? "—"} sub={k?.pendingInvites ? `${k.pendingInvites} pending invite` : undefined} /></div>
    <Card className="mb-6 flex flex-wrap items-center gap-3 p-4"><input className="input max-w-sm flex-1" placeholder="Search staff by name or email…" value={search} onChange={(e) => setSearch(e.target.value)} /><Pills value={role} onChange={setRole} options={[{ v: "all", l: "All roles" }, { v: "admin", l: "Administrator" }, { v: "coordinator", l: "Staff / Coordinator" }]} /></Card>
    <Card><CardHeader title="Staff directory & role assignments" /><State loading={loading && !data} error={error} reload={reload}><Table rows={items(data)} onRow={(s) => router.push(`/admin/staff/${s.id}`)} empty="No staff found" cols={[
      { h: "Staff", r: (s) => <div className="flex items-center gap-3"><Avatar name={s.fullName} src={s.avatarUrl} /><div><p className="font-medium">{s.fullName}</p><p className="text-xs text-neutral-500">{s.staffCode ?? "Invite pending"} · {s.specialtyTitle}</p></div></div> }, { h: "Email", r: (s) => <>{s.email}<span className="block text-xs text-neutral-500">{s.phone}</span></> },
      { h: "Role", r: (s) => <Badge text={s.roleTier === "admin" ? "Administrator / Business Owner" : "Staff / Event Coordinator"} /> }, { h: "Account", r: (s) => <><Badge v={s.status} /><span className="block text-xs text-neutral-500">Joined {fmtDate(s.joinedAt)} · {s.assignedEventsCount ?? 0} events</span></> },
      { h: "", right: true, r: (s) => s.status === "pending_invite" ? <button className="btn-ghost !py-1" onClick={(e) => { e.stopPropagation(); void resend(s.id); }}>Resend invite</button> : <Link className="btn-ghost !py-1" href={`/admin/staff/${s.id}`} onClick={(e) => e.stopPropagation()}>Manage</Link> }]} /></State></Card>{toast.node}</>);
}

function PageHeader2() { return <div className="mb-6 flex flex-wrap items-start justify-between gap-3"><div><h1 className="text-2xl font-semibold tracking-tight">Staff Management <Badge text="Access control" /></h1><p className="mt-1 text-sm text-neutral-500">Create, view, edit and manage role permissions for your studio team.</p></div><Link href="/admin/staff/new" className="btn-primary"><UserPlus size={15} />Add Staff</Link></div>; }

export function StaffForm() {
  const router = useRouter(); const toast = useToast();
  const [f, setF] = useState({ fullName: "", email: "", phone: "", specialtyTitle: "", roleTier: "coordinator", setupMode: "set_initial_password", password: "", confirmPassword: "", requirePasswordResetOnFirstLogin: true });
  const [err, setErr] = useState<Record<string, string[]>>({}); const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof f) => (e: ChangeEvent<HTMLInputElement>) => setF((prev) => ({ ...prev, [k]: e.target.type === "checkbox" ? e.target.checked : e.target.value })); const E = (k: string) => err[k]?.[0];
  async function save() {
    if (f.setupMode === "set_initial_password" && f.password !== f.confirmPassword) {
      setErr({ confirmPassword: ["Passwords do not match"] });
      toast.show("Passwords do not match", "err");
      return;
    }
    setBusy(true); setErr({});
    try {
      const body = {
        fullName: f.fullName.trim(),
        email: f.email.trim(),
        roleTier: f.roleTier,
        setupMode: f.setupMode,
        ...(f.specialtyTitle.trim() ? { specialtyTitle: f.specialtyTitle.trim() } : {}),
        ...(f.phone.trim() ? { phone: f.phone.trim() } : {}),
        ...(f.setupMode === "set_initial_password"
          ? {
              password: f.password,
              confirmPassword: f.confirmPassword,
              requirePasswordResetOnFirstLogin: Boolean(f.requirePasswordResetOnFirstLogin),
            }
          : {}),
      };
      await api("/staff", { method: "POST", body });
      toast.show(f.setupMode === "send_invite_link" ? "Invitation sent" : "Account created");
      router.push("/admin/staff");
    } catch (e: unknown) {
      if (e instanceof ApiError) { setErr(e.fieldErrors || {}); toast.show(e.message, "err"); }
      else toast.show(errMsg(e), "err");
    } finally { setBusy(false); }
  }
  return (<><div className="mb-6"><Link href="/admin/staff" className="text-xs text-neutral-500">← Back to Staff Management</Link><h1 className="mt-2 text-2xl font-semibold">Add Staff</h1><p className="text-sm text-neutral-500">Create a new team member account and assign their studio access role.</p></div>
    <div className="grid gap-6 lg:grid-cols-3"><Card className="lg:col-span-2"><CardHeader title="Staff information form" /><div className="grid gap-4 p-5 sm:grid-cols-2"><Field label="Full name" error={E("fullName")}><input className="input" value={f.fullName} onChange={set("fullName")} /></Field><Field label="Email address" error={E("email")}><input className="input" type="email" value={f.email} onChange={set("email")} /></Field><Field label="Phone" error={E("phone")}><input className="input" value={f.phone} onChange={set("phone")} /></Field><Field label="Role title / specialty" error={E("specialtyTitle")}><input className="input" value={f.specialtyTitle} onChange={set("specialtyTitle")} placeholder="e.g. Lead Event Coordinator" /></Field>
      <div className="sm:col-span-2"><Pills value={f.setupMode} onChange={(v) => setF({ ...f, setupMode: v })} options={[{ v: "set_initial_password", l: "Set initial password" }, { v: "send_invite_link", l: "Send invite link" }]} /></div>
      {f.setupMode === "set_initial_password" && <><Field label="Password" error={E("password")} hint="8+ characters, 1 uppercase, 1 number or symbol"><input className="input" type="password" value={f.password} onChange={set("password")} /></Field><Field label="Confirm password" error={E("confirmPassword")}><input className="input" type="password" value={f.confirmPassword} onChange={set("confirmPassword")} /></Field><label className="flex items-center gap-2 text-sm sm:col-span-2"><input type="checkbox" checked={f.requirePasswordResetOnFirstLogin} onChange={set("requirePasswordResetOnFirstLogin")} /> Require password update on first sign-in</label></>}
      <div className="sm:col-span-2"><label className="label">Assigned role</label><div className="grid gap-3 sm:grid-cols-2">{[["admin", "Administrator", "Full access to financials, payments, settings and staff management."], ["coordinator", "Staff", "Operational access to assigned events, clients, bookings and tasks."]].map(([v, t, d]) => <button type="button" key={v} onClick={() => setF({ ...f, roleTier: v })} className={`rounded-xl border p-4 text-left ${f.roleTier === v ? "border-rose bg-rose-soft" : "border-line bg-white"}`}><b className="text-sm">{t}</b><p className="mt-1 text-xs text-neutral-500">{d}</p></button>)}</div></div></div>
      <div className="flex justify-end gap-3 border-t border-line p-5"><button className="btn-ghost" onClick={() => router.back()}>Cancel</button><button className="btn-primary" disabled={busy} onClick={save}>{busy ? "Creating…" : "Create Account"}</button></div></Card>
      <Card className="h-fit bg-ink text-white"><div className="p-5 text-sm"><p className="font-semibold">Studio access policy</p><p className="mt-2 text-white/70">Only Administrators can view studio financial balances or create new staff credentials. Role assignments can be modified anytime from Staff Management.</p></div></Card></div>{toast.node}</>);
}

function StaffDetailInner({ id, s, reload }: { id: string; s: StaffItem; reload: () => void }) {
  const toast = useToast();
  const [f, setF] = useState({ fullName: s.fullName, specialtyTitle: s.specialtyTitle, phone: s.phone ?? "", roleTier: s.roleTier, status: s.status });
  const [busy, setBusy] = useState(false);
  async function save() {
    setBusy(true);
    try {
      await api(`/staff/${id}`, {
        method: "PATCH",
        body: {
          fullName: f.fullName,
          specialtyTitle: f.specialtyTitle,
          phone: f.phone.trim() ? f.phone.trim() : null,
          roleTier: f.roleTier,
          status: f.status,
          expected_updated_at: s.updatedAt,
        },
      });
      toast.show("Staff profile updated");
      reload();
    } catch (e: unknown) { toast.show(errMsg(e), "err"); } finally { setBusy(false); }
  }
  async function resend() {
    try { await api(`/staff/${id}/resend-invite`, { method: "POST", body: {} }); toast.show("Invitation email resent"); } catch (e: unknown) { toast.show(errMsg(e), "err"); }
  }
  return (<>
    <PageHeader back="Back to Staff Management" backHref="/admin/staff" title={s.fullName} badge={<Badge v={s.status} />} sub={`${s.staffCode ?? "Pending invitation"} · ${s.email}`}
      actions={s.status === "pending_invite" && <button className="btn-primary" onClick={resend}>Resend invite</button>} />
    <div className="grid gap-6 lg:grid-cols-3"><Card className="lg:col-span-2"><CardHeader title="Role & account access" /><div className="grid gap-4 p-5 sm:grid-cols-2">
      <Field label="Full name"><input className="input" disabled={s.recordType === "pending_invite"} value={f.fullName} onChange={(e) => setF({ ...f, fullName: e.target.value })} /></Field>
      <Field label="Specialty title"><input className="input" disabled={s.recordType === "pending_invite"} value={f.specialtyTitle} onChange={(e) => setF({ ...f, specialtyTitle: e.target.value })} /></Field>
      <Field label="Phone"><input className="input" disabled={s.recordType === "pending_invite"} value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} /></Field>
      <Field label="Role tier"><Select disabled={s.recordType === "pending_invite"} value={f.roleTier} onChange={(v) => setF({ ...f, roleTier: v as "admin" | "coordinator" })} options={[{ v: "admin", l: "Administrator / Business Owner" }, { v: "coordinator", l: "Staff / Event Coordinator" }]} /></Field>
      {s.recordType === "staff_profile" && <Field label="Account status"><Select value={f.status} onChange={(v) => setF({ ...f, status: v })} options={[{ v: "active", l: "Active" }, { v: "suspended", l: "Suspended" }, { v: "archived", l: "Archived" }]} /></Field>}
    </div>{s.recordType === "staff_profile" && <div className="flex justify-end gap-3 border-t border-line p-5"><button className="btn-primary" disabled={busy} onClick={save}>{busy ? "Saving…" : "Save Changes"}</button></div>}</Card>
      <Card className="h-fit"><CardHeader title="Metadata" /><div className="space-y-3 p-5"><KV k="Joined" v={fmtDate(s.joinedAt)} /><KV k="Assigned events" v={s.assignedEventsCount ?? 0} /><KV k="Last active" v={s.lastActiveAt ? fmtDate(s.lastActiveAt) : "—"} /><KV k="Role" v={label(s.roleTier)} /></div></Card></div>{toast.node}</>);
}

export function StaffDetail() {
  const { id } = useParams<{ id: string }>();
  const { data: s, loading, error, reload } = useApi<StaffItem>(`/staff/${id}`);
  return (<State loading={loading && !s} error={error} reload={reload}>{s && <StaffDetailInner key={s.id + s.updatedAt} id={id} s={s} reload={reload} />}</State>);
}
