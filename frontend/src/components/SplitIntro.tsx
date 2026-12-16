import type { ReactNode } from "react";
import Img from "./Img";

type Props = {
  eyebrow: string;
  title: ReactNode;
  body: ReactNode;
  main: { name: string; alt: string };
  card: { name: string; alt: string };
  caption?: string;
  children?: ReactNode;
};

/** Cream section: arched image + overlapping card image beside the copy. */
export default function SplitIntro({ eyebrow, title, body, main, card, caption, children }: Props) {
  return (
    <section className="section-pad bg-cream text-ink">
      <div className="mx-auto grid max-w-page items-center gap-14 md:grid-cols-2">
        <div className="relative mx-auto h-80 w-64 sm:h-[26rem] sm:w-80">
          <div className="arch relative h-full w-full shadow-xl">
            <Img name={main.name} alt={main.alt} sizes="(min-width: 640px) 20rem, 16rem" />
            {caption && (
              <span className="absolute bottom-3 left-3 z-10 rounded-full bg-black/45 px-2.5 py-1 text-[9px] text-white/90 backdrop-blur">{caption}</span>
            )}
          </div>
          <div className="absolute -bottom-6 -right-8 z-10 h-36 w-28 overflow-hidden rounded-2xl border-4 border-white shadow-xl sm:-right-12 sm:h-44 sm:w-36">
            <Img name={card.name} alt={card.alt} sizes="9rem" />
          </div>
        </div>
        <div>
          <p className="eyebrow">{eyebrow}</p>
          <h2 className="mt-3 text-3xl leading-tight sm:text-4xl">{title}</h2>
          <div className="mt-4 max-w-md space-y-3 text-xs leading-relaxed text-ink/65 sm:text-sm">{body}</div>
          {children}
        </div>
      </div>
    </section>
  );
}
