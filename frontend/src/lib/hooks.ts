"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { api, ApiError, Row } from "./api";
export function useApi<T = Row>(path: string | null, query?: Row) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(!!path);
  const key = path ? path + JSON.stringify(query || {}) : "";
  const tick = useRef(0);
  const load = useCallback(async () => {
    if (!path) return; const id = ++tick.current; setLoading(true); setError(null);
    try { const r = await api<T>(path, { query }); if (id === tick.current) setData(r); }
    catch (e: any) { if (id === tick.current) setError(e instanceof ApiError ? e.message : "Could not load data."); }
    finally { if (id === tick.current) setLoading(false); }
  }, [key]); // eslint-disable-line
  useEffect(() => { load(); }, [load]);
  return { data, error, loading, reload: load, setData };
}
export function useDebounced<T>(v: T, ms = 350) {
  const [d, setD] = useState(v);
  useEffect(() => { const t = setTimeout(() => setD(v), ms); return () => clearTimeout(t); }, [v, ms]);
  return d;
}
export function useMe() {
  const r = useApi<Row>("/auth/me");
  const me = r.data ? (r.data.user ?? r.data.profile ?? r.data) : null;
  return { ...r, me };
}
export const items = (d: any): Row[] => (Array.isArray(d) ? d : d?.items ?? d?.data ?? []);
