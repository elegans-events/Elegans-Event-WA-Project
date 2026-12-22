"use client";
import Link from "next/link";
import { ReactNode, useState } from "react";
import { ArrowLeft, Loader2 } from "lucide-react";
import { cx, initials, label } from "@/lib/utils";
import type { PageMeta } from "@/lib/types";

export function Card({ children, className = "", title }: { children: ReactNode; className?: string; title?: string }) {
  return <div className={cx("card", className)} title={title}>{children}</div>;
}
export function CardHeader({ title, sub, right }: { title: ReactNode; sub?: ReactNode; right?: ReactNode }) {
  return (<div className="flex items-start justify-between gap-3 border-b border-line px-5 py-4">
    <div><h3 className="text-sm font-semibold">{title}</h3>{sub && <p className="mt-0.5 text-xs text-neutral-500">{sub}</p>}</div>{right}</div>);
}
export function PageHeader({ title, sub, back, backHref, actions, badge }: { title: ReactNode; sub?: ReactNode; back?: string; backHref?: string; actions?: ReactNode; badge?: ReactNode }) {
  return (<div className="mb-6">
    {back && backHref && <Link href={backHref} className="mb-2 inline-flex items-center gap-1 text-xs text-neutral-500 hover:text-ink"><ArrowLeft size={13} />{back}</Link>}
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div><div className="flex items-center gap-2"><h1 className="text-2xl font-semibold tracking-tight">{title}</h1>{badge}</div>{sub && <p className="mt-1 text-sm text-neutral-500">{sub}</p>}</div>
      {actions && <div className="flex items-center gap-2">{actions}</div>}</div></div>);
}
export function Stat({ title, value, sub, tone, icon, detail }: { title: string; value: ReactNode; sub?: ReactNode; tone?: "rose" | "red" | "green"; icon?: ReactNode; detail?: string }) {
  const c = tone === "rose" ? "text-rose-deep" : tone === "red" ? "text-red-600" : tone === "green" ? "text-emerald-700" : "text-ink";
  return (<Card className="group relative p-5" title={detail}><div className="flex items-start justify-between"><p className="text-xs text-neutral-500">{title}</p>
    {icon && <span className="grid h-8 w-8 place-items-center rounded-lg bg-rose-soft text-rose-deep">{icon}</span>}</div>
    <p className={cx("mt-3 text-3xl font-semibold", c)}>{value}</p>{sub && <p className="mt-1 text-xs text-neutral-500">{sub}</p>}
    {detail && <div role="tooltip" className="pointer-events-none absolute bottom-[calc(100%-4px)] left-4 z-20 w-[calc(100%-2rem)] translate-y-1 rounded-lg bg-ink px-3 py-2 text-xs leading-relaxed text-white opacity-0 shadow-lg transition group-hover:translate-y-0 group-hover:opacity-100 group-focus-within:opacity-100">{detail}</div>}</Card>);
}
const TONES: Record<string, string> = {
  confirmed: "bg-emerald-50 text-emerald-700 border-emerald-200", completed: "bg-emerald-50 text-emerald-700 border-emerald-200", active: "bg-emerald-50 text-emerald-700 border-emerald-200", read: "bg-sand text-neutral-600 border-line",
  in_planning: "bg-amber-50 text-amber-700 border-amber-200", in_progress: "bg-amber-50 text-amber-700 border-amber-200", awaiting_deposit: "bg-amber-50 text-amber-700 border-amber-200", pending: "bg-sand text-neutral-600 border-line", pending_invite: "bg-amber-50 text-amber-700 border-amber-200", pending_quote: "bg-amber-50 text-amber-700 border-amber-200",
  new_enquiry: "bg-rose-soft text-rose-deep border-rose/30", awaiting_response: "bg-sand text-neutral-600 border-line", proposal_sent: "bg-violet-50 text-violet-700 border-violet-200", ready_for_setup: "bg-sky-50 text-sky-700 border-sky-200",
  cancelled: "bg-red-50 text-red-700 border-red-200", overdue: "bg-red-50 text-red-700 border-red-200", high: "bg-red-50 text-red-700 border-red-200", refunded: "bg-red-50 text-red-700 border-red-200", suspended: "bg-red-50 text-red-700 border-red-200",
  medium: "bg-amber-50 text-amber-700 border-amber-200", low: "bg-emerald-50 text-emerald-700 border-emerald-200", unread: "bg-rose-soft text-rose-deep border-rose/30",
};
export function Badge({ v, text, className = "" }: { v?: string | null; text?: string; className?: string }) {
  const k = (v || "").toLowerCase();
  return <span className={cx("inline-flex items-center whitespace-nowrap rounded-full border px-2.5 py-0.5 text-[11px] font-medium", TONES[k] || "bg-rose-soft text-rose-deep border-rose/20", className)}>{text ?? label(v)}</span>;
}
export const taskBadge = (t: { isOverdue?: boolean; status?: string }) => <Badge v={t.isOverdue && t.status !== "completed" ? "overdue" : t.status} />;
export function Avatar({ name, src, size = 36 }: { name?: string | null; src?: string | null; size?: number }) {
  return src ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={src} alt="" style={{ width: size, height: size }} className="rounded-full object-cover" />
  ) : (
    <span style={{ width: size, height: size }} className="grid shrink-0 place-items-center rounded-full bg-rose-soft text-xs font-semibold text-rose-deep">{initials(name)}</span>
  );
}
export function Spinner() { return <div className="flex items-center justify-center gap-2 py-16 text-sm text-neutral-500"><Loader2 size={16} className="animate-spin" /> Loading…</div>; }
export function ErrorBox({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return <div className="rounded-2xl border border-red-200 bg-red-50 p-5 text-sm text-red-700">{message} {onRetry && <button onClick={onRetry} className="ml-2 font-medium underline">Try again</button>}</div>;
}
export function Empty({ title, sub }: { title: string; sub?: string }) { return <div className="px-6 py-14 text-center"><p className="text-sm font-medium">{title}</p>{sub && <p className="mt-1 text-xs text-neutral-500">{sub}</p>}</div>; }
export function State({ loading, error, reload, children }: { loading: boolean; error: string | null; reload?: () => void; children: ReactNode }) {
  if (loading) return <Spinner />; if (error) return <ErrorBox message={error} onRetry={reload} />; return <>{children}</>;
}
export type Col<T> = { h: string; r?: (row: T) => ReactNode; w?: string; right?: boolean };
export function Table<T extends { id?: string }>({ cols, rows, onRow, empty = "Nothing to show yet" }: { cols: Col<T>[]; rows: T[]; onRow?: (r: T) => void; empty?: string }) {
  if (!rows.length) return <Empty title={empty} />;
  return (<div className="overflow-x-auto"><table className="w-full min-w-[640px]"><thead className="bg-sand/50"><tr>{cols.map((c) => <th key={c.h} className={cx("th", c.right && "text-right")}>{c.h}</th>)}</tr></thead>
    <tbody className="divide-y divide-line">{rows.map((r, i) => <tr key={r.id ?? i} onClick={onRow ? () => onRow(r) : undefined} className={cx(onRow && "cursor-pointer hover:bg-sand/40")}>
      {cols.map((c) => <td key={c.h} className={cx("td", c.right && "text-right")}>{c.r ? c.r(r) : "—"}</td>)}</tr>)}</tbody></table></div>);
}
export function Pager({ meta, onPage }: { meta?: PageMeta; onPage: (p: number) => void }) {
  if (!meta || !meta.totalPages || meta.totalPages <= 1) return meta ? <p className="px-5 py-3 text-xs text-neutral-500">Showing {meta.total} record{meta.total === 1 ? "" : "s"}</p> : null;
  return (<div className="flex items-center justify-between border-t border-line px-5 py-3 text-xs text-neutral-500"><span>{meta.total} records · page {meta.page} of {meta.totalPages}</span>
    <div className="flex gap-2"><button className="btn-ghost !py-1" disabled={meta.page <= 1} onClick={() => onPage(meta.page - 1)}>Previous</button><button className="btn-ghost !py-1" disabled={meta.page >= meta.totalPages} onClick={() => onPage(meta.page + 1)}>Next</button></div></div>);
}
export function Pills<T extends string>({ value, options, onChange }: { value: T; options: { v: T; l: string; n?: number }[]; onChange: (v: T) => void }) {
  return <div className="inline-flex flex-wrap gap-1 rounded-full border border-line bg-white p-1">{options.map((o) => <button key={o.v} onClick={() => onChange(o.v)} className={cx("rounded-full px-3 py-1 text-xs font-medium transition", value === o.v ? "bg-rose text-white" : "text-neutral-600 hover:bg-sand")}>{o.l}{o.n !== undefined ? ` (${o.n})` : ""}</button>)}</div>;
}
export function Field({ label: l, error, hint, children }: { label: string; error?: string; hint?: string; children: ReactNode }) {
  return <div><label className="label">{l}</label>{children}{hint && !error && <p className="mt-1 text-[11px] text-neutral-500">{hint}</p>}{error && <p className="mt-1 text-[11px] text-red-600">{error}</p>}</div>;
}
export function Select({ value, onChange, options, placeholder, disabled }: { value: string | null | undefined; onChange: (v: string) => void; options: { v: string; l: string }[]; placeholder?: string; disabled?: boolean }) {
  return <select className="input" disabled={disabled} value={value ?? ""} onChange={(e) => onChange(e.target.value)}>{placeholder !== undefined && <option value="">{placeholder}</option>}{options.map((o) => <option key={o.v} value={o.v}>{o.l}</option>)}</select>;
}
export const enumOpts = (a: string[]) => a.map((v) => ({ v, l: label(v) }));
export function KV({ k, v }: { k: string; v: ReactNode }) {
  return <div className="rounded-xl border border-line bg-sand/40 px-4 py-3"><p className="text-[11px] text-neutral-500">{k}</p><p className="mt-0.5 text-sm font-medium">{v ?? "—"}</p></div>;
}
export function Toast({ msg, tone = "ok" }: { msg: string; tone?: "ok" | "err" }) {
  if (!msg) return null; return <div className={cx("fixed bottom-6 right-6 z-50 rounded-xl px-4 py-3 text-sm shadow-card", tone === "ok" ? "bg-ink text-white" : "bg-red-600 text-white")}>{msg}</div>;
}
export function useToast() {
  const [t, set] = useState<{ msg: string; tone: "ok" | "err" }>({ msg: "", tone: "ok" });
  const show = (msg: string, tone: "ok" | "err" = "ok") => { set({ msg, tone }); setTimeout(() => set({ msg: "", tone: "ok" }), 3200); };
  return { show, node: <Toast msg={t.msg} tone={t.tone} /> };
}
export function SearchInput({ value, onChange, placeholder }: { value: string; onChange: (v: string) => void; placeholder?: string }) {
  return <input className="input" value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder || "Search…"} />;
}
export function Timeline({ rows }: { rows: { title: string; sub?: string; at?: string }[] }) {
  if (!rows.length) return <Empty title="No activity yet" />;
  return <ul className="space-y-3 p-5">{rows.map((r, i) => <li key={i} className="rounded-xl bg-sand/50 p-3"><p className="text-sm font-medium">{r.title}</p>{r.sub && <p className="text-xs text-neutral-500">{r.sub}</p>}{r.at && <p className="mt-1 text-[11px] text-neutral-400">{r.at}</p>}</li>)}</ul>;
}
