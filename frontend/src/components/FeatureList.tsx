export default function FeatureList({ items, light = true }: { items: { title: string; text: string }[]; light?: boolean }) {
  return (
    <ul className="mt-6 space-y-4">
      {items.map((it) => (
        <li key={it.title} className="flex gap-3">
          <span className="mt-1 grid h-7 w-7 shrink-0 place-items-center rounded-full bg-rose/20 text-rose">
            <svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.6"><path d="m2 6 2.500 2.500L10 3.500" /></svg>
          </span>
          <div>
            <p className={`text-sm font-medium ${light ? "text-ink" : "text-white"}`}>{it.title}</p>
            <p className={`text-xs leading-relaxed ${light ? "text-ink/55" : "text-white/55"}`}>{it.text}</p>
          </div>
        </li>
      ))}
    </ul>
  );
}
