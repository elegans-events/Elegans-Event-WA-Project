export const cx = (...a: any[]) => a.filter(Boolean).join(" ");
export const initials = (n?: string) => (n || "?").split(/\s+/).slice(0, 2).map((s) => s[0]).join("").toUpperCase();
export function fmtDate(d?: string | null, opts: Intl.DateTimeFormatOptions = { day: "numeric", month: "short", year: "numeric" }) {
  if (!d) return "—"; const x = new Date(d.length === 10 ? d + "T00:00:00" : d); return isNaN(+x) ? "—" : x.toLocaleDateString("en-GB", opts);
}
export function fmtTime(d?: string | null) { if (!d) return "—"; const x = new Date(d); return isNaN(+x) ? "—" : x.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" }); }
export function fmtMoney(v: any, cur = "USD") {
  const n = Number(v ?? 0); const sym: Record<string, string> = { USD: "$", PKR: "Rs ", GBP: "£" };
  return `${sym[cur] ?? cur + " "}${n.toLocaleString("en-US", { maximumFractionDigits: 2 })}`;
}
export const label = (s?: string | null) => (s ? s.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase()) : "—");
export const BOOKING_STATUSES = ["new_enquiry","awaiting_response","proposal_sent","awaiting_deposit","confirmed","ready_for_setup","in_progress","completed","cancelled","refunded","archived"];
export const EVENT_STATUSES = ["in_planning","confirmed","in_progress","completed","cancelled"];
export const TASK_STATUSES = ["pending","in_progress","completed"];
export const PRIORITIES = ["low","medium","high"];
export const VENDOR_CATEGORIES = ["catering_food","floral_decor","lighting_sound","photography_video","venue_marquee","other"];
export const PAYMENT_METHODS = ["bank_transfer","online_deposit","cheque","cash"];
export const PAYMENT_TYPES = ["deposit","additional_payment","refund"];
export const EVENT_TYPES = ["Wedding","Mehndi","Barat & Reception","Walima","Corporate Gala","Private Celebration","Birthday","Engagement","Brand Launch","Other"];
export const toIso = (date: string, time: string) => (date && time ? new Date(`${date}T${time}:00`).toISOString() : undefined);
export const timeOf = (iso?: string) => (iso ? new Date(iso).toTimeString().slice(0, 5) : "");
