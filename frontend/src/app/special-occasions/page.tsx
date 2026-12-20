import type { Metadata } from "next";
import Link from "next/link";
import PageHero from "@/components/PageHero";
import SplitIntro from "@/components/SplitIntro";
import FeatureList from "@/components/FeatureList";
import CtaPanel from "@/components/CtaPanel";
import Img from "@/components/Img";
import { SpecialOccasionsGallerySection } from "@/components/PublicGallerySections";
import { Accent, Btn } from "@/components/Ui";

export const metadata: Metadata = { title: "Special Occasions" };

const occasions = [
  { title: "Birthdays", img: "oc-birthdays", cta: "Enquire for birthdays", text: "From intimate milestone dinners to grand evening receptions, we curate bespoke birthday celebrations with personalized decor, entertainment, and hospitality." },
  { title: "Anniversaries", img: "oc-anniv", cta: "View details", text: "Honoring years of togetherness through romantic candlelit tablescapes, floral artistry, and thoughtfully curated gatherings for family and close friends." },
  { title: "Fundraisers", img: "oc-fund", cta: "Enquire for fundraisers", text: "Structured, inspiring charity events and benefit evenings designed to engage guests, elevate your cause, and deliver seamless program execution." },
  { title: "Galas", img: "oc-galas", cta: "Enquire for galas", text: "Grand formal evenings featuring refined ballroom styling, dramatic lighting, live performances, and polished guest management from arrival to final toast." },
  { title: "Themed Parties", img: "oc-themed", cta: "Enquire for themed parties", text: "Immersive, creatively styled celebrations brought to life with custom props, atmospheric lighting, curated music, and cohesive visual storytelling." },
];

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
          <SpecialOccasionsGallerySection />
          <p className="mt-3 text-[11px] text-white/40">Only the client&apos;s actual event photographs appear in this gallery.</p>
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
