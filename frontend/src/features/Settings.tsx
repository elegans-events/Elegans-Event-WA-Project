"use client";
import { useEffect, useState } from "react";
import { LogOut } from "lucide-react";
import { api } from "@/lib/api";
import { supabase, LOGIN_PATH } from "@/lib/supabase";
import { useApi } from "@/lib/hooks";
import { Avatar, Badge, Card, CardHeader, Field, KV, PageHeader, Pills, State, useToast } from "@/components/DashboardUi";
import { fmtDate } from "@/lib/utils";
import { resolveAvatarUrl } from "@/lib/avatars";
import { PasswordInput, PhoneInput } from "@/components/FormControls";

export default function SettingsPage() {
  const { data, loading, error, reload } = useApi<any>("/settings/me"); const me = data?.profile ?? data?.user ?? data; const toast = useToast();
  const [f, setF] = useState({ fullName: "", phone: "" }); const [pw, setPw] = useState({ currentPassword: "", newPassword: "", confirm: "" }); const [mode, setMode] = useState("change"); const [busy, setBusy] = useState(false);
  const [avatarFile, setAvatarFile] = useState<File | null>(null); const [avatarPreview, setAvatarPreview] = useState<string | null>(null);
  const [avatarError, setAvatarError] = useState("");
  useEffect(() => { if (me) setF({ fullName: me.fullName ?? "", phone: me.phone ?? "" }); }, [me?.id]); // eslint-disable-line
  useEffect(() => {
    let active = true;
    if (avatarFile) {
      const preview = URL.createObjectURL(avatarFile);
      setAvatarPreview(preview);
      return () => URL.revokeObjectURL(preview);
    }
    resolveAvatarUrl(me?.avatarUrl)
      .then((url) => { if (active) setAvatarPreview(url); })
      .catch((cause: unknown) => {
        if (active) {
          setAvatarPreview(null);
          setAvatarError(cause instanceof Error ? cause.message : "Unable to load profile photo.");
        }
      });
    return () => { active = false; };
  }, [avatarFile, me?.avatarUrl]);
  async function save() {
    if (!f.fullName.trim()) return toast.show("Enter your name before saving.", "err");
    if (avatarFile && (!["image/jpeg", "image/png", "image/webp"].includes(avatarFile.type) || avatarFile.size > 2 * 1024 * 1024)) {
      return toast.show("Choose a JPEG, PNG, or WebP image up to 2 MB.", "err");
    }
    setBusy(true);
    try {
      await api("/settings/me", { method: "PATCH", body: { fullName: f.fullName.trim(), phone: f.phone || null } });
      if (avatarFile) {
        const upload = await api<{ uploadUrl: string }>("/settings/me/avatar-upload-url", {
          method: "POST",
          body: { contentType: avatarFile.type },
        });
        const response = await fetch(upload.uploadUrl, {
          method: "PUT",
          headers: { "Content-Type": avatarFile.type, "x-upsert": "true" },
          body: avatarFile,
        });
        if (!response.ok) throw new Error("The profile photo could not be uploaded.");
      }
      setAvatarFile(null);
      setAvatarError("");
      toast.show("Profile updated");
      window.dispatchEvent(new Event("profile-updated"));
      reload();
    } catch (e: any) { toast.show(e.message, "err"); } finally { setBusy(false); }
  }
  async function changePw() { if (pw.newPassword !== pw.confirm) return toast.show("New passwords do not match", "err"); try { await api("/settings/me/change-password", { method: "POST", body: { currentPassword: pw.currentPassword, newPassword: pw.newPassword } }); setPw({ currentPassword: "", newPassword: "", confirm: "" }); toast.show("Password updated"); } catch (e: any) { toast.show(e.message, "err"); } }
  async function resetLink() { try { await api("/auth/forgot-password", { method: "POST", body: { email: me.email } }); toast.show("Reset link sent to your email"); } catch (e: any) { toast.show(e.message, "err"); } }
  async function logout() { await supabase().auth.signOut(); window.location.href = LOGIN_PATH; }
  return (<State loading={loading && !data} error={error} reload={reload}>{me && <><PageHeader title="Account & Profile Settings" badge={<Badge text={me.roleTier === "admin" ? "Business owner" : "Coordinator"} />} sub="Manage your personal profile details, password security, and active session." />
    <div className="grid gap-6 lg:grid-cols-3"><div className="space-y-6"><Card className="overflow-hidden"><div className="h-20 bg-ink" /><div className="-mt-10 px-5 pb-5"><div className="rounded-full border-4 border-white w-fit"><Avatar name={me.fullName} src={avatarPreview} size={72} /></div><label className="mt-3 inline-block cursor-pointer text-xs font-medium text-rose-deep hover:underline">Change profile photo<input type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" onChange={(event) => { setAvatarFile(event.target.files?.[0] ?? null); setAvatarError(""); }} /></label>{avatarError && <p role="alert" className="mt-1 text-xs text-red-700">Profile photo unavailable: {avatarError}</p>}<h3 className="mt-2 text-lg font-semibold">{me.fullName}</h3><p className="text-xs text-neutral-500">{me.email}</p>
      <div className="mt-4 space-y-2 text-sm"><div className="flex justify-between"><span className="text-neutral-500">Staff ID</span>{me.staffCode}</div><div className="flex justify-between"><span className="text-neutral-500">Role</span>{me.roleTier === "admin" ? "Business Owner" : "Event Coordinator"}</div>{me.joinedAt && <div className="flex justify-between"><span className="text-neutral-500">Member since</span>{fmtDate(me.joinedAt)}</div>}</div></div></Card>
      <Card><CardHeader title="Session & sign out" /><div className="p-5"><button className="btn-danger w-full" onClick={logout}><LogOut size={14} />Logout</button></div></Card></div>
      <div className="space-y-6 lg:col-span-2"><Card><CardHeader title="Profile information" sub="Update your account name and phone number." />      <div className="grid gap-4 p-5 sm:grid-cols-2"><Field label="Account name"><input className="input" value={f.fullName} onChange={(e) => setF({ ...f, fullName: e.target.value })} /></Field><Field label="Phone"><PhoneInput value={f.phone} onChange={(phone) => setF({ ...f, phone })} className="input" /></Field><KV k="Email address" v={me.email} /><KV k="Assigned system role" v={me.roleTier === "admin" ? "Administrator / Business Owner" : "Staff / Event Coordinator"} /></div>
        <div className="flex justify-end gap-3 border-t border-line p-5"><button className="btn-ghost" onClick={() => setF({ fullName: me.fullName ?? "", phone: me.phone ?? "" })}>Discard changes</button><button className="btn-primary" disabled={busy} onClick={save}>Save Changes</button></div></Card>
        <Card><CardHeader title="Password & security" right={<Pills value={mode} onChange={setMode} options={[{ v: "change", l: "Change password" }, { v: "link", l: "Password reset link" }]} />} />
          {mode === "change" ? <div className="p-5"><div className="grid gap-4 sm:grid-cols-3"><Field label="Current password"><PasswordInput className="input" value={pw.currentPassword} onChange={(value) => setPw({ ...pw, currentPassword: value })} /></Field><Field label="New password"><PasswordInput className="input" value={pw.newPassword} onChange={(value) => setPw({ ...pw, newPassword: value })} autoComplete="new-password" /></Field><Field label="Confirm new password"><PasswordInput className="input" value={pw.confirm} onChange={(value) => setPw({ ...pw, confirm: value })} autoComplete="new-password" /></Field></div><div className="mt-4 flex items-center justify-between"><p className="text-xs text-neutral-500">Use at least 8 characters with an uppercase letter and a number.</p><button className="btn-ghost" onClick={changePw}>Update Password</button></div></div>
            : <div className="flex items-center justify-between p-5"><p className="text-sm text-neutral-600">We’ll email a reset link to {me.email}.</p><button className="btn-primary" onClick={resetLink}>Send reset link</button></div>}</Card></div></div>{toast.node}</>}</State>);
}
