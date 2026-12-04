"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { getSupabaseClient, isSupabaseConfigured } from "@/lib/supabase";
import {
  cacheQuestions,
  getBrowserSurveyDraft,
  getCachedQuestions,
  getOfflineIdentity,
  removeBrowserSurveyDraft,
  savePendingSurvey,
  saveBrowserSurveyDraft,
  type BrowserSurveyDraft,
  type OfflineAnswer,
  type OfflineQuestion,
  type PendingBrowserSurvey,
} from "@/lib/browser-offline";
import { getProductionIdentity } from "@/lib/production-session";

type Stage = "consent" | "questions" | "review" | "complete";
type LocationSnapshot = { latitude: number; longitude: number; accuracy: number };

export function BrowserSurvey() {
  const router = useRouter();
  const [stage, setStage] = useState<Stage>("consent");
  const [consent, setConsent] = useState(false);
  const [locationConsent, setLocationConsent] = useState(false);
  const [audioConsent, setAudioConsent] = useState(false);
  const [locationConsentedAt, setLocationConsentedAt] = useState<string | null>(null);
  const [audioConsentedAt, setAudioConsentedAt] = useState<string | null>(null);
  const [questions, setQuestions] = useState<OfflineQuestion[]>([]);
  const [index, setIndex] = useState(0);
  const [answers, setAnswers] = useState<Record<string, OfflineAnswer>>({});
  const [location, setLocation] = useState<LocationSnapshot | null>(null);
  const [userId, setUserId] = useState("");
  const [panchayatId, setPanchayatId] = useState("");
  const [draftConflict, setDraftConflict] = useState(false);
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

  useEffect(() => {
    let active = true;
    const timer = window.setTimeout(() => {
      void (async () => {
        if (!isSupabaseConfigured) return;
        const { data: sessionData, error: sessionError } = await getSupabaseClient().auth.getSession();
        if (sessionError) throw sessionError;
        const user = sessionData.session?.user;
        if (!user) return;

        const cachedIdentity = await getOfflineIdentity(user.id);
        if (!active || !cachedIdentity) return;
        setUserId(user.id);
        setPanchayatId(cachedIdentity.panchayat_id ?? "");
        if (!cachedIdentity.panchayat_id) return;

        const draft = await getBrowserSurveyDraft(user.id);
        if (!active || !draft) return;
        if (draft.panchayat_id !== cachedIdentity.panchayat_id) {
          setDraftConflict(true);
          setError("A saved survey belongs to a different Panchayat assignment. Contact your administrator before starting another survey.");
          return;
        }

        startedAtRef.current = draft.started_at;
        submissionIdRef.current = draft.client_submission_id ?? "";
        setQuestions(draft.questions);
        setIndex(Math.min(draft.index, Math.max(0, draft.questions.length - 1)));
        setAnswers(Object.fromEntries(draft.answers.map((answer) => [answer.question_id, answer])));
        setLocation(draft.latitude !== null && draft.longitude !== null && draft.accuracy_m !== null
          ? { latitude: draft.latitude, longitude: draft.longitude, accuracy: draft.accuracy_m }
          : null);
        setConsent(true);
        setLocationConsent(draft.location_consent ?? draft.latitude !== null);
        const restoredAudioConsent = draft.audio_consent ?? false;
        setAudioConsent(restoredAudioConsent);
        setLocationConsentedAt(draft.location_consented_at ?? null);
        setAudioConsentedAt(draft.audio_consented_at ?? null);
        setConsentedAt(draft.consented_at);
        setStage(draft.stage);
        recordingInterruptedRef.current = draft.recording_started ?? false;
        setLocationStatus(draft.latitude !== null ? "Previously captured location restored." : "Location was not captured before the survey was paused.");
        setRecordingStatus(draft.recording_started
          ? "This saved survey was resumed. Audio from before the interruption was not stored; the current survey will continue without that recording."
          : restoredAudioConsent
            ? "Audio consent was recorded, but no recording had started before the survey was paused."
            : "Voice recording was not collected.");
      })().catch((caught: unknown) => {
        if (!active) return;
        console.error("Could not restore the saved survey draft:", caught);
        setError("A saved survey draft could not be restored. Do not clear this browser's site data; contact your administrator if the draft contains important responses.");
      });
    }, 0);

    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, []);

  useEffect(() => {
    if (
      !userId
      || !panchayatId
      || !questions.length
      || !consentedAt
      || (stage !== "questions" && stage !== "review")
      || draftConflict
    ) return;

    const draft: BrowserSurveyDraft = {
      user_id: userId,
      panchayat_id: panchayatId,
      client_submission_id: submissionIdRef.current || undefined,
      started_at: startedAtRef.current,
      consented_at: consentedAt,
      location_consent: locationConsent,
      audio_consent: audioConsent,
      location_consented_at: locationConsentedAt,
      audio_consented_at: audioConsentedAt,
      recording_started: Boolean(recordingStartedAtRef.current),
      stage,
      questions,
      index,
      answers: Object.values(answers),
      latitude: location?.latitude ?? null,
      longitude: location?.longitude ?? null,
      accuracy_m: location?.accuracy ?? null,
    };
    const timer = window.setTimeout(() => {
      void saveBrowserSurveyDraft(draft).catch((caught: unknown) => {
        console.error("Could not save the in-progress survey draft:", caught);
        setError("This browser could not save your in-progress responses. Keep this page open until you submit or save the survey.");
      });
    }, 200);
    return () => window.clearTimeout(timer);
  }, [answers, audioConsent, audioConsentedAt, consentedAt, draftConflict, index, location, locationConsent, locationConsentedAt, panchayatId, questions, stage, userId]);

  async function begin() {
    setError("");
    if (draftConflict) {
      setError("Resolve the saved survey's Panchayat assignment with your administrator before starting another survey.");
      return;
    }
    if (!consent) {
      setError("Citizen consent to answer the survey is required before continuing.");
      return;
    }
    let identityResult;
    try {
      identityResult = await getProductionIdentity();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "The Survey Operator account could not be verified.");
      return;
    }
    if (
      identityResult.status !== "ready"
      || identityResult.identity.role !== "survey_operator"
      || !identityResult.identity.panchayatId
    ) {
      setError("An active Survey Operator account assigned to a Panchayat is required to start a survey.");
      return;
    }
    setUserId(identityResult.identity.user.id);
    setPanchayatId(identityResult.identity.panchayatId);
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

    if (!locationConsent) {
      setLocationStatus("GPS location was not collected; this optional permission was not granted.");
    } else if (!navigator.geolocation) {
      setLocationStatus("Geolocation is not supported by this browser.");
    } else {
      navigator.geolocation.getCurrentPosition(
        (position) => {
          setLocation({
            latitude: position.coords.latitude,
            longitude: position.coords.longitude,
            accuracy: position.coords.accuracy,
          });
          setLocationStatus(`Location captured (±${Math.round(position.coords.accuracy)} m).`);
        },
        (geoError) => setLocationStatus(`Location unavailable: ${geoError.message}`),
        { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 },
      );
    }

    if (!audioConsent) {
      setRecordingStatus("Voice recording was not collected; this optional permission was not granted.");
    } else if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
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
      const identityResult = await getProductionIdentity();
      if (
        identityResult.status !== "ready"
        || identityResult.identity.role !== "survey_operator"
        || !identityResult.identity.panchayatId
      ) {
        throw new Error("The active Survey Operator account could not be verified.");
      }
      const ownerUserId = identityResult.identity.user.id;
      const assignedPanchayatId = identityResult.identity.panchayatId;
      setUserId(ownerUserId);
      setPanchayatId(assignedPanchayatId);
      const supabase = getSupabaseClient();

      const clientSubmissionId = submissionIdRef.current || crypto.randomUUID();
      submissionIdRef.current = clientSubmissionId;
      await saveBrowserSurveyDraft({
        user_id: ownerUserId,
        panchayat_id: assignedPanchayatId,
        client_submission_id: clientSubmissionId,
        started_at: startedAtRef.current,
        consented_at: consentedAt,
        location_consent: locationConsent,
        audio_consent: audioConsent,
        location_consented_at: locationConsentedAt,
        audio_consented_at: audioConsentedAt,
        recording_started: Boolean(recordingStartedAtRef.current),
        stage: "review",
        questions,
        index,
        answers: Object.values(answers),
        latitude: location?.latitude ?? null,
        longitude: location?.longitude ?? null,
        accuracy_m: location?.accuracy ?? null,
      });
      const pending: PendingBrowserSurvey = {
        client_submission_id: clientSubmissionId,
        owner_user_id: ownerUserId,
        panchayat_id: assignedPanchayatId,
        started_at: startedAtRef.current,
        finished_at: finishedAt,
        consented_at: consentedAt,
        location_consented_at: locationConsentedAt,
        audio_consented_at: audioConsentedAt,
        recording_interrupted: recordingInterruptedRef.current,
        latitude: location?.latitude ?? null,
        longitude: location?.longitude ?? null,
        accuracy_m: location?.accuracy ?? null,
        answers: questions.map((question) => answers[question.id]).filter(Boolean),
        audio_blob: audio.blob,
        audio_mime: audio.mime,
      };

      if (!navigator.onLine) {
        await savePendingSurvey(pending);
        try {
          await removeBrowserSurveyDraft(ownerUserId);
        } catch (draftError) {
          console.error("Offline survey was saved, but its local draft could not be removed:", draftError);
          setError("Your survey is saved for synchronization, but an extra draft copy remains on this device.");
        }
        setOfflineSaved(true);
        setStage("complete");
        return;
      }

      let audioPath: string | null = null;
      if (audio.blob) {
        audioPath = `${assignedPanchayatId}/${clientSubmissionId}.${audio.mime.includes("mp4") ? "m4a" : "webm"}`;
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
        p_location_consented_at: locationConsentedAt,
        p_audio_consented_at: audioConsentedAt,
      });
      if (submitError) throw submitError;
      try {
        await removeBrowserSurveyDraft(ownerUserId);
      } catch (draftError) {
        console.error("Survey submitted, but its local draft could not be removed:", draftError);
        setError("The survey was submitted, but its local draft remains on this device. Avoid submitting it again and contact your administrator if it reappears.");
      }
      setOfflineSaved(false);
      setStage("complete");
    } catch (caught) {
      console.error("Survey submission failed; retaining local copy:", caught);
      setError(caught instanceof Error ? caught.message : "The survey could not be submitted.");
      try {
        if (!isSupabaseConfigured) throw caught;
        const identityResult = await getProductionIdentity();
        if (
          identityResult.status !== "ready"
          || identityResult.identity.role !== "survey_operator"
          || !identityResult.identity.panchayatId
        ) throw caught;
        const ownerUserId = identityResult.identity.user.id;
        const assignedPanchayatId = identityResult.identity.panchayatId;
        const pending: PendingBrowserSurvey = {
          client_submission_id: submissionIdRef.current || crypto.randomUUID(),
          owner_user_id: ownerUserId,
          panchayat_id: assignedPanchayatId,
          started_at: startedAtRef.current,
          finished_at: new Date().toISOString(),
          consented_at: consentedAt,
          location_consented_at: locationConsentedAt,
          audio_consented_at: audioConsentedAt,
          recording_interrupted: recordingInterruptedRef.current,
          latitude: location?.latitude ?? null,
          longitude: location?.longitude ?? null,
          accuracy_m: location?.accuracy ?? null,
          answers: questions.map((question) => answers[question.id]).filter(Boolean),
          audio_blob: audio.blob,
          audio_mime: audio.mime,
        };
        await savePendingSurvey(pending);
        setError("");
        try {
          await removeBrowserSurveyDraft(ownerUserId);
        } catch (draftError) {
          console.error("Offline survey was saved, but its local draft could not be removed:", draftError);
          setError("Your survey is saved for synchronization, but an extra draft copy remains on this device.");
        }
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
        <section><h1>{offlineSaved ? "Survey saved offline" : "Survey submitted"}</h1><p>{offlineSaved ? "It will synchronize automatically when the connection returns." : "The survey and authorized recordings were submitted."}</p>{error ? <p role="status" style={{ color: "var(--muted)" }}>{error}</p> : null}{navigator.onLine ? <button className="button button-primary" onClick={() => router.replace("/dashboard")}>Return to dashboard</button> : <p role="status">Reconnect to view the dashboard and synchronize this submission.</p>}</section>
      </main>
    );
  }

  if (stage === "consent") {
    return (
      <main style={{ minHeight: "100vh", padding: 24, background: "var(--canvas)" }}>
        <button className="button button-quiet" onClick={() => router.back()}>Cancel</button>
        <section style={{ maxWidth: 620, margin: "40px auto", background: "white", borderRadius: 16, padding: 24 }}>
          <p className="eyebrow">CITIZEN CONSENT</p><h1>Survey consent</h1>
          <p>The survey is conducted for Panchayat planning and service improvement. Answering questions is required to participate. GPS and voice recording are optional; declining either will not prevent the survey.</p>
          <label className="check-option"><input type="checkbox" checked={consent} onChange={(event) => setConsent(event.target.checked)} /><span><b>I consent to provide survey answers</b><small>Required to continue with the interview.</small></span></label>
          <label className="check-option" style={{ marginTop: 12 }}><input type="checkbox" checked={locationConsent} onChange={(event) => {
            const allowed = event.target.checked;
            setLocationConsent(allowed);
            setLocationConsentedAt(allowed ? new Date().toISOString() : null);
          }} /><span><b>Allow one-time GPS location</b><small>Optional. The browser will ask for location permission after you continue.</small></span></label>
          <label className="check-option" style={{ marginTop: 12 }}><input type="checkbox" checked={audioConsent} onChange={(event) => {
            const allowed = event.target.checked;
            setAudioConsent(allowed);
            setAudioConsentedAt(allowed ? new Date().toISOString() : null);
          }} /><span><b>Allow voice recording</b><small>Optional. Audio may be recorded throughout the interview and uploaded with the survey.</small></span></label>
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
