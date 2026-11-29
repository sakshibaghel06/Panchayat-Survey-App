"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { getSupabaseClient, isSupabaseConfigured } from "@/lib/supabase";
import { getPendingSurveys, removePendingSurvey, type PendingBrowserSurvey } from "@/lib/browser-offline";

export function ProductionDashboard() {
  const router = useRouter();
  const [name, setName] = useState("Panchayat");
  const [count, setCount] = useState(0);
  const [pending, setPending] = useState(0);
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
    const supabase = getSupabaseClient();
    const { data: session } = await supabase.auth.getSession();
    if (!session.session) {
      router.replace("/login");
      return;
    }
    const { data: profile } = await supabase
      .from("profiles")
      .select("role,panchayat_id")
      .eq("id", session.session.user.id)
      .single();
    if (!profile || profile.role !== "panchayat") {
      await supabase.auth.signOut();
      router.replace("/login");
      return;
    }
    const { data: panchayat } = await supabase
      .from("panchayats")
      .select("name,is_active")
      .eq("id", profile.panchayat_id)
      .single();
    if (!panchayat?.is_active) {
      await supabase.auth.signOut();
      router.replace("/login");
      return;
    }
    setName(panchayat.name);
    const { count: total } = await supabase
      .from("surveys")
      .select("id", { count: "exact", head: true })
      .eq("panchayat_id", profile.panchayat_id)
      .eq("sync_status", "uploaded");
    setCount(total ?? 0);
    const local = (await getPendingSurveys()).filter((item) => item.panchayat_id === profile.panchayat_id);
    setPending(local.length);
  }, [router]);

  const syncPending = useCallback(async () => {
    if (!navigator.onLine) {
      setStatus("Offline");
      return;
    }
    setStatus("Syncing...");
    const supabase = getSupabaseClient();
    const { data: session } = await supabase.auth.getSession();
    const { data: profile } = session.session
      ? await supabase.from("profiles").select("panchayat_id").eq("id", session.session.user.id).single()
      : { data: null };
    const local = (await getPendingSurveys()).filter((item) =>
      !profile?.panchayat_id || item.panchayat_id === profile.panchayat_id
    );
    let uploaded = 0;
    for (const survey of local) {
      try {
        if (await syncSurvey(survey)) uploaded += 1;
      } catch (caught) {
        console.error("Pending survey synchronization failed:", caught);
      }
    }
    await load();
    setStatus(uploaded ? `${uploaded} survey(s) synchronized` : "Up to date");
  }, [load, syncSurvey]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void load();
      void syncPending();
    }, 0);
    const handler = () => { if (navigator.onLine) void syncPending(); };
    window.addEventListener("online", handler);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("online", handler);
    };
  }, [load, syncPending]);

  async function logout() {
    await getSupabaseClient().auth.signOut();
    router.replace("/login");
  }

  return (
    <main className="worker-page">
      <header className="worker-header">
        <div className="worker-brand"><span className="brand-symbol">P</span><span><b>Panchayat Survey Portal</b><small>{name}</small></span></div>
        <button className="button button-secondary" onClick={logout}>Logout</button>
      </header>
      <section className="worker-content">
        <div className="worker-heading"><div><p className="eyebrow">WELCOME</p><h1>{name}</h1></div><span className={`status-badge ${navigator.onLine ? "status-success" : "status-danger"}`}>{navigator.onLine ? "Online" : "Offline"}</span></div>
        {error ? <p className="notice notice-error" role="alert">{error}</p> : null}
        <div className="worker-metrics">
          <article><span>Completed surveys</span><strong>{count}</strong><small>Successfully synchronized</small></article>
          <article><span>Waiting to sync</span><strong>{pending}</strong><small>{pending ? "Saved safely on this device" : "No pending surveys"}</small></article>
        </div>
        <button className="worker-start" onClick={() => router.push("/survey/consent")}><span><b>Start new survey</b><small>Consent, GPS and recording will be confirmed first</small></span><span aria-hidden="true">→</span></button>
        <article className="worker-sync"><div><b>{status}</b><small>{navigator.onLine ? "Internet connection available" : "Reconnect to synchronize saved surveys"}</small></div>{pending > 0 ? <button className="button button-secondary" onClick={syncPending}>Retry sync</button> : null}</article>
      </section>
    </main>
  );
}
