import Link from "next/link";
import Img from "./Img";
import { SERVICES } from "@/lib/data";

export default function ServiceGrid() {
  return (
    <section className="section-pad bg-ink">
      <div className="mx-auto max-w-page">
        <div className="flex flex-col justify-between gap-4 md:flex-row md:items-end">
          <div>
            <p className="eyebrow">What we do</p>
            <h2 className="mt-3 text-3xl sm:text-4xl">Our services</h2>
          </div>
          <p className="max-w-xs text-xs leading-relaxed text-white/55 md:text-right">
            Everything your event needs, curated and delivered to the most exacting standard.
          </p>
        </div>
        <ul className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {SERVICES.map((s) => (
            <li key={s.title} className="card-dark overflow-hidden p-3">
              <div className="relative h-36 overflow-hidden rounded-xl"><Img name={s.img} alt={s.title} /></div>
              <div className="px-2 pb-3 pt-4">
                <h3 className="text-base">{s.title}</h3>
                <p className="mt-2 text-xs leading-relaxed text-white/55">{s.text}</p>
                <Link href={s.href} className="mt-4 inline-block text-[11px] text-rose hover:text-rose-soft">View details ↗</Link>
              </div>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
