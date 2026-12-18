"use client";

import { usePathname } from "next/navigation";
import Footer from "@/components/Footer";
import Navbar from "@/components/Navbar";

export default function SiteChrome({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const showMarketingChrome =
    !["/login", "/signup", "/forgot-password", "/confirm-password"].includes(
      pathname,
    ) && !pathname.startsWith("/workspace/");

  return (
    <>
      {showMarketingChrome && <Navbar />}
      <main>{children}</main>
      {showMarketingChrome && <Footer />}
    </>
  );
}
