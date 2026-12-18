"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import type { Database } from "@/lib/database.types";
import { getSupabaseBrowserClient } from "@/lib/supabase";

type Space = Database["public"]["Tables"]["spaces"]["Row"];
type SpaceRequest = Database["public"]["Tables"]["space_booking_requests"]["Row"];
type Customer = Pick<Database["public"]["Tables"]["customer_profiles"]["Row"], "id" | "full_name" | "email">;
type Currency = Database["public"]["Tables"]["spaces"]["Row"]["currency"];
type Draft = {
  id: string | null;
  name: string;
  price: string;
  currency: Currency;
  availableFrom: string;
  availableUntil: string;
  unavailableDates: string[];
  isActive: boolean;
};

const currencies: Currency[] = ["USD", "PKR", "GBP"];
const statuses: SpaceRequest["status"][] = ["new", "reviewing", "approved", "declined"];
const inputClass = "mt-2 w-full rounded-lg border border-white/10 bg-[#211827] px-3 py-2.5 text-sm text-white outline-none focus:border-rose";
const buttonClass = "rounded-full border border-white/15 px-4 py-2 text-xs text-white/80 transition hover:bg-white/10";

function dateKey(date: Date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

function formatDate(value: string) {
  return new Date(`${value}T00:00:00`).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

function formatPrice(value: string, currency: string) {
  try {
    return new Intl.NumberFormat(undefined, { style: "currency", currency }).format(Number(value));
  } catch {
    return `${currency} ${Number(value).toLocaleString()}`;
  }
}

function makeDraft(space?: Space): Draft {
  return {
    id: space?.id ?? null,
    name: space?.name ?? "",
    price: space?.price ?? "",
    currency: space?.currency ?? "USD",
    availableFrom: space?.available_from ?? "",
    availableUntil: space?.available_until ?? "",
    unavailableDates: space?.unavailable_dates ?? [],
    isActive: space?.is_active ?? true,
  };
}

function MultiDatePicker({
  draft,
  onChange,
}: {
  draft: Draft;
  onChange: (dates: string[]) => void;
}) {
  const [month, setMonth] = useState(() => {
    const seed = draft.availableFrom || dateKey(new Date());
    const date = new Date(`${seed}T00:00:00`);
    return new Date(date.getFullYear(), date.getMonth(), 1);
  });
  const firstDay = new Date(month.getFullYear(), month.getMonth(), 1).getDay();
  const daysInMonth = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate();
  const cells: Array<number | null> = [
    ...Array.from({ length: firstDay }, () => null),
    ...Array.from({ length: daysInMonth }, (_, index) => index + 1),
  ];

  function toggleDate(day: number) {
    const value = dateKey(new Date(month.getFullYear(), month.getMonth(), day));
    if (draft.unavailableDates.includes(value)) {
      onChange(draft.unavailableDates.filter((date) => date !== value));
    } else {
      onChange([...draft.unavailableDates, value].sort());
    }
  }

  return (
    <div className="mt-3 rounded-xl border border-white/10 bg-[#211827] p-4">
      <div className="mb-3 flex items-center justify-between">
        <button type="button" className="px-2 text-rose" aria-label="Previous month" onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() - 1, 1))}>←</button>
        <p className="text-sm font-medium">{month.toLocaleDateString(undefined, { month: "long", year: "numeric" })}</p>
        <button type="button" className="px-2 text-rose" aria-label="Next month" onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() + 1, 1))}>→</button>
      </div>
      <div className="grid grid-cols-7 gap-1 text-center text-[10px] text-white/40">
        {["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"].map((day) => <span key={day} className="py-1">{day}</span>)}
      </div>
      <div className="grid grid-cols-7 gap-1">
        {cells.map((day, index) => {
          if (day === null) return <span key={`blank-${index}`} />;
          const value = dateKey(new Date(month.getFullYear(), month.getMonth(), day));
          const insideRange =
            Boolean(draft.availableFrom && draft.availableUntil) &&
            value >= draft.availableFrom &&
            value <= draft.availableUntil;
          const selected = draft.unavailableDates.includes(value);
          return (
            <button
              key={value}
              type="button"
              disabled={!insideRange}
              aria-pressed={selected}
              onClick={() => toggleDate(day)}
              className={`aspect-square rounded-full text-xs transition disabled:cursor-not-allowed disabled:text-white/20 ${
                selected ? "bg-rose text-ink" : insideRange ? "text-white/80 hover:bg-white/10" : ""
              }`}
            >
              {day}
            </button>
          );
        })}
      </div>
      <p className="mt-3 text-[11px] text-white/45">Select any number of dates. Click a selected day again to restore availability.</p>
      {draft.unavailableDates.length > 0 && (
        <div className="mt-3 flex flex-wrap gap-2">
          {draft.unavailableDates.map((date) => (
            <span key={date} className="rounded-full bg-rose/15 px-2.5 py-1 text-[10px] text-rose">{formatDate(date)}</span>
          ))}
        </div>
      )}
    </div>
  );
}

export default function ManageSpacesPage() {
  const router = useRouter();
  const [spaces, setSpaces] = useState<Space[]>([]);
  const [requests, setRequests] = useState<SpaceRequest[]>([]);
  const [customers, setCustomers] = useState<Map<string, Customer>>(new Map());
  const [staffName, setStaffName] = useState("");
  const [isAdmin, setIsAdmin] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [draft, setDraft] = useState<Draft | null>(null);

  const fetchWorkspace = useCallback(async () => {
    const supabase = getSupabaseBrowserClient();
    const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
    if (sessionError) throw sessionError;
    if (!sessionData.session) {
      return { redirect: "/login" as const };
    }
    const { data: userData, error: userError } = await supabase.auth.getUser();
    if (userError) {
      if (userError.name === "AuthSessionMissingError") {
        return { redirect: "/login" as const };
      }
      throw userError;
    }
    if (!userData.user) {
      return { redirect: "/login" as const };
    }
    const { data: staff, error: staffError } = await supabase
      .from("staff_profiles")
      .select("role_tier, status, full_name")
      .eq("id", userData.user.id)
      .maybeSingle();
    if (staffError) throw staffError;
    if (!staff || staff.status !== "active") {
      return { redirect: "/spaces" as const };
    }

    const [
      { data: spaceRows, error: spacesError },
      { data: requestRows, error: requestsError },
      { data: customerRows, error: customersError },
    ] = await Promise.all([
      supabase.from("spaces").select("*").order("created_at", { ascending: false }),
      supabase.from("space_booking_requests").select("*").order("created_at", { ascending: false }),
      supabase.from("customer_profiles").select("id, full_name, email"),
    ]);
    if (spacesError) throw spacesError;
    if (requestsError) throw requestsError;
    if (customersError) throw customersError;
    return {
      staffName: staff.full_name,
      isAdmin: staff.role_tier === "admin",
      spaces: spaceRows ?? [],
      requests: requestRows ?? [],
      customers: new Map((customerRows ?? []).map((customer) => [customer.id, customer])),
    };
  }, []);

  const applyWorkspace = useCallback(
    (result: Awaited<ReturnType<typeof fetchWorkspace>>) => {
      if ("redirect" in result && result.redirect) {
        router.replace(result.redirect);
        return;
      }
      setStaffName(result.staffName ?? "");
      setIsAdmin(Boolean(result.isAdmin));
      setSpaces(result.spaces ?? []);
      setRequests(result.requests ?? []);
      setCustomers(result.customers ?? new Map());
    },
    [router],
  );

  const loadWorkspace = useCallback(async () => {
    const result = await fetchWorkspace();
    applyWorkspace(result);
  }, [applyWorkspace, fetchWorkspace]);

  useEffect(() => {
    let active = true;
    void fetchWorkspace()
      .then((result) => {
        if (active) applyWorkspace(result);
      })
      .catch((cause: unknown) => {
        if (active) setError(cause instanceof Error ? cause.message : "Unable to load the spaces workspace.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    const refresh = window.setInterval(() => {
      void fetchWorkspace()
        .then((result) => {
          if (active) applyWorkspace(result);
        })
        .catch((cause: unknown) => {
          if (active) setError(cause instanceof Error ? cause.message : "Unable to refresh space requests.");
        });
    }, 30_000);
    return () => {
      active = false;
      window.clearInterval(refresh);
    };
  }, [applyWorkspace, fetchWorkspace]);

  async function saveSpace(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!draft) return;
    setError("");
    setNotice("");
    if (draft.availableUntil < draft.availableFrom) {
      setError("The availability end date must be on or after the start date.");
      return;
    }
    const parsedPrice = Number(draft.price);
    if (!Number.isFinite(parsedPrice) || parsedPrice < 0) {
      setError("Please enter a valid non-negative price.");
      return;
    }
    const formattedPrice = parsedPrice.toFixed(2);
    setSaving(true);
    try {
      const supabase = getSupabaseBrowserClient();
      const { data: userData, error: userError } = await supabase.auth.getUser();
      if (userError) throw userError;
      if (!userData.user) throw new Error("Please sign in again to save a space.");
      const dateValues = draft.unavailableDates.filter(
        (date) => date >= draft.availableFrom && date <= draft.availableUntil,
      );
      if (draft.id) {
        const updates = {
          price: formattedPrice,
          currency: draft.currency,
          available_from: draft.availableFrom,
          available_until: draft.availableUntil,
          unavailable_dates: dateValues,
          ...(isAdmin ? { name: draft.name.trim(), is_active: draft.isActive } : {}),
        };
        const { error: saveError } = await supabase.from("spaces").update(updates).eq("id", draft.id);
        if (saveError) throw saveError;
        setNotice("Space information updated.");
      } else {
        const { error: saveError } = await supabase.from("spaces").insert({
          name: draft.name.trim(),
          price: formattedPrice,
          currency: draft.currency,
          available_from: draft.availableFrom,
          available_until: draft.availableUntil,
          unavailable_dates: dateValues,
          created_by: userData.user.id,
        });
        if (saveError) throw saveError;
        setNotice("Space added to the available spaces list.");
      }
      setDraft(null);
      await loadWorkspace();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to save space information.");
    } finally {
      setSaving(false);
    }
  }

  async function updateRequestStatus(id: string, value: string) {
    const status = statuses.find((candidate) => candidate === value);
    if (!status) return;
    setError("");
    const { error: updateError } = await getSupabaseBrowserClient()
      .from("space_booking_requests")
      .update({ status })
      .eq("id", id);
    if (updateError) {
      setError(updateError.message);
      return;
    }
    setNotice("Request status updated.");
    await loadWorkspace();
  }

  async function signOut() {
    const { error: signOutError } = await getSupabaseBrowserClient().auth.signOut();
    if (signOutError) {
      setError(signOutError.message);
      return;
    }
    router.push("/login");
  }

  return (
    <div className="min-h-screen bg-ink text-white lg:flex">
      <aside className="flex w-full shrink-0 flex-col border-b border-white/10 bg-[#1d1521] px-5 py-6 lg:min-h-screen lg:w-64 lg:border-b-0 lg:border-r">
        <Link href="/" className="text-lg font-medium tracking-wide">Élégans <span className="text-rose">Events</span></Link>
        <p className="mt-1 text-[10px] uppercase tracking-[0.2em] text-white/40">Operations workspace</p>
        <nav aria-label="Workspace" className="mt-8 flex gap-2 lg:flex-col">
          <Link href="/workspace/spaces" aria-current="page" className="rounded-lg bg-rose/15 px-4 py-3 text-sm text-rose">Spaces</Link>
        </nav>
        <div className="mt-auto hidden pt-10 lg:block">
          <p className="truncate text-xs text-white/50">{staffName || "Staff account"}</p>
          <button type="button" onClick={signOut} className={`${buttonClass} mt-3 w-full`}>Sign out</button>
        </div>
        <button type="button" onClick={signOut} className={`${buttonClass} ml-auto lg:hidden`}>Sign out</button>
      </aside>

      <main className="min-w-0 flex-1 px-5 py-8 sm:px-8 lg:px-10">
        <div className="mx-auto max-w-6xl">
          <header className="flex flex-col justify-between gap-4 border-b border-white/10 pb-6 sm:flex-row sm:items-end">
            <div>
              <p className="eyebrow">Space management</p>
              <h1 className="mt-2 text-3xl">Spaces &amp; requests</h1>
              <p className="mt-2 text-sm text-white/50">{isAdmin ? "Administrator access" : "Staff access"} · booking requests refresh automatically</p>
            </div>
            <button type="button" onClick={() => setDraft(makeDraft())} className="btn btn-rose w-fit">+ Add space</button>
          </header>

          {error && <p role="alert" className="mt-5 rounded-xl border border-red-300/20 bg-red-950/30 p-4 text-sm text-red-200">{error}</p>}
          {notice && <p role="status" className="mt-5 rounded-xl border border-green-300/20 bg-green-950/30 p-4 text-sm text-green-200">{notice}</p>}

          <section className="mt-8">
            <div className="mb-4 flex items-end justify-between">
              <div><p className="eyebrow">Inventory</p><h2 className="mt-1 text-xl">Available spaces</h2></div>
              <span className="text-xs text-white/40">{spaces.length} total</span>
            </div>
            {loading ? <p className="py-8 text-sm text-white/50">Loading workspace…</p> : spaces.length === 0 ? (
              <div className="rounded-xl border border-white/10 bg-plum p-5 text-sm text-white/55">No spaces have been added yet.</div>
            ) : (
              <ul className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
                {spaces.map((space) => (
                  <li key={space.id} className="rounded-xl border border-white/10 bg-plum p-5">
                    <div className="flex items-start justify-between gap-3">
                      <div><h3 className="font-medium">{space.name}</h3><p className="mt-1 text-sm text-white/65">{formatPrice(space.price, space.currency)}</p></div>
                      <span className={`rounded-full px-2.5 py-1 text-[9px] uppercase tracking-wider ${space.is_active ? "bg-green-300/10 text-green-200" : "bg-white/10 text-white/45"}`}>{space.is_active ? "Listed" : "Hidden"}</span>
                    </div>
                    <p className="mt-4 text-xs text-white/50">{formatDate(space.available_from)} – {formatDate(space.available_until)}</p>
                    <p className="mt-1 text-xs text-white/40">{space.unavailable_dates.length} excluded date{space.unavailable_dates.length === 1 ? "" : "s"}</p>
                    <button type="button" onClick={() => setDraft(makeDraft(space))} className={`${buttonClass} mt-4`}>Edit space</button>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="mt-12">
            <div className="mb-4 flex items-end justify-between">
              <div><p className="eyebrow">Client activity</p><h2 className="mt-1 text-xl">Booking requests</h2></div>
              <span className="text-xs text-white/40">{requests.length} requests</span>
            </div>
            {requests.length === 0 ? (
              <div className="rounded-xl border border-white/10 bg-plum p-5 text-sm text-white/55">New client requests will appear here.</div>
            ) : (
              <div className="overflow-x-auto rounded-xl border border-white/10">
                <table className="w-full min-w-[700px] text-left text-sm">
                  <thead className="bg-white/[0.04] text-[10px] uppercase tracking-wider text-white/45">
                    <tr><th className="px-4 py-3 font-medium">Client</th><th className="px-4 py-3 font-medium">Space</th><th className="px-4 py-3 font-medium">Requested date</th><th className="px-4 py-3 font-medium">Event details</th><th className="px-4 py-3 font-medium">Status</th></tr>
                  </thead>
                  <tbody className="divide-y divide-white/10">
                    {requests.map((request) => {
                      const customer = customers.get(request.client_id);
                      const space = spaces.find((row) => row.id === request.space_id);
                      return (
                        <tr key={request.id} className="bg-plum/70 align-top">
                          <td className="px-4 py-4"><p>{customer?.full_name ?? "Client"}</p><p className="mt-1 text-xs text-white/40">{customer?.email ?? ""}</p></td>
                          <td className="px-4 py-4">{space?.name ?? "Space"}</td>
                          <td className="px-4 py-4 whitespace-nowrap">{formatDate(request.requested_date)}</td>
                          <td className="max-w-56 px-4 py-4 text-xs leading-relaxed text-white/55">{request.event_notes || "—"}</td>
                          <td className="px-4 py-4">
                            <select aria-label={`Request status for ${customer?.full_name ?? "client"}`} value={request.status} onChange={(event) => void updateRequestStatus(request.id, event.currentTarget.value)} className="rounded-md border border-white/10 bg-[#211827] px-2 py-1.5 text-xs">
                              {statuses.map((status) => <option key={status} value={status}>{status.replace("_", " ")}</option>)}
                            </select>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </div>
      </main>

      {draft && (
        <div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-black/70 p-4">
          <section role="dialog" aria-modal="true" aria-labelledby="space-editor-title" className="my-auto max-h-[95vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-white/10 bg-[#2a1d32] p-6 shadow-2xl sm:p-8">
            <div className="flex items-start justify-between gap-3">
              <div><p className="eyebrow">{draft.id ? "Update inventory" : "New inventory"}</p><h2 id="space-editor-title" className="mt-2 text-2xl">{draft.id ? "Edit space" : "Add a space"}</h2></div>
              <button type="button" onClick={() => setDraft(null)} className="text-2xl text-white/50" aria-label="Close form">×</button>
            </div>
            <form onSubmit={saveSpace} className="mt-6 grid gap-5 sm:grid-cols-2">
              <label className="text-xs font-medium sm:col-span-2">
                Space name {draft.id && !isAdmin && <span className="ml-1 font-normal text-white/40">(admin can edit)</span>}
                <input className={inputClass} value={draft.name} onChange={(event) => setDraft({ ...draft, name: event.target.value })} minLength={2} maxLength={160} required disabled={Boolean(draft.id && !isAdmin)} />
              </label>
              <label className="text-xs font-medium">
                Price
                <input className={inputClass} type="number" min="0" step="0.01" value={draft.price} onChange={(event) => setDraft({ ...draft, price: event.target.value })} required />
              </label>
              <label className="text-xs font-medium">
                Currency
                <select className={inputClass} value={draft.currency} onChange={(event) => setDraft({ ...draft, currency: event.target.value as Currency })}>
                  {currencies.map((currency) => <option key={currency} value={currency}>{currency}</option>)}
                </select>
              </label>
              <label className="text-xs font-medium">
                Available from
                <input className={inputClass} type="date" value={draft.availableFrom} onChange={(event) => setDraft({ ...draft, availableFrom: event.target.value })} required />
              </label>
              <label className="text-xs font-medium">
                Available until
                <input className={inputClass} type="date" min={draft.availableFrom || undefined} value={draft.availableUntil} onChange={(event) => setDraft({ ...draft, availableUntil: event.target.value })} required />
              </label>
              <div className="sm:col-span-2">
                <p className="text-xs font-medium">Unavailable dates</p>
                <p className="mt-1 text-[11px] text-white/45">Choose one or more dates within the availability range.</p>
                <MultiDatePicker draft={draft} onChange={(unavailableDates) => setDraft({ ...draft, unavailableDates })} />
              </div>
              {isAdmin && draft.id && (
                <label className="flex items-center gap-2 text-xs sm:col-span-2">
                  <input type="checkbox" checked={draft.isActive} onChange={(event) => setDraft({ ...draft, isActive: event.target.checked })} />
                  List this space for client requests
                </label>
              )}
              {error && <p role="alert" className="text-sm text-red-200 sm:col-span-2">{error}</p>}
              <div className="flex justify-end gap-3 pt-2 sm:col-span-2">
                <button type="button" onClick={() => setDraft(null)} className={buttonClass}>Cancel</button>
                <button type="submit" disabled={saving} className="btn btn-rose disabled:opacity-50">{saving ? "Saving…" : "Save space"}</button>
              </div>
            </form>
          </section>
        </div>
      )}
    </div>
  );
}
