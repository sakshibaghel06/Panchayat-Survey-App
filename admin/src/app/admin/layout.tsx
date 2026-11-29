"use client";

import { useEffect, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { getSupabaseClient, isSupabaseConfigured } from "@/lib/supabase";

export default function AdminLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  const pathname = usePathname();
  const router = useRouter();
  const [authorized, setAuthorized] = useState(pathname === "/admin/login");

  useEffect(() => {
    if (pathname === "/admin/login") {
      return;
    }
    const timer = window.setTimeout(() => {
      void (async () => {
        if (!isSupabaseConfigured) {
          router.replace("/admin/login");
          return;
        }
        const supabase = getSupabaseClient();
        const { data: session } = await supabase.auth.getSession();
        if (!session.session) {
          router.replace("/admin/login");
          return;
        }
        const { data: profile } = await supabase
          .from("profiles")
          .select("role")
          .eq("id", session.session.user.id)
          .single();
        if (!profile || !["super_admin", "admin", "panchayat_admin"].includes(profile.role)) {
          await supabase.auth.signOut();
          router.replace("/admin/login");
          return;
        }
        setAuthorized(true);
      })();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [pathname, router]);

  if (!authorized) return <main className="loading-screen"><span className="loading-spinner" /><p>Verifying administrator access...</p></main>;
  if (pathname === "/admin/login") return children;
  return (
    <div className="admin-shell">
      <aside className="admin-sidebar">
        <div className="sidebar-brand"><span className="brand-symbol">P</span><span><b>Panchayat Survey</b><small>Administration</small></span></div>
        <nav className="sidebar-nav" aria-label="Administration">
          <a className="sidebar-link" href="/admin/dashboard">Overview</a>
          <a className="sidebar-link" href="/admin/panchayats">Panchayat accounts</a>
          <a className="sidebar-link" href="/admin/questions">Survey questions</a>
          <a className="sidebar-link" href="/admin/surveys">Survey results</a>
          <a className="sidebar-link" href="/admin/map">Location map</a>
          <a className="sidebar-link" href="/admin/recordings">Voice recordings</a>
          <a className="sidebar-link" href="/admin/export">Reports and export</a>
          <a className="sidebar-link" href="/admin/settings">Settings</a>
        </nav>
      </aside>
      <main className="admin-main">{children}</main>
    </div>
  );
}
