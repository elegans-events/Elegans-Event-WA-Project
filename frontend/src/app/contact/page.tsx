import type { Metadata } from "next";
import ContactForm from "@/components/ContactForm";
import Img from "@/components/Img";
import { Accent } from "@/components/Ui";
import { SITE } from "@/lib/data";

export const metadata: Metadata = { title: "Contact Us" };

const cards = [
  { label: "Business phone number", value: SITE.contactPhone, note: "Tap to place a direct call", href: SITE.contactPhoneHref, icon: "M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2Z" },
  { label: "Email address", value: SITE.contactEmail, note: "Tap to open your email application", href: `mailto:${SITE.contactEmail}`, icon: "M3 6h18v12H3zM3 7l9 6 9-6" },
  { label: "Business address", value: SITE.contactAddress, note: "Serving clients across the UK & destination venues", href: undefined, icon: "M12 21s7-6 7-11a7 7 0 0 0-14 0c0 5 7 11 7 11Zm0-8a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z" },
];

export default function ContactPage() {
  return (
    <>
      <section className="relative overflow-hidden px-5 pb-20 pt-36 text-center sm:px-8">
        <div className="absolute inset-0"><Img name="contact-bg" alt="" sizes="100vw" priority /></div>
        <div className="absolute inset-0 bg-gradient-to-b from-ink/70 via-ink/55 to-ink/90" />
        <div className="relative mx-auto max-w-2xl">
          <p className="inline-flex items-center gap-2 rounded-full border border-white/10 bg-black/30 px-3 py-1 text-[10px] uppercase tracking-[0.15em] text-white/80"><span className="text-rose">✦</span>Élégans Events • Client Concierge</p>
          <h1 className="mt-5 text-4xl font-normal sm:text-5xl">Contact <Accent>Us</Accent></h1>
          <p className="mx-auto mt-4 max-w-lg text-sm leading-relaxed text-white/70">
            Planning a wedding, corporate event, or special occasion? Connect directly with the Élégans Events team to discuss your celebration details and submit an event enquiry.
          </p>
          <div className="mt-8 flex flex-wrap justify-center gap-3">
            <a href="#enquiry" className="btn btn-rose">Submit an enquiry ↓</a>
            <a href={SITE.contactPhoneHref} className="btn border border-white/15 bg-black/30 text-white hover:bg-white/10">☎ Call our team</a>
          </div>
        </div>
      </section>

      <section className="bg-cream px-5 py-16 text-ink sm:px-8 md:py-20">
        <div className="mx-auto grid max-w-page gap-12 md:grid-cols-[1fr_1.15fr]">
          <div>
            <p className="eyebrow !text-[10px]">Direct contact details</p>
            <h2 className="mt-3 text-3xl leading-tight sm:text-4xl">Let&apos;s start a <Accent>conversation.</Accent></h2>
            <p className="mt-3 max-w-sm text-xs leading-relaxed text-ink/60">Reach out via telephone, email, or social channels, or complete the public enquiry form so our coordinators can review your event details.</p>
            <ul className="mt-8 space-y-3">
              {cards.map((c) => {
                const body = (
                  <>
                    <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-rose/15 text-rose-deep">
                      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" aria-hidden><path d={c.icon} /></svg>
                    </span>
                    <span className="flex-1">
                      <span className="block text-[8px] uppercase tracking-[0.2em] text-ink/40">{c.label}</span>
                      <span className="block text-base">{c.value}</span>
                      <span className="block text-[10px] text-ink/45">{c.note}</span>
                    </span>
                    {c.href && <span aria-hidden className="text-xs text-ink/30">↗</span>}
                  </>
                );
                const base = "flex items-center gap-4 rounded-xl border border-ink/5 bg-white p-4 shadow-sm";
                return (
                  <li key={c.label}>
                    {c.href ? <a href={c.href} className={`${base} transition hover:shadow-md`}>{body}</a> : <div className={base}>{body}</div>}
                  </li>
                );
              })}
            </ul>
            <div className="mt-6 rounded-xl bg-[#f2ebe6] p-4">
              <p className="text-[8px] uppercase tracking-[0.2em] text-ink/50">Connect on social media</p>
              <div className="mt-3 flex gap-2">
                <a href="#" className="rounded-full bg-white px-4 py-1.5 text-[11px] shadow-sm hover:text-rose-deep">Instagram</a>
                <a href="#" className="rounded-full bg-white px-4 py-1.5 text-[11px] shadow-sm hover:text-rose-deep">Facebook</a>
              </div>
            </div>
          </div>
          <div id="enquiry" className="scroll-mt-8"><ContactForm /></div>
        </div>
      </section>

      <section className="bg-ink px-5 py-16 sm:px-8 md:py-24">
        <div className="mx-auto grid max-w-page items-center gap-8 rounded-3xl border border-plum-line/60 bg-gradient-to-br from-plum-light to-plum p-8 md:grid-cols-[1.4fr_1fr] md:p-12">
          <div>
            <p className="eyebrow !text-[10px]">Location information</p>
            <h2 className="mt-3 text-3xl sm:text-4xl">Where We Operate</h2>
            <p className="mt-4 max-w-md text-xs leading-relaxed text-white/60">
              Élégans Events is based in London, United Kingdom, providing bespoke planning, design, and event coordination across private estates, luxury hotels, and celebration venues.
            </p>
          </div>
          <div className="flex items-center gap-4 rounded-xl border border-white/10 bg-white/5 p-5">
            <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-black/40 text-rose" aria-hidden>
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6"><path d="M12 21s7-6 7-11a7 7 0 0 0-14 0c0 5 7 11 7 11Zm0-8a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z" /></svg>
            </span>
            <div>
              <p className="text-[8px] uppercase tracking-[0.2em] text-rose">Business address</p>
              <p className="mt-0.5 text-base">{SITE.contactAddress}</p>
              <p className="mt-1 text-[10px] text-white/45">Consultations available by appointment via phone, email, or private meeting.</p>
            </div>
          </div>
        </div>
      </section>
    </>
  );
}
