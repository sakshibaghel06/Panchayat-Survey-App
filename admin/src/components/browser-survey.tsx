"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { getSupabaseClient, isSupabaseConfigured } from "@/lib/supabase";
import {
  cacheQuestions,
  getCachedQuestions,
  savePendingSurvey,
  type OfflineAnswer,
  type OfflineQuestion,
  type PendingBrowserSurvey,
} from "@/lib/browser-offline";

type Stage = "consent" | "questions" | "review" | "complete";

export function BrowserSurvey() {
  const router = useRouter();
  const [stage, setStage] = useState<Stage>("consent");
  const [consent, setConsent] = useState(false);
  const [questions, setQuestions] = useState<OfflineQuestion[]>([]);
  const [index, setIndex] = useState(0);
  const [answers, setAnswers] = useState<Record<string, OfflineAnswer>>({});
  const [location, setLocation] = useState<GeolocationPosition | null>(null);
  const [locationStatus, setLocationStatus] = useState("");
  const [recordingStatus, setRecordingStatus] = useState("");
  const startedAtRef = useRef("");
  const [consentedAt, setConsentedAt] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [offlineSaved, setOfflineSaved] = useState(false);
  const [error, setError] = useState("");
  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const recordingInterruptedRef = useRef(false);
  const submissionIdRef = useRef("");
  const recordingStartedAtRef = useRef("");

  useEffect(() => () => {
    if (recorderRef.current?.state === "recording") recorderRef.current.stop();
    streamRef.current?.getTracks().forEach((track) => track.stop());
  }, []);

  useEffect(() => {
    startedAtRef.current = new Date().toISOString();
  }, []);

  async function begin() {
    setError("");
    if (!consent) {
      setError("Citizen consent is required before GPS or audio collection.");
      return;
    }
    setConsentedAt(new Date().toISOString());
    try {
      let active: OfflineQuestion[] = [];
      if (navigator.onLine && isSupabaseConfigured) {
        const supabase = getSupabaseClient();
        const { data, error: questionError } = await supabase
          .from("questions")
          .select("id,sort_order,text,type,option_1,option_2,option_3,option_4,is_required")
          .eq("is_active", true)
          .order("sort_order");
        if (questionError) throw questionError;
        active = (data ?? []) as OfflineQuestion[];
        await cacheQuestions(active);
      } else {
        active = await getCachedQuestions();
      }
      if (!active.length) throw new Error("No active questions are available on this device.");
      setQuestions(active);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not load survey questions.");
      return;
    }

    if (!navigator.geolocation) {
      setLocationStatus("Geolocation is not supported by this browser.");
    } else {
      navigator.geolocation.getCurrentPosition(
        (position) => {
          setLocation(position);
          setLocationStatus(`Location captured (±${Math.round(position.coords.accuracy)} m).`);
        },
        (geoError) => setLocationStatus(`Location unavailable: ${geoError.message}`),
        { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 },
      );
    }

    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
      setRecordingStatus("Audio recording is not supported in this browser.");
    } else {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        streamRef.current = stream;
        const mimeType = ["audio/mp4", "audio/webm"].find((type) => MediaRecorder.isTypeSupported(type));
        const recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
        chunksRef.current = [];
        recorder.ondataavailable = (event) => {
          if (event.data.size) chunksRef.current.push(event.data);
        };
        recorder.onpause = () => {
          recordingInterruptedRef.current = true;
          setRecordingStatus("Recording paused or interrupted. Available audio will be preserved.");
        };
        recorder.onresume = () => setRecordingStatus("Recording resumed.");
        recorder.onerror = () => {
          recordingInterruptedRef.current = true;
          setRecordingStatus("Recording interrupted. Available audio may be incomplete.");
        };
        stream.getAudioTracks().forEach((track) => {
          track.onended = () => {
            recordingInterruptedRef.current = true;
            setRecordingStatus("Microphone stopped unexpectedly. Available audio may be incomplete.");
          };
        });
        recorderRef.current = recorder;
        recorder.start(1000);
        recordingStartedAtRef.current = new Date().toISOString();
        recordingInterruptedRef.current = false;
        setRecordingStatus("Recording active.");
      } catch (caught) {
        setRecordingStatus(caught instanceof Error ? `Recording unavailable: ${caught.message}` : "Recording permission denied.");
      }
    }
    setStage("questions");
  }

  function setAnswer(answer: OfflineAnswer) {
    setAnswers((current) => ({ ...current, [answer.question_id]: answer }));
  }

  function next() {
    const question = questions[index];
    const answer = answers[question.id];
    if (question.is_required !== false && (!answer || (question.type === "text" ? !answer.text_value?.trim() : answer.selected_option === null))) {
      setError("Please answer this question before continuing.");
      return;
    }
    setError("");
    if (index === questions.length - 1) setStage("review");
    else setIndex((value) => value + 1);
  }

  async function stopRecording(): Promise<{ blob: Blob | null; mime: string }> {
    const recorder = recorderRef.current;
    if (!recorder || recorder.state !== "recording") return { blob: null, mime: "" };
    await new Promise<void>((resolve) => {
      recorder.onstop = () => resolve();
      recorder.stop();
    });
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    const mime = recorder.mimeType || "audio/webm";
    const blob = chunksRef.current.length ? new Blob(chunksRef.current, { type: mime }) : null;
    return { blob, mime };
  }

  async function submit() {
    setSubmitting(true);
    setError("");
    let audio: { blob: Blob | null; mime: string } = { blob: null, mime: "" };
    try {
      audio = await stopRecording();
      const finishedAt = new Date().toISOString();
      const supabase = getSupabaseClient();
      const { data: session } = await supabase.auth.getSession();
      if (!session.session) throw new Error("Your session expired. Please sign in again.");
      const { data: profile, error: profileError } = await supabase
        .from("profiles")
        .select("panchayat_id")
        .eq("id", session.session.user.id)
        .single();
      if (profileError || !profile?.panchayat_id) throw new Error("The Panchayat account could not be verified.");

      const clientSubmissionId = submissionIdRef.current || crypto.randomUUID();
      submissionIdRef.current = clientSubmissionId;
      const pending: PendingBrowserSurvey = {
        client_submission_id: clientSubmissionId,
        panchayat_id: profile.panchayat_id,
        started_at: startedAtRef.current,
        finished_at: finishedAt,
        consented_at: consentedAt,
        recording_interrupted: recordingInterruptedRef.current,
        latitude: location?.coords.latitude ?? null,
        longitude: location?.coords.longitude ?? null,
        accuracy_m: location?.coords.accuracy ?? null,
        answers: questions.map((question) => answers[question.id]).filter(Boolean),
        audio_blob: audio.blob,
        audio_mime: audio.mime,
      };

      if (!navigator.onLine) {
        await savePendingSurvey(pending);
        setOfflineSaved(true);
        setStage("complete");
        return;
      }

      let audioPath: string | null = null;
      if (audio.blob) {
        audioPath = `${profile.panchayat_id}/${clientSubmissionId}.${audio.mime.includes("mp4") ? "m4a" : "webm"}`;
        const { error: uploadError } = await supabase.storage
          .from("survey-audio")
          .upload(audioPath, audio.blob, { contentType: audio.mime, upsert: false });
        if (uploadError) throw uploadError;
      }
      const { error: submitError } = await supabase.rpc("submit_survey", {
        p_survey_id: clientSubmissionId,
        p_started_at: startedAtRef.current,
        p_finished_at: finishedAt,
        p_latitude: pending.latitude,
        p_longitude: pending.longitude,
        p_accuracy_m: pending.accuracy_m,
        p_audio_path: audioPath,
        p_client_submission_id: clientSubmissionId,
        p_answers: pending.answers,
        p_consent_at: consentedAt,
        p_recording_interrupted: recordingInterruptedRef.current,
      });
      if (submitError) throw submitError;
      setOfflineSaved(false);
      setStage("complete");
    } catch (caught) {
      console.error("Survey submission failed; retaining local copy:", caught);
      setError(caught instanceof Error ? caught.message : "The survey could not be submitted.");
      try {
        if (!isSupabaseConfigured) throw caught;
        const supabase = getSupabaseClient();
        const { data: session } = await supabase.auth.getSession();
        if (!session.session) throw caught;
        const { data: profile } = await supabase.from("profiles").select("panchayat_id").eq("id", session.session.user.id).single();
        if (!profile?.panchayat_id) throw caught;
        const pending: PendingBrowserSurvey = {
          client_submission_id: submissionIdRef.current || crypto.randomUUID(),
          panchayat_id: profile.panchayat_id,
          started_at: startedAtRef.current,
          finished_at: new Date().toISOString(),
          consented_at: consentedAt,
          recording_interrupted: recordingInterruptedRef.current,
          latitude: location?.coords.latitude ?? null,
          longitude: location?.coords.longitude ?? null,
          accuracy_m: location?.coords.accuracy ?? null,
          answers: questions.map((question) => answers[question.id]).filter(Boolean),
          audio_blob: audio.blob,
          audio_mime: audio.mime,
        };
        await savePendingSurvey(pending);
        setOfflineSaved(true);
        setStage("complete");
      } catch (storageError) {
        console.error("Could not preserve survey locally:", storageError);
      }
    } finally {
      setSubmitting(false);
    }
  }

  if (stage === "complete") {
    return (
      <main style={{ minHeight: "100vh", display: "grid", placeItems: "center", padding: 24, textAlign: "center", background: "var(--canvas)" }}>
        <section><h1>{offlineSaved ? "Survey saved offline" : "Survey submitted"}</h1><p>{offlineSaved ? "It will synchronize automatically when the connection returns." : "The survey and authorized recordings were submitted."}</p><button className="button button-primary" onClick={() => router.replace("/dashboard")}>Return to dashboard</button></section>
      </main>
    );
  }

  if (stage === "consent") {
    return (
      <main style={{ minHeight: "100vh", padding: 24, background: "var(--canvas)" }}>
        <button className="button button-quiet" onClick={() => router.back()}>Cancel</button>
        <section style={{ maxWidth: 620, margin: "40px auto", background: "white", borderRadius: 16, padding: 24 }}>
          <p className="eyebrow">CITIZEN CONSENT</p><h1>Survey consent</h1>
          <p>The survey is conducted for Panchayat planning and service improvement. It captures your answers, one-time GPS location, and a continuous voice recording after permission is granted.</p>
          <label className="check-option"><input type="checkbox" checked={consent} onChange={(event) => setConsent(event.target.checked)} /><span><b>I consent to this survey</b><small>Including GPS collection and voice recording.</small></span></label>
          {error ? <p role="alert" style={{ color: "var(--red)" }}>{error}</p> : null}
          <button className="button button-primary button-full" style={{ marginTop: 20 }} onClick={begin}>Give consent and continue</button>
        </section>
      </main>
    );
  }

  if (stage === "review") {
    return (
      <main style={{ minHeight: "100vh", padding: 20, background: "var(--canvas)" }}>
        <section style={{ maxWidth: 680, margin: "0 auto" }}>
          <h1>Review survey</h1>
          {questions.map((question, questionIndex) => {
            const answer = answers[question.id];
            const label = answer?.selected_option ? question[`option_${answer.selected_option}` as "option_1" | "option_2" | "option_3" | "option_4"] : answer?.text_value;
            return <article key={question.id} style={{ background: "white", borderRadius: 12, padding: 16, marginTop: 12 }}><b>Question {questionIndex + 1}</b><p>{question.text}</p><strong>{label}</strong></article>;
          })}
          {error ? <p role="alert" style={{ color: "var(--red)" }}>{error}</p> : null}
          <button className="button button-primary button-full" style={{ marginTop: 16 }} disabled={submitting} onClick={submit}>{submitting ? "Submitting..." : "Confirm and submit"}</button>
        </section>
      </main>
    );
  }

  const question = questions[index];
  if (!question) return null;
  const answer = answers[question.id];
  return (
    <main style={{ minHeight: "100vh", padding: 20, background: "var(--canvas)" }}>
      <section style={{ maxWidth: 680, margin: "0 auto" }}>
        <p className="eyebrow">Question {index + 1} of {questions.length}</p>
        <div style={{ height: 7, background: "var(--line)", borderRadius: 99 }}><div style={{ height: 7, width: `${((index + 1) / questions.length) * 100}%`, background: "var(--green)", borderRadius: 99 }} /></div>
        <h1 style={{ marginTop: 28 }}>{question.text}</h1>
        {question.type === "text" ? (
          <textarea rows={5} value={answer?.text_value ?? ""} onChange={(event) => setAnswer({ question_id: question.id, text_value: event.target.value, selected_option: null })} style={{ width: "100%", padding: 14, borderRadius: 10, border: "1px solid var(--line-strong)" }} />
        ) : (
          <div>{[1, 2, 3, 4].map((option) => {
            const text = question[`option_${option}` as "option_1" | "option_2" | "option_3" | "option_4"];
            return <button key={option} type="button" className="button button-full" style={{ display: "block", textAlign: "left", marginTop: 10, border: answer?.selected_option === option ? "2px solid var(--green)" : "1px solid var(--line)" }} onClick={() => setAnswer({ question_id: question.id, text_value: null, selected_option: option })}>{text}</button>;
          })}</div>
        )}
        <p style={{ color: "var(--muted)" }}>{locationStatus}</p><p style={{ color: "var(--muted)" }}>{recordingStatus}</p>
        {error ? <p role="alert" style={{ color: "var(--red)" }}>{error}</p> : null}
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12, marginTop: 24 }}>
          <button className="button button-quiet" disabled={index === 0} onClick={() => setIndex((value) => value - 1)}>Previous</button>
          <button className="button button-primary" onClick={next}>{index === questions.length - 1 ? "Review" : "Next"}</button>
        </div>
      </section>
    </main>
  );
}
