"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import type { Database } from "@/lib/database.types";
import { getSupabaseBrowserClient } from "@/lib/supabase";

type Space = Database["public"]["Tables"]["spaces"]["Row"];
type SpaceRequest = Database["public"]["Tables"]["space_booking_requests"]["Row"];
type RequestWithSpace = SpaceRequest & { spaceName: string };

const cardClass = "rounded-2xl border border-[#4e3b55]/60 bg-[#2a1d32] p-6";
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
  const [clientEmail, setClientEmail] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [selectedSpace, setSelectedSpace] = useState<Space | null>(null);
  const [selectedDate, setSelectedDate] = useState("");
  const [eventNotes, setEventNotes] = useState("");
  const [sending, setSending] = useState(false);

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
        return { redirect: "/login?next=/spaces" as const };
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
          supabase.from("customer_profiles").select("full_name, email").eq("id", userData.user.id).maybeSingle(),
          supabase.from("spaces").select("*").eq("is_active", true).order("name"),
        ]);
      if (profileError) throw profileError;
      if (spacesError) throw spacesError;
      if (!profile) {
        return { missingProfile: true as const };
      }
      const nextSpaces = spaceRows ?? [];
      const nextRequests = await loadRequests(userData.user.id, nextSpaces);
      return { profile, spaces: nextSpaces, requests: nextRequests };
    }

    void fetchPortal()
      .then((result) => {
        if (!active) return;
        setError("");
        if ("redirect" in result && result.redirect) {
          router.replace(result.redirect);
          return;
        }
        if ("missingProfile" in result && result.missingProfile) {
          setError("Your client profile is not ready yet. Please sign out and sign in again, or contact support.");
          return;
        }
        if (result.profile) {
          setClientName(result.profile.full_name);
          setClientEmail(result.profile.email);
          setSpaces(result.spaces ?? []);
          setRequests(result.requests ?? []);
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
    setSelectedSpace(space);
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
      setSelectedSpace(null);
      setNotice("Your request has been sent to our team. We’ll be in touch to confirm the space.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to send your request.");
    } finally {
      setSending(false);
    }
  }

  return (
    <div className="min-h-screen bg-ink px-5 pb-20 pt-32 text-white sm:px-8">
      <div className="mx-auto max-w-page">
        <div className="flex flex-col justify-between gap-5 border-b border-white/10 pb-8 sm:flex-row sm:items-end">
          <div>
            <p className="eyebrow">Client portal</p>
            <h1 className="mt-2 text-3xl sm:text-4xl">Welcome{clientName ? `, ${clientName}` : ""}</h1>
            <p className="mt-2 text-sm text-white/55">Browse our spaces and send a request for a date that works for you.</p>
          </div>
          <div className="flex items-center gap-3">
            {clientEmail && <span className="hidden text-xs text-white/55 sm:inline">{clientEmail}</span>}
            <button type="button" onClick={signOut} className={quietButtonClass}>Sign out</button>
          </div>
        </div>

        <section className="mt-10">
          <div className="mb-5 flex items-end justify-between">
            <div>
              <p className="eyebrow">Find your setting</p>
              <h2 className="mt-2 text-2xl">Available spaces</h2>
            </div>
            <span className="text-xs text-white/45">{spaceCount} available</span>
          </div>
          {error && <p role="alert" className="mb-5 rounded-xl border border-red-300/20 bg-red-950/30 p-4 text-sm text-red-200">{error}</p>}
          {notice && <p role="status" className="mb-5 rounded-xl border border-green-300/20 bg-green-950/30 p-4 text-sm text-green-200">{notice}</p>}
          {loading ? (
            <p className="py-12 text-center text-sm text-white/55">Loading available spaces…</p>
          ) : spaces.length === 0 ? (
            <div className={cardClass}><p className="text-sm text-white/70">There are no spaces available at the moment. Please check back soon.</p></div>
          ) : (
            <ul className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
              {spaces.map((space) => (
                <li key={space.id} className={cardClass}>
                  <p className="eyebrow">Élégans venue</p>
                  <h3 className="mt-3 text-xl">{space.name}</h3>
                  <p className="mt-2 text-sm text-white/65">{money(space.price, space.currency)} <span className="text-white/35">/ event</span></p>
                  <p className="mt-5 text-xs text-white/45">Available dates</p>
                  <p className="mt-1 text-sm text-white/80">{formatDate(space.available_from)} – {formatDate(space.available_until)}</p>
                  {space.unavailable_dates.length > 0 && (
                    <p className="mt-2 text-xs text-white/40">{space.unavailable_dates.length} unavailable date{space.unavailable_dates.length === 1 ? "" : "s"} excluded</p>
                  )}
                  <button type="button" onClick={() => beginRequest(space)} className="btn btn-rose mt-6 w-full justify-center">Request this space</button>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="mt-16">
          <div className="mb-5">
            <p className="eyebrow">Your activity</p>
            <h2 className="mt-2 text-2xl">Booking requests</h2>
          </div>
          {requests.length === 0 ? (
            <div className={cardClass}><p className="text-sm text-white/65">Your requests will appear here after you choose a space and date.</p></div>
          ) : (
            <ul className="space-y-3">
              {requests.map((request) => (
                <li key={request.id} className={`${cardClass} flex flex-col justify-between gap-3 sm:flex-row sm:items-center`}>
                  <div>
                    <h3 className="font-medium">{request.spaceName}</h3>
                    <p className="mt-1 text-xs text-white/55">{formatDate(request.requested_date)}</p>
                  </div>
                  <span className="w-fit rounded-full border border-rose/30 px-3 py-1 text-[10px] uppercase tracking-wider text-rose">{request.status.replace("_", " ")}</span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      {selectedSpace && (
        <div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-black/70 p-4" role="presentation" onMouseDown={(event) => {
          if (event.target === event.currentTarget) setSelectedSpace(null);
        }}>
          <section role="dialog" aria-modal="true" aria-labelledby="request-title" className="my-auto w-full max-w-lg rounded-2xl bg-[#faf7f2] p-6 text-[#251e1d] shadow-2xl sm:p-8">
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="text-[10px] uppercase tracking-[0.2em] text-[#bc8274]">Space request</p>
                <h2 id="request-title" className="mt-2 text-2xl">{selectedSpace.name}</h2>
                <p className="mt-1 text-sm text-[#827a74]">{money(selectedSpace.price, selectedSpace.currency)} per event</p>
              </div>
              <button type="button" onClick={() => setSelectedSpace(null)} className="rounded-full px-3 py-1 text-xl text-[#827a74]" aria-label="Close request form">×</button>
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
      {!loading && !clientName && !error && (
        <p className="sr-only"><Link href="/login">Sign in</Link></p>
      )}
    </div>
  );
}
