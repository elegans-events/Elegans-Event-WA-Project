"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState, type FormEvent } from "react";
import AuthFrame from "@/components/AuthFrame";
import { publicGet, publicPost } from "@/lib/api";

interface InvitePreview {
  emailMasked: string;
  fullName: string;
  specialtyTitle: string;
}

const fieldClass =
  "mt-2 w-full rounded-md border border-[#e7dfd8] bg-white px-4 py-3 text-sm text-[#211a19] outline-none transition placeholder:text-[#aaa19a] focus:border-[#d8a6a6] focus:ring-2 focus:ring-[#d8a6a6]/20";

function AcceptInviteInner() {
  const router = useRouter();
  const params = useSearchParams();
  const token = params.get("token") || "";
  const [invite, setInvite] = useState<InvitePreview | null>(null);
  const [loading, setLoading] = useState(Boolean(token));
  const [error, setError] = useState(token ? "" : "Invitation token is missing from this URL.");
  const [phone, setPhone] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!token) return;
    let active = true;
    publicGet<InvitePreview>(`/auth/invite/${encodeURIComponent(token)}`)
      .then((res) => { if (active) setInvite(res); })
      .catch((cause: unknown) => {
        if (active) setError(cause instanceof Error ? cause.message : "Invalid or expired invitation.");
      })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [token]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (newPassword !== confirmPassword) {
      setError("Passwords do not match.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      await publicPost("/auth/accept-invite", {
        token,
        newPassword,
        confirmPassword,
        ...(phone.trim() ? { phone: phone.trim() } : {}),
      });
      router.push("/login?invited=1");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to activate account.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div>
      <h2 className="text-3xl font-medium tracking-tight">Accept invitation</h2>
      <p className="mt-2 max-w-sm text-sm leading-relaxed text-[#827a74]">
        Activate your Élégans Events studio account and set your personal password.
      </p>

      {loading ? (
        <p className="mt-8 text-sm text-[#827a74]">Verifying invitation link…</p>
      ) : invite ? (
        <form className="mt-8 space-y-5" onSubmit={submit}>
          <div className="rounded-md border border-[#e7dfd8] bg-white p-4 text-sm">
            <p className="font-medium">{invite.fullName}</p>
            <p className="text-xs text-[#827a74]">{invite.emailMasked} · {invite.specialtyTitle}</p>
          </div>
          <label className="block text-xs font-medium">
            Phone number <span className="font-normal text-[#9b928c]">(optional)</span>
            <input autoComplete="tel" className={fieldClass} value={phone} onChange={(e) => setPhone(e.target.value)} />
          </label>
          <label className="block text-xs font-medium">
            New password
            <input type="password" minLength={8} required className={fieldClass} placeholder="8+ chars, 1 uppercase, 1 number/symbol" value={newPassword} onChange={(e) => setNewPassword(e.target.value)} />
          </label>
          <label className="block text-xs font-medium">
            Confirm password
            <input type="password" minLength={8} required className={fieldClass} value={confirmPassword} onChange={(e) => setConfirmPassword(e.target.value)} />
          </label>
          {error && <p role="alert" className="rounded-md bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>}
          <button type="submit" disabled={busy} className="w-full rounded-md bg-[#d6a08f] px-5 py-3.5 text-sm font-medium text-white hover:bg-[#c58e7d] disabled:opacity-60">
            {busy ? "Activating…" : "Activate account"}
          </button>
        </form>
      ) : (
        <div className="mt-8 space-y-4">
          <p role="alert" className="rounded-md bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>
          <Link href="/login" className="inline-block text-xs font-medium text-[#bc8274] hover:underline">← Go to Login</Link>
        </div>
      )}
    </div>
  );
}

export default function AcceptInvitePage() {
  return (
    <AuthFrame>
      <Suspense fallback={<p className="text-sm text-[#827a74]">Loading invitation…</p>}>
        <AcceptInviteInner />
      </Suspense>
    </AuthFrame>
  );
}
