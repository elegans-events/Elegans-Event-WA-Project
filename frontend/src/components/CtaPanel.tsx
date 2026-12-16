import type { ReactNode } from "react";
import { Btn } from "./Ui";
import { MailIcon, PhoneIcon, PinIcon } from "./Icons";
import { SITE } from "@/lib/data";

type Props = { eyebrow: string; title: ReactNode; text: string; button?: string };

export default function CtaPanel({ eyebrow, title, text, button = "Contact Us" }: Props) {
  return (
    <section className="bg-ink px-5 py-14 sm:px-8 md:py-20">
      <div className="mx-auto max-w-page rounded-3xl border border-plum-line/60 bg-gradient-to-r from-[#2e1c23] to-[#150d10] px-6 py-14 text-center">
        <p className="eyebrow !text-white/60">{eyebrow}</p>
        <h2 className="mx-auto mt-4 max-w-xl text-3xl sm:text-4xl">{title}</h2>
        <p className="mx-auto mt-4 max-w-lg text-xs leading-relaxed text-white/60">{text}</p>
        <div className="mt-7"><Btn href="/contact">{button} →</Btn></div>
        <ul className="mx-auto mt-9 flex max-w-xl flex-col items-center justify-center gap-3 border-t border-white/10 pt-7 text-[11px] text-white/60 sm:flex-row sm:gap-8">
          <li className="flex items-center gap-2"><PhoneIcon className="text-rose" /><a href={SITE.phoneHref} className="hover:text-rose">{SITE.phone}</a></li>
          <li className="flex items-center gap-2"><MailIcon className="text-rose" /><a href={`mailto:${SITE.email}`} className="hover:text-rose">{SITE.email}</a></li>
          <li className="flex items-center gap-2"><PinIcon className="text-rose" />{SITE.location}</li>
        </ul>
      </div>
    </section>
  );
}
