"use client";
import { useEffect, useState } from "react";
import { LogOut, ShieldAlert } from "lucide-react";
import { api, errMsg } from "@/lib/api";
import { supabase, LOGIN_PATH } from "@/lib/supabase";
import { useApi } from "@/lib/hooks";
import type { MeProfile, SettingsMeResponse, StudioInfo } from "@/lib/types";
import { Avatar, Badge, Card, CardHeader, Field, KV, PageHeader, Pills, Select, State, useToast } from "@/components/DashboardUi";
import { fmtDate } from "@/lib/utils";
import { resolveAvatarUrl } from "@/lib/avatars";
import { PasswordInput, PhoneInput } from "@/components/FormControls";

interface StudioFormState {
  studioName: string;
  officeLabel: string;
  defaultCurrency: string;
  timezone: string;
  supportEmail: string;
  conciergeEmail: string;
}

function SettingsContent({
  data,
  me,
  studio,
  reload,
}: {
  data: SettingsMeResponse;
  me: MeProfile;
  studio?: StudioInfo;
  reload: () => void;
}) {
  const toast = useToast();
  const [f, setF] = useState({
    fullName: me.fullName ?? "",
    phone: me.phone ?? "",
    notifyBookingUpdates: Boolean(me.notifyBookingUpdates ?? true),
    notifyPaymentAlerts: Boolean(me.notifyPaymentAlerts ?? true),
    notifyTaskReminders: Boolean(me.notifyTaskReminders ?? true),
  });
  const [st, setSt] = useState<StudioFormState>({
    studioName: studio?.studioName ?? "",
    officeLabel: studio?.officeLabel ?? "",
    defaultCurrency: studio?.defaultCurrency ?? "USD",
    timezone: studio?.timezone ?? "Asia/Karachi",
    supportEmail: studio?.supportEmail ?? "",
    conciergeEmail: studio?.conciergeEmail ?? "",
  });
  const [pw, setPw] = useState({ currentPassword: "", newPassword: "", confirm: "" });
  const [mode, setMode] = useState("change");
  const [busy, setBusy] = useState(false);
  const [studioBusy, setStudioBusy] = useState(false);
  const [avatarFile, setAvatarFile] = useState<File | null>(null);
  const [localPreview, setLocalPreview] = useState<string | null>(null);
  const [remoteAvatar, setRemoteAvatar] = useState<string | null>(null);
  const [avatarError, setAvatarError] = useState("");

  useEffect(() => {
    let active = true;
    resolveAvatarUrl(me.avatarUrl)
      .then((url) => {
        if (active) setRemoteAvatar(url);
      })
      .catch((cause: unknown) => {
        if (active) {
          setRemoteAvatar(null);
          setAvatarError(cause instanceof Error ? cause.message : "Unable to load profile photo.");
        }
      });
    return () => {
      active = false;
    };
  }, [me.avatarUrl]);

  useEffect(() => {
    return () => {
      if (localPreview) URL.revokeObjectURL(localPreview);
    };
  }, [localPreview]);

  const avatarPreview = localPreview ?? remoteAvatar;

  function onFileChange(file: File | null) {
    if (localPreview) URL.revokeObjectURL(localPreview);
    setAvatarFile(file);
    setLocalPreview(file ? URL.createObjectURL(file) : null);
    setAvatarError("");
  }

  async function save() {
    if (!f.fullName.trim()) {
      toast.show("Enter your name before saving.", "err");
      return;
    }
    if (avatarFile && (!["image/jpeg", "image/png", "image/webp"].includes(avatarFile.type) || avatarFile.size > 2 * 1024 * 1024)) {
      toast.show("Choose a JPEG, PNG, or WebP image up to 2 MB.", "err");
      return;
    }
    setBusy(true);
    try {
      await api("/settings/me", {
        method: "PATCH",
        body: {
          fullName: f.fullName.trim(),
          phone: f.phone.trim() ? f.phone.trim() : null,
          notifyBookingUpdates: f.notifyBookingUpdates,
          notifyPaymentAlerts: f.notifyPaymentAlerts,
          notifyTaskReminders: f.notifyTaskReminders,
        },
      });
      if (avatarFile) {
        const upload = await api<{ uploadUrl: string }>("/settings/me/avatar-upload-url", {
          method: "POST",
          body: { contentType: avatarFile.type, fileSizeBytes: avatarFile.size },
        });
        const response = await fetch(upload.uploadUrl, {
          method: "PUT",
          headers: { "Content-Type": avatarFile.type, "x-upsert": "true" },
          body: avatarFile,
        });
        if (!response.ok) throw new Error("The profile photo could not be uploaded.");
      }
      if (localPreview) URL.revokeObjectURL(localPreview);
      setAvatarFile(null);
      setLocalPreview(null);
      setAvatarError("");
      toast.show("Profile updated");
      window.dispatchEvent(new Event("profile-updated"));
      reload();
    } catch (e: unknown) {
      toast.show(errMsg(e), "err");
    } finally {
      setBusy(false);
    }
  }

  async function saveStudio() {
    setStudioBusy(true);
    try {
      await api("/settings/studio", { method: "PATCH", body: st });
      toast.show("Studio settings updated");
      window.dispatchEvent(new Event("profile-updated"));
      reload();
    } catch (e: unknown) {
      toast.show(errMsg(e), "err");
    } finally {
      setStudioBusy(false);
    }
  }

  async function changePw() {
    if (pw.newPassword !== pw.confirm) {
      toast.show("New passwords do not match", "err");
      return;
    }
    try {
      await api("/settings/me/change-password", {
        method: "POST",
        body: { currentPassword: pw.currentPassword, newPassword: pw.newPassword, confirmPassword: pw.confirm },
      });
      setPw({ currentPassword: "", newPassword: "", confirm: "" });
      toast.show("Password updated");
    } catch (e: unknown) {
      toast.show(errMsg(e), "err");
    }
  }

  async function resetLink() {
    try {
      await api("/auth/forgot-password", { method: "POST", body: { email: me.email } });
      toast.show("Reset link sent to your email");
    } catch (e: unknown) {
      toast.show(errMsg(e), "err");
    }
  }

  async function logoutAll() {
    try {
      await api("/auth/session/logout-all", { method: "POST", body: {} });
      await supabase().auth.signOut();
      window.location.href = LOGIN_PATH;
    } catch (e: unknown) {
      toast.show(errMsg(e), "err");
    }
  }

  async function logout() {
    await supabase().auth.signOut();
    window.location.href = LOGIN_PATH;
  }

  return (<><PageHeader title="Account & Profile Settings" badge={<Badge text={me.roleTier === "admin" ? "Business owner" : "Coordinator"} />} sub="Manage your personal profile details, password security, and active session." />
    <div className="grid gap-6 lg:grid-cols-3"><div className="space-y-6"><Card className="overflow-hidden"><div className="h-20 bg-ink" /><div className="-mt-10 px-5 pb-5"><div className="w-fit rounded-full border-4 border-white"><Avatar name={me.fullName} src={avatarPreview} size={72} /></div><label className="mt-3 inline-block cursor-pointer text-xs font-medium text-rose-deep hover:underline">Change profile photo<input type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" onChange={(event) => onFileChange(event.target.files?.[0] ?? null)} /></label>{avatarError && <p role="alert" className="mt-1 text-xs text-red-700">Profile photo unavailable: {avatarError}</p>}<h3 className="mt-2 text-lg font-semibold">{me.fullName}</h3><p className="text-xs text-neutral-500">{me.email}</p>
      <div className="mt-4 space-y-2 text-sm"><div className="flex justify-between"><span className="text-neutral-500">Staff ID</span>{me.staffCode}</div><div className="flex justify-between"><span className="text-neutral-500">Role</span>{me.roleTier === "admin" ? "Business Owner" : "Event Coordinator"}</div>{me.joinedAt && <div className="flex justify-between"><span className="text-neutral-500">Member since</span>{fmtDate(me.joinedAt)}</div>}</div></div></Card>
      <Card><CardHeader title="Session & sign out" sub={data.session?.currentIp ? `Current IP: ${data.session.currentIp}` : undefined} /><div className="space-y-2 p-5"><button className="btn-danger w-full" onClick={logout}><LogOut size={14} />Logout</button><button className="btn-ghost w-full" onClick={logoutAll}><ShieldAlert size={14} />Log out all devices</button></div></Card></div>
      <div className="space-y-6 lg:col-span-2"><Card><CardHeader title="Profile information" sub="Update your account name, phone number, and email alerts." /><div className="grid gap-4 p-5 sm:grid-cols-2"><Field label="Account name"><input className="input" value={f.fullName} onChange={(e) => setF({ ...f, fullName: e.target.value })} /></Field><Field label="Phone"><input className="input" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} /></Field><KV k="Email address" v={me.email} /><KV k="Assigned system role" v={me.roleTier === "admin" ? "Administrator / Business Owner" : "Staff / Event Coordinator"} />
        <div className="sm:col-span-2 space-y-2 pt-2"><p className="label">Email notifications</p>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={f.notifyBookingUpdates} onChange={(e) => setF({ ...f, notifyBookingUpdates: e.target.checked })} /> Booking & enquiry updates</label>
          {me.roleTier === "admin" && <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={f.notifyPaymentAlerts} onChange={(e) => setF({ ...f, notifyPaymentAlerts: e.target.checked })} /> Payment & balance alerts</label>}
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={f.notifyTaskReminders} onChange={(e) => setF({ ...f, notifyTaskReminders: e.target.checked })} /> Task deadline reminders</label></div></div>
        <div className="flex justify-end gap-3 border-t border-line p-5"><button className="btn-ghost" onClick={() => setF({ fullName: me.fullName ?? "", phone: me.phone ?? "", notifyBookingUpdates: Boolean(me.notifyBookingUpdates ?? true), notifyPaymentAlerts: Boolean(me.notifyPaymentAlerts ?? true), notifyTaskReminders: Boolean(me.notifyTaskReminders ?? true) })}>Discard changes</button><button className="btn-primary" disabled={busy} onClick={save}>{busy ? "Saving…" : "Save Changes"}</button></div></Card>
        {me.roleTier === "admin" && <Card><CardHeader title="Studio configuration" sub="Canonical studio settings saved in PostgreSQL." /><div className="grid gap-4 p-5 sm:grid-cols-2">
          <Field label="Studio name"><input className="input" value={st.studioName} onChange={(e) => setSt({ ...st, studioName: e.target.value })} /></Field>
          <Field label="Office label"><input className="input" value={st.officeLabel} onChange={(e) => setSt({ ...st, officeLabel: e.target.value })} /></Field>
          <Field label="Default currency"><Select value={st.defaultCurrency} onChange={(v) => setSt({ ...st, defaultCurrency: v })} options={["USD", "PKR", "GBP"].map((v) => ({ v, l: v }))} /></Field>
          <Field label="Timezone"><input className="input" value={st.timezone} onChange={(e) => setSt({ ...st, timezone: e.target.value })} placeholder="e.g. Asia/Karachi or Europe/London" /></Field>
          <Field label="Support email"><input className="input" type="email" value={st.supportEmail} onChange={(e) => setSt({ ...st, supportEmail: e.target.value })} /></Field>
          <Field label="Concierge email"><input className="input" type="email" value={st.conciergeEmail} onChange={(e) => setSt({ ...st, conciergeEmail: e.target.value })} /></Field></div>
          <div className="flex justify-end border-t border-line p-5"><button className="btn-primary" disabled={studioBusy} onClick={saveStudio}>{studioBusy ? "Saving…" : "Save Studio Settings"}</button></div></Card>}
        <Card><CardHeader title="Password & security" right={<Pills value={mode} onChange={setMode} options={[{ v: "change", l: "Change password" }, { v: "link", l: "Password reset link" }]} />} />
          {mode === "change" ? <div className="p-5"><div className="grid gap-4 sm:grid-cols-3"><Field label="Current password"><input type="password" className="input" value={pw.currentPassword} onChange={(e) => setPw({ ...pw, currentPassword: e.target.value })} /></Field><Field label="New password"><input type="password" className="input" value={pw.newPassword} onChange={(e) => setPw({ ...pw, newPassword: e.target.value })} /></Field><Field label="Confirm new password"><input type="password" className="input" value={pw.confirm} onChange={(e) => setPw({ ...pw, confirm: e.target.value })} /></Field></div><div className="mt-4 flex items-center justify-between"><p className="text-xs text-neutral-500">Use at least 8 characters with an uppercase letter and a number.</p><button className="btn-ghost" onClick={changePw}>Update Password</button></div></div>
            : <div className="flex items-center justify-between p-5"><p className="text-sm text-neutral-600">We’ll email a reset link to {me.email}.</p><button className="btn-primary" onClick={resetLink}>Send reset link</button></div>}</Card></div></div>{toast.node}</>);
}

export default function SettingsPage() {
  const { data, loading, error, reload } = useApi<SettingsMeResponse>("/settings/me");
  const me = data?.profile;
  const studio = data?.studio;

  return (
    <State loading={loading && !data} error={error} reload={reload}>
      {data && me && <SettingsContent key={`${me.id}:${me.avatarUrl ?? ""}:${studio?.updatedAt ?? ""}`} data={data} me={me} studio={studio} reload={reload} />}
    </State>
  );
}
