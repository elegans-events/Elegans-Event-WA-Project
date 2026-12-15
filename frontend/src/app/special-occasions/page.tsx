import type { Metadata } from "next";
import PageHero from "@/components/PageHero";
import SplitIntro from "@/components/SplitIntro";
import FeatureList from "@/components/FeatureList";
import CtaPanel from "@/components/CtaPanel";
import Img from "@/components/Img";
import { Btn } from "@/components/Ui";

export const metadata: Metadata = { title: "Special Occasions" };

const occasions = [
  { title: "Birthdays", img: "oc-birthdays", cta: "Enquire for birthdays", text: "Milestone and surprise celebrations styled around the guest of honour." },
  { title: "Anniversaries", img: "oc-anniv", cta: "View details", text: "Intimate dinners and grand renewals designed to honour years together." },
  { title: "Fundraisers", img: "oc-fund", cta: "Enquire for fundraisers", text: "Charity evenings planned to welcome guests and support your cause." },
  { title: "Galas", img: "oc-galas", cta: "Enquire for galas", text: "Black-tie evenings with sweeping décor, dining, and entertainment." },
  { title: "Themed Parties", img: "oc-themed", cta: "Enquire for themed parties", text: "Imaginative themes brought to life through styling and detail." },
];

const styled = ["sg-1", "sg-2", "sg-3", "sg-4", "sg-5"];
const captions = ["Candlelit Milestone Birthday Dinner", "Engagement Celebration", "Charity Gala Evening", "Sunset Twilight Celebration", "Grand Hall Reception"];

export default function SpecialOccasionsPage() {
  return (
    <>
      <PageHero
        eyebrow="Elegans Events"
        title="Special Occasions"
        text="Personalised celebrations, planned with care, from birthdays and anniversaries to fundraisers, galas, and themed parties."
        primary={{ label: "Contact us", href: "/contact" }}
        secondary={{ label: "Explore occasions", href: "#occasions" }}
        images={[{ name: "so-hero", alt: "Long banquet table in a grand hall" }]}
      />

      <SplitIntro
        eyebrow="Special occasion management"
        title="Personal milestones, thoughtfully orchestrated."
        body="We create personalised celebrations with complete event planning, from styling and venue set-up to catering, entertainment, and hospitality. Our team manages every detail so you can enjoy the moment."
        main={{ name: "so-balloons", alt: "Colourful balloons at a birthday party" }}
        card={{ name: "so-small", alt: "Guest at an evening celebration" }}
      >
        <FeatureList
          items={[
            { title: "Concept & styling", text: "A look and feel developed around you." },
            { title: "Venue & vendor setup", text: "Sourcing, booking, and managing every supplier." },
            { title: "On-site coordination", text: "A team on hand from set-up to send-off." },
          ]}
        />
        <div className="mt-8"><Btn href="#occasions">Learn more ↗</Btn></div>
      </SplitIntro>

      <section id="occasions" className="section-pad bg-ink">
        <div className="mx-auto max-w-page">
          <div className="flex flex-col justify-between gap-4 md:flex-row md:items-end">
            <div>
              <p className="eyebrow">Celebration categories</p>
              <h2 className="mt-3 text-3xl sm:text-4xl">Occasions we bring to life</h2>
            </div>
            <p className="max-w-xs text-xs leading-relaxed text-white/55 md:text-right">Tailored planning and design across the personal and social celebrations hosted by Elegans Events.</p>
          </div>
          <ul className="mt-10 grid gap-4 sm:grid-cols-6">
            {occasions.map((o, i) => (
              <li key={o.title} className={`card-dark overflow-hidden ${i < 3 ? "sm:col-span-2" : "sm:col-span-3"}`}>
                <div className="relative h-36"><Img name={o.img} alt={o.title} sizes="(min-width: 640px) 33vw, 100vw" /></div>
                <div className="p-5">
                  <h3 className="text-base">{o.title}</h3>
                  <p className="mt-2 text-xs leading-relaxed text-white/55">{o.text}</p>
                  <a href="/contact" className="mt-4 inline-block text-[11px] text-rose hover:text-rose-soft">{o.cta} ↗</a>
                </div>
              </li>
            ))}
          </ul>
        </div>
      </section>

      <section className="section-pad bg-ink pt-0">
        <div className="mx-auto max-w-page">
          <div className="flex flex-col justify-between gap-4 md:flex-row md:items-end">
            <div>
              <p className="eyebrow">Special occasions gallery</p>
              <h2 className="mt-3 text-3xl sm:text-4xl">Celebrations we have styled</h2>
            </div>
            <p className="max-w-xs text-xs leading-relaxed text-white/55 md:text-right">A visual showcase of birthday celebrations, anniversaries, galas, and themed parties.</p>
          </div>
          <div className="mt-8 grid grid-cols-2 gap-3 md:grid-cols-3 md:auto-rows-[10rem]">
            {styled.map((s, i) => (
              <figure key={s} className={`relative overflow-hidden rounded-xl ${i === 0 ? "col-span-2 h-56 md:col-span-1 md:row-span-2 md:h-auto" : "h-36 md:h-auto"}`}>
                <Img name={s} alt={captions[i]} />
                <div className="absolute inset-0 bg-gradient-to-t from-black/80 to-transparent" />
                <figcaption className="absolute bottom-3 left-3 text-xs">{captions[i]}</figcaption>
              </figure>
            ))}
          </div>
          <figure className="relative mt-3 h-64 overflow-hidden rounded-2xl sm:h-80 md:h-96">
            <Img name="so-wide" alt="An Enchanted Evening Gala" sizes="100vw" />
            <div className="absolute inset-0 bg-gradient-to-t from-black/80 to-transparent" />
            <figcaption className="absolute bottom-4 left-4 text-sm">An Enchanted Evening Gala</figcaption>
          </figure>
        </div>
      </section>

      <CtaPanel
        eyebrow="Special occasion enquiry"
        title="Let's Plan Your Special Occasion"
        text="Whether you are celebrating a birthday, anniversary, gala, or themed party, tell us what you have in mind."
      />
    </>
  );
}
