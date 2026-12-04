"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { getSupabaseClient, isSupabaseConfigured } from "@/lib/supabase";
import { Building2, Activity, ClipboardCheck, CalendarDays } from "lucide-react";
import { ProductionShell } from "@/components/production-shell";
import { EmptyState, Notice, PageHeading } from "@/components/ui";
import { getProductionIdentity } from "@/lib/production-session";
import { dashboardPathForRole } from "@/lib/application-roles";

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
      const identityResult = await getProductionIdentity();
      if (identityResult.status !== "ready") {
        router.replace("/admin/login");
        return;
      }
      if (identityResult.identity.role !== "super_admin") {
        router.replace(dashboardPathForRole(identityResult.identity.role));
        return;
      }
      const supabase = getSupabaseClient();
      const [panchayats, active, surveys] = await Promise.all([
        supabase.from("panchayats").select("id", { count: "exact", head: true }),
        supabase.from("panchayats").select("id", { count: "exact", head: true }).eq("is_active", true),
        supabase.from("surveys").select("id", { count: "exact", head: true }).eq("sync_status", "uploaded"),
      ]);
      const today = new Date();
      today.setHours(0, 0, 0, 0);
      const tomorrow = new Date(today);
      tomorrow.setDate(tomorrow.getDate() + 1);
      const todaySurveys = await supabase
        .from("surveys")
        .select("id", { count: "exact", head: true })
        .gte("finished_at", today.toISOString())
        .lt("finished_at", tomorrow.toISOString())
        .eq("sync_status", "uploaded");
      const failedResult = [panchayats, active, surveys, todaySurveys].find((result) => result.error);
      if (failedResult?.error) throw failedResult.error;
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

  if (loading) return <main className="loading-screen"><span className="loading-spinner" /><p>Loading administration...</p></main>;
  return (
    <ProductionShell role="super_admin" title="Overview">
      <PageHeading eyebrow="PROGRAM OVERVIEW" title="Administration" description="Monitor Panchayat operations and completed survey activity." />
      {error ? <Notice kind="error" onDismiss={() => setError("")}>{error}</Notice> : null}
      <section className="production-metrics">
        {[
          { label: "Panchayats", value: metrics.panchayats, icon: Building2, tone: "blue" },
          { label: "Active Panchayats", value: metrics.active, icon: Activity, tone: "teal" },
          { label: "Completed surveys", value: metrics.surveys, icon: ClipboardCheck, tone: "green" },
          { label: "Completed today", value: metrics.today, icon: CalendarDays, tone: "amber" },
        ].map(({ label, value, icon: Icon, tone }) => (
          <article className="production-metric-card" key={label}>
            <div className={`production-metric-icon production-metric-icon-${tone}`}><Icon size={19} /></div>
            <div><span>{label}</span><strong>{value}</strong></div>
          </article>
        ))}
      </section>
      <section className="production-panel">
        <div className="production-panel-heading"><div><p className="eyebrow">WORKSPACE</p><h2>Program operations</h2></div></div>
        {metrics.surveys === 0 ? <EmptyState title="No completed surveys yet" description="Survey submissions will appear here once field operators synchronize them." action={<a className="button button-secondary" href="/admin/surveys">View survey results</a>} /> : (
          <div className="production-overview-empty"><strong>{metrics.surveys}</strong><span>completed survey submissions</span><a className="button button-primary" href="/admin/surveys">View survey results</a></div>
        )}
      </section>
    </ProductionShell>
  );
}
