"use client";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useState, type ChangeEvent } from "react";
import { Plus, Printer } from "lucide-react";
import { api, ApiError, errMsg } from "@/lib/api";
import { useApi, items } from "@/lib/hooks";
import type { BookingItem, ClientItem, FinancialOverview, ListResponse, PaymentItem } from "@/lib/types";
import { Badge, Card, CardHeader, Field, KV, PageHeader, Pager, Pills, Select, State, Stat, Table, enumOpts, useToast } from "@/components/DashboardUi";
import { PAYMENT_METHODS, PAYMENT_TYPES, fmtDate, fmtMoney, label } from "@/lib/utils";

interface PaymentCurrencyBreakdown {
  currency: string;
  totalAgreedAmount: string;
  totalAmountPaid: string;
  outstandingBalance: string;
  collectedPercentage: number;
}

interface PaymentSummaryPayload {
  totalAgreedAmount?: string;
  totalAmountPaid?: string;
  outstandingBalance?: string;
  depositsReceived?: string;
  additionalPaymentsReceived?: string;
  pendingBalances?: string;
  clientsWithBalanceCount?: number;
  primaryCurrency?: string;
  currency?: string;
  byCurrency?: PaymentCurrencyBreakdown[];
}

interface PaymentSummaryResponse extends PaymentSummaryPayload {
  summary?: PaymentSummaryPayload;
}

interface PaymentDetailResponse {
  payment?: PaymentItem;
  bookingBalance?: { agreedAmount: string; remainingBalance: string; currency: string } | null;
}

interface ReceiptData {
  receiptCode: string;
  issuedAt: string;
  amount: string;
  currency: string;
  paymentMethod: string;
  balanceBefore: string;
  balanceAfter: string;
  notes?: string | null;
  studio?: { studioName: string };
  client?: { fullName: string; clientCode: string };
  booking?: { bookingCode: string; title: string };
}

interface RecordPaymentForm {
  bookingId: string;
  paymentType: string;
  amount: string;
  paymentDate: string;
  paymentMethod: string;
  referenceNumber: string;
  notes: string;
  sendReceipt: boolean;
}

export function PaymentsSummary() {
  const router = useRouter();
  const [tab, setTab] = useState("all");
  const s = useApi<PaymentSummaryResponse>("/payments/summary");
  const list = useApi<ListResponse<PaymentItem>>("/payments", { paymentType: tab, pageSize: 8 });
  const k: PaymentSummaryPayload = s.data?.summary ?? s.data ?? {};
  const cur = k.primaryCurrency || k.currency || "USD";
  const pct = Number(k.totalAgreedAmount) > 0 ? Math.round((Number(k.totalAmountPaid) / Number(k.totalAgreedAmount)) * 100) : 0;

  return (<><PageHeader title="Payments" badge={<Badge text="Manual records" />} sub="Overall financial summary, client deposits, and manually recorded event payments." actions={<><Link href="/admin/payments/records" className="btn-ghost">All records</Link><Link href="/admin/payments/new" className="btn-primary"><Plus size={15} />Record Payment</Link></>} />
    <State loading={s.loading && !s.data} error={s.error} reload={s.reload}><div className="mb-6 grid gap-4 sm:grid-cols-3"><Stat title="Total agreed amount" value={fmtMoney(k.totalAgreedAmount, cur)} /><Stat title="Total amount paid" tone="rose" value={fmtMoney(k.totalAmountPaid, cur)} sub={`${pct}% of total contract value`} /><Stat title="Outstanding balance" tone="rose" value={fmtMoney(k.outstandingBalance, cur)} sub={k.clientsWithBalanceCount !== undefined ? `From ${k.clientsWithBalanceCount} clients` : undefined} /></div>
      <Card className="mb-6"><CardHeader title="Payment information breakdown" right={<Badge text={`${pct}% collected`} />} /><div className="p-5"><div className="h-2 overflow-hidden rounded-full bg-rose-soft"><div className="h-full bg-rose-deep" style={{ width: `${pct}%` }} /></div>
        <div className="mt-5 grid gap-4 sm:grid-cols-3"><KV k="Deposits received" v={fmtMoney(k.depositsReceived, cur)} /><KV k="Additional payments" v={fmtMoney(k.additionalPaymentsReceived, cur)} /><KV k="Pending balances" v={fmtMoney(k.pendingBalances ?? k.outstandingBalance, cur)} /></div>
        {Array.isArray(k.byCurrency) && k.byCurrency.length > 1 && <div className="mt-5 border-t border-line pt-4"><p className="mb-2 text-xs font-medium text-neutral-500">By currency</p><div className="grid gap-3 sm:grid-cols-3">{k.byCurrency.map((c) => <KV key={c.currency} k={`${c.currency} (${c.collectedPercentage}% paid)`} v={`${fmtMoney(c.totalAmountPaid, c.currency)} / ${fmtMoney(c.totalAgreedAmount, c.currency)}`} />)}</div></div>}</div></Card></State>
    <Card><CardHeader title="Recent payment records" right={<Pills value={tab} onChange={setTab} options={[{ v: "all", l: "All" }, { v: "deposit", l: "Deposits" }, { v: "additional_payment", l: "Additional" }]} />} /><State loading={list.loading && !list.data} error={list.error} reload={list.reload}>
      <Table rows={items(list.data)} onRow={(p) => router.push(`/admin/payments/${p.id}`)} empty="No payments recorded yet" cols={[{ h: "Client", r: (p) => <>{p.clientName}<span className="block text-xs text-neutral-500">{label(p.paymentType)}</span></> }, { h: "Event", r: (p) => p.eventTitle ?? p.bookingTitle }, { h: "Amount", r: (p) => <b className="text-rose-deep">{fmtMoney(p.amount, p.currency)}</b> }, { h: "Date", r: (p) => fmtDate(p.paymentDate) }, { h: "Method", r: (p) => <Badge text={label(p.paymentMethod)} className="bg-sand text-neutral-600" /> }]} /></State></Card></>);
}

export function PaymentRecords() {
  const router = useRouter();
  const [f, setF] = useState({ clientSearch: "", eventSearch: "", paymentDate: "", paymentMethod: "all" });
  const [page, setPage] = useState(1);
  const { data, loading, error, reload } = useApi<ListResponse<PaymentItem>>("/payments", { ...f, page, pageSize: 10 });
  const rows = items(data);
  const set = (k: keyof typeof f, v: string) => { setF({ ...f, [k]: v }); setPage(1); };

  return (<><PageHeader back="Back to Payments" backHref="/admin/payments" title="Payment Records" badge={<Badge text="Manual ledger" />} sub="All manually recorded client payments, receipts, and transaction notes." actions={<Link href="/admin/payments/new" className="btn-primary"><Plus size={15} />Record Payment</Link>} />
    <Card className="mb-6 grid gap-3 p-4 sm:grid-cols-4"><Field label="Client"><input className="input" value={f.clientSearch} onChange={(e) => set("clientSearch", e.target.value)} placeholder="Client name…" /></Field><Field label="Event"><input className="input" value={f.eventSearch} onChange={(e) => set("eventSearch", e.target.value)} placeholder="Event name…" /></Field><Field label="Payment date"><input type="date" className="input" value={f.paymentDate} onChange={(e) => set("paymentDate", e.target.value)} /></Field><Field label="Method"><Select value={f.paymentMethod} onChange={(v) => set("paymentMethod", v)} options={[{ v: "all", l: "All methods" }, ...enumOpts(PAYMENT_METHODS)]} /></Field></Card>
    <Card><CardHeader title="Recorded payment ledger" /><State loading={loading && !data} error={error} reload={reload}><Table rows={rows} onRow={(p) => router.push(`/admin/payments/${p.id}`)} empty="No payments match your filters" cols={[{ h: "Client", r: (p) => <>{p.clientName}<span className="block text-xs text-neutral-500">{p.paymentCode}</span></> }, { h: "Event", r: (p) => p.eventTitle ?? p.bookingTitle }, { h: "Amount", r: (p) => <b className="text-rose-deep">{fmtMoney(p.amount, p.currency)}</b> }, { h: "Date", r: (p) => fmtDate(p.paymentDate) }, { h: "Method", r: (p) => label(p.paymentMethod) }, { h: "Notes", r: (p) => <span className="line-clamp-1 max-w-[220px] text-neutral-500">{p.notes}</span> }]} /><Pager meta={data?.meta} onPage={setPage} /></State></Card></>);
}

function PaymentDetailInner({
  id,
  p,
  bal,
  reload,
}: {
  id: string;
  p: PaymentItem;
  bal: { agreedAmount: string; remainingBalance: string; currency: string } | null | undefined;
  reload: () => void;
}) {
  const toast = useToast();
  const [notes, setNotes] = useState(p.notes ?? "");
  const [receipt, setReceipt] = useState<ReceiptData | null>(null);
  const [downloading, setDownloading] = useState(false);

  async function save() {
    try {
      await api(`/payments/${id}/notes`, { method: "PATCH", body: { notes: notes || null, expected_updated_at: p.updatedAt } });
      toast.show("Notes updated");
      reload();
    } catch (e: unknown) {
      toast.show(errMsg(e), "err");
    }
  }

  async function openReceipt() {
    setDownloading(true);
    try {
      const r = await api<ReceiptData>(`/payments/${id}/receipt`);
      setReceipt(r);
    } catch (e: unknown) {
      toast.show(errMsg(e), "err");
    } finally {
      setDownloading(false);
    }
  }

  async function exportReceiptPdf() {
    setDownloading(true);
    try {
      const job = await api<{ downloadUrl?: string | null }>("/exports/receipt", { method: "POST", body: { format: "html_pdf", recordId: id } });
      if (job.downloadUrl) window.open(job.downloadUrl, "_blank", "noopener,noreferrer");
      else toast.show("Receipt queued — check Exports page shortly.");
    } catch (e: unknown) {
      toast.show(errMsg(e), "err");
    } finally {
      setDownloading(false);
    }
  }

  return (<><PageHeader back="Back to Payments" backHref="/admin/payments" title={fmtMoney(p.amount, p.currency)} badge={<Badge text={label(p.paymentType)} />} sub={`${p.paymentCode ?? ""} · Paid on ${fmtDate(p.paymentDate)}`} actions={<><button className="btn-ghost" disabled={downloading} onClick={openReceipt}><Printer size={14} />View receipt</button><button className="btn-primary" disabled={downloading} onClick={exportReceiptPdf}>Download PDF</button></>} />
    <div className="grid gap-6 lg:grid-cols-3"><Card className="lg:col-span-2"><CardHeader title="Payment details" /><div className="grid gap-3 p-5 sm:grid-cols-3"><KV k="Amount" v={fmtMoney(p.amount, p.currency)} /><KV k="Date" v={fmtDate(p.paymentDate)} /><KV k="Method" v={label(p.paymentMethod)} /><KV k="Reference" v={p.referenceNumber} /><KV k="Recorded by" v={p.recordedByName} /><KV k="Receipt" v={p.receiptCode} />
      <div className="sm:col-span-3 space-y-2"><Field label="Notes"><textarea className="input min-h-[90px]" value={notes} onChange={(e) => setNotes(e.target.value)} /></Field><button className="btn-ghost" onClick={save} disabled={notes === (p.notes ?? "")}>Update notes</button></div></div></Card>
      <div className="space-y-6"><Card><CardHeader title="Client" /><div className="space-y-3 p-5"><KV k="Client" v={<Link className="text-rose-deep" href={`/admin/clients/${p.clientId}`}>{p.clientName}</Link>} /></div></Card><Card><CardHeader title="Event & balance" /><div className="space-y-3 p-5"><KV k="Event" v={p.eventTitle} /><KV k="Booking" v={<Link className="text-rose-deep" href={`/admin/bookings/${p.bookingId}`}>{p.bookingCode}</Link>} />{bal && <><KV k="Agreed" v={fmtMoney(bal.agreedAmount, bal.currency)} /><KV k="Remaining balance" v={fmtMoney(bal.remainingBalance, bal.currency)} /></>}</div></Card></div></div>
    {receipt && <div className="fixed inset-0 z-50 grid place-items-center bg-black/40 p-4"><Card className="w-full max-w-lg"><CardHeader title={`Receipt ${receipt.receiptCode}`} sub={`${receipt.studio?.studioName} · Issued ${fmtDate(receipt.issuedAt)}`} right={<button className="text-xs text-neutral-500" onClick={() => setReceipt(null)}>Close</button>} />
      <div className="space-y-3 p-5 text-sm"><KV k="Client" v={`${receipt.client?.fullName} (${receipt.client?.clientCode})`} /><KV k="Booking" v={`${receipt.booking?.bookingCode} – ${receipt.booking?.title}`} /><div className="grid grid-cols-2 gap-3"><KV k="Amount" v={fmtMoney(receipt.amount, receipt.currency)} /><KV k="Method" v={label(receipt.paymentMethod)} /><KV k="Balance before" v={fmtMoney(receipt.balanceBefore, receipt.currency)} /><KV k="Balance after" v={fmtMoney(receipt.balanceAfter, receipt.currency)} /></div>{receipt.notes && <KV k="Notes" v={receipt.notes} />}</div>
      <div className="flex justify-end gap-2 border-t border-line p-4"><button className="btn-ghost" onClick={() => setReceipt(null)}>Close</button><button className="btn-primary" onClick={() => window.print()}>Print</button></div></Card></div>}
    {toast.node}</>);
}

export function PaymentDetail() {
  const { id } = useParams<{ id: string }>();
  const { data, loading, error, reload } = useApi<PaymentDetailResponse>(`/payments/${id}`);
  const p = data?.payment;
  const bal = data?.bookingBalance;

  return (
    <State loading={loading && !data} error={error} reload={reload}>
      {p && <PaymentDetailInner key={`${p.id}:${p.updatedAt}:${p.notes ?? ""}`} id={id} p={p} bal={bal} reload={reload} />}
    </State>
  );
}

export function RecordPayment() {
  const router = useRouter();
  const toast = useToast();
  const clients = items(useApi<ListResponse<ClientItem>>("/clients", { pageSize: 100 }).data);
  const [clientId, setClientId] = useState("");
  const bookings = items(useApi<ListResponse<BookingItem>>(clientId ? "/bookings" : null, { clientId, pageSize: 100 }).data);
  const summary = useApi<PaymentSummaryResponse>("/payments/summary");
  const recent = items(useApi<ListResponse<PaymentItem>>("/payments", { pageSize: 4 }).data);
  const [f, setF] = useState<RecordPaymentForm>({
    bookingId: "",
    paymentType: "deposit",
    amount: "",
    paymentDate: new Date().toISOString().slice(0, 10),
    paymentMethod: "bank_transfer",
    referenceNumber: "",
    notes: "",
    sendReceipt: false,
  });
  const [currencyOverride, setCurrencyOverride] = useState<string | null>(null);
  const [err, setErr] = useState<Record<string, string[]>>({});
  const [busy, setBusy] = useState(false);

  const bookingDetail = useApi<{ financialOverview?: FinancialOverview | null }>(f.bookingId ? `/bookings/${f.bookingId}` : null);
  const currency = currencyOverride ?? bookingDetail.data?.financialOverview?.currency ?? "USD";

  const set = (k: keyof RecordPaymentForm) => (e: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    const val = e.target instanceof HTMLInputElement && e.target.type === "checkbox" ? e.target.checked : e.target.value;
    setF({ ...f, [k]: val });
  };
  const E = (k: string) => err[k]?.[0];
  const sm: PaymentSummaryPayload = summary.data?.summary ?? summary.data ?? {};

  async function save() {
    const numAmount = Number(f.amount);
    if (!f.bookingId) {
      setErr({ bookingId: ["Select a booking"] });
      toast.show("Select a booking", "err");
      return;
    }
    if (!Number.isFinite(numAmount) || numAmount <= 0) {
      setErr({ amount: ["Enter a valid positive amount"] });
      toast.show("Enter a valid positive amount", "err");
      return;
    }
    setBusy(true);
    setErr({});
    try {
      await api("/payments", {
        method: "POST",
        body: {
          bookingId: f.bookingId,
          paymentType: f.paymentType,
          currency,
          amount: Math.round(numAmount * 100) / 100,
          paymentDate: f.paymentDate,
          paymentMethod: f.paymentMethod,
          ...(f.referenceNumber.trim() ? { referenceNumber: f.referenceNumber.trim() } : {}),
          ...(f.notes.trim() ? { notes: f.notes.trim() } : {}),
          sendReceipt: f.sendReceipt,
        },
      });
      toast.show("Payment recorded");
      router.push("/admin/payments");
    } catch (e: unknown) {
      if (e instanceof ApiError) {
        setErr(e.fieldErrors || {});
        toast.show(e.message, "err");
      } else {
        toast.show(errMsg(e), "err");
      }
    } finally {
      setBusy(false);
    }
  }

  return (<><PageHeader back="Back to Payments" backHref="/admin/payments" title="Record Payment" badge={<Badge text="Manual entry" />} sub="Record a deposit or additional payment for a client booking." />
    <div className="grid gap-6 lg:grid-cols-3"><div className="space-y-6 lg:col-span-2"><Card><CardHeader title="Client & booking selection" /><div className="grid gap-4 p-5 sm:grid-cols-2"><Field label="Client"><Select value={clientId} onChange={(v) => { setClientId(v); setF({ ...f, bookingId: "" }); setCurrencyOverride(null); }} placeholder="Select client…" options={clients.map((c) => ({ v: c.id, l: c.fullName }))} /></Field><Field label="Booking" error={E("bookingId")}><Select value={f.bookingId} onChange={(v) => { setF({ ...f, bookingId: v }); setCurrencyOverride(null); }} placeholder="Select booking…" options={bookings.map((b) => ({ v: b.id, l: `${b.bookingCode} – ${b.title}` }))} /></Field></div></Card>
      <Card><CardHeader title="Payment information" /><div className="grid gap-4 p-5 sm:grid-cols-2"><Field label="Payment type"><Select value={f.paymentType} onChange={(v) => setF({ ...f, paymentType: v })} options={enumOpts(PAYMENT_TYPES)} /></Field><Field label="Payment method"><Select value={f.paymentMethod} onChange={(v) => setF({ ...f, paymentMethod: v })} options={enumOpts(PAYMENT_METHODS)} /></Field>
        <Field label="Amount" error={E("amount")}><input className="input" inputMode="decimal" value={f.amount} onChange={set("amount")} placeholder="e.g. 3500" /></Field><Field label="Currency"><Select value={currency} onChange={setCurrencyOverride} options={["USD", "PKR", "GBP"].map((v) => ({ v, l: v }))} /></Field>
        <Field label="Payment date" error={E("paymentDate")}><input type="date" className="input" value={f.paymentDate} onChange={set("paymentDate")} /></Field><Field label="Reference number"><input className="input" value={f.referenceNumber} onChange={set("referenceNumber")} /></Field><div className="sm:col-span-2"><Field label="Notes"><textarea className="input min-h-[80px]" value={f.notes} onChange={set("notes")} placeholder="Cheque number, bank transfer reference, instalment remarks…" /></Field></div>
        <label className="flex items-center gap-2 text-sm sm:col-span-2"><input type="checkbox" checked={f.sendReceipt} onChange={set("sendReceipt")} /> Email payment receipt to client</label></div>
        <div className="flex justify-end gap-3 border-t border-line p-5"><button className="btn-ghost" onClick={() => router.back()}>Cancel</button><button className="btn-primary" disabled={busy} onClick={save}>{busy ? "Saving…" : "Save Payment"}</button></div></Card></div>
      <div className="space-y-6"><Card><CardHeader title="System balance summary" /><div className="space-y-3 p-5"><KV k="Total paid" v={fmtMoney(sm.totalAmountPaid, sm.primaryCurrency || sm.currency)} /><KV k="Outstanding balance" v={fmtMoney(sm.outstandingBalance, sm.primaryCurrency || sm.currency)} /></div></Card>
        <Card><CardHeader title="Payment history" /><ul className="space-y-2 p-4">{recent.map((p) => <li key={p.id} className="flex justify-between rounded-xl bg-sand/50 p-3 text-sm"><span>{p.clientName}<span className="block text-xs text-neutral-500">{fmtDate(p.paymentDate)}</span></span><b className="text-rose-deep">{fmtMoney(p.amount, p.currency)}</b></li>)}</ul></Card></div></div>{toast.node}</>);
}
