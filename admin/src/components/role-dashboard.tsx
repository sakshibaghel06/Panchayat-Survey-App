"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { getSupabaseClient, isSupabaseConfigured } from "@/lib/supabase";

type Role = "super_admin" | "admin" | "panchayat_admin";

type Props = {
  role: Role;
};

export function RoleDashboard({ role }: Props) {
  const router = useRouter();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [name, setName] = useState(role === "panchayat_admin" ? "Panchayat administration" : "Platform administration");
  const [metrics, setMetrics] = useState({
    panchayats: 0,
    activePanchayats: 0,
    operators: 0,
    surveys: 0,
    today: 0,
  });

  useEffect(() => {
    void (async () => {
      if (!isSupabaseConfigured) {
        setError("Supabase is not configured.");
        setLoading(false);
        return;
      }
      const supabase = getSupabaseClient();
      const { data: session } = await supabase.auth.getSession();
      if (!session.session) {
        router.replace(role === "super_admin" ? "/super-admin/login" : role === "admin" ? "/admin/login" : "/panchayat-admin/login");
        return;
      }
      const { data: profile } = await supabase
        .from("profiles")
        .select("role,panchayat_id")
        .eq("id", session.session.user.id)
        .single();
      if (!profile || profile.role !== role) {
        await supabase.auth.signOut();
        router.replace("/login");
        return;
      }

      let panchayatIds: string[] | null = null;
      if (role === "panchayat_admin") {
        panchayatIds = profile.panchayat_id ? [profile.panchayat_id] : [];
        if (profile.panchayat_id) {
          const { data: panchayat } = await supabase
            .from("panchayats")
            .select("name")
            .eq("id", profile.panchayat_id)
            .single();
          if (panchayat?.name) setName(panchayat.name);
        }
      } else if (role === "admin") {
        const { data: assignments } = await supabase
          .from("admin_panchayat_assignments")
          .select("panchayat_id")
          .eq("profile_id", session.session.user.id);
        panchayatIds = (assignments ?? []).map((row) => row.panchayat_id);
      }

      let panchayatQuery = supabase.from("panchayats").select("id,is_active", { count: "exact" });
      if (panchayatIds !== null) panchayatQuery = panchayatQuery.in("id", panchayatIds);
      const { data: panchayats, count: panchayatCount, error: panchayatError } = await panchayatQuery;
      if (panchayatError) throw panchayatError;

      let operatorQuery = supabase
        .from("profiles")
        .select("id", { count: "exact", head: true })
        .eq("role", "panchayat");
      if (panchayatIds !== null) operatorQuery = operatorQuery.in("panchayat_id", panchayatIds);
      const { count: operatorCount, error: operatorError } = await operatorQuery;
      if (operatorError) throw operatorError;

      let surveyQuery = supabase
        .from("surveys")
        .select("id,finished_at", { count: "exact" })
        .eq("sync_status", "uploaded");
      if (panchayatIds !== null) surveyQuery = surveyQuery.in("panchayat_id", panchayatIds);
      const { data: surveys, count: surveyCount, error: surveyError } = await surveyQuery;
      if (surveyError) throw surveyError;
      const today = new Date();
      today.setHours(0, 0, 0, 0);
      const todayCount = (surveys ?? []).filter((survey) => survey.finished_at && new Date(survey.finished_at) >= today).length;

      setMetrics({
        panchayats: panchayatCount ?? panchayats?.length ?? 0,
        activePanchayats: (panchayats ?? []).filter((row) => row.is_active).length,
        operators: operatorCount ?? 0,
        surveys: surveyCount ?? surveys?.length ?? 0,
        today: todayCount,
      });
      setLoading(false);
    })().catch((caught) => {
      setError(caught instanceof Error ? caught.message : "Could not load the dashboard.");
      setLoading(false);
    });
  }, [role, router]);

  async function logout() {
    await getSupabaseClient().auth.signOut();
    router.replace(role === "super_admin" ? "/super-admin/login" : role === "admin" ? "/admin/login" : "/panchayat-admin/login");
  }

  if (loading) return <main className="loading-screen"><span className="loading-spinner" /><p>Loading dashboard...</p></main>;
  return (
    <main style={{ minHeight: "100vh", background: "var(--canvas)", padding: 24 }}>
      <section style={{ maxWidth: 1100, margin: "0 auto" }}>
        <header style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 16 }}>
          <div><p className="eyebrow">{role === "super_admin" ? "PLATFORM ADMINISTRATION" : role === "admin" ? "ADMINISTRATION" : "PANCHAYAT ADMINISTRATION"}</p><h1>{name}</h1></div>
          <button className="button button-secondary" onClick={logout}>Logout</button>
        </header>
        {error ? <p className="notice notice-error" role="alert">{error}</p> : null}
        <div className="metric-grid" style={{ marginTop: 24 }}>
          {[
            ["Panchayats", metrics.panchayats],
            ["Active Panchayats", metrics.activePanchayats],
            ["Survey Operators", metrics.operators],
            ["Submitted Surveys", metrics.surveys],
            ["Surveys Today", metrics.today],
          ].map(([label, value]) => (
            <article className="metric-card" key={String(label)}><span className="metric-label">{label}</span><strong className="metric-value">{value}</strong></article>
          ))}
        </div>
        <nav style={{ display: "flex", flexWrap: "wrap", gap: 8, marginTop: 18 }}>
          <a className="button button-secondary" href="/admin/panchayats">Panchayats</a>
          <a className="button button-secondary" href="/admin/questions">Questions</a>
          <a className="button button-secondary" href="/admin/surveys">Survey Results</a>
          <a className="button button-secondary" href="/admin/map">Location Map</a>
          <a className="button button-secondary" href="/admin/recordings">Audio Recordings</a>
          <a className="button button-secondary" href="/admin/export">Reports and Export</a>
        </nav>
      </section>
    </main>
  );
}
