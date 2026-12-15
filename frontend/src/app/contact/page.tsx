import type { Metadata } from "next";
import ContactForm from "@/components/ContactForm";
import Img from "@/components/Img";
import { Accent } from "@/components/Ui";
import { SITE } from "@/lib/data";

export const metadata: Metadata = { title: "Contact Us" };

const cards = [
  { label: "Business phone number", value: SITE.phone, note: "Call between 9am and 6pm", href: SITE.phoneHref, icon: "M5 4h4l2 5-2.500 1.500a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2Z" },
  { label: "Email address", value: SITE.email, note: "We reply within one working day", href: `mailto:${SITE.email}`, icon: "M3 6h18v12H3zM3 7l9 6 9-6" },
  { label: "Business location", value: SITE.location, note: "Serving clients across the UK and beyond", href: undefined, icon: "M12 21s7-6 7-11a7 7 0 0 0-14 0c0 5 7 11 7 11Zm0-8a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z" },
];

export default function ContactPage() {
  return (
    <>
      <section className="relative overflow-hidden px-5 pb-16 pt-36 text-center sm:px-8">
        <div className="absolute inset-0"><Img name="contact-bg" alt="" sizes="100vw" priority /></div>
        <div className="absolute inset-0 bg-ink/80" />
        <div className="relative mx-auto max-w-2xl">
          <p className="inline-block rounded-full bg-white/10 px-3 py-1 text-[10px] uppercase tracking-[0.2em] text-white/70">Elegans Events / Get in touch</p>
          <h1 className="mt-5 text-4xl font-normal sm:text-5xl">Contact <Accent>Us</Accent></h1>
          <p className="mx-auto mt-4 max-w-lg text-sm leading-relaxed text-white/65">
            Planning a wedding, a corporate event, or a special occasion? Contact Elegans Events to discuss your vision, then submit an enquiry.
          </p>
          <div className="mt-8 flex flex-wrap justify-center gap-3">
            <a href="#enquiry" className="btn btn-rose">Submit an enquiry ↓</a>
            <a href={SITE.phoneHref} className="btn btn-ghost">Call our team</a>
          </div>
        </div>
      </section>

      <section className="bg-cream px-5 py-16 text-ink sm:px-8 md:py-20">
        <div className="mx-auto grid max-w-page gap-12 md:grid-cols-2">
          <div>
            <p className="eyebrow">Direct contact details</p>
            <h2 className="mt-3 text-3xl sm:text-4xl">Let&apos;s start a <Accent>conversation.</Accent></h2>
            <p className="mt-3 max-w-sm text-sm leading-relaxed text-ink/60">Prefer to speak with us directly? Call or email, or complete the enquiry form and we will come back to you promptly.</p>
            <ul className="mt-8 space-y-3">
              {cards.map((c) => {
                const body = (
                  <>
                    <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-rose/20 text-rose-deep">
                      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round"><path d={c.icon} /></svg>
                    </span>
                    <span>
                      <span className="block text-[10px] uppercase tracking-[0.15em] text-ink/45">{c.label}</span>
                      <span className="block text-sm font-medium">{c.value}</span>
                      <span className="block text-[11px] text-ink/45">{c.note}</span>
                    </span>
                  </>
                );
                return (
                  <li key={c.label}>
                    {c.href ? (
                      <a href={c.href} className="flex items-center gap-4 rounded-xl bg-white p-4 shadow-sm transition hover:shadow-md">{body}</a>
                    ) : (
                      <div className="flex items-center gap-4 rounded-xl bg-white p-4 shadow-sm">{body}</div>
                    )}
                  </li>
                );
              })}
            </ul>
            <div className="mt-6 rounded-xl bg-ink/5 p-4">
              <p className="text-[10px] uppercase tracking-[0.15em] text-ink/45">Connect on social media</p>
              <div className="mt-3 flex gap-2">
                <a href="#" className="rounded-full bg-white px-4 py-1.5 text-xs shadow-sm hover:text-rose-deep">Instagram</a>
                <a href="#" className="rounded-full bg-white px-4 py-1.5 text-xs shadow-sm hover:text-rose-deep">Facebook</a>
              </div>
            </div>
          </div>
          <div id="enquiry" className="scroll-mt-8"><ContactForm /></div>
        </div>
      </section>

      <section className="section-pad bg-ink">
        <div className="mx-auto grid max-w-page items-center gap-8 rounded-3xl border border-plum-line/60 bg-gradient-to-br from-plum-light to-plum p-8 md:grid-cols-[1.4fr_1fr] md:p-12">
          <div>
            <p className="eyebrow">Location information</p>
            <h2 className="mt-3 text-3xl sm:text-4xl">Where We Operate</h2>
            <p className="mt-4 max-w-md text-sm leading-relaxed text-white/60">
              Elegans Events is based in London and plans weddings, corporate events, and special occasions across the UK and internationally, from city venues to country estates.
            </p>
          </div>
          <div className="rounded-2xl border border-white/10 bg-white/5 p-5">
            <p className="text-[10px] uppercase tracking-[0.15em] text-white/45">Business location</p>
            <p className="mt-1 text-lg">{SITE.location}</p>
            <p className="mt-1 text-xs text-white/50">Meetings by appointment, with virtual consultations available.</p>
          </div>
        </div>
      </section>
    </>
  );
}
