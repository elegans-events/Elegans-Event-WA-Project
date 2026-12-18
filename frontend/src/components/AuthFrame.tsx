import type { ReactNode } from "react";
import Logo from "@/components/Logo";

export default function AuthFrame({ children }: { children: ReactNode }) {
  return (
    <div className="grid min-h-screen bg-[#faf7f2] text-[#211a19] md:grid-cols-2">
      <section className="relative flex min-h-64 flex-col items-center justify-center overflow-hidden bg-[#171012] px-8 py-12 text-center text-white md:min-h-screen">
        <div className="absolute -left-20 -top-32 h-96 w-96 rounded-full border border-white/[0.06]" />
        <div className="absolute -bottom-48 -right-36 h-[34rem] w-[34rem] rounded-full border border-white/[0.06]" />
        <p className="absolute left-1/2 top-10 -translate-x-1/2 whitespace-nowrap text-[10px] uppercase tracking-[0.32em] text-white/55">
          Haute Couture Event Atelier
        </p>
        <div className="relative flex w-full max-w-sm flex-col items-center">
          <Logo />
          <h1 className="mt-14 max-w-xs text-2xl font-medium leading-tight text-[#d8a6a6] sm:text-3xl">
            Every event planned with elegance.
          </h1>
          <p className="mt-3 text-sm text-white/55">Client &amp; Events Portal</p>
        </div>
      </section>
      <section className="flex items-center justify-center px-6 py-12 sm:px-12 md:min-h-screen md:px-16">
        <div className="w-full max-w-md">{children}</div>
      </section>
    </div>
  );
}
