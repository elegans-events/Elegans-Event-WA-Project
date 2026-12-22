"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import type { Database } from "@/lib/database.types";
import { getSupabaseBrowserClient } from "@/lib/supabase";
import { resolveAvatarUrl } from "@/lib/avatars";
import { Avatar } from "@/components/DashboardUi";

type Space = Database["public"]["Tables"]["spaces"]["Row"];
type SpaceRequest = Database["public"]["Tables"]["space_booking_requests"]["Row"];
type RequestWithSpace = SpaceRequest & { spaceName: string };

const cardClass = "rounded-2xl border border-line bg-white p-6 text-ink shadow-card";
const quietButtonClass = "rounded-full border border-white/15 px-4 py-2 text-xs text-white/80 transition hover:bg-white/10";

function dateKey(date: Date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function getTomorrowKey() {
  const tomorrow = new Date();
  tomorrow.setDate(tomorrow.getDate() + 1);
  return dateKey(tomorrow);
}

function formatDate(value: string) {
  return new Date(`${value}T00:00:00`).toLocaleDateString(undefined, {
    month: "long",
    day: "numeric",
    year: "numeric",
  });
}

function CalendarPicker({
  space,
  selectedDate,
  onSelect,
}: {
  space: Space;
  selectedDate: string;
  onSelect: (date: string) => void;
}) {
  const [month, setMonth] = useState(() => {
    const tomorrow = getTomorrowKey();
    const firstEligibleDate =
      space.available_from > tomorrow ? space.available_from : tomorrow;
    return new Date(`${firstEligibleDate}T00:00:00`);
  });

  const firstDay = new Date(month.getFullYear(), month.getMonth(), 1).getDay();
  const daysInMonth = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate();
  const cells: Array<number | null> = [
    ...Array.from({ length: firstDay }, () => null),
    ...Array.from({ length: daysInMonth }, (_, index) => index + 1),
  ];
  const tomorrow = getTomorrowKey();
  const priorMonth = new Date(month.getFullYear(), month.getMonth() - 1, 1);
  const nextMonth = new Date(month.getFullYear(), month.getMonth() + 1, 1);
  const canGoBack = dateKey(new Date(month.getFullYear(), month.getMonth(), 1)) >
    dateKey(new Date(`${space.available_from}T00:00:00`)) &&
    dateKey(priorMonth) >= dateKey(new Date(`${tomorrow.slice(0, 7)}-01T00:00:00`));
  const canGoForward =
    dateKey(new Date(nextMonth.getFullYear(), nextMonth.getMonth(), 1)) <=
    dateKey(new Date(`${space.available_until}T00:00:00`));

  function isSelectable(day: number) {
    const candidate = dateKey(new Date(month.getFullYear(), month.getMonth(), day));
    return (
      candidate >= tomorrow &&
      candidate >= space.available_from &&
      candidate <= space.available_until &&
      !space.unavailable_dates.includes(candidate)
    );
  }

  return (
    <div className="mt-4 rounded-xl border border-[#e9e1db] bg-white p-4 text-[#251e1d]">
      <div className="mb-4 flex items-center justify-between">
        <button type="button" className="rounded-full px-3 py-1 text-[#bc8274] disabled:opacity-30" disabled={!canGoBack} onClick={() => setMonth(priorMonth)} aria-label="Previous month">←</button>
        <h4 className="text-sm font-medium">{month.toLocaleDateString(undefined, { month: "long", year: "numeric" })}</h4>
        <button type="button" className="rounded-full px-3 py-1 text-[#bc8274] disabled:opacity-30" disabled={!canGoForward} onClick={() => setMonth(nextMonth)} aria-label="Next month">→</button>
      </div>
      <div className="grid grid-cols-7 gap-1 text-center text-[10px] text-[#938982]">
        {["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"].map((weekday) => <span key={weekday} className="py-1">{weekday}</span>)}
      </div>
      <div className="mt-1 grid grid-cols-7 gap-1">
        {cells.map((day, index) => {
          if (day === null) return <span key={`empty-${index}`} />;
          const value = dateKey(new Date(month.getFullYear(), month.getMonth(), day));
          const selectable = isSelectable(day);
          return (
            <button
              key={value}
              type="button"
              disabled={!selectable}
              aria-pressed={selectedDate === value}
              onClick={() => onSelect(value)}
              className={`aspect-square rounded-full text-xs transition ${
                selectedDate === value
                  ? "bg-[#d6a08f] text-white"
                  : selectable
                    ? "hover:bg-[#f3e7e1]"
                    : "cursor-not-allowed text-[#c8c0ba]/70 line-through"
              }`}
            >
              {day}
            </button>
          );
        })}
      </div>
      <p className="mt-3 text-[11px] leading-relaxed text-[#8b817a]">Unavailable dates are disabled. Select a future date to continue.</p>
    </div>
  );
}

function money(value: string, currency: string) {
  try {
    return new Intl.NumberFormat(undefined, { style: "currency", currency }).format(Number(value));
  } catch {
    return `${currency} ${Number(value).toLocaleString()}`;
  }
}

export default function SpacesPage() {
  const router = useRouter();
  const [spaces, setSpaces] = useState<Space[]>([]);
  const [requests, setRequests] = useState<RequestWithSpace[]>([]);
  const [clientName, setClientName] = useState("");
  const [savedClientName, setSavedClientName] = useState("");
  const [clientEmail, setClientEmail] = useState("");
  const [clientAvatarPath, setClientAvatarPath] = useState<string | null>(null);
  const [clientAvatarUrl, setClientAvatarUrl] = useState<string | null>(null);
  const [avatarError, setAvatarError] = useState("");
  const [profileOpen, setProfileOpen] = useState(false);
  const [profileSaving, setProfileSaving] = useState(false);
  const [profilePhoto, setProfilePhoto] = useState<File | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [selectedSpaceId, setSelectedSpaceId] = useState<string | null>(null);
  const selectedSpace = useMemo(
    () => spaces.find((space) => space.id === selectedSpaceId) ?? null,
    [spaces, selectedSpaceId],
  );
  const [selectedDate, setSelectedDate] = useState("");
  const [eventNotes, setEventNotes] = useState("");
  const [sending, setSending] = useState(false);
  const [publicMode, setPublicMode] = useState(false);

  const loadRequests = useCallback(async (clientId: string, spaceRows: Space[]) => {
    const { data, error: requestError } = await getSupabaseBrowserClient()
      .from("space_booking_requests")
      .select("*")
      .eq("client_id", clientId)
      .order("created_at", { ascending: false });
    if (requestError) throw requestError;
    const spaceNames = new Map(spaceRows.map((space) => [space.id, space.name]));
    return (data ?? []).map((request) => ({
      ...request,
      spaceName: spaceNames.get(request.space_id) ?? "Space",
    }));
  }, []);

  useEffect(() => {
    let active = true;
    async function fetchPortal() {
      const supabase = getSupabaseBrowserClient();
      const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
      if (sessionError) throw sessionError;
      if (!sessionData.session) {
        const { data: spaceRows, error: spacesError } = await supabase
          .from("spaces")
          .select("*")
          .eq("is_active", true)
          .order("name");
        if (spacesError) throw spacesError;
        return { publicMode: true as const, spaces: spaceRows ?? [] };
      }
      const { data: userData, error: userError } = await supabase.auth.getUser();
      if (userError) {
        if (userError.name === "AuthSessionMissingError") {
          return { redirect: "/login?next=/spaces" as const };
        }
        throw userError;
      }
      if (!userData.user) {
        return { redirect: "/login?next=/spaces" as const };
      }

      const [{ data: profile, error: profileError }, { data: spaceRows, error: spacesError }] =
        await Promise.all([
          supabase.from("customer_profiles").select("full_name, email, avatar_url").eq("id", userData.user.id).maybeSingle(),
          supabase.from("spaces").select("*").eq("is_active", true).order("name"),
        ]);
      if (profileError) throw profileError;
      if (spacesError) throw spacesError;
      if (!profile) {
        const { data: staff } = await supabase
          .from("staff_profiles")
          .select("role_tier, status")
          .eq("id", userData.user.id)
          .maybeSingle();
        if (staff && staff.status === "active") {
          return {
            redirect: (staff.role_tier === "admin" ? "/admin/spaces" : "/staff/spaces") as
              | "/admin/spaces"
              | "/staff/spaces",
          };
        }
        return { missingProfile: true as const };
      }
      const nextSpaces = spaceRows ?? [];
      const nextRequests = await loadRequests(userData.user.id, nextSpaces);
      return { profile, spaces: nextSpaces, requests: nextRequests };
    }

    void fetchPortal()
      .then(async (result) => {
        if (!active) return;
        setError("");
        if ("redirect" in result && result.redirect) {
          router.replace(result.redirect);
          return;
        }
        if ("publicMode" in result && result.publicMode) {
          setPublicMode(true);
          setSpaces(result.spaces ?? []);
          return;
        }
        if ("missingProfile" in result && result.missingProfile) {
          setError("Your client profile is not ready yet. Please sign out and sign in again, or contact support.");
          return;
        }
        if (result.profile) {
          setClientName(result.profile.full_name);
          setSavedClientName(result.profile.full_name);
          setClientEmail(result.profile.email);
          setClientAvatarPath(result.profile.avatar_url);
          try {
            setClientAvatarUrl(await resolveAvatarUrl(result.profile.avatar_url));
            setAvatarError("");
          } catch (cause) {
            setClientAvatarUrl(null);
            setAvatarError(cause instanceof Error ? cause.message : "Unable to load your profile photo.");
          }
          setSpaces(result.spaces ?? []);
          setRequests(result.requests ?? []);
          const cachedSpaceId = window.localStorage.getItem("elegans-selected-space");
          if (cachedSpaceId) {
            const cachedSpace = (result.spaces ?? []).find((space) => space.id === cachedSpaceId);
            if (cachedSpace) setSelectedSpaceId(cachedSpace.id);
          }
        }
      })
      .catch((cause: unknown) => {
        if (active) setError(cause instanceof Error ? cause.message : "Unable to load available spaces.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [loadRequests, router]);

  const spaceCount = useMemo(() => spaces.length, [spaces.length]);

  async function signOut() {
    const { error: signOutError } = await getSupabaseBrowserClient().auth.signOut();
    if (signOutError && signOutError.name !== "AuthSessionMissingError") {
      setError(signOutError.message);
      return;
    }
    router.push("/login");
  }

  function beginRequest(space: Space) {
    setError("");
    setNotice("");
    setSelectedDate("");
    setEventNotes("");
    if (publicMode) {
      window.localStorage.setItem("elegans-selected-space", space.id);
      window.localStorage.setItem("elegans-selected-space-name", space.name);
      router.push("/signup");
      return;
    }
    setSelectedSpaceId(space.id);
  }

  async function submitRequest(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedSpace || !selectedDate) {
      setError("Choose one of the available future dates first.");
      return;
    }
    setSending(true);
    setError("");
    try {
      const supabase = getSupabaseBrowserClient();
      const { data: userData, error: userError } = await supabase.auth.getUser();
      if (userError) throw userError;
      if (!userData.user) throw new Error("Please sign in again to submit your request.");
      const { error: insertError } = await supabase.from("space_booking_requests").insert({
        client_id: userData.user.id,
        space_id: selectedSpace.id,
        requested_date: selectedDate,
        event_notes: eventNotes.trim(),
      });
      if (insertError) throw insertError;
      const nextRequests = await loadRequests(userData.user.id, spaces);
      setRequests(nextRequests);
      setSelectedSpaceId(null);
      window.localStorage.removeItem("elegans-selected-space");
      window.localStorage.removeItem("elegans-selected-space-name");
      setNotice("Your request has been sent to our team. We’ll be in touch to confirm the space.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to send your request.");
    } finally {
      setSending(false);
    }
  }

  async function saveProfile(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fullName = clientName.trim();
    if (!fullName) {
      setError("Enter your name before saving.");
      return;
    }
    if (profilePhoto && (!["image/jpeg", "image/png", "image/webp"].includes(profilePhoto.type) || profilePhoto.size > 2 * 1024 * 1024)) {
      setError("Choose a JPEG, PNG, or WebP image up to 2 MB.");
      return;
    }

    setProfileSaving(true);
    setError("");
    try {
      const supabase = getSupabaseBrowserClient();
      const { data: userData, error: userError } = await supabase.auth.getUser();
      if (userError) throw userError;
      if (!userData.user) throw new Error("Please sign in again to update your profile.");

      let uploadedPath: string | null = null;
      if (profilePhoto) {
        const extension = profilePhoto.type === "image/jpeg" ? "jpg" : profilePhoto.type === "image/png" ? "png" : "webp";
        uploadedPath = `${userData.user.id}/avatar-${Date.now()}.${extension}`;
        const { error: uploadError } = await supabase.storage
          .from("avatars")
          .upload(uploadedPath, profilePhoto, { contentType: profilePhoto.type, upsert: false });
        if (uploadError) throw uploadError;
      }

      const { error: updateError } = await supabase
        .from("customer_profiles")
        .update({ full_name: fullName, ...(uploadedPath ? { avatar_url: uploadedPath } : {}) })
        .eq("id", userData.user.id);
      if (updateError) {
        if (uploadedPath) {
          const { error: cleanupError } = await supabase.storage.from("avatars").remove([uploadedPath]);
          if (cleanupError) {
            throw new Error(`${updateError.message}. The uploaded photo also could not be cleaned up: ${cleanupError.message}`);
          }
        }
        throw updateError;
      }

      setClientName(fullName);
      setSavedClientName(fullName);
      if (uploadedPath) {
        setClientAvatarPath(uploadedPath);
        setClientAvatarUrl(await resolveAvatarUrl(uploadedPath));
        setProfilePhoto(null);
        if (clientAvatarPath && clientAvatarPath !== uploadedPath) {
          const { error: removeError } = await supabase.storage.from("avatars").remove([clientAvatarPath]);
          if (removeError) throw new Error(`Profile saved, but the previous photo could not be removed: ${removeError.message}`);
        }
      }
      setProfileOpen(false);
      setNotice("Your profile has been updated.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to update your profile.");
    } finally {
      setProfileSaving(false);
    }
  }

  return (
    <div className="dashboard-shell min-h-screen lg:flex">
      <aside className="flex w-full shrink-0 flex-col bg-ink px-5 py-6 text-white lg:min-h-screen lg:w-64">
        <Link href="/" className="text-center text-lg font-medium tracking-wide">Élégans <span className="text-rose">Events</span></Link>
        <p className="mt-1 text-center text-[10px] uppercase tracking-[0.2em] text-white/40">Client portal</p>
        <nav aria-label="Client dashboard" className="mt-8 flex flex-wrap gap-2 lg:flex-col">
          <a href="#portal-dashboard" className="rounded-lg px-4 py-3 text-sm text-white/75 transition hover:bg-white/10 hover:text-white">Dashboard</a>
          <a href="#available-spaces" className="rounded-lg px-4 py-3 text-sm text-white/75 transition hover:bg-white/10 hover:text-white">Available spaces</a>
          <a href="#booking-requests" className="rounded-lg px-4 py-3 text-sm text-white/75 transition hover:bg-white/10 hover:text-white">Booking requests</a>
        </nav>
        <button type="button" onClick={signOut} className={`${quietButtonClass} mt-8 w-fit lg:mt-auto`}>Sign out</button>
      </aside>
      <div className="min-w-0 flex-1">
        <header className="flex justify-end px-4 pt-5 sm:px-8">
          <button type="button" onClick={() => { setClientName(savedClientName); setProfilePhoto(null); setError(""); setProfileOpen(true); }} className="flex items-center gap-2 rounded-full border border-line bg-white py-1 pl-1 pr-4 text-left shadow-card">
            <Avatar name={clientName} src={clientAvatarUrl} size={32} />
            <span className="leading-tight"><span className="block text-xs font-semibold">{clientName || "Client"}</span><span className="block text-[10px] text-neutral-500">Client account</span></span>
          </button>
        </header>
        {avatarError && <p role="alert" className="px-4 pt-2 text-xs text-red-700 sm:px-8">Profile photo unavailable: {avatarError}</p>}
        <main className="px-4 pb-12 pt-6 sm:px-8">
        <div className="mx-auto max-w-7xl">
          <div id="portal-dashboard" className="mb-8 scroll-mt-24">
            <p className="eyebrow">Client portal</p>
            <h1 className="mt-2 text-3xl font-semibold">Welcome{clientName ? `, ${clientName}` : ""}</h1>
            <p className="mt-2 text-sm text-neutral-500">Browse our spaces and send a request for a date that works for you.</p>
          </div>
        <section id="available-spaces" className="mt-8 scroll-mt-24">
          <div className="mb-5 flex items-end justify-between">
            <div>
              <p className="eyebrow">Find your setting</p>
              <h2 className="mt-2 text-2xl">Available spaces</h2>
            </div>
            <span className="text-xs text-neutral-500">{spaceCount} available</span>
          </div>
          {error && <p role="alert" className="mb-5 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">{error}</p>}
          {notice && <p role="status" className="mb-5 rounded-xl border border-green-200 bg-green-50 p-4 text-sm text-green-800">{notice}</p>}
          {loading ? (
            <p className="py-12 text-center text-sm text-neutral-500">Loading available spaces…</p>
          ) : spaces.length === 0 ? (
            <div className={cardClass}><p className="text-sm text-neutral-600">There are no spaces available at the moment. Please check back soon.</p></div>
          ) : (
            <ul className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
              {spaces.map((space) => (
                <li key={space.id} className={cardClass}>
                  <p className="eyebrow">Élégans venue</p>
                  <h3 className="mt-3 text-xl">{space.name}</h3>
                  <p className="mt-2 text-sm text-neutral-600">{money(space.price, space.currency)} <span className="text-neutral-400">/ event</span></p>
                  <p className="mt-5 text-xs text-neutral-500">Available dates</p>
                  <p className="mt-1 text-sm text-neutral-700">{formatDate(space.available_from)} – {formatDate(space.available_until)}</p>
                  {space.unavailable_dates.length > 0 && (
                    <p className="mt-2 text-xs text-neutral-500">{space.unavailable_dates.length} unavailable date{space.unavailable_dates.length === 1 ? "" : "s"} excluded</p>
                  )}
                  <button type="button" onClick={() => beginRequest(space)} className="btn btn-primary mt-6 w-full justify-center">Request this space</button>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section id="booking-requests" className="mt-12 scroll-mt-24">
          <div className="mb-5">
            <p className="eyebrow">Your activity</p>
            <h2 className="mt-2 text-2xl">Booking requests</h2>
          </div>
          {requests.length === 0 ? (
            <div className={cardClass}><p className="text-sm text-neutral-600">Your requests will appear here after you choose a space and date.</p></div>
          ) : (
            <ul className="space-y-3">
              {requests.map((request) => (
                <li key={request.id} className={`${cardClass} flex flex-col justify-between gap-3 sm:flex-row sm:items-center`}>
                  <div>
                    <h3 className="font-medium">{request.spaceName}</h3>
                    <p className="mt-1 text-xs text-neutral-500">{formatDate(request.requested_date)}</p>
                  </div>
                  <span className="w-fit rounded-full border border-rose/30 px-3 py-1 text-[10px] uppercase tracking-wider text-rose">{request.status.replace("_", " ")}</span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
      </main>

      {selectedSpace && (
        <div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-black/70 p-4" role="presentation" onMouseDown={(event) => {
          if (event.target === event.currentTarget) setSelectedSpaceId(null);
        }}>
          <section role="dialog" aria-modal="true" aria-labelledby="request-title" className="my-auto w-full max-w-lg rounded-2xl bg-[#faf7f2] p-6 text-[#251e1d] shadow-2xl sm:p-8">
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="text-[10px] uppercase tracking-[0.2em] text-[#bc8274]">Space request</p>
                <h2 id="request-title" className="mt-2 text-2xl">{selectedSpace.name}</h2>
                <p className="mt-1 text-sm text-[#827a74]">{money(selectedSpace.price, selectedSpace.currency)} per event</p>
              </div>
              <button type="button" onClick={() => setSelectedSpaceId(null)} className="rounded-full px-3 py-1 text-xl text-[#827a74]" aria-label="Close request form">×</button>
            </div>
            <form onSubmit={submitRequest} className="mt-5">
              <label className="text-xs font-medium">Select an available future date</label>
              <CalendarPicker space={selectedSpace} selectedDate={selectedDate} onSelect={setSelectedDate} />
              {selectedDate && <p className="mt-2 text-xs text-[#665b55]">Selected: {formatDate(selectedDate)}</p>}
              <label className="mt-5 block text-xs font-medium">
                Event details <span className="font-normal text-[#938982]">(optional)</span>
                <textarea value={eventNotes} onChange={(event) => setEventNotes(event.target.value)} maxLength={2000} rows={3} className="mt-2 w-full resize-y rounded-md border border-[#e7dfd8] bg-white px-4 py-3 text-sm outline-none focus:border-[#d8a6a6]" placeholder="Tell us a little about your event" />
              </label>
              {error && <p role="alert" className="mt-4 text-sm text-red-700">{error}</p>}
              <button type="submit" disabled={sending || !selectedDate} className="mt-5 w-full rounded-md bg-[#d6a08f] px-5 py-3.5 text-sm font-medium text-white hover:bg-[#c58e7d] disabled:cursor-not-allowed disabled:opacity-50">
                {sending ? "Sending request…" : "Send booking request"}
              </button>
            </form>
          </section>
        </div>
      )}
      {profileOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-black/60 p-4">
          <section role="dialog" aria-modal="true" aria-labelledby="profile-title" className="my-auto w-full max-w-lg rounded-2xl bg-white p-6 text-ink shadow-2xl sm:p-8">
            <div className="flex items-start justify-between gap-4">
              <div><p className="eyebrow">Your account</p><h2 id="profile-title" className="mt-2 text-2xl font-semibold">Edit profile</h2></div>
              <button type="button" onClick={() => { setProfileOpen(false); setProfilePhoto(null); setClientName(savedClientName); }} className="rounded-full px-3 py-1 text-xl text-neutral-500" aria-label="Close profile editor">×</button>
            </div>
            <form onSubmit={saveProfile} className="mt-6 space-y-5">
              <div className="flex items-center gap-4">
                <Avatar name={clientName} src={clientAvatarUrl} size={64} />
                <label className="cursor-pointer text-sm font-medium text-rose-deep hover:underline">
                  Change photo
                  <input type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" onChange={(event) => setProfilePhoto(event.target.files?.[0] ?? null)} />
                  <span className="mt-1 block text-xs font-normal text-neutral-500">JPEG, PNG or WebP, up to 2 MB</span>
                </label>
              </div>
              <label className="block text-xs font-medium">
                Name
                <input autoComplete="name" maxLength={160} required value={clientName} onChange={(event) => setClientName(event.target.value)} className="mt-2 w-full rounded-lg border border-line bg-white px-3 py-2.5 text-sm outline-none focus:border-rose" />
              </label>
              <label className="block text-xs font-medium">
                Email address
                <input value={clientEmail} readOnly className="mt-2 w-full rounded-lg border border-line bg-sand px-3 py-2.5 text-sm text-neutral-500" />
              </label>
              {error && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}
              <div className="flex justify-end gap-3">
                <button type="button" onClick={() => { setProfileOpen(false); setProfilePhoto(null); setClientName(savedClientName); }} className="btn-ghost">Cancel</button>
                <button type="submit" disabled={profileSaving} className="btn-primary">{profileSaving ? "Saving…" : "Save profile"}</button>
              </div>
            </form>
          </section>
        </div>
      )}
      {!loading && !clientName && !error && (
        <p className="sr-only"><Link href="/login">Sign in</Link></p>
      )}
      </div>
    </div>
  );
}
