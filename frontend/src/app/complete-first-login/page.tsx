"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import AuthFrame from "@/components/AuthFrame";
import { api } from "@/lib/api";
import { useMe } from "@/lib/hooks";

const fieldClass =
  "mt-2 w-full rounded-md border border-[#e7dfd8] bg-white px-4 py-3 text-sm text-[#211a19] outline-none transition placeholder:text-[#aaa19a] focus:border-[#d8a6a6] focus:ring-2 focus:ring-[#d8a6a6]/20";

export default function CompleteFirstLoginPage() {
  const router = useRouter();
  const { me, loading } = useMe();
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!loading && me && !me.mustChangePassword) {
      router.replace(me.roleTier === "admin" ? "/admin" : "/staff");
    }
  }, [loading, me, router]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (newPassword !== confirmPassword) {
      setError("Passwords do not match.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      await api("/auth/complete-first-login", {
        method: "POST",
        body: { newPassword, confirmPassword },
      });
      router.replace(me?.roleTier === "admin" ? "/admin" : "/staff");
      router.refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not update password.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthFrame>
      <div>
        <h2 className="text-3xl font-medium tracking-tight">Set your permanent password</h2>
        <p className="mt-2 max-w-sm text-sm leading-relaxed text-[#827a74]">
          Your administrator requires a password change before accessing the workspace.
        </p>

        <form className="mt-8 space-y-5" onSubmit={submit}>
          <label className="block text-xs font-medium">
            New password
            <input type="password" minLength={8} required className={fieldClass} placeholder="8+ chars, 1 uppercase, 1 number/symbol" value={newPassword} onChange={(e) => setNewPassword(e.target.value)} />
          </label>
          <label className="block text-xs font-medium">
            Confirm new password
            <input type="password" minLength={8} required className={fieldClass} value={confirmPassword} onChange={(e) => setConfirmPassword(e.target.value)} />
          </label>
          {error && <p role="alert" className="rounded-md bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>}
          <button type="submit" disabled={busy || loading} className="w-full rounded-md bg-[#d6a08f] px-5 py-3.5 text-sm font-medium text-white hover:bg-[#c58e7d] disabled:opacity-60">
            {busy ? "Saving…" : "Unlock workspace"}
          </button>
        </form>
      </div>
    </AuthFrame>
  );
}
