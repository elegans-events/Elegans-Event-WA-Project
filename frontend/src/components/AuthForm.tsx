"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import { getSupabaseBrowserClient } from "@/lib/supabase";
import { PasswordInput, PhoneInput } from "@/components/FormControls";

type AuthMode = "login" | "signup" | "forgot" | "reset";

const fieldClass =
  "mt-2 w-full rounded-md border border-[#e7dfd8] bg-white px-4 py-3 text-sm text-[#211a19] outline-none transition placeholder:text-[#aaa19a] focus:border-[#d8a6a6] focus:ring-2 focus:ring-[#d8a6a6]/20";

export default function AuthForm({ mode }: { mode: AuthMode }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [hasRecoverySession, setHasRecoverySession] = useState(false);
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");

  useEffect(() => {
    if (mode !== "reset") return;
    let active = true;
    getSupabaseBrowserClient()
      .auth.getSession()
      .then(({ data, error: sessionError }) => {
        if (!active) return;
        if (sessionError) setError(sessionError.message);
        setHasRecoverySession(Boolean(data.session));
      })
      .catch((cause: unknown) => {
        if (active) {
          setError(
            cause instanceof Error ? cause.message : "Unable to verify reset link.",
          );
        }
      });
    return () => {
      active = false;
    };
  }, [mode]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    setMessage("");

    try {
      const supabase = getSupabaseBrowserClient();
      if (mode === "signup") {
        if (password.length < 8) throw new Error("Use at least 8 characters for your password.");
        if (password !== confirmPassword) throw new Error("Your passwords do not match.");
        const { data, error: authError } = await supabase.auth.signUp({
          email: email.trim(),
          password,
          options: {
            emailRedirectTo: `${window.location.origin}/spaces`,
            data: {
              account_type: "client",
              full_name: fullName.trim(),
              phone: phone.trim() || null,
            },
          },
        });
        if (authError) throw authError;
        if (data.session) {
          router.push("/spaces");
          router.refresh();
          return;
        }
        setMessage("Check your email to confirm your account, then sign in to browse available spaces.");
      } else if (mode === "login") {
        const { data, error: authError } = await supabase.auth.signInWithPassword({
          email: email.trim(),
          password,
        });
        if (authError) throw authError;
        const { data: staff, error: staffError } = await supabase
          .from("staff_profiles")
          .select("id, status, role_tier, must_change_password")
          .eq("id", data.user.id)
          .maybeSingle();
        if (staffError) throw staffError;
        if (staff && staff.status !== "active") {
          await supabase.auth.signOut();
          throw new Error("This staff account is inactive. Please contact an administrator.");
        }
        if (staff?.must_change_password) {
          router.push("/complete-first-login");
          router.refresh();
          return;
        }
        const nextParam = typeof window !== "undefined" ? new URLSearchParams(window.location.search).get("next") : null;
        const safeNext = nextParam && nextParam.startsWith("/") && !nextParam.startsWith("//") ? nextParam : null;
        router.push(
          safeNext || (staff ? (staff.role_tier === "admin" ? "/admin" : "/staff") : "/spaces"),
        );
        router.refresh();
        return;
      } else if (mode === "forgot") {
        const { error: authError } = await supabase.auth.resetPasswordForEmail(
          email.trim(),
          { redirectTo: `${window.location.origin}/confirm-password` },
        );
        if (authError) throw authError;
        setMessage("If an account exists for that email, password reset instructions are on their way.");
      } else {
        if (!hasRecoverySession) {
          throw new Error("This password reset link is invalid or expired. Request a new reset link.");
        }
        if (password.length < 8) throw new Error("Use at least 8 characters for your password.");
        if (password !== confirmPassword) throw new Error("Your passwords do not match.");
        const { error: authError } = await supabase.auth.updateUser({ password });
        if (authError) throw authError;
        await supabase.auth.signOut();
        router.push("/login?passwordUpdated=1");
        router.refresh();
        return;
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Something went wrong. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  const headings: Record<AuthMode, { title: string; description: string }> = {
    login: { title: "Welcome back", description: "Sign in to access your account." },
    signup: { title: "Create your account", description: "Join us to explore and request your perfect event space." },
    forgot: { title: "Forgot password?", description: "Enter your registered email address and we'll send you instructions to reset your password." },
    reset: { title: "Reset password", description: "Enter your new password below to regain secure access to your account." },
  };
  const heading = headings[mode];

  return (
    <div>
      <h2 className="text-3xl font-medium tracking-tight">{heading.title}</h2>
      <p className="mt-2 max-w-sm text-sm leading-relaxed text-[#827a74]">{heading.description}</p>

      <form
        className="mt-8 space-y-5"
        onSubmit={submit}
        onFocusCapture={(event) => {
          if (window.matchMedia("(max-width: 1024px)").matches) {
            window.setTimeout(() => event.target.scrollIntoView({ block: "center", behavior: "smooth" }), 350);
          }
        }}
      >
        {mode === "signup" && (
          <>
            <label className="block text-xs font-medium">
              Full name
              <input autoComplete="name" className={fieldClass} value={fullName} onChange={(event) => setFullName(event.target.value)} required />
            </label>
            <label className="block text-xs font-medium">
              Phone number <span className="font-normal text-[#9b928c]">(optional)</span>
              <PhoneInput value={phone} onChange={setPhone} className={fieldClass} />
            </label>
          </>
        )}
        {mode !== "reset" && (
          <label className="block text-xs font-medium">
            Email address
            <input autoComplete="email" type="email" className={fieldClass} placeholder="name@example.com" value={email} onChange={(event) => setEmail(event.target.value)} required />
          </label>
        )}
        {(mode === "login" || mode === "signup" || mode === "reset") && (
          <label className="block text-xs font-medium">
            {mode === "reset" ? "New password" : "Password"}
            <PasswordInput autoComplete={mode === "login" ? "current-password" : "new-password"} className={`${fieldClass} mt-2`} placeholder="At least 8 characters" value={password} onChange={setPassword} required />
          </label>
        )}
        {(mode === "signup" || mode === "reset") && (
          <label className="block text-xs font-medium">
            Confirm password
            <PasswordInput autoComplete="new-password" className={`${fieldClass} mt-2`} placeholder="Re-enter your password" value={confirmPassword} onChange={setConfirmPassword} required />
          </label>
        )}
        {mode === "login" && (
          <div className="flex items-center justify-between text-xs text-[#827a74]">
            <span>Secure access to your portal</span>
            <Link href="/forgot-password" className="text-[#bc8274] hover:underline">Forgot password?</Link>
          </div>
        )}
        {mode === "reset" && !hasRecoverySession && (
          <p className="rounded-md bg-[#f3e7e1] px-4 py-3 text-xs leading-relaxed text-[#80594f]">
            Your reset link is being verified. If it has expired, request a new one.
          </p>
        )}
        {error && <p role="alert" className="rounded-md bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>}
        {message && <p role="status" className="rounded-md bg-green-50 px-4 py-3 text-sm text-green-800">{message}</p>}
        <button
          type="submit"
          disabled={busy || (mode === "reset" && !hasRecoverySession)}
          className="w-full rounded-md bg-[#d6a08f] px-5 py-3.5 text-sm font-medium text-white transition hover:bg-[#c58e7d] disabled:cursor-not-allowed disabled:opacity-60"
        >
          {busy ? "Please wait…" : mode === "login" ? "Log in" : mode === "signup" ? "Create account" : mode === "forgot" ? "Send reset link" : "Update password"}
        </button>
      </form>

      <div className="mt-6 text-center text-xs text-[#8b817a]">
        {mode === "login" && <>New to Élégans? <Link href="/signup" className="font-medium text-[#bc8274] hover:underline">Create an account</Link></>}
        {mode === "signup" && <>Already have an account? <Link href="/login" className="font-medium text-[#bc8274] hover:underline">Log in</Link></>}
        {(mode === "forgot" || mode === "reset") && <Link href="/login" className="font-medium text-[#bc8274] hover:underline">← Back to Login</Link>}
      </div>
    </div>
  );
}
