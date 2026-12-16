"use client";

import { useState, type ReactNode } from "react";
import Img from "./Img";
import { GALA, GALLERY, GALLERY_NOTE } from "@/lib/data";

type Props = {
  eyebrow: string;
  title: ReactNode;
  description?: string;
  filters?: { label: string; cat: string | null }[];
};

const chip = "absolute left-3 top-3 z-10 rounded-full bg-black/50 px-2.5 py-1 text-[9px] uppercase tracking-wider text-white backdrop-blur";

export default function Gallery({ eyebrow, title, description, filters }: Props) {
  const [active, setActive] = useState<string | null>(null);
  const items = active ? GALLERY.filter((g) => g.cat === active) : GALLERY;

  return (
    <section className="section-pad bg-ink">
      <div className="mx-auto max-w-page">
        <div className="flex flex-col justify-between gap-5 md:flex-row md:items-end">
          <div>
            <p className="eyebrow">{eyebrow}</p>
            <h2 className="mt-3 text-3xl sm:text-4xl">{title}</h2>
          </div>
          {description && <p className="max-w-xs text-xs leading-relaxed text-white/55 md:text-right">{description}</p>}
          {filters && (
            <div className="flex flex-wrap gap-2" role="group" aria-label="Filter gallery">
              {filters.map((f) => {
                const on = active === f.cat;
                return (
                  <button
                    key={f.label}
                    type="button"
                    aria-pressed={on}
                    onClick={() => setActive(f.cat)}
                    className={`rounded-full border px-4 py-1.5 text-[10px] uppercase tracking-wider transition ${on ? "border-rose bg-rose text-ink" : "border-white/15 text-white/75 hover:bg-white/10"}`}
                  >
                    {f.label}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <div className="mt-8 grid grid-cols-2 gap-3 md:grid-cols-3 md:auto-rows-[11rem]">
          {items.map((g, i) => (
            <figure key={g.img} className={`relative overflow-hidden rounded-2xl ${i === 0 ? "col-span-2 h-56 md:col-span-1 md:row-span-2 md:h-auto" : "h-40 md:h-auto"}`}>
              <Img name={g.img} alt={`${g.title}, ${g.place}`} />
              <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/10 to-transparent" />
              <span className={`${chip} ${i === 0 ? "!normal-case !tracking-normal !text-[10px]" : ""}`}>{g.label}</span>
              <figcaption className="absolute bottom-3 left-4 right-3 z-10">
                <span className="block text-[9px] uppercase tracking-[0.15em] text-rose/80">{g.place}</span>
                <span className="block text-sm">{g.title}</span>
              </figcaption>
            </figure>
          ))}
        </div>

        <figure className="relative mt-3 h-64 overflow-hidden rounded-2xl sm:h-80 md:h-[26rem]">
          <Img name={GALA.img} alt={`${GALA.title}, ${GALA.place}`} sizes="100vw" />
          <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-transparent to-transparent" />
          <span className={chip}>{GALA.label}</span>
          <figcaption className="absolute bottom-4 left-5 z-10">
            <span className="block text-[9px] uppercase tracking-[0.15em] text-rose/80">{GALA.place}</span>
            <span className="block text-lg">{GALA.title}</span>
          </figcaption>
        </figure>
        <p className="mt-3 text-[11px] text-white/40">{GALLERY_NOTE}</p>
      </div>
    </section>
  );
}
