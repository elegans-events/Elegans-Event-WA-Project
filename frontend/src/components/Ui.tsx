import Link from "next/link";
import type { ReactNode } from "react";

export function Btn({ href, children, variant = "rose" }: { href: string; children: ReactNode; variant?: "rose" | "ghost" }) {
  return (
    <Link href={href} className={`btn ${variant === "rose" ? "btn-rose" : "btn-ghost"}`}>
      {children}
    </Link>
  );
}

export function Heading({ children, light = false, className = "" }: { children: ReactNode; light?: boolean; className?: string }) {
  return <h2 className={`text-3xl font-normal leading-tight sm:text-4xl ${light ? "text-ink" : "text-white"} ${className}`}>{children}</h2>;
}

export const Accent = ({ children }: { children: ReactNode }) => <span className="text-rose">{children}</span>;

export function Check({ children, light = false }: { children: ReactNode; light?: boolean }) {
  return (
    <li className={`flex items-center gap-3 text-sm ${light ? "text-ink/75" : "text-white/75"}`}>
      <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-rose/20 text-rose">
        <svg width="11" height="11" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.8"><path d="m2 6.500 2.500 2.500L10 3.500" /></svg>
      </span>
      {children}
    </li>
  );
}
