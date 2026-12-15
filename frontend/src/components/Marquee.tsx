import { MARQUEE } from "@/lib/data";

export default function Marquee() {
  const row = [...MARQUEE, ...MARQUEE, ...MARQUEE, ...MARQUEE];
  return (
    <div className="overflow-hidden border-y border-white/10 bg-ink py-4" aria-hidden>
      <div className="marquee-track flex w-max items-center gap-8 whitespace-nowrap">
        {[...row, ...row].map((t, i) => (
          <span key={i} className="flex items-center gap-8 text-[10px] uppercase tracking-[0.2em] text-white/70">
            <span className="text-rose">✦</span>
            {t}
          </span>
        ))}
      </div>
    </div>
  );
}
