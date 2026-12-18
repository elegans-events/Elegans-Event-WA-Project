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
