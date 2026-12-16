import type { Metadata } from "next";
import Link from "next/link";
import PageHero from "@/components/PageHero";
import SplitIntro from "@/components/SplitIntro";
import FeatureList from "@/components/FeatureList";
import CtaPanel from "@/components/CtaPanel";
import Img from "@/components/Img";
import { Accent, Btn } from "@/components/Ui";
import { GALLERY_NOTE } from "@/lib/data";

export const metadata: Metadata = { title: "Special Occasions" };

const occasions = [
  { title: "Birthdays", img: "oc-birthdays", cta: "Enquire for birthdays", text: "From intimate milestone dinners to grand evening receptions, we curate bespoke birthday celebrations with personalized decor, entertainment, and hospitality." },
  { title: "Anniversaries", img: "oc-anniv", cta: "View details", text: "Honoring years of togetherness through romantic candlelit tablescapes, floral artistry, and thoughtfully curated gatherings for family and close friends." },
  { title: "Fundraisers", img: "oc-fund", cta: "Enquire for fundraisers", text: "Structured, inspiring charity events and benefit evenings designed to engage guests, elevate your cause, and deliver seamless program execution." },
  { title: "Galas", img: "oc-galas", cta: "Enquire for galas", text: "Grand formal evenings featuring refined ballroom styling, dramatic lighting, live performances, and polished guest management from arrival to final toast." },
  { title: "Themed Parties", img: "oc-themed", cta: "Enquire for themed parties", text: "Immersive, creatively styled celebrations brought to life with custom props, atmospheric lighting, curated music, and cohesive visual storytelling." },
];

const styled = [
  { img: "sg-1", tag: "Birthdays", place: "Private Estate Reception", title: "Candlelit Milestone Birthday Dinner", baked: false },
  { img: "sg-2", tag: "Anniversaries", place: "Silver & Gold Anniversary", title: "Intimate Gathering", baked: true },
  { img: "sg-3", tag: "Themed Parties", place: "Midnight Velvet Soirée", title: "Bespoke Decor", baked: true },
  { img: "sg-4", tag: "Occasions", place: "Luxury Hospitality", title: "Euphoria Twilight Celebration", baked: true },
  { img: "sg-5", tag: "Fundraisers", place: "The Cotswolds", title: "Glasshouse Nuptials", baked: true },
];

const chip = "absolute left-3 top-3 z-10 rounded-full bg-black/50 px-2.5 py-1 text-[9px] uppercase tracking-wider backdrop-blur";

export default function SpecialOccasionsPage() {
  return (
    <>
      <PageHero
        tag="Élégans Event"
        title="Special Occasions"
        text="Personal celebrations, planned with care — from birthdays and anniversaries to fundraisers, galas and themed parties."
        primary={{ label: "Contact us", href: "/contact" }}
        secondary={{ label: "Explore occasions", href: "#occasions" }}
        images={[{ name: "so-hero", alt: "Long banquet table in a grand hall", className: "h-[22rem] w-72 sm:h-[26rem] sm:w-80" }]}
        floating={
          <div className="absolute -bottom-4 left-0 rounded-lg border border-white/10 bg-black/60 px-3 py-2 backdrop-blur sm:-left-6">
            <p className="text-[8px] uppercase tracking-[0.2em] text-rose">Bespoke Celebrations</p>
            <p className="mt-0.5 text-[10px] text-white/80">Life&apos;s milestones, elegantly marked.</p>
          </div>
        }
      />

      <SplitIntro
        eyebrow="Special occasion management"
        title="Personal milestones, thoughtfully orchestrated."
        body={
          <>
            <p>We create personalized celebrations with complete event planning, from styling and venue setup to catering, entertainment, and guest hospitality.</p>
            <p>From intimate dinners to grand celebrations, our team manages every detail so you can enjoy the moment worry-free.</p>
          </>
        }
        main={{ name: "so-balloons", alt: "Colourful balloons at a birthday party" }}
        card={{ name: "so-small", alt: "Guest at an evening celebration" }}
      >
        <FeatureList
          marker="number"
          items={[
            { title: "Concept & styling", text: "Custom themes, floral arrangements, and cohesive table design." },
            { title: "Venue & vendor setup", text: "Seamless management of venues, catering, lighting, and entertainment." },
            { title: "On-site coordination", text: "End-to-end timeline supervision and attentive guest hospitality." },
          ]}
        />
        <div className="mt-8"><Btn href="#occasions">Learn more →</Btn></div>
      </SplitIntro>

      <section id="occasions" className="section-pad bg-ink">
        <div className="mx-auto max-w-page">
          <p className="eyebrow !text-[10px]">Celebration categories</p>
          <div className="mt-3 flex flex-col justify-between gap-4 md:flex-row md:items-end">
            <h2 className="text-3xl sm:text-4xl">Occasions we bring to life</h2>
            <p className="max-w-sm text-xs leading-relaxed text-white/55 md:text-right">Tailored planning and design across the personal and social celebrations featured by Élégans Events.</p>
          </div>
          <ul className="mt-10 grid gap-4 sm:grid-cols-6">
            {occasions.map((o, i) => (
              <li key={o.title} className={`card-dark overflow-hidden ${i < 3 ? "sm:col-span-2" : "sm:col-span-3"}`}>
                <div className="relative h-36">
                  <Img name={o.img} alt={o.title} sizes="(min-width: 640px) 33vw, 100vw" />
                  <div className="absolute inset-0 bg-gradient-to-t from-plum via-transparent to-transparent" />
                </div>
                <div className="px-5 pb-5 pt-3">
                  <h3 className="text-sm">{o.title}</h3>
                  <p className="mt-2 text-[11px] leading-relaxed text-white/50">{o.text}</p>
                  <Link href="/contact" className="mt-4 inline-block text-[10px] font-medium uppercase tracking-wide text-rose hover:text-rose-soft">{o.cta} →</Link>
                </div>
              </li>
            ))}
          </ul>
        </div>
      </section>

      <section className="section-pad bg-ink pt-0">
        <div className="mx-auto max-w-page">
          <p className="eyebrow !text-[10px]">Special occasions gallery</p>
          <div className="mt-3 flex flex-col justify-between gap-4 md:flex-row md:items-end">
            <h2 className="text-3xl sm:text-4xl">Celebrations we have <Accent>styled</Accent></h2>
            <p className="max-w-xs text-xs leading-relaxed text-white/55 md:text-right">A visual showcase of birthday celebrations, anniversaries, galas, and themed private events.</p>
          </div>
          <div className="mt-8 grid grid-cols-2 gap-3 md:grid-cols-3 md:auto-rows-[10rem]">
            {styled.map((s, i) => (
              <figure key={s.img} className={`relative overflow-hidden rounded-2xl ${i === 0 ? "col-span-2 h-56 md:col-span-1 md:row-span-2 md:h-auto" : "h-36 md:h-auto"}`}>
                <Img name={s.img} alt={`${s.title}, ${s.place}`} />
                <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-transparent to-transparent" />
                <span className={chip}>{s.tag}</span>
                <figcaption className="absolute bottom-3 left-4 right-3 z-10">
                  <span className="block text-[8px] uppercase tracking-[0.15em] text-rose/80">{s.place}</span>
                  <span className="block text-xs sm:text-sm">{s.title}</span>
                </figcaption>
              </figure>
            ))}
          </div>
          <figure className="relative mt-3 h-64 overflow-hidden rounded-2xl sm:h-80 md:h-[26rem]">
            <Img name="so-wide" alt="An Enchanted Evening Gala, grand ballroom production" sizes="100vw" />
            <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-transparent to-transparent" />
            <span className={chip}>Galas &amp; Celebrations</span>
            <figcaption className="absolute bottom-4 left-5 z-10">
              <span className="block text-[8px] uppercase tracking-[0.15em] text-rose/80">Grand Ballroom Production</span>
              <span className="block text-lg">An Enchanted Evening Gala</span>
            </figcaption>
          </figure>
          <p className="mt-3 text-[11px] text-white/40">{GALLERY_NOTE}</p>
        </div>
      </section>

      <CtaPanel
        eyebrow="Special occasion enquiry"
        title="Let's Plan Your Special Occasion"
        text="Whether you are celebrating a birthday, anniversary, gala, fundraiser, or themed party, share your occasion details with our team and we will get in touch."
      />
    </>
  );
}
