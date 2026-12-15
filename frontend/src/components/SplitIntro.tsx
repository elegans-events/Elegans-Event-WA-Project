import type { ReactNode } from "react";
import Img from "./Img";

type Props = {
  eyebrow: string;
  title: ReactNode;
  body: ReactNode;
  main: { name: string; alt: string };
  card: { name: string; alt: string };
  children?: ReactNode;
  reverse?: boolean;
};

/** Cream section with an arched image + overlapping card image beside copy. */
export default function SplitIntro({ eyebrow, title, body, main, card, children, reverse = false }: Props) {
  return (
    <section className="section-pad bg-cream text-ink">
      <div className={`mx-auto grid max-w-page items-center gap-12 md:grid-cols-2 ${reverse ? "md:[&>*:first-child]:order-2" : ""}`}>
        <div className="relative mx-auto h-80 w-64 sm:h-[26rem] sm:w-80">
          <div className="arch relative h-full w-full shadow-xl">
            <Img name={main.name} alt={main.alt} sizes="(min-width: 640px) 20rem, 16rem" />
          </div>
          <div className="absolute -bottom-6 -right-8 h-36 w-28 overflow-hidden rounded-2xl border-4 border-cream shadow-xl sm:-right-12 sm:h-44 sm:w-36">
            <Img name={card.name} alt={card.alt} sizes="9rem" />
          </div>
        </div>
        <div>
          <p className="eyebrow">{eyebrow}</p>
          <h2 className="mt-3 text-3xl leading-tight sm:text-4xl">{title}</h2>
          <div className="mt-4 max-w-md text-sm leading-relaxed text-ink/65">{body}</div>
          {children}
        </div>
      </div>
    </section>
  );
}
