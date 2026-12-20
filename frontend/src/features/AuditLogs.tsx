"use client";
import { useState } from "react";
import { useApi, useDebounced, items } from "@/lib/hooks";
import type { AuditLogItem, ListResponse } from "@/lib/types";
import { Badge, Card, CardHeader, Field, PageHeader, Pager, Select, State, Table } from "@/components/DashboardUi";
import { fmtDate, fmtTime } from "@/lib/utils";

const TARGETS = ["staff_profiles", "clients", "enquiries", "bookings", "events", "payments", "tasks", "vendors", "gallery_items", "studio_settings"];

export default function AuditLogsPage() {
  const [search, setSearch] = useState("");
  const [targetType, setTargetType] = useState("all");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [page, setPage] = useState(1);
  const s = useDebounced(search);
  const { data, loading, error, reload } = useApi<ListResponse<AuditLogItem>>("/audit-logs", {
    search: s || undefined,
    targetType: targetType === "all" ? undefined : targetType,
    dateFrom: dateFrom || undefined,
    dateTo: dateTo || undefined,
    page,
    pageSize: 20,
  });

  return (<>
    <PageHeader title="Audit Trail" badge={<Badge text="Immutable ledger" />} sub="Tamper-protected security and operational activity recorded in PostgreSQL." />
    <Card className="mb-6 grid gap-3 p-4 sm:grid-cols-4">
      <Field label="Search"><input className="input" placeholder="Action, actor, or ID…" value={search} onChange={(e) => { setSearch(e.target.value); setPage(1); }} /></Field>
      <Field label="Table / module"><Select value={targetType} onChange={(v) => { setTargetType(v); setPage(1); }} options={[{ v: "all", l: "All modules" }, ...TARGETS.map((t) => ({ v: t, l: t }))]} /></Field>
      <Field label="From"><input type="date" className="input" value={dateFrom} onChange={(e) => { setDateFrom(e.target.value); setPage(1); }} /></Field>
      <Field label="To"><input type="date" className="input" value={dateTo} onChange={(e) => { setDateTo(e.target.value); setPage(1); }} /></Field>
    </Card>
    <Card><CardHeader title="System audit events" />
      <State loading={loading && !data} error={error} reload={reload}>
        <Table rows={items(data)} empty="No audit records match your filters" cols={[
          { h: "Action", r: (a) => <><b>{a.action}</b><span className="block text-xs text-neutral-500">{a.targetType}{a.targetId ? ` · ${a.targetId.slice(0, 8)}` : ""}</span></> },
          { h: "Actor", r: (a) => a.actorName ? <>{a.actorName}<span className="block text-xs text-neutral-500">{a.actorStaffCode ?? a.actorEmail}</span></> : "Public / System" },
          { h: "IP / Request", r: (a) => <span className="text-xs text-neutral-500">{a.ipAddress || "—"}</span> },
          { h: "Timestamp", r: (a) => `${fmtDate(a.createdAt)} ${fmtTime(a.createdAt)}` },
        ]} />
        <Pager meta={data?.meta} onPage={setPage} />
      </State>
    </Card>
  </>);
}
