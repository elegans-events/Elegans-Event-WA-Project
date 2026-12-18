"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import Logo from "./Logo";
import { NAV } from "@/lib/data";

export default function Navbar() {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);

  return (
    <header className="absolute inset-x-0 top-0 z-30">
      <div className="mx-auto flex max-w-page items-center justify-between gap-4 px-5 py-5 sm:px-8">
        <Logo />

        <nav aria-label="Primary" className="hidden items-center gap-1 rounded-full bg-white/5 p-1 lg:flex">
          {NAV.map((item) => {
            const active = pathname === item.href;
            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={active ? "page" : undefined}
                className={`rounded-full px-3.5 py-1.5 text-[11px] transition ${
                  active ? "bg-[#4a3238] text-white" : "text-white/75 hover:text-white"
                }`}
              >
                {item.label}
              </Link>
            );
          })}
        </nav>

        <div className="hidden items-center gap-2 lg:flex">
          <Link href="/spaces" className="rounded-full border border-white/10 bg-white/5 px-4 py-2 text-[11px] font-medium text-white hover:bg-white/15">
            Book a Space
          </Link>
          <Link href="/contact" className="rounded-full border border-white/10 bg-white/5 px-4 py-2 text-[11px] font-medium text-white hover:bg-white/15">
            Request a Quote
          </Link>
        </div>

        <button
          type="button"
          className="rounded-full bg-white/10 p-2.5 lg:hidden"
          aria-expanded={open}
          aria-controls="mobile-nav"
          aria-label="Toggle menu"
          onClick={() => setOpen((v) => !v)}
        >
          <svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="1.5">
            {open ? <path d="M3 3l12 12M15 3 3 15" /> : <path d="M2 5h14M2 9h14M2 13h14" />}
          </svg>
        </button>
      </div>

      {open && (
        <nav id="mobile-nav" aria-label="Mobile" className="mx-5 rounded-2xl border border-plum-line bg-plum p-3 lg:hidden">
          {NAV.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              onClick={() => setOpen(false)}
              className={`block rounded-xl px-4 py-3 text-sm ${pathname === item.href ? "text-rose" : "text-white/80"}`}
            >
              {item.label}
            </Link>
          ))}
          <Link href="/spaces" onClick={() => setOpen(false)} className="btn btn-ghost mt-2 w-full justify-center">
            Book a Space
          </Link>
          <Link href="/contact" onClick={() => setOpen(false)} className="btn btn-ghost mt-2 w-full justify-center">
            Request a Quote
          </Link>
        </nav>
      )}
    </header>
  );
}
