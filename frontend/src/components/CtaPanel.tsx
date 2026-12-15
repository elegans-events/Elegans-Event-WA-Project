import { Btn } from "./Ui";
import { SITE } from "@/lib/data";

type Props = { eyebrow: string; title: string; text: string; button?: string };

export default function CtaPanel({ eyebrow, title, text, button = "Contact Us" }: Props) {
  return (
    <section className="bg-ink px-5 py-14 sm:px-8 md:py-20">
      <div className="mx-auto max-w-page rounded-3xl border border-plum-line/60 bg-gradient-to-br from-plum-light to-plum px-6 py-14 text-center">
        <p className="eyebrow">{eyebrow}</p>
        <h2 className="mx-auto mt-4 max-w-xl text-3xl sm:text-4xl">{title}</h2>
        <p className="mx-auto mt-4 max-w-md text-sm leading-relaxed text-white/60">{text}</p>
        <div className="mt-7"><Btn href="/contact">{button} ↗</Btn></div>
        <ul className="mt-9 flex flex-col items-center justify-center gap-3 text-xs text-white/60 sm:flex-row sm:gap-8">
          <li><a href={SITE.phoneHref} className="hover:text-rose">{SITE.phone}</a></li>
          <li><a href={`mailto:${SITE.email}`} className="hover:text-rose">{SITE.email}</a></li>
          <li>{SITE.location}</li>
        </ul>
      </div>
    </section>
  );
}
