import { Suspense } from "react";
import { Shell } from "@/components/Shell";

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  return (
    <Suspense fallback={<div className="grid min-h-screen place-items-center bg-cream text-sm text-neutral-500">Loading dashboard…</div>}>
      <Shell role="admin">{children}</Shell>
    </Suspense>
  );
}
