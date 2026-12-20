import { LOGIN_PATH, supabase } from "./supabase";

const API_URL = process.env.NEXT_PUBLIC_API_URL;
const API_BASE = (API_URL || "http://localhost:8787").replace(/\/$/, "");

export type Row = Record<string, any>;

export class ApiError extends Error {
  status: number;
  code?: string;
  fieldErrors?: Record<string, string[]>;

  constructor(message: string, status: number, code?: string, fieldErrors?: Record<string, string[]>) {
    super(message);
    this.status = status;
    this.code = code;
    this.fieldErrors = fieldErrors;
  }
}

export function qs(query?: Row) {
  if (!query) return "";
  const params = new URLSearchParams();
  Object.entries(query).forEach(([key, value]) => {
    if (value !== undefined && value !== null && value !== "" && value !== "all") {
      params.set(key, String(value));
    }
  });
  const search = params.toString();
  return search ? `?${search}` : "";
}

export async function api<T = Row>(
  path: string,
  options: { method?: string; body?: any; query?: Row } = {},
): Promise<T> {
  const { data } = await supabase().auth.getSession();
  const token = data.session?.access_token;
  if (!token && typeof window !== "undefined") {
    window.location.href = LOGIN_PATH;
    throw new ApiError("Not signed in", 401);
  }

  const method = options.method || "GET";
  const headers: Record<string, string> = { Authorization: `Bearer ${token}` };
  if (options.body !== undefined) headers["Content-Type"] = "application/json";
  if (method === "POST") headers["Idempotency-Key"] = crypto.randomUUID();

  const response = await fetch(`${API_BASE}/api${path}${qs(options.query)}`, {
    method,
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });
  if (response.status === 401 && typeof window !== "undefined") {
    window.location.href = LOGIN_PATH;
  }
  const text = await response.text();
  const json = text ? JSON.parse(text) : null;
  if (!response.ok) {
    const error = json?.error || {};
    throw new ApiError(
      error.message || `Request failed (${response.status})`,
      response.status,
      error.code,
      error.fieldErrors,
    );
  }
  return json as T;
}

export async function download(path: string, filename: string) {
  const { data } = await supabase().auth.getSession();
  const response = await fetch(`${API_BASE}/api${path}`, {
    headers: { Authorization: `Bearer ${data.session?.access_token}` },
  });
  if (!response.ok) throw new ApiError(`Request failed (${response.status})`, response.status);
  const blob = await response.blob();
  const anchor = document.createElement("a");
  anchor.href = URL.createObjectURL(blob);
  anchor.download = filename;
  anchor.click();
  URL.revokeObjectURL(anchor.href);
}

export async function getUsers() {
  if (!API_URL) {
    throw new Error("API URL is not configured");
  }

  const response = await fetch(`${API_URL}/api/users`);

  if (!response.ok) {
    throw new Error("Failed to fetch users");
  }

  return response.json();
}

export interface PublicEnquiryPayload {
  fullName: string;
  email: string;
  phone: string;
  eventType: string;
  eventDate?: string;
  message: string;
  website?: string;
}

export interface PublicEnquiryResult {
  ok: true;
  enquiryCode: string;
  message: string;
}

interface ApiErrorEnvelope {
  error?: {
    code?: string;
    message?: string;
    fieldErrors?: Record<string, string[]>;
  };
}

function resolveApiBaseUrl(): string {
  const raw = process.env.NEXT_PUBLIC_API_URL?.trim();
  if (!raw) {
    throw new Error(
      "Enquiry service URL is not configured (NEXT_PUBLIC_API_URL).",
    );
  }
  return raw.replace(/\/+$/, "");
}

export async function submitPublicEnquiry(
  payload: PublicEnquiryPayload,
  idempotencyKey?: string,
): Promise<PublicEnquiryResult> {
  const baseUrl = resolveApiBaseUrl();
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
  };
  if (idempotencyKey) {
    headers["Idempotency-Key"] = idempotencyKey;
  }

  const response = await fetch(`${baseUrl}/api/public/enquiries`, {
    method: "POST",
    headers,
    body: JSON.stringify(payload),
  });

  let body: unknown = null;
  try {
    body = await response.json();
  } catch {
    body = null;
  }

  if (!response.ok) {
    const envelope = (body ?? {}) as ApiErrorEnvelope;
    const fieldMessages = envelope.error?.fieldErrors
      ? Object.values(envelope.error.fieldErrors).flat().filter(Boolean)
      : [];
    const detail =
      fieldMessages[0] ||
      envelope.error?.message ||
      `Unable to submit enquiry (${response.status}).`;
    throw new Error(detail);
  }

  return body as PublicEnquiryResult;
}
