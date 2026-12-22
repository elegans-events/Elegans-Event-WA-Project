"use client";

import { Suspense } from "react";
import { usePathname } from "next/navigation";
import Footer from "@/components/Footer";
import Navbar from "@/components/Navbar";
import RouteLoading from "@/components/RouteLoading";

export default function SiteChrome({ children }: { children: React.ReactNode }) {
  return (
    <Suspense fallback={<main>{children}</main>}>
      <PathAwareChrome>{children}</PathAwareChrome>
    </Suspense>
  );
}

function PathAwareChrome({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const showMarketingChrome =
    !["/login", "/signup", "/forgot-password", "/confirm-password", "/spaces"].includes(
      pathname,
    ) &&
    !["/workspace/", "/admin", "/staff"].some((route) => pathname.startsWith(route));

  return (
    <>
      <RouteLoading />
      {showMarketingChrome && <Navbar />}
      <main>{children}</main>
      {showMarketingChrome && <Footer />}
    </>
  );
}
