"use client";

import { useState } from "react";
import Img from "./Img";
import { GALA, GALLERY } from "@/lib/data";

type Props = { title: string; filters: { label: string; cat: string | null }[]; note?: string };

export default function Gallery({ title, filters, note }: Props) {
  const [active, setActive] = useState<string | null>(null);
  const items = active ? GALLERY.filter((g) => g.cat === active) : GALLERY;

  return (
    <section className="section-pad bg-ink">
      <div className="mx-auto max-w-page">
        <div className="flex flex-col justify-between gap-5 sm:flex-row sm:items-end">
          <h2 className="text-3xl sm:text-4xl">{title}</h2>
          <div className="flex flex-wrap gap-2" role="group" aria-label="Filter gallery">
            {filters.map((f) => {
              const on = active === f.cat;
              return (
                <button
                  key={f.label}
                  type="button"
                  aria-pressed={on}
                  onClick={() => setActive(f.cat)}
                  className={`rounded-full px-4 py-1.5 text-[11px] transition ${on ? "bg-rose text-ink" : "bg-white/10 text-white/75 hover:bg-white/20"}`}
                >
                  {f.label}
                </button>
              );
            })}
          </div>
        </div>

        <div className="mt-8 grid grid-cols-2 gap-3 md:grid-cols-3 md:auto-rows-[11rem]">
          {items.map((g, i) => (
            <figure key={g.img} className={`group relative overflow-hidden rounded-xl ${i === 0 ? "col-span-2 h-56 md:col-span-1 md:row-span-2 md:h-auto" : "h-40 md:h-auto"}`}>
              <Img name={g.img} alt={g.title} />
              <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/10 to-transparent" />
              <span className="absolute left-3 top-3 rounded-full bg-black/50 px-2.5 py-1 text-[9px] uppercase tracking-wider">{g.label}</span>
              <figcaption className="absolute bottom-3 left-3 right-3 text-xs">{g.title}</figcaption>
            </figure>
          ))}
        </div>

        <figure className="relative mt-3 h-64 overflow-hidden rounded-2xl sm:h-80 md:h-96">
          <Img name={GALA.img} alt={GALA.title} sizes="100vw" />
          <div className="absolute inset-0 bg-gradient-to-t from-black/80 to-transparent" />
          <span className="absolute left-4 top-4 rounded-full bg-black/50 px-2.5 py-1 text-[9px] uppercase tracking-wider">{GALA.label}</span>
          <figcaption className="absolute bottom-4 left-4 text-sm">{GALA.title}</figcaption>
        </figure>
        {note && <p className="mt-3 text-[11px] text-white/40">{note}</p>}
      </div>
    </section>
  );
}
