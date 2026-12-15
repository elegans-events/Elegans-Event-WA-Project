import type { Metadata } from "next";
import Link from "next/link";
import PageHero from "@/components/PageHero";
import CtaPanel from "@/components/CtaPanel";
import Img from "@/components/Img";
import { Accent } from "@/components/Ui";

export const metadata: Metadata = { title: "Services" };

const main = [
  { title: "Weddings", img: "svc-w", href: "/weddings", tags: ["Venue & floral styling", "Bespoke design", "Day-of coordination"], text: "Full planning and styling for ceremonies and receptions, shaped around your story and delivered without stress." },
  { title: "Corporate Events", img: "svc-c", href: "/corporate-events", tags: ["Conferences", "Launches", "Galas", "Team events"], text: "Executive-level planning for conferences, launches, and brand experiences, handled with rigour and polish." },
  { title: "Special Occasions", img: "svc-s", href: "/special-occasions", tags: ["Birthdays", "Engagements", "Anniversaries"], text: "Personal milestones celebrated with complete planning, styling, and hospitality." },
];

const details = [
  { title: "Décor & Styling", text: "Florals, lighting, and tablescapes designed to turn any room into a scene, from intimate dinners to grand ballrooms." },
  { title: "Venues & Vendors", text: "Access to distinctive venues and a trusted network of caterers, florists, musicians, and photographers." },
  { title: "Event Coordination", text: "Detailed timelines and an on-site team so every moment runs smoothly while you enjoy the occasion." },
];

const work = ["work-1", "work-2", "work-3", "work-4", "work-5", "work-6"];

export default function ServicesPage() {
  return (
    <>
      <PageHero
        eyebrow="What we do"
        title="Our Services"
        text="From intimate celebrations to grand corporate galas, Elegans Events plans and delivers weddings, corporate events, and special occasions with a client-first approach and effortless grace."
        primary={{ label: "Explore our services", href: "#services" }}
        secondary={{ label: "Request a quote", href: "/contact" }}
        images={[
          { name: "about-hero-a", alt: "Ballroom with chandeliers" },
          { name: "home-hero", alt: "Floral table setting" },
          { name: "about-hero-b", alt: "Candlelit dinner" },
        ]}
        marquee
      />

      <section id="services" className="section-pad bg-cream text-ink">
        <div className="mx-auto max-w-page">
          <p className="eyebrow">Services overview</p>
          <h2 className="mt-3 text-3xl sm:text-4xl">Three ways we <Accent>celebrate</Accent> with you</h2>
          <p className="mt-3 max-w-sm text-xs leading-relaxed text-ink/55">Everything your event needs, curated and delivered to the most exacting standard.</p>

          <div className="mt-14 space-y-16">
            {main.map((s, i) => (
              <article key={s.title} className={`grid items-center gap-8 md:grid-cols-2 ${i % 2 ? "md:[&>*:first-child]:order-2" : ""}`}>
                <div className="arch relative mx-auto h-64 w-full max-w-sm sm:h-72"><Img name={s.img} alt={s.title} sizes="24rem" /></div>
                <div>
                  <h3 className="text-2xl">{s.title}</h3>
                  <p className="mt-3 max-w-md text-sm leading-relaxed text-ink/65">{s.text}</p>
                  <ul className="mt-4 flex flex-wrap gap-2">
                    {s.tags.map((t) => <li key={t} className="rounded-full border border-ink/15 px-3 py-1 text-[11px] text-ink/65">{t}</li>)}
                  </ul>
                  <Link href={s.href} className="btn btn-rose mt-6">View details ↗</Link>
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
                <h3 className="mt-3 text-base">{d.title}</h3>
                <p className="mt-2 text-xs leading-relaxed text-white/55">{d.text}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      <section className="section-pad bg-white text-ink">
        <div className="mx-auto max-w-page">
          <div className="flex flex-col justify-between gap-4 md:flex-row md:items-end">
            <div>
              <p className="eyebrow">Real celebrations</p>
              <h2 className="mt-3 text-3xl sm:text-4xl">Work that speaks <Accent>for itself</Accent></h2>
            </div>
            <p className="max-w-xs text-xs leading-relaxed text-ink/55 md:text-right">A glimpse of events we have designed and delivered across weddings, corporate showcases, and private celebrations.</p>
          </div>
          <div className="mt-8 flex gap-6 text-[11px] text-rose"><span>Weddings</span><span>Corporate Events</span><span>Special Occasions</span></div>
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
        text="Tell us what you are planning and our team will recommend the best way to bring it to life."
      />
    </>
  );
}
