"use client";

import { useEffect, useState } from "react";
import { publicGet } from "@/lib/api";
import { LABEL_ICONS } from "./Icons";
import type { PublicGalleryItem } from "./Gallery";

function catLabel(cat: string) {
  return cat.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase());
}

export function HomeGalleryGrid() {
  const [items, setItems] = useState<PublicGalleryItem[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    publicGet<{ items: PublicGalleryItem[] }>("/public/gallery")
      .then((res) => {
        if (!active) return;
        const all = res.items ?? [];
        const home = all.filter((g) => g.subTag === "home-grid");
        setItems((home.length > 0 ? home : all).slice(0, 5));
      })
      .catch(() => {})
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);

  if (loading) return <p className="mt-10 text-center text-xs text-ink/50">Loading gallery…</p>;
  if (items.length === 0) return <p className="mt-10 text-center text-xs text-ink/50">Curated event photographs will appear here soon.</p>;

  const tile = (g: PublicGalleryItem) => {
    const labelText = g.title || catLabel(g.category);
    const Icon = LABEL_ICONS[labelText as keyof typeof LABEL_ICONS];
    return (
      <div key={g.id} className="relative h-44 overflow-hidden rounded-2xl sm:h-56">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={g.publicUrl} alt={`${labelText} at an Élégans event`} className="h-full w-full object-cover" />
        <span className="absolute bottom-3 left-3 z-10 inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-black/45 px-3 py-1.5 text-[10px] text-white/90 backdrop-blur">
          {Icon && <Icon size={12} className="text-white/80" />}
          {labelText}
        </span>
      </div>
    );
  };

  return (
    <>
      <div className="mt-10 grid grid-cols-1 gap-3 sm:grid-cols-[13fr_7fr]">
        {items.slice(0, 2).map(tile)}
      </div>
      {items.length > 2 && (
        <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-[1.12fr_1.41fr_1fr]">
          {items.slice(2, 5).map(tile)}
        </div>
      )}
    </>
  );
}

export function ServicesShowcaseGrid() {
  const [items, setItems] = useState<PublicGalleryItem[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    publicGet<{ items: PublicGalleryItem[] }>("/public/gallery")
      .then((res) => {
        if (!active) return;
        const all = res.items ?? [];
        const work = all.filter((g) => g.subTag === "services-work");
        setItems((work.length > 0 ? work : all).slice(0, 6));
      })
      .catch(() => {})
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);

  if (loading) return <p className="mt-6 text-center text-xs text-ink/50">Loading showcase…</p>;
  if (items.length === 0) return <p className="mt-6 text-center text-xs text-ink/50">No showcase photographs published yet.</p>;

  return (
    <ul className="mt-3 grid grid-cols-3 gap-3">
      {items.map((w) => (
        <li key={w.id} className="relative h-28 overflow-hidden rounded-lg sm:h-44">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={w.publicUrl} alt={w.title} className="h-full w-full object-cover" />
        </li>
      ))}
    </ul>
  );
}

const OCCASION_CATS = new Set(["occasions", "birthdays", "anniversaries", "fundraisers", "galas", "themed_parties"]);
const chip = "absolute left-3 top-3 z-10 rounded-full bg-black/50 px-2.5 py-1 text-[9px] uppercase tracking-wider backdrop-blur";

export function SpecialOccasionsGallerySection() {
  const [items, setItems] = useState<PublicGalleryItem[]>([]);
  const [gala, setGala] = useState<PublicGalleryItem | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    publicGet<{ items: PublicGalleryItem[] }>("/public/gallery")
      .then((res) => {
        if (!active) return;
        const all = res.items ?? [];
        const special = all.filter((g) => g.subTag === "special-occasions");
        const fallback = all.filter((g) => OCCASION_CATS.has(g.category) && g.subTag !== "special-gala");
        setItems((special.length > 0 ? special : fallback).slice(0, 5));
        setGala(all.find((g) => g.subTag === "special-gala") ?? null);
      })
      .catch(() => {})
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);

  if (loading) return <p className="mt-8 text-center text-xs text-white/50">Loading occasions gallery…</p>;
  if (items.length === 0 && !gala) return <p className="mt-8 text-center text-xs text-white/55">No special occasion photographs published yet.</p>;

  return (
    <>
      {items.length > 0 && (
        <div className="mt-8 grid grid-cols-2 gap-3 md:grid-cols-3 md:auto-rows-[10rem]">
          {items.map((s, i) => (
            <figure key={s.id} className={`relative overflow-hidden rounded-2xl ${i === 0 ? "col-span-2 h-56 md:col-span-1 md:row-span-2 md:h-auto" : "h-36 md:h-auto"}`}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={s.publicUrl} alt={`${s.title}, ${s.locationLabel}`} className="h-full w-full object-cover" />
              <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-transparent to-transparent" />
              <span className={chip}>{catLabel(s.category)}</span>
              <figcaption className="absolute bottom-3 left-4 right-3 z-10">
                <span className="block text-[8px] uppercase tracking-[0.15em] text-rose/80">{s.locationLabel}</span>
                <span className="block text-xs sm:text-sm">{s.title}</span>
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
            <span className="block text-[8px] uppercase tracking-[0.15em] text-rose/80">{gala.locationLabel}</span>
            <span className="block text-lg">{gala.title}</span>
          </figcaption>
        </figure>
      )}
    </>
  );
}
