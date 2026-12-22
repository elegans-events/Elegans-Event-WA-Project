import type { Metadata } from "next";
import Link from "next/link";
import PageHero from "@/components/PageHero";
import FeatureList from "@/components/FeatureList";
import Gallery from "@/components/Gallery";
import CtaPanel from "@/components/CtaPanel";
import Img from "@/components/Img";
import { Accent } from "@/components/Ui";
import { PROCESS, STATS } from "@/lib/data";

export const metadata: Metadata = { title: "About Us" };

const rows = [
  { title: "Weddings", img: "about-thumb-1", href: "/weddings", text: "Full planning, bespoke décor, and serene day-of coordination for ceremonies and grand receptions worldwide." },
  { title: "Corporate Events", img: "about-thumb-2", href: "/corporate-events", text: "Executive summits, international galas, and luxury brand activations executed with razor-sharp polish and discretion." },
  { title: "Special Occasions", img: "about-thumb-3", href: "/special-occasions", text: "Milestone birthdays, intimate engagements, and private anniversary dinners styled to create indelible memories." },
];

const icons = [
  "M12 3a6 6 0 0 0-4 10.500V16h8v-2.500A6 6 0 0 0 12 3ZM9 19h6M10 22h4",
  "M4 20l4-1 11-11-3-3L5 16l-1 4ZM14 6l3 3",
  "M12 7v5l3 2M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Z",
  "M8 3h8l-1 7a3 3 0 0 1-6 0L8 3ZM12 13v6M8 21h8",
];

export default function AboutPage() {
  return (
    <>
      <PageHero
        tag="Élégans Events • Event Management Studio"
        title="About Us"
        text="Bespoke corporate events, weddings, and special occasions, planned with a client-first approach and a passion for perfection."
        primary={{ label: "Explore our services ↗", href: "/services" }}
        secondary={{ label: "Contact us", href: "/contact" }}
        images={[
          { name: "about-hero-a", alt: "Grand ballroom with chandeliers", className: "h-72 w-36 sm:h-80 sm:w-44", position: "52% center" },
          { name: "about-hero-b", alt: "Floral dinner table", className: "h-80 w-36 sm:h-[22rem] sm:w-44", position: "center" },
        ]}
        floating={
          <div className="absolute -bottom-4 -right-2 h-28 w-24 overflow-hidden rounded-2xl border-2 border-white/10 shadow-xl sm:h-32 sm:w-28">
            <Img name="about-hero-c" alt="Guests at an evening celebration" sizes="7rem" position="58% center" />
          </div>
        }
        marquee
      />

      <section className="bg-cream px-5 pb-16 pt-16 text-ink sm:px-8 md:pt-24">
        <div className="mx-auto max-w-page">
          <div className="grid items-center gap-14 md:grid-cols-2">
            <div className="relative mx-auto h-80 w-64 sm:h-[26rem] sm:w-80">
              <div className="arch relative h-full w-full shadow-xl">
                <Img name="about-rings" alt="Couple with wedding rings" sizes="20rem" />
                <span className="absolute bottom-3 left-3 text-[9px] italic text-white/80">Bespoke Artistry · Couture Florals</span>
              </div>
              <div className="absolute -bottom-6 -right-8 h-32 w-28 overflow-hidden rounded-2xl border-4 border-white shadow-xl sm:-right-12 sm:h-40 sm:w-32">
                <Img name="about-hands" alt="Couple holding hands" sizes="8rem" />
                <span className="absolute bottom-1.5 left-2 text-[8px] uppercase tracking-wider text-white/90">Timeless Intimacy</span>
              </div>
            </div>
            <div>
              <p className="eyebrow">Company overview</p>
              <h2 className="mt-3 text-3xl leading-tight sm:text-4xl">We turn <Accent>moments</Accent> into milestones</h2>
              <p className="mt-4 max-w-md text-xs leading-relaxed text-ink/65">
                Élégans Events is an internationally acclaimed boutique planning and design atelier. We treat every celebration as a rare, bespoke masterpiece, orchestrating every nuanced touch from architectural floral installations to Michelin-starred dining experiences with uncompromising refinement.
              </p>
              <FeatureList
                items={[
                  { title: "Events we manage", text: "Grand estate weddings, high-security executive summits, private milestone galas, and bespoke multi-day destination journeys." },
                  { title: "Our purpose", text: "To craft transcendent sensory atmospheres that honor our hosts, captivate discerning guests, and turn personal milestones into lasting legends." },
                  { title: "Our approach", text: "White-glove concierge precision, discreet execution, and hand-selected global partners with an uncompromising client-first devotion." },
                ]}
              />
            </div>
          </div>

          <dl className="mt-20 grid rounded-2xl bg-ink px-6 py-8 text-white sm:grid-cols-3 sm:divide-x sm:divide-white/10">
            {STATS.map((s) => (
              <div key={s.label} className="py-3 text-center">
                <dd className="text-4xl text-rose-deep">{s.value}</dd>
                <dt className="mt-1 text-[9px] uppercase tracking-[0.2em] text-white/50">{s.label}</dt>
              </div>
            ))}
          </dl>
        </div>
      </section>

      <section className="section-pad bg-ink">
        <div className="mx-auto max-w-page">
          <div className="flex flex-col justify-between gap-4 md:flex-row md:items-end">
            <div>
              <p className="eyebrow">What we do</p>
              <h2 className="mt-3 text-3xl sm:text-4xl">Our <Accent>services</Accent></h2>
            </div>
            <p className="max-w-xs text-xs leading-relaxed text-white/55 md:text-right">Everything your event needs, curated and delivered to the most exacting standard.</p>
          </div>
          <ul className="mt-10 space-y-3">
            {rows.map((r) => (
              <li key={r.title}>
                <Link href={r.href} className="card-dark flex items-center justify-between gap-4 p-5 transition hover:border-rose/50">
                  <div>
                    <h3 className="text-lg">{r.title}</h3>
                    <p className="mt-1.5 max-w-md text-[11px] leading-relaxed text-white/50">{r.text}</p>
                  </div>
                  <div className="flex items-center gap-4">
                    <div className="relative hidden h-12 w-28 overflow-hidden rounded-full sm:block"><Img name={r.img} alt="" sizes="7rem" /></div>
                    <span className="grid h-7 w-7 place-items-center rounded-full border border-rose/50 text-[11px] text-rose" aria-hidden>↗</span>
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        </div>
      </section>

      <section className="section-pad bg-white text-ink">
        <div className="mx-auto max-w-page">
          <div className="text-center">
            <p className="eyebrow !text-rose/70">How we work</p>
            <h2 className="mt-3 text-3xl sm:text-4xl">From first sketch<br />to <Accent>final toast</Accent></h2>
          </div>
          <ol className="mt-14 grid gap-10 sm:grid-cols-2 lg:grid-cols-4">
            {PROCESS.map((p, i) => (
              <li key={p.title} className="relative text-center">
                {i < PROCESS.length - 1 && <span aria-hidden className="absolute left-[calc(50%+2.5rem)] top-7 hidden h-px w-[calc(100%-2rem)] bg-rose/30 lg:block" />}
                <span className="relative mx-auto grid h-14 w-14 place-items-center rounded-full bg-rose text-ink">
                  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d={icons[i]} /></svg>
                  <span className="absolute -right-1 -top-1 grid h-5 w-5 place-items-center rounded-full bg-white text-[8px] text-rose-deep shadow">{String(i + 1).padStart(2, "0")}</span>
                </span>
                <h3 className="mt-4 text-sm">{p.title}</h3>
                <p className="mx-auto mt-2 max-w-[15rem] text-[11px] leading-relaxed text-ink/55">{p.text}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      <Gallery
        eyebrow="Our work"
        title={<>Event <Accent>gallery</Accent></>}
        filters={[
          { label: "All", cat: null },
          { label: "Weddings", cat: "Weddings" },
          { label: "Corporate", cat: "Corporate" },
          { label: "Occasions", cat: "Occasions" },
        ]}
      />

      <CtaPanel
        eyebrow="Contact / Enquiry"
        title={<>Let&apos;s plan something <Accent>unforgettable.</Accent></>}
        text="Tell us about your event and we'll reply with ideas and next steps."
      />
    </>
  );
}
