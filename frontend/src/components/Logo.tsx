import Link from "next/link";

export default function Logo() {
  return (
    <Link href="/" className="flex flex-col items-center leading-none" aria-label="Elegans Events home">
      <svg width="26" height="14" viewBox="0 0 26 14" fill="none" aria-hidden className="text-rose">
        <path d="M2 12 4 4l5 5 4-8 4 8 5-5 2 8H2Z" stroke="currentColor" strokeWidth="1.2" strokeLinejoin="round" />
      </svg>
      <span className="font-script text-2xl text-rose">Elegans</span>
      <span className="text-[8px] uppercase tracking-[0.35em] text-white/60">Events</span>
    </Link>
  );
}
