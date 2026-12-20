"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { api, ApiError, type QueryParams } from "./api";
import type { MeProfile } from "./types";

export function useApi<T = Record<string, unknown>>(path: string | null, query?: QueryParams) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(Boolean(path));
  const serializedQuery = JSON.stringify(query || {});
  const tick = useRef(0);

  const load = useCallback(async () => {
    if (!path) return;
    const id = ++tick.current;
    setLoading(true);
    setError(null);
    try {
      const parsedQuery = serializedQuery === "{}" ? undefined : (JSON.parse(serializedQuery) as QueryParams);
      const r = await api<T>(path, { query: parsedQuery });
      if (id === tick.current) setData(r);
    } catch (e: unknown) {
      if (id === tick.current) setError(e instanceof ApiError ? e.message : "Could not load data.");
    } finally {
      if (id === tick.current) setLoading(false);
    }
  }, [path, serializedQuery]);

  useEffect(() => {
    if (!path) return;
    const timer = window.setTimeout(() => { void load(); }, 0);
    return () => window.clearTimeout(timer);
  }, [path, load]);

  return { data, error, loading, reload: load, setData };
}

export function useDebounced<T>(v: T, ms = 350) {
  const [d, setD] = useState(v);
  useEffect(() => {
    const t = setTimeout(() => setD(v), ms);
    return () => clearTimeout(t);
  }, [v, ms]);
  return d;
}

export function useMe() {
  const r = useApi<MeProfile | { user?: MeProfile; profile?: MeProfile }>("/auth/me");
  const raw = r.data as { user?: MeProfile; profile?: MeProfile } | MeProfile | null;
  const me: MeProfile | null = raw
    ? ("user" in raw && raw.user ? raw.user : "profile" in raw && raw.profile ? raw.profile : (raw as MeProfile))
    : null;
  return { ...r, me };
}

export function items<T>(d: { items?: T[]; data?: T[] } | T[] | null | undefined): T[] {
  if (Array.isArray(d)) return d;
  return d?.items ?? d?.data ?? [];
}
