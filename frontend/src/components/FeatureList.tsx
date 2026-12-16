type Item = { title: string; text?: string };

/** Small uppercase-titled list used in cream intro sections. marker="number" shows 01/02/03. */
export default function FeatureList({ items, marker = "icon" }: { items: Item[]; marker?: "icon" | "number" }) {
  return (
    <ul className="mt-6 space-y-3.5">
      {items.map((it, i) => (
        <li key={it.title} className="flex gap-3">
          <span className="mt-0.5 grid h-7 w-7 shrink-0 place-items-center rounded-full border border-rose/40 text-[9px] text-rose">
            {marker === "number" ? String(i + 1).padStart(2, "0") : (
              <svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.5"><path d="m2 6.5 2.5 2.5L10 3.5" /></svg>
            )}
          </span>
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-wide text-ink">{it.title}</p>
            {it.text && <p className="mt-0.5 text-[11px] leading-relaxed text-ink/55">{it.text}</p>}
          </div>
        </li>
      ))}
    </ul>
  );
}
