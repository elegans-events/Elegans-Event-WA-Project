import type { ReactNode } from "react";
import Img from "./Img";
import { Btn } from "./Ui";
import Marquee from "./Marquee";

type Props = {
  eyebrow: string;
  title: ReactNode;
  text: string;
  primary: { label: string; href: string };
  secondary?: { label: string; href: string };
  images: { name: string; alt: string }[];
  marquee?: boolean;
};

/** Dark hero with arched imagery on the right. Used by Home, About, Services, Corporate and Special Occasions. */
export default function PageHero({ eyebrow, title, text, primary, secondary, images, marquee = false }: Props) {
  return (
    <>
      <section className="relative overflow-hidden bg-gradient-to-br from-plum to-ink px-5 pb-16 pt-36 sm:px-8 md:pb-20">
        <div className="mx-auto grid max-w-page items-center gap-10 md:grid-cols-2">
          <div>
            <p className="eyebrow">{eyebrow}</p>
            <h1 className="mt-4 text-4xl font-normal leading-tight sm:text-5xl">{title}</h1>
            <p className="mt-5 max-w-md text-sm leading-relaxed text-white/60">{text}</p>
            <div className="mt-8 flex flex-wrap gap-3">
              <Btn href={primary.href}>{primary.label} ↗</Btn>
              {secondary && <Btn href={secondary.href} variant="ghost">{secondary.label}</Btn>}
            </div>
          </div>
          <div className="flex items-end justify-center gap-4 md:justify-end">
            {images.map((im, i) => (
              <div
                key={im.name}
                className={`arch relative ${images.length === 1 ? "h-80 w-64 sm:h-96 sm:w-72" : i === 0 ? "h-72 w-40 sm:h-96 sm:w-52" : "h-56 w-32 sm:h-72 sm:w-40"}`}
              >
                <Img name={im.name} alt={im.alt} priority sizes="(min-width: 768px) 20vw, 40vw" />
              </div>
            ))}
          </div>
        </div>
      </section>
      {marquee && <Marquee />}
    </>
  );
}
