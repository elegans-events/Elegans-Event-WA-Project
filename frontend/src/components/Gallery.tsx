"use client";

import { useEffect, useMemo, useState, type ReactNode } from "react";
import { publicGet } from "@/lib/api";

export interface PublicGalleryItem {
  id: string;
  title: string;
  locationLabel: string;
  category: string;
  subTag: string | null;
  publicUrl: string;
  isFeatured: boolean;
  displayOrder: number;
}

type Props = {
  eyebrow: string;
  title: ReactNode;
  description?: string;
  filters?: { label: string; cat: string | null }[];
  defaultCategory?: string | null;
};

const chip = "absolute left-3 top-3 z-10 rounded-full bg-black/50 px-2.5 py-1 text-[9px] uppercase tracking-wider text-white backdrop-blur";

function catLabel(cat: string) {
  return cat.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase());
}

export default function Gallery({ eyebrow, title, description, filters, defaultCategory = null }: Props) {
  const [active, setActive] = useState<string | null>(defaultCategory);
  const [allItems, setAllItems] = useState<PublicGalleryItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let mounted = true;
    publicGet<{ items: PublicGalleryItem[] }>("/public/gallery")
      .then((res) => {
        if (mounted) setAllItems(res.items ?? []);
      })
      .catch((cause: unknown) => {
        if (mounted) setError(cause instanceof Error ? cause.message : "Unable to load portfolio gallery.");
      })
      .finally(() => {
        if (mounted) setLoading(false);
      });
    return () => {
      mounted = false;
    };
  }, []);

  const portfolio = useMemo(() => {
    const curated = allItems.filter((g) => !g.subTag || g.subTag === "portfolio");
    const base = curated.length > 0 ? curated : allItems.filter((g) => g.subTag !== "portfolio-gala");
    return active ? base.filter((g) => g.category === active) : base;
  }, [allItems, active]);

  const gala = useMemo(
    () => allItems.find((g) => g.subTag === "portfolio-gala") ?? null,
    [allItems],
  );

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

        {loading ? (
          <p className="mt-10 text-center text-xs text-white/50">Loading curated portfolio…</p>
        ) : error ? (
          <p role="alert" className="mt-8 rounded-xl border border-red-300/20 bg-red-950/30 p-4 text-xs text-red-200">{error}</p>
        ) : portfolio.length === 0 && !gala ? (
          <p className="mt-8 rounded-xl border border-white/10 bg-plum p-6 text-center text-xs text-white/55">
            No published portfolio photographs in this category yet.
          </p>
        ) : (
          <>
            {portfolio.length > 0 && (
              <div className="mt-8 grid grid-cols-2 gap-3 md:grid-cols-3 md:auto-rows-[11rem]">
                {portfolio.map((g, i) => (
                  <figure key={g.id} className={`relative overflow-hidden rounded-2xl ${i === 0 ? "col-span-2 h-56 md:col-span-1 md:row-span-2 md:h-auto" : "h-40 md:h-auto"}`}>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={g.publicUrl} alt={`${g.title}, ${g.locationLabel}`} className="h-full w-full object-cover" />
                    <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/10 to-transparent" />
                    <span className={`${chip} ${i === 0 ? "!normal-case !tracking-normal !text-[10px]" : ""}`}>{catLabel(g.category)}</span>
                    <figcaption className="absolute bottom-3 left-4 right-3 z-10">
                      <span className="block text-[9px] uppercase tracking-[0.15em] text-rose/80">{g.locationLabel}</span>
                      <span className="block text-sm">{g.title}</span>
                    </figcaption>
                  </figure>
                ))}
              </div>
            )}

            {gala && (
              <figure className="relative mt-3 h-64 overflow-hidden rounded-2xl sm:h-80 md:h-[26rem]">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={gala.publicUrl} alt={`${gala.title}, ${gala.locationLabel}`} className="h-full w-full object-cover" />
                <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-transparent to-transparent" />
                <span className={chip}>{catLabel(gala.category)}</span>
                <figcaption className="absolute bottom-4 left-5 z-10">
                  <span className="block text-[9px] uppercase tracking-[0.15em] text-rose/80">{gala.locationLabel}</span>
                  <span className="block text-lg">{gala.title}</span>
                </figcaption>
              </figure>
            )}
          </>
        )}
        <p className="mt-3 text-[11px] text-white/40">Only the client&apos;s actual event photographs appear in this gallery.</p>
      </div>
    </section>
  );
}
