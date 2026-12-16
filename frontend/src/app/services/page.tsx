import type { Metadata } from "next";
import Link from "next/link";
import PageHero from "@/components/PageHero";
import CtaPanel from "@/components/CtaPanel";
import Img from "@/components/Img";
import { Accent } from "@/components/Ui";

export const metadata: Metadata = { title: "Services" };

const main = [
  { title: "Weddings", img: "svc-w", href: "/weddings", badge: "Weddings", tags: ["Venue & floral styling", "Bespoke design", "Full day-of coordination"], text: "Tailored ceremonies and receptions built with refined taste, effortless timelines, and a dedicated production team that handles every sensory detail with poise." },
  { title: "Corporate Events", img: "svc-c", href: "/corporate-events", badge: "Corporate Events", tags: ["Conferences", "Brand activations", "Galas", "Award ceremonies"], text: "From global executive summits to corporate galas, we deliver slick planning backed by rigorous business acumen, discreet hospitality, and immersive sensory design." },
  { title: "Special Occasions", img: "svc-s", href: "/special-occasions", badge: "Special Occasions", tags: ["Birthdays", "Engagements", "Anniversaries"], text: "Milestone birthdays, intimate engagements, and anniversary dinners designed entirely around your individual persona, personal journey, and closest inner circle." },
];

const details = [
  { title: "Décor & Styling", text: "Architectural florals, ambient lighting design, bespoke tablescapes and custom stage styling tailored intimately to your distinct aesthetic vision." },
  { title: "Venues & Vendors", text: "Curated access to prestigious world-class estates, private châteaux, Michelin-starred caterers, and rare entertainment talent overseen seamlessly." },
  { title: "Event Coordination", text: "Masterful behind-the-scenes orchestration on the day of your event, ensuring precision timelines so you can stay fully present with your guests." },
];

const work = ["work-1", "work-2", "work-3", "work-4", "work-5", "work-6"];

const pill = "rounded-full border border-ink/15 px-3 py-1 text-[10px] text-ink/60";

export default function ServicesPage() {
  return (
    <>
      <PageHero
        tag="What we do"
        title={<>Our<br /><Accent>Services</Accent></>}
        text="From intimate celebrations to grand corporate galas, Élégans Events plans and delivers weddings, corporate events and special occasions with a client-first approach, refined aesthetics and effortless grace."
        primary={{ label: "Explore our services ↗", href: "#services" }}
        secondary={{ label: "Request a quote", href: "/contact" }}
        images={[
          { name: "sh-1", alt: "Wedding arch with florals", className: "h-56 w-24 sm:h-64 sm:w-28" },
          { name: "sh-2", alt: "Guests toasting at dinner", className: "h-72 w-28 sm:h-80 sm:w-32" },
          { name: "sh-3", alt: "Anniversary celebration", className: "h-52 w-24 sm:h-60 sm:w-28" },
        ]}
        below={
          <ul className="mt-7 flex flex-wrap gap-2 border-t border-white/10 pt-5 text-[10px] text-white/60">
            {[["Weddings", "/weddings"], ["Corporate", "/corporate-events"], ["Occasions", "/special-occasions"]].map(([l, h]) => (
              <li key={l}><Link href={h} className="rounded-full border border-white/10 px-3 py-1 hover:text-white">{l} →</Link></li>
            ))}
          </ul>
        }
        marquee
      />

      <section id="services" className="section-pad bg-cream text-ink">
        <div className="mx-auto max-w-page">
          <p className="eyebrow">Services overview</p>
          <h2 className="mt-3 text-3xl sm:text-4xl">Three ways we <Accent>celebrate</Accent> with you</h2>
          <p className="mt-3 max-w-xs text-xs leading-relaxed text-ink/55">Everything your event needs, curated and delivered to the most exacting standard.</p>

          <div className="mt-14 space-y-16">
            {main.map((s, i) => (
              <article key={s.title} className={`grid items-center gap-10 md:grid-cols-2 ${i % 2 ? "md:[&>*:first-child]:order-2" : ""}`}>
                <div className="relative mx-auto h-64 w-full max-w-sm sm:h-72">
                  <div className="arch relative h-full w-full shadow-lg">
                    <Img name={s.img} alt={s.title} sizes="24rem" />
                  </div>
                  <span className="absolute left-3 top-10 z-10 rounded-full bg-white px-2.5 py-1 text-[9px] uppercase tracking-wide text-ink shadow">{s.badge}</span>
                </div>
                <div>
                  <h3 className="text-2xl">{s.title}</h3>
                  <p className="mt-3 max-w-md text-xs leading-relaxed text-ink/60 sm:text-sm">{s.text}</p>
                  <ul className="mt-4 flex flex-wrap gap-2">
                    {s.tags.map((t) => <li key={t} className={pill}>{t}</li>)}
                  </ul>
                  <Link href={s.href} className="btn btn-rose mt-6">View details →</Link>
                </div>
              </article>
            ))}
          </div>
        </div>
      </section>

      <section className="section-pad bg-ink">
        <div className="mx-auto max-w-page">
          <p className="eyebrow">Behind every event</p>
          <h2 className="mt-3 text-3xl sm:text-4xl">Details that make it <Accent>effortless</Accent></h2>
          <ol className="mt-10 grid gap-4 md:grid-cols-3">
            {details.map((d, i) => (
              <li key={d.title} className="card-dark p-6">
                <span className="text-xs text-white/40">{i + 1}</span>
                <h3 className="mt-3 text-sm">{d.title}</h3>
                <p className="mt-2 text-[11px] leading-relaxed text-white/50">{d.text}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      <section className="section-pad bg-white text-ink">
        <div className="mx-auto max-w-page">
          <p className="eyebrow">Visual showcase</p>
          <div className="mt-3 flex flex-col justify-between gap-4 md:flex-row md:items-end">
            <h2 className="text-3xl sm:text-4xl">Work that speaks <Accent>for itself</Accent></h2>
            <p className="max-w-xs text-xs leading-relaxed text-ink/55 md:text-right">A glimpse of events we have brought to life. Only the client&apos;s approved photographs appear here.</p>
          </div>
          <div className="mt-8 grid grid-cols-3 gap-3 text-xs text-rose">
            <span className="border-b border-ink/10 pb-2">Weddings</span>
            <span className="border-b border-ink/10 pb-2">Corporate Events</span>
            <span className="border-b border-ink/10 pb-2">Special Occasions</span>
          </div>
          <ul className="mt-3 grid grid-cols-3 gap-3">
            {work.map((w, i) => (
              <li key={w} className="relative h-28 overflow-hidden rounded-lg sm:h-44"><Img name={w} alt={`Event showcase ${i + 1}`} sizes="30vw" /></li>
            ))}
          </ul>
        </div>
      </section>

      <CtaPanel
        eyebrow="Contact / Enquiry"
        title="Found the right service for you?"
        text="Tell us about your wedding, corporate event or special occasion and we'll get back to you with personalised ideas and next steps."
      />
    </>
  );
}
