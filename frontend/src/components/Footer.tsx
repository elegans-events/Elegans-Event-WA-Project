import Link from "next/link";
import Logo from "./Logo";
import { FOOTER_LINKS, SITE } from "@/lib/data";

function Col({ title, links }: { title: string; links: { label: string; href: string }[] }) {
  return (
    <div>
      <h3 className="mb-4 text-[10px] font-medium uppercase tracking-[0.2em] text-white/50">{title}</h3>
      <ul className="space-y-2.5 text-sm text-white/75">
        {links.map((l) => (
          <li key={l.label}>
            <Link href={l.href} className="hover:text-rose">{l.label}</Link>
          </li>
        ))}
      </ul>
    </div>
  );
}

export default function Footer() {
  return (
    <footer className="bg-ink px-5 pb-8 pt-16 sm:px-8">
      <div className="mx-auto max-w-page">
        <div className="grid gap-10 md:grid-cols-[1.4fr_1fr_1fr_1fr]">
          <div>
            <Logo />
            <p className="mt-5 max-w-xs text-sm leading-relaxed text-white/55">{SITE.description}</p>
            <div className="mt-5 flex gap-3">
              <a href="#" aria-label="Instagram" className="grid h-8 w-8 place-items-center rounded-full bg-white/10 hover:bg-white/20">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><rect x="3" y="3" width="18" height="18" rx="5" /><circle cx="12" cy="12" r="4" /><circle cx="17.5" cy="6.5" r="1" fill="currentColor" /></svg>
              </a>
              <a href="#" aria-label="Facebook" className="grid h-8 w-8 place-items-center rounded-full bg-white/10 hover:bg-white/20">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor"><path d="M14 8V6.5c0-.8.2-1.2 1.3-1.2H17V2.1C16.7 2.1 15.7 2 14.600 2 12.100 2 10.500 3.500 10.500 6.200V8H8v3.500h2.500V22H14V11.500h2.700L17 8h-3Z" /></svg>
              </a>
            </div>
          </div>
          <Col title="Quick links" links={FOOTER_LINKS.quick} />
          <Col title="Services" links={FOOTER_LINKS.services} />
          <div>
            <h3 className="mb-4 text-[10px] font-medium uppercase tracking-[0.2em] text-white/50">Contact</h3>
            <ul className="space-y-2.5 text-sm text-white/75">
              <li><a href={SITE.phoneHref} className="hover:text-rose">{SITE.phone}</a></li>
              <li><a href={`mailto:${SITE.email}`} className="hover:text-rose">{SITE.email}</a></li>
              <li>{SITE.location}</li>
            </ul>
          </div>
        </div>
        <div className="mt-12 flex flex-col justify-between gap-3 border-t border-white/10 pt-6 text-xs text-white/45 sm:flex-row">
          <p>© 2026 {SITE.name}. All rights reserved.</p>
          <div className="flex gap-5">
            <a href="#" className="hover:text-white">Privacy Policy</a>
            <a href="#" className="hover:text-white">Terms of Service</a>
          </div>
        </div>
      </div>
    </footer>
  );
}
