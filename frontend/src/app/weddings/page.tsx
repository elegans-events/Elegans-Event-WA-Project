import type { Metadata } from "next";
import Link from "next/link";
import SplitIntro from "@/components/SplitIntro";
import FeatureList from "@/components/FeatureList";
import Gallery from "@/components/Gallery";
import CtaPanel from "@/components/CtaPanel";
import { Btn } from "@/components/Ui";

export const metadata: Metadata = { title: "Weddings" };

export default function WeddingsPage() {
  return (
    <>
      <section className="bg-gradient-to-br from-plum to-ink px-5 pb-14 pt-36 sm:px-8">
        <div className="mx-auto grid max-w-page items-end gap-8 md:grid-cols-[1.2fr_1fr]">
          <div>
            <p className="eyebrow">Elegans Events / Wedding planning</p>
            <h1 className="mt-4 text-6xl font-normal leading-none sm:text-7xl">Weddings</h1>
          </div>
          <div className="border-white/15 md:border-l md:pl-8">
            <p className="max-w-sm text-sm leading-relaxed text-white/60">
              Bespoke planning, décor, and ceremony-to-reception coordination, shaped around your story and delivered with calm precision.
            </p>
            <div className="mt-6"><Btn href="/contact">Contact us</Btn></div>
          </div>
        </div>
      </section>

      <SplitIntro
        eyebrow="Wedding services"
        title={<>Your wedding <span className="text-rose">beautifully told</span></>}
        body="Full planning, bespoke décor, and seamless coordination for ceremonies and receptions that feel personal and look extraordinary."
        main={{ name: "wed-arch", alt: "Couple under a floral arch" }}
        card={{ name: "wed-small", alt: "Couple embracing" }}
      >
        <FeatureList
          items={[
            { title: "Venue & floral styling", text: "Settings dressed in florals and light that suit your venue." },
            { title: "Bespoke décor design", text: "Tablescapes and details developed around your palette." },
            { title: "Day-of coordination", text: "A team on site so you never have to manage a thing." },
          ]}
        />
      </SplitIntro>

      <Gallery
        title="Moments we have styled"
        filters={[{ label: "All", cat: null }, { label: "Weddings", cat: "Weddings" }]}
        note="Photography shown is placeholder imagery. Client photography appears here."
      />

      <CtaPanel
        eyebrow="Wedding enquiry"
        title="Plan Your Wedding With Us"
        text="Share your wedding vision and we will arrange a consultation to talk through the details."
      />
      <p className="sr-only"><Link href="/services">Back to services</Link></p>
    </>
  );
}
