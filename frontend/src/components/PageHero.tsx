import type { ReactNode } from "react";
import Img from "./Img";
import { Btn } from "./Ui";
import Marquee from "./Marquee";

type Props = {
  tag?: string;
  title: ReactNode;
  text: string;
  primary: { label: string; href: string };
  secondary?: { label: string; href: string };
  images: { name: string; alt: string; className: string; position?: string }[];
  floating?: ReactNode;
  below?: ReactNode;
  marquee?: boolean;
};

/** Dark hero with arched imagery on the right (Home, About, Services, Corporate, Special Occasions). */
export default function PageHero({ tag, title, text, primary, secondary, images, floating, below, marquee = false }: Props) {
  return (
    <>
      <section className="relative overflow-hidden bg-gradient-to-br from-[#241519] to-ink px-5 pb-16 pt-36 sm:px-8 md:pb-20">
        <div className="mx-auto grid max-w-page items-center gap-12 md:grid-cols-2">
          <div>
            {tag && (
              <p className="inline-flex items-center gap-2 rounded-full border border-white/10 bg-white/5 px-3 py-1 text-[10px] text-white/80">
                <span className="text-rose">✦</span>{tag}
              </p>
            )}
            <h1 className="mt-5 text-4xl font-normal leading-tight sm:text-5xl">{title}</h1>
            <p className="mt-5 max-w-md text-sm leading-relaxed text-white/60">{text}</p>
            <div className="mt-8 flex flex-wrap gap-3">
              <Btn href={primary.href}>{primary.label}</Btn>
              {secondary && <Btn href={secondary.href} variant="ghost">{secondary.label}</Btn>}
            </div>
            {below}
          </div>
          <div className="relative mx-auto flex items-end justify-center gap-3 md:justify-end">
            {images.map((im) => (
              <div key={im.name} className={`arch relative ${im.className}`}>
                <Img name={im.name} alt={im.alt} priority sizes="(min-width: 768px) 20vw, 40vw" position={im.position} />
              </div>
            ))}
            {floating}
          </div>
        </div>
      </section>
      {marquee && <Marquee />}
    </>
  );
}
