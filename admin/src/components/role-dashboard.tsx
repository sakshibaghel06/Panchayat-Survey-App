"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { getSupabaseClient, isSupabaseConfigured } from "@/lib/supabase";
import { Building2, ClipboardCheck, UsersRound, CalendarDays, Activity, ClipboardList } from "lucide-react";
import { ProductionShell } from "@/components/production-shell";
import { PageHeading, EmptyState, Notice } from "@/components/ui";
import { getProductionIdentity, signOutProductionSession } from "@/lib/production-session";
import { dashboardPathForRole, loginPathForRole, type ApplicationRole } from "@/lib/application-roles";
import { ProductionRouteGuard } from "@/components/production-route-guard";

type Role = Extract<ApplicationRole, "super_admin" | "panchayat_admin">;

const SUPER_ADMIN_ROLES = ["super_admin"] as const;
const PANCHAYAT_ADMIN_ROLES = ["panchayat_admin"] as const;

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
      const identityResult = await getProductionIdentity();
      if (identityResult.status !== "ready") {
        await signOutProductionSession("local");
        router.replace(loginPathForRole(role));
        return;
      }
      if (identityResult.identity.role !== role) {
        router.replace(dashboardPathForRole(identityResult.identity.role));
        return;
      }

      const supabase = getSupabaseClient();

      let panchayatIds: string[] | null = null;
      if (role === "panchayat_admin") {
        panchayatIds = identityResult.identity.panchayatId ? [identityResult.identity.panchayatId] : [];
        if (identityResult.identity.panchayatId) {
          const { data: panchayat, error: nameError } = await supabase
            .from("panchayats")
            .select("name")
            .eq("id", identityResult.identity.panchayatId)
            .single();
          if (nameError) throw nameError;
          if (panchayat?.name) setName(panchayat.name);
        }
      }

      let panchayatQuery = supabase.from("panchayats").select("id", { count: "exact", head: true });
      let activePanchayatQuery = supabase.from("panchayats").select("id", { count: "exact", head: true }).eq("is_active", true);
      let operatorQuery = supabase
        .from("profiles")
        .select("id", { count: "exact", head: true })
        .eq("role", "panchayat");
      let surveyQuery = supabase
        .from("surveys")
        .select("id", { count: "exact", head: true })
        .eq("sync_status", "uploaded");
      const today = new Date();
      today.setHours(0, 0, 0, 0);
      const tomorrow = new Date(today);
      tomorrow.setDate(tomorrow.getDate() + 1);
      let todayQuery = supabase
        .from("surveys")
        .select("id", { count: "exact", head: true })
        .eq("sync_status", "uploaded")
        .gte("finished_at", today.toISOString())
        .lt("finished_at", tomorrow.toISOString());
      if (panchayatIds !== null) {
        panchayatQuery = panchayatQuery.in("id", panchayatIds);
        activePanchayatQuery = activePanchayatQuery.in("id", panchayatIds);
        operatorQuery = operatorQuery.in("panchayat_id", panchayatIds);
        surveyQuery = surveyQuery.in("panchayat_id", panchayatIds);
        todayQuery = todayQuery.in("panchayat_id", panchayatIds);
      }

      const [panchayatResult, activePanchayatResult, operatorResult, surveyResult, todayResult] = await Promise.all([
        panchayatQuery,
        activePanchayatQuery,
        operatorQuery,
        surveyQuery,
        todayQuery,
      ]);
      const failedResult = [panchayatResult, activePanchayatResult, operatorResult, surveyResult, todayResult]
        .find((result) => result.error);
      if (failedResult?.error) throw failedResult.error;

      setMetrics({
        panchayats: panchayatResult.count ?? 0,
        activePanchayats: activePanchayatResult.count ?? 0,
        operators: operatorResult.count ?? 0,
        surveys: surveyResult.count ?? 0,
        today: todayResult.count ?? 0,
      });
      setLoading(false);
    })().catch((caught) => {
      setError(caught instanceof Error ? caught.message : "Could not load the dashboard.");
      setLoading(false);
    });
  }, [role, router]);

  if (loading) return <main className="loading-screen"><span className="loading-spinner" /><p>Loading dashboard...</p></main>;
  const allowedRoles = role === "super_admin" ? SUPER_ADMIN_ROLES : PANCHAYAT_ADMIN_ROLES;
  return (
    <ProductionRouteGuard
      allowedRoles={allowedRoles}
      loginPath={loginPathForRole(role)}
    >
      <ProductionShell role={role} title="Overview">
        <PageHeading eyebrow={role === "super_admin" ? "PROGRAM OVERVIEW" : "PANCHAYAT OVERVIEW"} title={name} description={role === "super_admin" ? "Monitor survey operations across the complete program." : "Monitor survey activity and field operations for your assigned Panchayat."} />
        {error ? <Notice kind="error" onDismiss={() => setError("")}>{error}</Notice> : null}
        <section className="production-metrics" aria-label="Dashboard summary">
          {[
            { label: "Panchayats", value: metrics.panchayats, icon: Building2, tone: "blue" },
            { label: "Active Panchayats", value: metrics.activePanchayats, icon: Activity, tone: "teal" },
            { label: "Survey Operators", value: metrics.operators, icon: UsersRound, tone: "violet" },
            { label: "Submitted Surveys", value: metrics.surveys, icon: ClipboardCheck, tone: "green" },
            { label: "Surveys Today", value: metrics.today, icon: CalendarDays, tone: "amber" },
          ].map(({ label, value, icon: Icon, tone }) => (
            <article className="production-metric-card" key={label}>
              <div className={`production-metric-icon production-metric-icon-${tone}`}><Icon size={19} /></div>
              <div><span>{label}</span><strong>{value}</strong></div>
            </article>
          ))}
        </section>
        <section className="production-dashboard-grid">
          <article className="production-panel">
            <div className="production-panel-heading"><div><p className="eyebrow">FIELD OPERATIONS</p><h2>Survey overview</h2></div></div>
            {metrics.surveys > 0 ? (
              <div className="production-overview-empty">
                <strong>{metrics.surveys}</strong>
                <span>submitted surveys are visible to this workspace</span>
                <a className="button button-primary" href="/admin/surveys">View survey results</a>
              </div>
            ) : <EmptyState title="No survey submissions yet" description="Completed surveys will appear here and in the survey results module." />}
          </article>
          <article className="production-panel">
            <div className="production-panel-heading"><div><p className="eyebrow">QUICK ACTIONS</p><h2>Continue working</h2></div></div>
            <div className="production-action-list">
              <a href="/admin/panchayats"><Building2 size={17} /><span><b>{role === "super_admin" ? "Panchayat management" : "Field team"}</b><small>{role === "super_admin" ? "Review Panchayats and accounts" : "Manage Survey Operators in your Panchayat"}</small></span></a>
              {role === "super_admin" ? (
                <a href="/admin/questions"><ClipboardCheck size={17} /><span><b>Question library</b><small>Manage active survey questions</small></span></a>
              ) : null}
              <a href="/admin/surveys"><ClipboardList size={17} /><span><b>Survey results</b><small>Review submissions and answers</small></span></a>
            </div>
          </article>
        </section>
      </ProductionShell>
    </ProductionRouteGuard>
  );
}
