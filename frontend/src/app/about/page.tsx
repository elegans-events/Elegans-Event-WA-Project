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
  { title: "Weddings", img: "about-thumb-1", href: "/weddings", text: "Full planning, bespoke décor, and ceremony-to-reception coordination." },
  { title: "Corporate Events", img: "about-thumb-2", href: "/corporate-events", text: "Executive summits, product launches, and branded activations." },
  { title: "Special Occasions", img: "about-thumb-3", href: "/special-occasions", text: "Private celebrations, galas, and milestones planned with care." },
];

export default function AboutPage() {
  return (
    <>
      <PageHero
        eyebrow="Elegans Events / Event management studio"
        title="About Us"
        text="Bespoke corporate events, weddings, and special occasions, planned with a client-first approach and a passion for perfection."
        primary={{ label: "Explore our services", href: "/services" }}
        secondary={{ label: "Contact us", href: "/contact" }}
        images={[
          { name: "about-hero-a", alt: "Grand ballroom with chandeliers" },
          { name: "about-hero-b", alt: "Floral dinner table" },
        ]}
        marquee
      />

      <section className="bg-cream px-5 pb-16 pt-16 text-ink sm:px-8 md:pt-24">
        <div className="mx-auto max-w-page">
          <div className="grid items-center gap-12 md:grid-cols-2">
            <div className="relative mx-auto h-80 w-64 sm:h-[26rem] sm:w-80">
              <div className="arch relative h-full w-full shadow-xl"><Img name="about-rings" alt="Couple with wedding rings" sizes="20rem" /></div>
              <div className="absolute -bottom-6 -right-8 h-32 w-28 overflow-hidden rounded-2xl border-4 border-cream shadow-xl sm:-right-12 sm:h-40 sm:w-32">
                <Img name="about-hands" alt="Couple holding hands" sizes="8rem" />
              </div>
            </div>
            <div>
              <p className="eyebrow">Our story</p>
              <h2 className="mt-3 text-3xl leading-tight sm:text-4xl">We turn <Accent>moments</Accent> into milestones</h2>
              <p className="mt-4 max-w-md text-sm leading-relaxed text-ink/65">
                Elegans Events is an internationally-minded planning and design studio. We believe the best events begin with listening, then take shape through thoughtful design and careful, calm execution.
              </p>
              <FeatureList
                items={[
                  { title: "Our purpose", text: "To deliver events that feel personal, polished, and effortless for every host." },
                  { title: "Our approach", text: "One dedicated team, one clear plan, and total transparency from first call to final invoice." },
                  { title: "Our promise", text: "Honest advice, trusted partners, and the same care for every guest list, large or small." },
                ]}
              />
            </div>
          </div>

          <dl className="mt-20 grid gap-6 rounded-2xl bg-ink px-6 py-8 text-white sm:grid-cols-3">
            {STATS.map((s) => (
              <div key={s.label} className="text-center sm:text-left">
                <dd className="text-3xl text-rose">{s.value}</dd>
                <dt className="mt-1 text-[10px] uppercase tracking-[0.2em] text-white/55">{s.label}</dt>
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
              <h2 className="mt-3 text-3xl sm:text-4xl">Our services</h2>
            </div>
            <p className="max-w-xs text-xs leading-relaxed text-white/55 md:text-right">Everything your event needs, curated and delivered to the most exacting standard.</p>
          </div>
          <ul className="mt-10 space-y-3">
            {rows.map((r) => (
              <li key={r.title}>
                <Link href={r.href} className="card-dark flex items-center justify-between gap-4 p-4 transition hover:border-rose/50 sm:p-5">
                  <div>
                    <h3 className="text-base">{r.title}</h3>
                    <p className="mt-1 max-w-md text-xs text-white/55">{r.text}</p>
                  </div>
                  <div className="flex items-center gap-4">
                    <div className="relative hidden h-14 w-28 overflow-hidden rounded-lg sm:block"><Img name={r.img} alt="" sizes="7rem" /></div>
                    <span className="grid h-8 w-8 place-items-center rounded-full bg-white/10 text-sm" aria-hidden>↗</span>
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        </div>
      </section>

      <section className="section-pad bg-cream text-ink">
        <div className="mx-auto max-w-page">
          <div className="text-center">
            <p className="eyebrow">How we work</p>
            <h2 className="mt-3 text-3xl sm:text-4xl">From first sketch<br />to <Accent>final toast</Accent></h2>
          </div>
          <ol className="mt-12 grid gap-8 sm:grid-cols-2 lg:grid-cols-4">
            {PROCESS.map((p, i) => (
              <li key={p.title} className="text-center">
                <span className="mx-auto grid h-10 w-10 place-items-center rounded-full bg-rose/25 text-sm text-rose-deep">{i + 1}</span>
                <h3 className="mt-4 text-base">{p.title}</h3>
                <p className="mx-auto mt-2 max-w-[16rem] text-xs leading-relaxed text-ink/60">{p.text}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      <div id="gallery">
        <Gallery
          title="Event gallery"
          filters={[
            { label: "All", cat: null },
            { label: "Weddings", cat: "Weddings" },
            { label: "Corporate", cat: "Corporate" },
            { label: "Occasions", cat: "Occasions" },
          ]}
          note="Photography shown is placeholder imagery. Client photography appears here."
        />
      </div>

      <CtaPanel
        eyebrow="Contact / Enquiry"
        title="Let's plan something unforgettable."
        text="Tell us about your event and we will get back to you with ideas and next steps."
      />
    </>
  );
}
