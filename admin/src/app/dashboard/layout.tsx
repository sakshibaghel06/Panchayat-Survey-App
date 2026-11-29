"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { getSupabaseClient, isSupabaseConfigured } from "@/lib/supabase";

export default function WorkerLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  const router = useRouter();
  const [authorized, setAuthorized] = useState(false);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void (async () => {
        if (!isSupabaseConfigured) {
          router.replace("/login");
          return;
        }
        const supabase = getSupabaseClient();
        const { data: session } = await supabase.auth.getSession();
        if (!session.session) {
          router.replace("/login");
          return;
        }
        const { data: profile } = await supabase
          .from("profiles")
          .select("role")
          .eq("id", session.session.user.id)
          .single();
        if (!profile || profile.role !== "panchayat") {
          await supabase.auth.signOut();
          router.replace("/login");
          return;
        }
        setAuthorized(true);
      })();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [router]);

  if (!authorized) return <main className="loading-screen"><span className="loading-spinner" /><p>Verifying Panchayat access...</p></main>;
  return children;
}
