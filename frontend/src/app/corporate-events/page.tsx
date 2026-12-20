import type { Metadata } from "next";
import PageHero from "@/components/PageHero";
import SplitIntro from "@/components/SplitIntro";
import FeatureList from "@/components/FeatureList";
import Gallery from "@/components/Gallery";
import CtaPanel from "@/components/CtaPanel";
import { Accent } from "@/components/Ui";

export const metadata: Metadata = { title: "Corporate Events" };

export default function CorporatePage() {
  return (
    <>
      <PageHero
        tag="Corporate services"
        title="Corporate Events"
        text="Thoughtfully planned and professionally managed events for your business, from the first idea to the final detail."
        primary={{ label: "Contact us", href: "/contact" }}
        secondary={{ label: "Scroll to explore", href: "#about" }}
        images={[{ name: "corp-hero", alt: "Audience at a corporate conference", className: "h-80 w-64 sm:h-[26rem] sm:w-72" }]}
      />

      <div id="about">
        <SplitIntro
          eyebrow="Why choose us"
          title={<>Corporate event management, <Accent>done with grace</Accent></>}
          body={<p>Élégans Events brings the same care and attention to detail to corporate occasions as to private celebrations, with the rigour and discretion your business expects.</p>}
          main={{ name: "corp-intro", alt: "Conference hall with stage lighting" }}
          card={{ name: "corp-small", alt: "Styled corporate dinner table" }}
        >
          <FeatureList
            items={[
              { title: "Full-spectrum planning", text: "From keynote logistics to private networking dinners." },
              { title: "Event production", text: "Staging, AV, and branding handled by one team." },
              { title: "Flawless day-of delivery", text: "Timelines, vendors, and guests managed on the day." },
            ]}
          />
        </SplitIntro>
      </div>

      <Gallery
        eyebrow="Gallery"
        title={<>Corporate Event <Accent>Gallery</Accent></>}
        filters={[
          { label: "All", cat: null },
          { label: "Corporate Events", cat: "corporate" },
          { label: "Event Setup", cat: "weddings" },
          { label: "Venues", cat: "occasions" },
        ]}
      />

      <CtaPanel
        eyebrow="Enquiry"
        title={<>Plan Your <Accent>Corporate Event</Accent></>}
        text="Tell us about your next conference, launch, or gala and we'll take it from there."
      />
    </>
  );
}
