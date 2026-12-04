"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { getSupabaseClient, isSupabaseConfigured } from "@/lib/supabase";
import { getPendingSurveys, removePendingSurvey, type PendingBrowserSurvey } from "@/lib/browser-offline";
import { ClipboardCheck, RefreshCw, Signal, SignalLow } from "lucide-react";
import { ProductionShell } from "@/components/production-shell";
import { PageHeading, Notice } from "@/components/ui";
import { getProductionIdentity, signOutProductionSession } from "@/lib/production-session";
import { dashboardPathForRole } from "@/lib/application-roles";

type RecentSurvey = {
  id: string;
  finished_at: string | null;
  sync_status: string;
};

export function ProductionDashboard() {
  const router = useRouter();
  const [name, setName] = useState("Panchayat");
  const [count, setCount] = useState(0);
  const [pending, setPending] = useState(0);
  const [recentSurveys, setRecentSurveys] = useState<RecentSurvey[]>([]);
  const [unscopedPending, setUnscopedPending] = useState(0);
  const [staleAssignmentPending, setStaleAssignmentPending] = useState(0);
  const [status, setStatus] = useState("Checking connection...");
  const [error, setError] = useState("");

  const syncSurvey = useCallback(async (survey: PendingBrowserSurvey): Promise<boolean> => {
    if (!isSupabaseConfigured) return false;
    const supabase = getSupabaseClient();
    let audioPath: string | null = null;
    if (survey.audio_blob) {
      audioPath = `${survey.panchayat_id}/${survey.client_submission_id}.${survey.audio_mime.includes("mp4") ? "m4a" : "webm"}`;
      const { error: uploadError } = await supabase.storage
        .from("survey-audio")
        .upload(audioPath, survey.audio_blob, { contentType: survey.audio_mime, upsert: false });
      if (uploadError && !uploadError.message.toLowerCase().includes("already exists")) throw uploadError;
    }
    const { error } = await supabase.rpc("submit_survey", {
      p_survey_id: survey.client_submission_id,
      p_started_at: survey.started_at,
      p_finished_at: survey.finished_at,
      p_latitude: survey.latitude,
      p_longitude: survey.longitude,
      p_accuracy_m: survey.accuracy_m,
      p_audio_path: audioPath,
      p_client_submission_id: survey.client_submission_id,
      p_answers: survey.answers,
      p_consent_at: survey.consented_at,
      p_recording_interrupted: survey.recording_interrupted ?? false,
      p_location_consented_at: survey.location_consented_at
        ?? (survey.latitude !== null || survey.longitude !== null || survey.accuracy_m !== null ? survey.consented_at : null),
      p_audio_consented_at: survey.audio_consented_at ?? (audioPath ? survey.consented_at : null),
    });
    if (error) throw error;
    await removePendingSurvey(survey.client_submission_id);
    return true;
  }, []);

  const load = useCallback(async () => {
    if (!isSupabaseConfigured) {
      setError("Supabase is not configured.");
      return;
    }
    const identityResult = await getProductionIdentity();
    if (identityResult.status !== "ready") {
      await signOutProductionSession("local");
      router.replace("/login");
      return;
    }
    if (identityResult.identity.role !== "survey_operator") {
      router.replace(dashboardPathForRole(identityResult.identity.role));
      return;
    }
    const panchayatId = identityResult.identity.panchayatId;
    if (!panchayatId) {
      setError("This Survey Operator account has no assigned Panchayat.");
      return;
    }
    const supabase = getSupabaseClient();
    const { data: panchayat } = await supabase
      .from("panchayats")
      .select("name,is_active")
      .eq("id", panchayatId)
      .single();
    if (!panchayat?.is_active) {
      await signOutProductionSession("local");
      router.replace("/login");
      return;
    }
    setName(panchayat.name);
    const { count: total, error: surveyError } = await supabase
      .from("surveys")
      .select("id", { count: "exact", head: true })
      .eq("panchayat_id", panchayatId)
      .eq("sync_status", "uploaded");
    if (surveyError) throw surveyError;
    setCount(total ?? 0);
    const { data: recent, error: recentError } = await supabase
      .from("surveys")
      .select("id,finished_at,sync_status")
      .order("finished_at", { ascending: false, nullsFirst: false })
      .limit(10);
    if (recentError) throw recentError;
    setRecentSurveys((recent ?? []) as RecentSurvey[]);
    const savedSurveys = await getPendingSurveys();
    const local = savedSurveys.filter((item) =>
      item.panchayat_id === panchayatId
      && item.owner_user_id === identityResult.identity.user.id
    );
    setPending(local.length);
    setUnscopedPending(savedSurveys.filter((item) =>
      item.panchayat_id === panchayatId && !item.owner_user_id
    ).length);
    setStaleAssignmentPending(savedSurveys.filter((item) =>
      item.owner_user_id === identityResult.identity.user.id && item.panchayat_id !== panchayatId
    ).length);
  }, [router]);

  const syncPending = useCallback(async () => {
    if (!navigator.onLine) {
      setStatus("Offline");
      return;
    }
    setError("");
    try {
      const identityResult = await getProductionIdentity();
      if (identityResult.status !== "ready") {
        await signOutProductionSession("local");
        router.replace("/login");
        return;
      }
      if (identityResult.identity.role !== "survey_operator") {
        router.replace(dashboardPathForRole(identityResult.identity.role));
        return;
      }
      const panchayatId = identityResult.identity.panchayatId;
      if (!panchayatId) throw new Error("This Survey Operator account has no assigned Panchayat.");
      setStatus("Syncing...");
      const savedSurveys = await getPendingSurveys();
      const local = savedSurveys.filter((item) =>
        item.panchayat_id === panchayatId
        && item.owner_user_id === identityResult.identity.user.id
      );
      setUnscopedPending(savedSurveys.filter((item) =>
        item.panchayat_id === panchayatId && !item.owner_user_id
      ).length);
      setStaleAssignmentPending(savedSurveys.filter((item) =>
        item.owner_user_id === identityResult.identity.user.id && item.panchayat_id !== panchayatId
      ).length);
      let uploaded = 0;
      let failed = 0;
      for (const survey of local) {
        try {
          if (await syncSurvey(survey)) uploaded += 1;
        } catch (caught) {
          failed += 1;
          console.error("Pending survey synchronization failed:", caught);
        }
      }
      await load();
      if (failed > 0) {
        setStatus(uploaded
          ? `${uploaded} synchronized; ${failed} still pending`
          : `${failed} survey(s) still pending`);
        setError("One or more saved surveys could not be synchronized. They remain stored on this device; check your connection and try again.");
      } else {
        setStatus(uploaded ? `${uploaded} survey(s) synchronized` : "Up to date");
      }
    } catch (caught) {
      const message = caught instanceof Error ? caught.message : "Could not synchronize pending surveys.";
      setError(message);
      setStatus("Sync failed");
    }
  }, [load, router, syncSurvey]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void load().catch((caught: unknown) => {
        setError(caught instanceof Error ? caught.message : "Could not load the survey workspace.");
      });
      void syncPending();
    }, 0);
    const handler = () => { if (navigator.onLine) void syncPending(); };
    window.addEventListener("online", handler);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("online", handler);
    };
  }, [load, syncPending]);

  return (
    <ProductionShell role="survey_operator" title="Home">
      <PageHeading eyebrow="FIELD WORKSPACE" title={name} description="Collect surveys and keep your completed work synchronized." />
      {error ? <Notice kind="error" onDismiss={() => setError("")}>{error}</Notice> : null}
      {unscopedPending > 0 ? (
        <p className="premium-auth-warning" role="status">
          {unscopedPending} saved submission(s) on this device predate account ownership checks and are paused to avoid syncing them as another operator. Contact your administrator; these local records have not been deleted.
        </p>
      ) : null}
      {staleAssignmentPending > 0 ? (
        <p className="premium-auth-warning" role="status">
          {staleAssignmentPending} saved submission(s) belong to a previous Panchayat assignment and are paused. Contact your administrator; these local records have not been deleted.
        </p>
      ) : null}
      <section className="production-metrics production-operator-metrics">
        <article className="production-metric-card">
          <div className="production-metric-icon production-metric-icon-green"><ClipboardCheck size={20} /></div>
          <div><span>Completed surveys</span><strong>{count}</strong></div>
        </article>
        <article className="production-metric-card">
          <div className="production-metric-icon production-metric-icon-amber"><RefreshCw size={20} /></div>
          <div><span>Waiting to sync</span><strong>{pending}</strong></div>
        </article>
      </section>
      <a className="production-start-survey" href="/survey/consent">
        <span className="production-start-icon"><ClipboardCheck size={25} /></span>
        <span><b>Start new survey</b><small>Citizen consent will be confirmed before collection begins</small></span>
        <span aria-hidden="true">→</span>
      </a>
      <section className="production-panel">
        <div className="production-panel-heading">
          <div><p className="eyebrow">PANCHAYAT SUBMISSIONS</p><h2>Recent surveys</h2></div>
        </div>
        {recentSurveys.length === 0 ? (
          <div className="production-overview-empty"><span>Authorized survey submissions for your assigned Panchayat appear here after synchronization.</span></div>
        ) : (
          <div className="operator-survey-history">
            {recentSurveys.map((survey) => (
              <article className="operator-survey-history-row" key={survey.id}>
                <div><b>Survey {survey.id.slice(0, 8)}</b><small>{survey.finished_at ? new Date(survey.finished_at).toLocaleString() : "Completion time unavailable"}</small></div>
                <span className={`question-state ${survey.sync_status === "uploaded" ? "question-state-active" : "question-state-inactive"}`}>{survey.sync_status}</span>
              </article>
            ))}
          </div>
        )}
      </section>
      <article className="production-sync-card">
        <div className={`production-sync-icon ${navigator.onLine ? "production-sync-online" : "production-sync-offline"}`}>{navigator.onLine ? <Signal size={18} /> : <SignalLow size={18} />}</div>
        <div><b>{status}</b><small>{navigator.onLine ? "Internet connection available" : "Reconnect to synchronize saved surveys"}</small></div>
        {pending > 0 ? <button className="button button-secondary" onClick={syncPending}>Sync now</button> : null}
      </article>
    </ProductionShell>
  );
}
