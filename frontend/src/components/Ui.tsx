import Link from "next/link";
import type { ReactNode } from "react";

export function Btn({ href, children, variant = "rose" }: { href: string; children: ReactNode; variant?: "rose" | "ghost" }) {
  return (
    <Link href={href} className={`btn ${variant === "rose" ? "btn-rose" : "border border-white/15 bg-white/5 text-white hover:bg-white/15"}`}>
      {children}
    </Link>
  );
}

export const Accent = ({ children }: { children: ReactNode }) => <span className="text-rose">{children}</span>;

export function Check({ children }: { children: ReactNode }) {
  return (
    <li className="flex items-center gap-3 text-xs text-white/75">
      <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full border border-rose/40 text-rose">
        <svg width="11" height="11" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.8"><path d="m2 6.5 2.5 2.5L10 3.5" /></svg>
      </span>
      {children}
    </li>
  );
}
