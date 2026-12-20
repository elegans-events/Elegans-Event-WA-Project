import type { Metadata } from "next";
import SplitIntro from "@/components/SplitIntro";
import FeatureList from "@/components/FeatureList";
import Gallery from "@/components/Gallery";
import CtaPanel from "@/components/CtaPanel";
import { Accent, Btn } from "@/components/Ui";

export const metadata: Metadata = { title: "Weddings" };

export default function WeddingsPage() {
  return (
    <>
      <section className="bg-gradient-to-br from-[#241519] to-ink px-5 pb-14 pt-36 sm:px-8">
        <div className="mx-auto grid max-w-page items-end gap-8 md:grid-cols-[1.3fr_1fr]">
          <div>
            <p className="eyebrow !text-[10px]">Élégans Events · Wedding Services</p>
            <h1 className="mt-4 text-6xl font-light leading-none sm:text-8xl">Weddings</h1>
          </div>
          <div className="md:border-l md:border-rose/50 md:pl-8">
            <p className="max-w-sm text-sm leading-relaxed text-white/65">
              Bespoke corporate events, weddings, and special occasions, planned with a client-first approach and a passion for perfection.
            </p>
            <div className="mt-6"><Btn href="/contact">Contact us</Btn></div>
          </div>
        </div>
      </section>

      <SplitIntro
        eyebrow="Wedding services"
        title={<>Your wedding <Accent>beautifully told</Accent></>}
        body={
          <>
            <p className="font-medium text-ink">Full planning, bespoke decor, and serene coordination for ceremonies and grand receptions.</p>
            <p>Bespoke planning crafted to reflect your unique story. Élégans Events handles every nuance from bespoke floral concepts to day-of timeline mastery, delivering effortless sophistication.</p>
          </>
        }
        main={{ name: "wed-arch", alt: "Couple at a floral wedding arch" }}
        card={{ name: "wed-small", alt: "Couple embracing at sunset" }}
      >
        <FeatureList
          marker="number"
          items={[
            { title: "Venue & floral styling" },
            { title: "Flavors and bespoke design" },
            { title: "Full day-of coordination" },
          ]}
        />
      </SplitIntro>

      <Gallery
        eyebrow="Wedding gallery"
        title={<>Moments we have <Accent>styled</Accent></>}
        description="Decoration, venues and events from real weddings. Only the client's actual photographs appear here."
        defaultCategory="weddings"
      />

      <CtaPanel
        eyebrow="Wedding enquiry"
        title={<>Plan Your Wedding <Accent>With Us</Accent></>}
        text="Share your wedding plans with us and our team will get in touch."
      />
    </>
  );
}
