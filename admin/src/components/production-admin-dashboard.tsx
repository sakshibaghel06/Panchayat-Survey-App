"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { getSupabaseClient, isSupabaseConfigured } from "@/lib/supabase";

export function ProductionAdminDashboard() {
  const router = useRouter();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [metrics, setMetrics] = useState({ panchayats: 0, active: 0, surveys: 0, today: 0 });

  useEffect(() => {
    async function load() {
      if (!isSupabaseConfigured) {
        setError("Supabase is not configured.");
        setLoading(false);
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
      if (!profile || !["admin", "super_admin"].includes(profile.role)) {
        await supabase.auth.signOut();
        router.replace("/admin/login");
        return;
      }
      const [panchayats, active, surveys] = await Promise.all([
        supabase.from("panchayats").select("id", { count: "exact", head: true }),
        supabase.from("panchayats").select("id", { count: "exact", head: true }).eq("is_active", true),
        supabase.from("surveys").select("id", { count: "exact", head: true }).eq("sync_status", "uploaded"),
      ]);
      const today = new Date();
      today.setHours(0, 0, 0, 0);
      const todaySurveys = await supabase
        .from("surveys")
        .select("id", { count: "exact", head: true })
        .gte("finished_at", today.toISOString())
        .eq("sync_status", "uploaded");
      setMetrics({
        panchayats: panchayats.count ?? 0,
        active: active.count ?? 0,
        surveys: surveys.count ?? 0,
        today: todaySurveys.count ?? 0,
      });
      setLoading(false);
    }
    void load().catch((caught) => {
      setError(caught instanceof Error ? caught.message : "Could not load the dashboard.");
      setLoading(false);
    });
  }, [router]);

  async function logout() {
    await getSupabaseClient().auth.signOut();
    router.replace("/admin/login");
  }

  if (loading) return <main className="loading-screen"><span className="loading-spinner" /><p>Loading administration...</p></main>;
  return (
    <main style={{ minHeight: "100vh", background: "var(--canvas)", padding: 20 }}>
      <header style={{ maxWidth: 1100, margin: "0 auto", display: "flex", justifyContent: "space-between", alignItems: "center" }}>
        <h1>Admin dashboard</h1><button className="button button-quiet" onClick={logout}>Logout</button>
      </header>
      {error ? <p role="alert" style={{ color: "var(--red)", maxWidth: 1100, margin: "12px auto" }}>{error}</p> : null}
      <section style={{ maxWidth: 1100, margin: "24px auto", display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(180px,1fr))", gap: 12 }}>
        {[["Panchayats", metrics.panchayats], ["Active", metrics.active], ["Completed surveys", metrics.surveys], ["Completed today", metrics.today]].map(([label, value]) => (
          <article key={String(label)} style={{ background: "white", borderRadius: 14, border: "1px solid var(--line)", padding: 20 }}><p>{label}</p><strong style={{ fontSize: 34, color: "var(--green)" }}>{value}</strong></article>
        ))}
      </section>
      <nav style={{ maxWidth: 1100, margin: "0 auto", display: "flex", flexWrap: "wrap", gap: 8 }}>
        <a className="button button-secondary" href="/admin/panchayats">Panchayats</a>
        <a className="button button-secondary" href="/admin/questions">Questions</a>
        <a className="button button-secondary" href="/admin/surveys">Survey results</a>
        <a className="button button-secondary" href="/admin/map">Location map</a>
        <a className="button button-secondary" href="/admin/recordings">Audio recordings</a>
        <a className="button button-secondary" href="/admin/export">CSV export</a>
        <a className="button button-secondary" href="/admin/settings">Settings</a>
      </nav>
    </main>
  );
}
