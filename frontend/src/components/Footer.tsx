import Link from "next/link";
import Logo from "./Logo";
import { MailIcon, PhoneIcon, PinIcon } from "./Icons";
import { FOOTER_LINKS, SITE } from "@/lib/data";

function Col({ title, links }: { title: string; links: { label: string; href: string }[] }) {
  return (
    <div>
      <h3 className="mb-4 text-[10px] font-semibold uppercase tracking-[0.2em] text-white">{title}</h3>
      <ul className="space-y-2.5 text-xs text-white/65">
        {links.map((l) => (
          <li key={l.label}>
            <Link href={l.href} className="hover:text-rose">{l.label}</Link>
          </li>
        ))}
      </ul>
    </div>
  );
}

const social = "grid h-8 w-8 place-items-center rounded-full border border-white/15 bg-white/5 hover:bg-white/15";

export default function Footer() {
  return (
    <footer className="bg-[#120b0e] px-5 pb-8 pt-16 sm:px-8">
      <div className="mx-auto max-w-page">
        <div className="grid gap-10 md:grid-cols-[1.6fr_1fr_1fr_1.2fr]">
          <div>
            <Logo />
            <p className="mt-5 max-w-xs text-xs leading-relaxed text-white/60">{SITE.description}</p>
            <div className="mt-5 flex gap-3">
              <a href="#" aria-label="Instagram" className={social}>
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><rect x="3" y="3" width="18" height="18" rx="5" /><circle cx="12" cy="12" r="4" /><circle cx="17.5" cy="6.5" r="1" fill="currentColor" /></svg>
              </a>
              <a href="#" aria-label="Facebook" className={social}>
                <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor"><path d="M14 8V6.5c0-.8.2-1.2 1.3-1.2H17V2.1C16.7 2.1 15.7 2 14.6 2 12.1 2 10.5 3.5 10.5 6.2V8H8v3.5h2.5V22H14V11.5h2.7L17 8h-3Z" /></svg>
              </a>
            </div>
          </div>
          <Col title="Quick links" links={FOOTER_LINKS.quick} />
          <Col title="Services" links={FOOTER_LINKS.services} />
          <div>
            <h3 className="mb-4 text-[10px] font-semibold uppercase tracking-[0.2em] text-white">Contact</h3>
            <ul className="space-y-2.5 text-xs text-white/65">
              <li className="flex items-center gap-2"><PhoneIcon className="shrink-0 text-rose" /><a href={SITE.phoneHref} className="hover:text-rose">{SITE.phone}</a></li>
              <li className="flex items-center gap-2"><MailIcon className="shrink-0 text-rose" /><a href={`mailto:${SITE.email}`} className="hover:text-rose">{SITE.email}</a></li>
              <li className="flex items-center gap-2"><PinIcon className="shrink-0 text-rose" />{SITE.footerLocation}</li>
            </ul>
          </div>
        </div>
        <div className="mt-12 h-px bg-gradient-to-r from-transparent via-rose/60 to-transparent" />
        <div className="mt-6 flex flex-col justify-between gap-3 text-[11px] text-white/40 sm:flex-row">
          <p>© 2026 Élégans Events Ltd. All rights reserved.</p>
          <div className="flex gap-5">
            <a href="#" className="hover:text-white">Privacy Policy</a>
            <a href="#" className="hover:text-white">Terms of Service</a>
          </div>
        </div>
      </div>
    </footer>
  );
}
