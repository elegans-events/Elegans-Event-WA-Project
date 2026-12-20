"use client";
import { useState } from "react";
import { Download, RefreshCw } from "lucide-react";
import { api, errMsg } from "@/lib/api";
import { useApi, items } from "@/lib/hooks";
import type { ExportJobItem, ListResponse } from "@/lib/types";
import { Badge, Card, CardHeader, Field, PageHeader, Pager, Select, State, Table, useToast } from "@/components/DashboardUi";
import { fmtDate, fmtTime, label } from "@/lib/utils";

const MODULES = ["clients", "enquiries", "bookings", "payments", "events", "tasks", "staff_audit"];

export default function ExportsPage() {
  const toast = useToast();
  const [page, setPage] = useState(1);
  const { data, loading, error, reload } = useApi<ListResponse<ExportJobItem>>("/exports", { page, pageSize: 15 });
  const [mod, setMod] = useState("clients");
  const [format, setFormat] = useState("csv");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [busy, setBusy] = useState(false);

  async function runExport() {
    setBusy(true);
    try {
      const job = await api<ExportJobItem>(`/exports/${mod}`, {
        method: "POST",
        body: { format, ...(dateFrom ? { dateFrom } : {}), ...(dateTo ? { dateTo } : {}) },
      });
      toast.show(job.downloadUrl ? "Export ready" : "Export queued");
      if (job.downloadUrl) window.open(job.downloadUrl, "_blank", "noopener,noreferrer");
      reload();
    } catch (e: unknown) { toast.show(errMsg(e), "err"); } finally { setBusy(false); }
  }

  async function refreshUrl(id: string) {
    try {
      const job = await api<ExportJobItem>(`/exports/${id}`);
      if (job.downloadUrl) window.open(job.downloadUrl, "_blank", "noopener,noreferrer");
      else toast.show(`Export status: ${label(job.status)}`);
      reload();
    } catch (e: unknown) { toast.show(errMsg(e), "err"); }
  }

  return (<>
    <PageHeader title="Exports" sub="Generate signed CSV and printable PDF exports from live database records." />
    <Card className="mb-6"><CardHeader title="New export job" /><div className="grid gap-4 p-5 sm:grid-cols-5">
      <Field label="Dataset"><Select value={mod} onChange={setMod} options={MODULES.map((m) => ({ v: m, l: label(m) }))} /></Field>
      <Field label="Format"><Select value={format} onChange={setFormat} options={[{ v: "csv", l: "CSV Spreadsheet" }, { v: "html_pdf", l: "Printable PDF" }]} /></Field>
      <Field label="From date (optional)"><input type="date" className="input" value={dateFrom} onChange={(e) => setDateFrom(e.target.value)} /></Field>
      <Field label="To date (optional)"><input type="date" className="input" value={dateTo} onChange={(e) => setDateTo(e.target.value)} /></Field>
      <div className="flex items-end"><button className="btn-primary w-full" disabled={busy} onClick={runExport}><Download size={14} />{busy ? "Generating…" : "Export"}</button></div>
    </div></Card>
    <Card><CardHeader title="Recent exports" right={<button className="btn-ghost !py-1" onClick={reload}><RefreshCw size={13} />Refresh</button>} />
      <State loading={loading && !data} error={error} reload={reload}>
        <Table rows={items(data)} empty="No exports generated yet" cols={[
          { h: "Export", r: (j) => <><b>{j.exportCode}</b><span className="block text-xs text-neutral-500">{label(j.module)} · {j.format.toUpperCase()}</span></> },
          { h: "Rows", r: (j) => j.rowCount ?? "—" },
          { h: "Status", r: (j) => <Badge v={j.status === "completed" ? "confirmed" : j.status === "failed" ? "cancelled" : "pending"} text={label(j.status)} /> },
          { h: "Created", r: (j) => `${fmtDate(j.createdAt)} ${fmtTime(j.createdAt)}` },
          { h: "", right: true, r: (j) => j.status === "completed" ? <button className="btn-ghost !py-1" onClick={() => refreshUrl(j.id)}>Download</button> : <button className="btn-ghost !py-1" onClick={() => refreshUrl(j.id)}>Check</button> },
        ]} />
        <Pager meta={data?.meta} onPage={setPage} />
      </State>
    </Card>
    {toast.node}
  </>);
}
