"use client";

import { useState } from "react";

const field = "mt-1.5 w-full rounded-lg border border-white/15 bg-white px-3 py-2.5 text-sm text-ink placeholder:text-ink/40";
const label = "block text-[10px] font-medium uppercase tracking-[0.15em] text-white/70";

export default function ContactForm() {
  const [sent, setSent] = useState(false);

  function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    // TODO: connect to your email service / API route here.
    setSent(true);
  }

  if (sent) {
    return (
      <div role="status" className="rounded-2xl border border-plum-line bg-ink p-8 text-center">
        <h3 className="text-xl">Enquiry sent</h3>
        <p className="mt-2 text-sm text-white/60">Thank you. Our team will reply within one working day.</p>
      </div>
    );
  }

  return (
    <form onSubmit={onSubmit} className="rounded-2xl bg-ink p-6 sm:p-8">
      <p className="eyebrow">Free event enquiry</p>
      <h2 className="mt-2 text-2xl">Send Us Your Event Details</h2>
      <p className="mt-2 text-xs text-white/55">Share a few details and our team will get back to you with ideas and next steps.</p>

      <div className="mt-6 grid gap-4 sm:grid-cols-2">
        <div><label className={label} htmlFor="name">Full name</label><input id="name" name="name" required placeholder="Enter your full name" className={field} /></div>
        <div><label className={label} htmlFor="email">Email address</label><input id="email" name="email" type="email" required placeholder="you@example.com" className={field} /></div>
        <div><label className={label} htmlFor="phone">Phone number</label><input id="phone" name="phone" type="tel" placeholder="+44 7000 000000" className={field} /></div>
        <div>
          <label className={label} htmlFor="type">Event type</label>
          <select id="type" name="type" required defaultValue="" className={field}>
            <option value="" disabled>Select event type</option>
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
          <label className={label} htmlFor="brief">Message / event brief</label>
          <textarea id="brief" name="brief" rows={4} placeholder="Tell us about your event, location, guest count, and any ideas you have." className={`${field} bg-plum text-white placeholder:text-white/40`} />
        </div>
      </div>
      <button type="submit" className="btn btn-rose mt-6 w-full justify-center">Submit enquiry ↗</button>
    </form>
  );
}
