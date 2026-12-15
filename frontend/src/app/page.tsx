import Link from "next/link";
import PageHero from "@/components/PageHero";
import SplitIntro from "@/components/SplitIntro";
import FeatureList from "@/components/FeatureList";
import ServiceGrid from "@/components/ServiceGrid";
import CtaPanel from "@/components/CtaPanel";
import Img from "@/components/Img";
import { Accent, Btn, Check } from "@/components/Ui";
import { HOME_GALLERY } from "@/lib/data";

export default function HomePage() {
  return (
    <>
      <PageHero
        eyebrow="Elegans Events"
        title={<>Events designed to be felt not just seen</>}
        text="Bespoke corporate events, weddings, and special occasions, planned with a client-first approach and a passion for perfection."
        primary={{ label: "Explore our services", href: "/services" }}
        secondary={{ label: "Contact us", href: "/contact" }}
        images={[{ name: "home-hero", alt: "Floral dinner table setting at an Elegans event" }]}
        marquee
      />

      <SplitIntro
        eyebrow="About Elegans Events"
        title={<>We turn <Accent>moments</Accent> into milestones</>}
        body="Elegans Events is a team of planners and stylists who treat every celebration as a one-of-a-kind story, from the first sketch to the final toast."
        main={{ name: "home-intro-arch", alt: "Elegant tablescape with florals" }}
        card={{ name: "home-intro-card", alt: "Guests sharing a candlelit toast" }}
      >
        <FeatureList
          items={[
            { title: "Concept & Design", text: "Ideas shaped into a clear, beautiful plan." },
            { title: "Seamless Execution", text: "Every detail managed from setup to send-off." },
            { title: "Trusted Partners", text: "A vetted network of venues and vendors." },
          ]}
        />
        <div className="mt-8"><Btn href="/about">Learn more ↗</Btn></div>
      </SplitIntro>

      <ServiceGrid />

      {/* Weddings */}
      <section className="bg-ink px-5 pb-16 sm:px-8 md:pb-24">
        <div className="mx-auto grid max-w-page items-center gap-10 rounded-3xl border border-plum-line/60 bg-plum p-8 md:grid-cols-[1.2fr_1fr] md:p-12">
          <div>
            <p className="eyebrow">Weddings</p>
            <h2 className="mt-3 text-3xl sm:text-4xl">Your wedding beautifully told</h2>
            <p className="mt-4 max-w-md text-sm leading-relaxed text-white/60">
              Tailored ceremonies and receptions built with refined care, from first consultation to last dance.
            </p>
            <ul className="mt-6 space-y-3">
              <Check>Venue & floral styling</Check>
              <Check>Bespoke décor design</Check>
              <Check>Full day-of coordination</Check>
            </ul>
            <div className="mt-8"><Btn href="/weddings">Explore weddings ↗</Btn></div>
          </div>
          <div className="relative mx-auto h-64 w-64 overflow-hidden rounded-full border-4 border-white/5 sm:h-72 sm:w-72">
            <Img name="home-wedding" alt="Couple celebrating at sunset" sizes="18rem" />
          </div>
        </div>
      </section>

      {/* Corporate */}
      <section className="section-pad bg-cream text-ink">
        <div className="mx-auto grid max-w-page items-center gap-12 md:grid-cols-2">
          <div>
            <p className="eyebrow">Corporate events</p>
            <h2 className="mt-3 text-3xl leading-tight sm:text-4xl">Polished events that <Accent>elevate</Accent> your brand.</h2>
            <p className="mt-4 max-w-md text-sm leading-relaxed text-ink/65">
              From conferences to product launches, we deliver events that reflect your brand and leave a lasting impression.
            </p>
            <ul className="mt-5 flex flex-wrap gap-2">
              {["Conferences", "Product launches", "Galas", "Team events"].map((t) => (
                <li key={t} className="rounded-full border border-ink/15 px-3 py-1 text-[11px] text-ink/65">{t}</li>
              ))}
            </ul>
            <div className="mt-8"><Btn href="/corporate-events">Explore corporate events ↗</Btn></div>
          </div>
          <div className="relative mx-auto h-72 w-72 sm:h-80 sm:w-96">
            <div className="absolute right-0 top-0 h-60 w-44 overflow-hidden rounded-2xl shadow-xl sm:h-72 sm:w-52">
              <Img name="home-corp-tall" alt="Speaker on stage at a conference" sizes="13rem" />
            </div>
            <div className="absolute bottom-0 left-0 h-40 w-36 overflow-hidden rounded-2xl border-4 border-cream shadow-xl sm:w-44">
              <Img name="home-corp-small" alt="Guests at a corporate dinner" sizes="11rem" />
            </div>
          </div>
        </div>
      </section>

      {/* Special occasions */}
      <section className="section-pad bg-ink">
        <div className="mx-auto max-w-page">
          <div className="flex flex-col justify-between gap-5 md:flex-row md:items-end">
            <div>
              <p className="eyebrow">Special occasions</p>
              <h2 className="mt-3 text-3xl sm:text-4xl">Life&apos;s milestones elegantly marked</h2>
              <p className="mt-3 max-w-md text-xs leading-relaxed text-white/55">
                Birthdays, engagements, and anniversaries, designed with warmth and delivered with care.
              </p>
            </div>
            <Btn href="/special-occasions" variant="ghost">Enquire now ↗</Btn>
          </div>
          <ul className="mt-10 grid grid-cols-3 gap-3 sm:gap-6">
            {[
              { n: "arch-1", t: "Birthdays" },
              { n: "arch-2", t: "Engagements" },
              { n: "arch-3", t: "Anniversaries" },
            ].map((a) => (
              <li key={a.n}>
                <div className="arch relative aspect-[3/4]"><Img name={a.n} alt={a.t} sizes="(min-width: 768px) 22vw, 30vw" /></div>
                <p className="mt-3 text-center text-xs text-white/70">{a.t}</p>
              </li>
            ))}
          </ul>
        </div>
      </section>

      {/* Gallery */}
      <section className="section-pad bg-cream text-ink">
        <div className="mx-auto max-w-page">
          <h2 className="text-center text-3xl sm:text-4xl">Event <Accent>gallery</Accent></h2>
          <div className="mt-10 grid grid-cols-6 gap-3">
            {HOME_GALLERY.map((n, i) => (
              <div key={n} className={`relative h-32 overflow-hidden rounded-xl sm:h-44 ${i < 2 ? (i === 0 ? "col-span-4" : "col-span-2") : "col-span-2"}`}>
                <Img name={n} alt={`Elegans Events gallery photo ${i + 1}`} sizes="(min-width: 768px) 40vw, 60vw" />
              </div>
            ))}
          </div>
          <p className="mt-6 text-center text-xs text-ink/50">
            <Link href="/about#gallery" className="text-rose hover:underline">See more of our work</Link>
          </p>
        </div>
      </section>

      <CtaPanel
        eyebrow="Contact / Enquiry"
        title="Let's plan something unforgettable."
        text="Tell us about your event and we will get back to you with ideas and next steps."
      />
    </>
  );
}
