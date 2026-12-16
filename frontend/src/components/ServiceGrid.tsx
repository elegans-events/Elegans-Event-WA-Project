import Link from "next/link";
import Img from "./Img";
import { Accent } from "./Ui";
import { SERVICES } from "@/lib/data";

export default function ServiceGrid({ accent = false }: { accent?: boolean }) {
  return (
    <section className="section-pad bg-ink">
      <div className="mx-auto max-w-page">
        <div className="flex flex-col justify-between gap-4 md:flex-row md:items-end">
          <div>
            <p className="eyebrow">What we do</p>
            <h2 className="mt-3 text-3xl sm:text-4xl">Our {accent ? <Accent>services</Accent> : "services"}</h2>
          </div>
          <p className="max-w-xs text-xs leading-relaxed text-white/55 md:text-right">
            Everything your event needs, curated and delivered to the most exacting standard.
          </p>
        </div>
        <ul className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {SERVICES.map((s) => (
            <li key={s.title} className="card-dark overflow-hidden">
              <div className="relative h-36">
                <Img name={s.img} alt={s.title} />
                <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-plum via-transparent to-transparent" />
                <span className="absolute left-3 top-3 z-10 grid h-7 w-7 place-items-center rounded-lg bg-black/40 text-[11px] text-rose backdrop-blur" aria-hidden>✦</span>
              </div>
              <div className="px-5 pb-5 pt-3">
                <h3 className="text-sm">{s.title}</h3>
                <p className="mt-2 text-[11px] leading-relaxed text-white/55">{s.text}</p>
                <Link href={s.href} className="mt-4 inline-block text-[10px] text-rose hover:text-rose-soft">View details →</Link>
              </div>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
