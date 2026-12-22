import PageHero from "@/components/PageHero";
import SplitIntro from "@/components/SplitIntro";
import FeatureList from "@/components/FeatureList";
import ServiceGrid from "@/components/ServiceGrid";
import CtaPanel from "@/components/CtaPanel";
import Img from "@/components/Img";
import { Accent, Btn, Check } from "@/components/Ui";
import { LABEL_ICONS } from "@/components/Icons";
import { HOME_GALLERY } from "@/lib/data";

const floatChip = "absolute rounded-full border border-white/10 bg-black/40 px-3 py-1 text-[10px] text-white/80 backdrop-blur";

function GalleryTile({ g }: { g: { img: string; label: string } }) {
  const Icon = LABEL_ICONS[g.label as keyof typeof LABEL_ICONS];
  return (
    <div className="relative h-44 overflow-hidden rounded-2xl sm:h-56">
      <Img name={g.img} alt={`${g.label} at an Élégans event`} sizes="(min-width: 768px) 60vw, 100vw" />
      <span className="absolute bottom-3 left-3 z-10 inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-black/45 px-3 py-1.5 text-[10px] text-white/90 backdrop-blur">
        {Icon && <Icon size={12} className="text-white/80" />}
        {g.label}
      </span>
    </div>
  );
}

export default function HomePage() {
  return (
    <>
      <PageHero
        tag="Event Management Studio"
        title={<>Events designed to be <Accent>felt</Accent> not just seen</>}
        text="Bespoke corporate events, weddings, and special occasions, planned with a client-first approach and a passion for perfection."
        primary={{ label: "Explore our services ↗", href: "/services" }}
        secondary={{ label: "Contact us", href: "/contact" }}
        images={[{ name: "home-hero", alt: "Floral dinner table at an Élégans event", className: "h-80 w-72 sm:h-[26rem] sm:w-80", position: "center" }]}
        floating={
          <>
            <span className={`${floatChip} -left-2 top-4`}>♡ Weddings</span>
            <span className={`${floatChip} -right-2 top-1/2`}>Corporate</span>
            <div className="absolute -bottom-4 right-0 h-16 w-16 overflow-hidden rounded-full border-2 border-rose/70 sm:right-4">
              <Img name="home-hero-circle" alt="Guests toasting" sizes="4rem" position="58% center" />
            </div>
          </>
        }
        marquee
      />

      <SplitIntro
        eyebrow="About Élégans Events"
        title={<>We turn <Accent>moments</Accent> into milestones</>}
        body={<p>Élégans Events is a team of planners and stylists who treat every celebration as a one-of-a-kind story, from the first sketch to the final toast.</p>}
        main={{ name: "home-intro-arch", alt: "Elegant tablescape with florals" }}
        card={{ name: "home-intro-card", alt: "Guests sharing a candlelit toast" }}
        caption="One-of-a-kind celebrations"
      >
        <FeatureList
          items={[
            { title: "Concept & Design", text: "Tailored, bespoke styling designed specifically around you." },
            { title: "Seamless Execution", text: "On-site coordination and calm, stress-free day management." },
            { title: "Trusted Partners", text: "Curated venues, caterers, and premier artists worldwide." },
          ]}
        />
        <div className="mt-8"><Btn href="/about">Learn more →</Btn></div>
      </SplitIntro>

      <ServiceGrid />

      {/* Weddings */}
      <section className="bg-ink px-5 pb-16 sm:px-8 md:pb-24">
        <div className="mx-auto grid max-w-page items-center gap-10 rounded-3xl border border-plum-line/60 bg-gradient-to-br from-plum-light to-plum p-8 md:grid-cols-[1.2fr_1fr] md:p-12">
          <div>
            <p className="eyebrow">Weddings</p>
            <h2 className="mt-3 text-3xl sm:text-4xl">Your wedding <Accent>beautifully</Accent> told</h2>
            <p className="mt-4 max-w-sm text-xs leading-relaxed text-white/60">
              Tailored ceremonies and receptions built with refined taste, effortless timelines, and a team that handles every detail.
            </p>
            <ul className="mt-6 space-y-3">
              <Check>Venue & floral styling</Check>
              <Check>Flavors and bespoke design</Check>
              <Check>Full day-of coordination</Check>
            </ul>
            <div className="mt-8"><Btn href="/weddings">Explore weddings →</Btn></div>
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
            <p className="mt-4 max-w-md text-xs leading-relaxed text-ink/65 sm:text-sm">
              From summits to corporate galas, we deliver slick planning backed by rigorous business acumen and sensory excellence.
            </p>
            <ul className="mt-5 flex flex-wrap gap-2">
              {["Conferences", "Brand Activations", "Galas", "Award Ceremonies"].map((t) => (
                <li key={t} className="rounded-full bg-ink/5 px-3 py-1 text-[10px] text-ink/65">{t}</li>
              ))}
            </ul>
            <div className="mt-8"><Btn href="/corporate-events">Explore corporate events →</Btn></div>
          </div>
          <div className="relative mx-auto h-72 w-72 sm:h-80 sm:w-96">
            <div className="absolute left-0 top-0 h-60 w-44 overflow-hidden rounded-2xl border-4 border-white shadow-xl sm:h-72 sm:w-52">
              <Img name="home-corp-tall" alt="Speaker on stage at a corporate summit" sizes="13rem" />
              <span className="absolute bottom-2 left-2 rounded-full bg-black/45 px-2 py-0.5 text-[9px] text-white/90">Corporate Summit</span>
            </div>
            <div className="absolute bottom-0 right-0 h-48 w-40 overflow-hidden rounded-2xl border-4 border-white shadow-xl sm:w-48">
              <Img name="home-corp-small" alt="Guests at a corporate evening" sizes="12rem" />
            </div>
          </div>
        </div>
      </section>

      {/* Special occasions */}
      <section className="section-pad bg-ink">
        <div className="mx-auto max-w-page">
          <p className="eyebrow">Special occasions</p>
          <div className="mt-3 flex flex-col justify-between gap-5 md:flex-row md:items-end">
            <div>
              <h2 className="text-3xl leading-tight sm:text-4xl">Life&apos;s milestones <Accent>elegantly</Accent><br />marked</h2>
              <p className="mt-3 max-w-md text-xs leading-relaxed text-white/55">
                Birthdays, engagements, and anniversary celebrations designed around your unique persona and guest list.
              </p>
            </div>
            <Btn href="/special-occasions">Celebrate more →</Btn>
          </div>
          <ul className="mt-10 grid grid-cols-3 gap-3 sm:gap-6">
            {[
              { n: "arch-1", t: "Birthdays" },
              { n: "arch-2", t: "Engagements" },
              { n: "arch-3", t: "Anniversaries" },
            ].map((a) => (
              <li key={a.n} className="arch relative aspect-[3/4]">
                <Img name={a.n} alt={a.t} sizes="(min-width: 768px) 22vw, 30vw" />
                <span className="absolute bottom-3 left-3 z-10 rounded-full bg-black/50 px-2.5 py-1 text-[9px] text-white/90 backdrop-blur">{a.t}</span>
              </li>
            ))}
          </ul>
        </div>
      </section>

      {/* Gallery */}
      <section className="section-pad bg-cream text-ink">
        <div className="mx-auto max-w-page">
          <p className="eyebrow text-center">Our work</p>
          <h2 className="mt-2 text-center text-3xl sm:text-4xl">Event <Accent>gallery</Accent></h2>
          <div className="mt-10 grid grid-cols-1 gap-3 sm:grid-cols-[13fr_7fr]">
            {HOME_GALLERY.slice(0, 2).map((g) => <GalleryTile key={g.img} g={g} />)}
          </div>
          <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-[1.12fr_1.41fr_1fr]">
            {HOME_GALLERY.slice(2).map((g) => <GalleryTile key={g.img} g={g} />)}
          </div>
        </div>
      </section>

      <CtaPanel
        eyebrow="Contact / Enquiry"
        title={<>Let&apos;s plan something <Accent>unforgettable.</Accent></>}
        text="Tell us about your event and we'll reply with ideas and next steps."
      />
    </>
  );
}
