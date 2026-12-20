"use client";

import { useRef, useState, type FormEvent } from "react";
import {
  submitPublicEnquiry,
  type PublicEnquiryResult,
} from "@/lib/api";

const fieldBase = "mt-1.5 w-full rounded-lg border border-white/15 px-3 py-2.5 text-xs";
const field = `${fieldBase} bg-white text-ink placeholder:text-ink/40`;
const darkField = `${fieldBase} bg-[#111] text-white placeholder:text-white/35`;
const label = "block text-[10px] font-medium uppercase tracking-[0.15em] text-white/70";

export default function ContactForm() {
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [submitted, setSubmitted] = useState<PublicEnquiryResult | null>(null);
  const idempotencyKeyRef = useRef<string | null>(null);

  function resetAttemptKey() {
    idempotencyKeyRef.current = null;
  }

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting) return;

    const form = event.currentTarget;
    const formData = new FormData(form);
    const fullName = String(formData.get("name") ?? "").trim();
    const email = String(formData.get("email") ?? "").trim();
    const phone = String(formData.get("phone") ?? "").trim();
    const eventType = String(formData.get("type") ?? "").trim();
    const eventDate = String(formData.get("date") ?? "").trim();
    const message = String(formData.get("brief") ?? "").trim();
    const website = String(formData.get("website") ?? "").trim();

    if (fullName.length < 2) {
      setError("Please enter your full name (at least 2 characters).");
      return;
    }
    if (phone.length < 7) {
      setError("Please enter a valid phone number (at least 7 digits).");
      return;
    }
    if (message.length < 10) {
      setError("Please share at least 10 characters about your event details.");
      return;
    }

    if (!idempotencyKeyRef.current) {
      idempotencyKeyRef.current = crypto.randomUUID();
    }

    setSubmitting(true);
    setError("");
    try {
      const result = await submitPublicEnquiry(
        {
          fullName,
          email,
          phone,
          eventType,
          ...(eventDate ? { eventDate } : {}),
          message,
          ...(website ? { website } : {}),
        },
        idempotencyKeyRef.current,
      );
      idempotencyKeyRef.current = null;
      form.reset();
      setSubmitted(result);
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "Unable to submit your enquiry right now. Please try again.",
      );
    } finally {
      setSubmitting(false);
    }
  }

  if (submitted) {
    return (
      <div role="status" className="rounded-2xl bg-[#1a1a1a] p-8 text-center text-white shadow-2xl">
        <p className="eyebrow !text-[10px]">Enquiry received</p>
        <h3 className="mt-2 text-2xl">Thank you for reaching out</h3>
        <p className="mt-2 text-sm text-white/70">{submitted.message}</p>
        <p className="mt-4 inline-block rounded-full border border-rose/30 bg-rose/10 px-4 py-1.5 text-xs font-medium tracking-wider text-rose">
          Reference: {submitted.enquiryCode}
        </p>
        <div className="mt-6">
          <button
            type="button"
            onClick={() => setSubmitted(null)}
            className="btn btn-ghost text-[11px]"
          >
            Send another enquiry
          </button>
        </div>
      </div>
    );
  }

  return (
    <form
      onSubmit={onSubmit}
      onInput={resetAttemptKey}
      className="rounded-2xl bg-[#1a1a1a] p-6 text-white shadow-2xl sm:p-8"
    >
      <p className="eyebrow !text-[10px]">Public event enquiry</p>
      <h2 className="mt-2 text-2xl">Send Us Your Event Details</h2>
      <p className="mt-2 text-[11px] leading-relaxed text-white/50">Fill out the required fields below. Once submitted, our team will review your enquiry and reach out to discuss your celebration.</p>

      <div className="sr-only" aria-hidden="true">
        <label htmlFor="website">Website</label>
        <input id="website" name="website" type="text" tabIndex={-1} autoComplete="off" />
      </div>

      <div className="mt-6 grid gap-4 sm:grid-cols-2">
        <div><label className={label} htmlFor="name">Full name *</label><input id="name" name="name" required minLength={2} maxLength={160} placeholder="Enter your full name" className={field} /></div>
        <div><label className={label} htmlFor="email">Email address *</label><input id="email" name="email" type="email" required maxLength={254} placeholder="you@example.com" className={field} /></div>
        <div><label className={label} htmlFor="phone">Phone number *</label><input id="phone" name="phone" type="tel" required minLength={7} maxLength={32} placeholder="+44 (0) 7000 000000" className={field} /></div>
        <div>
          <label className={label} htmlFor="type">Event type *</label>
          <select id="type" name="type" required defaultValue="" className={darkField}>
            <option value="" disabled>Select an event type...</option>
            <option>Wedding</option>
            <option>Corporate event</option>
            <option>Birthday</option>
            <option>Anniversary</option>
            <option>Gala or fundraiser</option>
            <option>Other</option>
          </select>
        </div>
        <div className="sm:col-span-2"><label className={label} htmlFor="date">Event date <span className="normal-case tracking-normal text-white/40">(optional)</span></label><input id="date" name="date" type="date" className={field} /></div>
        <div className="sm:col-span-2">
          <label className={label} htmlFor="brief">Message / event details *</label>
          <textarea id="brief" name="brief" rows={4} required minLength={10} maxLength={2000} placeholder="Tell us about your event vision, preferred location, estimated guest count, or any specific questions..." className={darkField} />
        </div>
      </div>

      {error && (
        <p role="alert" className="mt-4 rounded-lg border border-red-300/20 bg-red-950/40 px-4 py-3 text-xs text-red-200">
          {error}
        </p>
      )}

      <button type="submit" disabled={submitting} className="btn btn-rose mt-6 w-full justify-center disabled:opacity-60">
        {submitting ? "Sending enquiry…" : "Submit enquiry ➤"}
      </button>
    </form>
  );
}
