"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { getSupabaseBrowserClient } from "@/lib/supabase";

export default function LegacySpacesRoute() {
  const router = useRouter();
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    async function redirectToDashboard() {
      const supabase = getSupabaseBrowserClient();
      const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
      if (sessionError) throw sessionError;
      if (!sessionData.session) {
        router.replace("/login");
        return;
      }

      const { data: userData, error: userError } = await supabase.auth.getUser();
      if (userError) {
        if (userError.name === "AuthSessionMissingError") {
          router.replace("/login");
          return;
        }
        throw userError;
      }
      if (!userData.user) {
        router.replace("/login");
        return;
      }

      const { data: staff, error: staffError } = await supabase
        .from("staff_profiles")
        .select("role_tier, status")
        .eq("id", userData.user.id)
        .maybeSingle();
      if (staffError) throw staffError;
      if (!staff || staff.status !== "active") {
        router.replace("/spaces");
        return;
      }
      router.replace(staff.role_tier === "admin" ? "/admin/spaces" : "/staff/spaces");
    }

    void redirectToDashboard().catch((cause: unknown) => {
      if (active) setError(cause instanceof Error ? cause.message : "Unable to open the spaces workspace.");
    });
    return () => { active = false; };
  }, [router]);

  return (
    <div className="grid min-h-screen place-items-center bg-cream p-6 text-sm text-neutral-600">
      {error || "Opening your workspace…"}
    </div>
  );
}
