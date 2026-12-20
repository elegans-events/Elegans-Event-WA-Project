"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { ArrowRight, Plus, Trash2 } from "lucide-react";
import type { Database } from "@/lib/database.types";
import { api, errMsg } from "@/lib/api";
import { items as apiItems } from "@/lib/hooks";
import type { ClientItem, EnquiryItem } from "@/lib/types";
import { getSupabaseBrowserClient } from "@/lib/supabase";
import { Badge, Card, CardHeader, Empty, PageHeader, Spinner, Stat, useToast } from "@/components/DashboardUi";

type Space = Database["public"]["Tables"]["spaces"]["Row"];
type SpaceRequest = Database["public"]["Tables"]["space_booking_requests"]["Row"];
type Customer = Pick<Database["public"]["Tables"]["customer_profiles"]["Row"], "id" | "full_name" | "email" | "phone">;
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
    <div className="mt-2 rounded-xl border border-line bg-sand/50 p-4">
      <div className="mb-3 flex items-center justify-between">
        <button type="button" className="px-2 text-rose-deep" aria-label="Previous month" onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() - 1, 1))}>←</button>
        <p className="text-sm font-medium">{month.toLocaleDateString(undefined, { month: "long", year: "numeric" })}</p>
        <button type="button" className="px-2 text-rose-deep" aria-label="Next month" onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() + 1, 1))}>→</button>
      </div>
      <div className="grid grid-cols-7 gap-1 text-center text-[10px] text-neutral-500">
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
              className={`aspect-square rounded-full text-xs transition disabled:cursor-not-allowed disabled:text-neutral-300 ${
                selected ? "bg-rose text-white" : insideRange ? "text-ink hover:bg-rose-soft" : ""
              }`}
            >
              {day}
            </button>
          );
        })}
      </div>
      <p className="mt-3 text-[11px] text-neutral-500">Select dates to exclude from client availability.</p>
      {draft.unavailableDates.length > 0 && (
        <div className="mt-3 flex flex-wrap gap-2">
          {draft.unavailableDates.map((date) => (
            <span key={date} className="rounded-full bg-rose-soft px-2.5 py-1 text-[10px] text-rose-deep">{formatDate(date)}</span>
          ))}
        </div>
      )}
    </div>
  );
}

export default function ManageSpaces() {
  const router = useRouter();
  const toast = useToast();
  const [spaces, setSpaces] = useState<Space[]>([]);
  const [requests, setRequests] = useState<SpaceRequest[]>([]);
  const [customers, setCustomers] = useState<Map<string, Customer>>(new Map());
  const [isAdmin, setIsAdmin] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [convertingId, setConvertingId] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [draft, setDraft] = useState<Draft | null>(null);

  const loadWorkspace = useCallback(async () => {
    const supabase = getSupabaseBrowserClient();
    const { data: userData, error: userError } = await supabase.auth.getUser();
    if (userError) throw userError;
    if (!userData.user) {
      router.replace("/login");
      return;
    }
    const { data: staff, error: staffError } = await supabase
      .from("staff_profiles")
      .select("role_tier, status, full_name")
      .eq("id", userData.user.id)
      .maybeSingle();
    if (staffError) throw staffError;
    if (!staff || staff.status !== "active") {
      router.replace("/spaces");
      return;
    }
    setIsAdmin(staff.role_tier === "admin");

    const [
      { data: spaceRows, error: spacesError },
      { data: requestRows, error: requestsError },
      { data: customerRows, error: customersError },
    ] = await Promise.all([
      supabase.from("spaces").select("*").order("created_at", { ascending: false }),
      supabase.from("space_booking_requests").select("*").order("created_at", { ascending: false }),
      supabase.from("customer_profiles").select("id, full_name, email, phone"),
    ]);
    if (spacesError) throw spacesError;
    if (requestsError) throw requestsError;
    if (customersError) throw customersError;
    setSpaces(spaceRows ?? []);
    setRequests(requestRows ?? []);
    setCustomers(new Map((customerRows ?? []).map((customer) => [customer.id, customer])));
  }, [router]);

  useEffect(() => {
    let active = true;
    void Promise.resolve().then(loadWorkspace)
      .catch((cause: unknown) => {
        if (active) setError(cause instanceof Error ? cause.message : "Unable to load the spaces workspace.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    const refresh = window.setInterval(() => {
      void loadWorkspace().catch((cause: unknown) => {
        if (active) setError(cause instanceof Error ? cause.message : "Unable to refresh space requests.");
      });
    }, 30_000);
    return () => {
      active = false;
      window.clearInterval(refresh);
    };
  }, [loadWorkspace]);

  async function saveSpace(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!draft) return;
    setError("");
    if (draft.availableUntil < draft.availableFrom) {
      setError("The availability end date must be on or after the start date.");
      return;
    }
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
          price: Number(draft.price || 0).toFixed(2),
          currency: draft.currency,
          available_from: draft.availableFrom,
          available_until: draft.availableUntil,
          unavailable_dates: dateValues,
          ...(isAdmin ? { name: draft.name.trim(), is_active: draft.isActive } : {}),
        };
        const { error: saveError } = await supabase.from("spaces").update(updates).eq("id", draft.id);
        if (saveError) throw saveError;
        toast.show("Space updated");
      } else {
        const { error: saveError } = await supabase.from("spaces").insert({
          name: draft.name.trim(),
          price: Number(draft.price || 0).toFixed(2),
          currency: draft.currency,
          available_from: draft.availableFrom,
          available_until: draft.availableUntil,
          unavailable_dates: dateValues,
          created_by: userData.user.id,
        });
        if (saveError) throw saveError;
        toast.show("Space added");
      }
      setDraft(null);
      await loadWorkspace();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to save space information.");
    } finally {
      setSaving(false);
    }
  }

  async function deleteSpace(space: Space) {
    if (!confirm(`Delete "${space.name}"? Spaces with existing booking requests cannot be deleted (hide it instead).`)) return;
    const { error: delError } = await getSupabaseBrowserClient().from("spaces").delete().eq("id", space.id);
    if (delError) { toast.show(delError.message, "err"); return; }
    toast.show("Space deleted");
    await loadWorkspace();
  }

  async function updateRequestStatus(id: string, value: string) {
    const status = statuses.find((candidate) => candidate === value);
    if (!status) return;
    const { error: updateError } = await getSupabaseBrowserClient()
      .from("space_booking_requests")
      .update({ status })
      .eq("id", id);
    if (updateError) { toast.show(updateError.message, "err"); return; }
    toast.show("Request status updated");
    await loadWorkspace();
  }

  async function pushToCrmEnquiry(request: SpaceRequest) {
    const customer = customers.get(request.client_id);
    const space = spaces.find((s) => s.id === request.space_id);
    if (!customer) {
      toast.show("Client profile could not be resolved for this request.", "err");
      return;
    }
    setConvertingId(request.id);
    try {
      const existingList = await api<{ items: ClientItem[] }>("/clients", { query: { search: customer.email, searchField: "email", pageSize: 10 } });
      const matched = apiItems(existingList).find((c) => c.email?.toLowerCase() === customer.email.toLowerCase());
      let clientId = matched?.id;
      if (!clientId) {
        const createdClient = await api<ClientItem>("/clients", {
          method: "POST",
          body: {
            fullName: customer.full_name,
            email: customer.email,
            phone: customer.phone && customer.phone.trim().length >= 7 ? customer.phone.trim() : "0000000",
            notes: "Created from Client Spaces Portal request",
          },
        });
        clientId = createdClient.id;
      }
      const enquiry = await api<EnquiryItem>("/enquiries", {
        method: "POST",
        body: {
          clientId,
          eventType: "Venue Space Booking",
          preferredEventDate: request.requested_date,
          isDateTbd: false,
          eventInformation: `Space requested: ${space?.name ?? "Venue"} (${space ? formatPrice(space.price, space.currency) : ""}). ${request.event_notes || ""}`.trim(),
          initialStatus: "new_enquiry",
        },
      });
      toast.show("Created CRM enquiry from space request");
      router.push(`/admin/enquiries/${enquiry.id}`);
    } catch (e: unknown) {
      toast.show(errMsg(e), "err");
    } finally {
      setConvertingId(null);
    }
  }

  return (
    <>
      <PageHeader
        title="Spaces & requests"
        badge={<Badge text={isAdmin ? "Administrator" : "Staff"} />}
        sub="Manage bookable venue spaces in PostgreSQL and review incoming client space requests."
        actions={<button type="button" onClick={() => setDraft(makeDraft())} className="btn-primary"><Plus size={15} />Add Space</button>}
      />

      <div className="mb-6 grid gap-4 sm:grid-cols-3">
        <Stat title="Total spaces" value={spaces.length} />
        <Stat title="Listed to clients" tone="green" value={spaces.filter((s) => s.is_active).length} />
        <Stat title="Client requests" tone="rose" value={requests.length} sub={`${requests.filter((r) => r.status === "new").length} new`} />
      </div>

      {error && <p role="alert" className="mb-6 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">{error}</p>}

      <Card className="mb-6">
        <CardHeader title="Available spaces" right={<span className="text-xs text-neutral-500">{spaces.length} total</span>} />
        {loading ? <Spinner /> : spaces.length === 0 ? (
          <Empty title="No spaces added yet" sub="Add a space so clients can browse availability on /spaces." />
        ) : (
          <div className="grid gap-4 p-5 md:grid-cols-2 xl:grid-cols-3">
            {spaces.map((space) => (
              <div key={space.id} className="rounded-xl border border-line bg-sand/40 p-5">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h3 className="font-semibold">{space.name}</h3>
                    <p className="mt-1 text-sm font-medium text-rose-deep">{formatPrice(space.price, space.currency)}</p>
                  </div>
                  <Badge v={space.is_active ? "confirmed" : "pending"} text={space.is_active ? "Listed" : "Hidden"} />
                </div>
                <p className="mt-3 text-xs text-neutral-500">{formatDate(space.available_from)} – {formatDate(space.available_until)}</p>
                <p className="mt-1 text-xs text-neutral-400">{space.unavailable_dates.length} excluded date{space.unavailable_dates.length === 1 ? "" : "s"}</p>
                <div className="mt-4 flex items-center gap-2">
                  <button type="button" onClick={() => setDraft(makeDraft(space))} className="btn-ghost !py-1.5 !text-xs">Edit space</button>
                  {isAdmin && <button type="button" onClick={() => deleteSpace(space)} className="btn-danger ml-auto !py-1.5 !text-xs" aria-label={`Delete ${space.name}`}><Trash2 size={13} /></button>}
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>

      <Card>
        <CardHeader title="Client booking requests" right={<span className="text-xs text-neutral-500">Auto-refreshes every 30s</span>} />
        {requests.length === 0 ? (
          <Empty title="No booking requests yet" sub="New client space requests will appear here." />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[740px]">
              <thead className="bg-sand/50">
                <tr>
                  <th className="th">Client</th>
                  <th className="th">Space</th>
                  <th className="th">Requested date</th>
                  <th className="th">Event details</th>
                  <th className="th">Status</th>
                  {isAdmin && <th className="th text-right">CRM</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {requests.map((request) => {
                  const customer = customers.get(request.client_id);
                  const space = spaces.find((row) => row.id === request.space_id);
                  return (
                    <tr key={request.id}>
                      <td className="td"><p className="font-medium">{customer?.full_name ?? "Client"}</p><p className="text-xs text-neutral-500">{customer?.email ?? ""}</p></td>
                      <td className="td">{space?.name ?? "Space"}</td>
                      <td className="td whitespace-nowrap">{formatDate(request.requested_date)}</td>
                      <td className="td max-w-56 text-xs text-neutral-600">{request.event_notes || "—"}</td>
                      <td className="td">
                        <select aria-label={`Request status for ${customer?.full_name ?? "client"}`} value={request.status} onChange={(event) => void updateRequestStatus(request.id, event.currentTarget.value)} className="input !w-36 !py-1.5 text-xs">
                          {statuses.map((status) => <option key={status} value={status}>{status.replace("_", " ")}</option>)}
                        </select>
                      </td>
                      {isAdmin && <td className="td text-right">
                        <button type="button" disabled={convertingId === request.id} onClick={() => pushToCrmEnquiry(request)} className="btn-ghost !py-1 !text-xs">
                          {convertingId === request.id ? "Creating…" : <>Create Enquiry <ArrowRight size={12} /></>}
                        </button>
                      </td>}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {draft && (
        <div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-black/45 p-4">
          <Card className="my-auto max-h-[95vh] w-full max-w-2xl overflow-y-auto">
            <CardHeader title={draft.id ? "Edit space" : "Add a space"} sub="Changes sync directly to Supabase." right={<button type="button" onClick={() => setDraft(null)} className="text-sm text-neutral-500">Close</button>} />
            <form onSubmit={saveSpace} className="grid gap-4 p-5 sm:grid-cols-2">
              <label className="sm:col-span-2"><span className="label">Space name {draft.id && !isAdmin && "(admin only)"}</span>
                <input className="input" value={draft.name} onChange={(event) => setDraft({ ...draft, name: event.target.value })} minLength={2} maxLength={160} required disabled={Boolean(draft.id && !isAdmin)} />
              </label>
              <label><span className="label">Price</span>
                <input className="input" type="number" min="0" step="0.01" value={draft.price} onChange={(event) => setDraft({ ...draft, price: event.target.value })} required />
              </label>
              <label><span className="label">Currency</span>
                <select className="input" value={draft.currency} onChange={(event) => setDraft({ ...draft, currency: event.target.value as Currency })}>
                  {currencies.map((currency) => <option key={currency} value={currency}>{currency}</option>)}
                </select>
              </label>
              <label><span className="label">Available from</span>
                <input className="input" type="date" value={draft.availableFrom} onChange={(event) => setDraft({ ...draft, availableFrom: event.target.value })} required />
              </label>
              <label><span className="label">Available until</span>
                <input className="input" type="date" min={draft.availableFrom || undefined} value={draft.availableUntil} onChange={(event) => setDraft({ ...draft, availableUntil: event.target.value })} required />
              </label>
              <div className="sm:col-span-2">
                <p className="label">Unavailable dates</p>
                <MultiDatePicker draft={draft} onChange={(unavailableDates) => setDraft({ ...draft, unavailableDates })} />
              </div>
              {isAdmin && draft.id && (
                <label className="flex items-center gap-2 text-sm sm:col-span-2">
                  <input type="checkbox" checked={draft.isActive} onChange={(event) => setDraft({ ...draft, isActive: event.target.checked })} />
                  List this space for client requests
                </label>
              )}
              {error && <p role="alert" className="text-sm text-red-600 sm:col-span-2">{error}</p>}
              <div className="flex justify-end gap-3 border-t border-line pt-4 sm:col-span-2">
                <button type="button" onClick={() => setDraft(null)} className="btn-ghost">Cancel</button>
                <button type="submit" disabled={saving} className="btn-primary">{saving ? "Saving…" : "Save Space"}</button>
              </div>
            </form>
          </Card>
        </div>
      )}
      {toast.node}
    </>
  );
}
