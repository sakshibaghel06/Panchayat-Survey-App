"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  CircleHelp,
  FileAudio2,
  MapPin,
  Mic,
  Pause,
  ShieldCheck,
  X,
} from "lucide-react";
import { buildSurveyAnswers, type DraftAnswer } from "@/services/answer-service";
import { createDemoSurvey } from "@/services/survey-service";
import { preferredAudioMimeType, requestCurrentLocation, requestMicrophoneStream } from "@/services/upload-service";
import type { DemoData, DemoUser, GeoPoint, SurveyQuestion } from "@/types/models";
import { StatusBadge, type NoticeKind } from "@/components/ui";

type Stage = "welcome" | "consent" | "permissions" | "questions" | "review" | "complete";
type Notify = (message: string, kind?: NoticeKind) => void;

const draftStorageKey = (userId: string) => `panchayat-survey-draft-v1:${userId}`;

function isDraftAnswerMap(value: unknown): value is Record<string, DraftAnswer> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  return Object.values(value).every((answer) => (
    typeof answer === "object"
    && answer !== null
    && "textValue" in answer
    && typeof answer.textValue === "string"
    && "selectedOption" in answer
    && (answer.selectedOption === null || typeof answer.selectedOption === "number")
  ));
}

function formatDuration(seconds: number): string {
  const minutes = Math.floor(seconds / 60).toString().padStart(2, "0");
  return `${minutes}:${(seconds % 60).toString().padStart(2, "0")}`;
}

export function SurveyFlow({
  data,
  user,
  notify,
  onClose,
}: {
  data: DemoData;
  user: DemoUser;
  notify: Notify;
  onClose: () => void;
}) {
  const questions = useMemo(
    () => data.questions.filter((question) => question.isActive).sort((a, b) => a.order - b.order),
    [data.questions],
  );
  const panchayat = data.panchayats.find((item) => item.id === user.panchayatId);
  const [stage, setStage] = useState<Stage>("welcome");
  const [consented, setConsented] = useState(false);
  const [consentedAt, setConsentedAt] = useState<string | null>(null);
  const [location, setLocation] = useState<GeoPoint | null>(null);
  const [locationBusy, setLocationBusy] = useState(false);
  const [locationMessage, setLocationMessage] = useState("");
  const [audioStatus, setAudioStatus] = useState<"idle" | "requesting" | "recording" | "recorded" | "denied">("idle");
  const [audioMessage, setAudioMessage] = useState("");
  const [audioUrl, setAudioUrl] = useState<string | null>(null);
  const [audioCaptured, setAudioCaptured] = useState(false);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [draft, setDraft] = useState<Record<string, DraftAnswer>>({});
  const [draftLoaded, setDraftLoaded] = useState(false);
  const [restoredDraft, setRestoredDraft] = useState(false);
  const [startedAt, setStartedAt] = useState(() => new Date().toISOString());
  const [questionIndex, setQuestionIndex] = useState(0);
  const [validationMessage, setValidationMessage] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [submittedAt, setSubmittedAt] = useState<string | null>(null);
  const [exitConfirmation, setExitConfirmation] = useState(false);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const recorderStartedAtRef = useRef<number | null>(null);
  const stopResolverRef = useRef<(() => void) | null>(null);
  const audioCapturedRef = useRef(false);
  const elapsedSecondsRef = useRef(0);

  useEffect(() => {
    let active = true;
    const timer = window.setTimeout(() => {
      try {
        const saved = window.localStorage.getItem(draftStorageKey(user.id));
        if (saved) {
          const parsed: unknown = JSON.parse(saved);
          if (typeof parsed !== "object" || parsed === null || !("answers" in parsed) || !isDraftAnswerMap(parsed.answers)) {
            throw new Error("The saved survey draft has an unexpected format.");
          }
          if (!active) return;
          setDraft(parsed.answers);
          setRestoredDraft(Object.keys(parsed.answers).length > 0);
          if ("startedAt" in parsed && typeof parsed.startedAt === "string") setStartedAt(parsed.startedAt);
        }
      } catch (error) {
        console.error("Could not restore the browser-local survey draft:", error);
        if (active) setValidationMessage("The saved draft could not be restored. Your new answers will be saved as you go.");
      } finally {
        if (active) setDraftLoaded(true);
      }
    }, 0);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [user.id]);

  useEffect(() => {
    if (!draftLoaded || stage === "complete") return;
    try {
      window.localStorage.setItem(draftStorageKey(user.id), JSON.stringify({ answers: draft, startedAt }));
    } catch (error) {
      console.error("Could not save the browser-local survey draft:", error);
      window.setTimeout(() => {
        setValidationMessage("Browser storage is unavailable. Keep this page open so your current answers are not lost.");
      }, 0);
    }
  }, [draft, draftLoaded, stage, startedAt, user.id]);

  useEffect(() => {
    if (audioStatus !== "recording" || recorderStartedAtRef.current === null) return;
    const timer = window.setInterval(() => {
      const elapsed = Math.floor((Date.now() - (recorderStartedAtRef.current ?? Date.now())) / 1000);
      elapsedSecondsRef.current = elapsed;
      setElapsedSeconds(elapsed);
    }, 500);
    return () => window.clearInterval(timer);
  }, [audioStatus]);

  useEffect(() => () => {
    if (audioUrl) URL.revokeObjectURL(audioUrl);
    streamRef.current?.getTracks().forEach((track) => track.stop());
    if (recorderRef.current?.state === "recording") recorderRef.current.stop();
  }, [audioUrl]);

  async function getLocation(): Promise<void> {
    setLocationBusy(true);
    setLocationMessage("");
    try {
      const point = await requestCurrentLocation();
      setLocation(point);
      setLocationMessage("Location captured for this survey.");
    } catch (error) {
      const message = error instanceof Error ? error.message : "Could not capture location.";
      setLocationMessage(message);
      notify(message, "error");
    } finally {
      setLocationBusy(false);
    }
  }

  async function startRecording(): Promise<void> {
    setAudioStatus("requesting");
    setAudioMessage("");
    let stream: MediaStream | null = null;
    try {
      stream = await requestMicrophoneStream();
      if (typeof MediaRecorder === "undefined") throw new Error("Audio recording is not supported by this browser.");
      const mimeType = preferredAudioMimeType();
      const recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
      chunksRef.current = [];
      audioCapturedRef.current = false;
      setAudioCaptured(false);
      recorder.ondataavailable = (event: BlobEvent) => {
        if (event.data.size) chunksRef.current.push(event.data);
      };
      recorder.onstop = () => {
        const contentType = recorder.mimeType || "audio/webm";
        const recording = new Blob(chunksRef.current, { type: contentType });
        if (recording.size) {
          audioCapturedRef.current = true;
          setAudioCaptured(true);
          const nextUrl = URL.createObjectURL(recording);
          setAudioUrl((currentUrl) => {
            if (currentUrl) URL.revokeObjectURL(currentUrl);
            return nextUrl;
          });
          setAudioStatus("recorded");
          setAudioMessage("Recording preview is ready. It stays in this page and is not uploaded.");
        } else {
          setAudioStatus("denied");
          setAudioMessage("The recording was empty. You can try again or continue without audio.");
        }
        streamRef.current?.getTracks().forEach((track) => track.stop());
        streamRef.current = null;
        recorderRef.current = null;
        stopResolverRef.current?.();
        stopResolverRef.current = null;
      };
      streamRef.current = stream;
      recorderRef.current = recorder;
      recorderStartedAtRef.current = Date.now();
      elapsedSecondsRef.current = 0;
      setElapsedSeconds(0);
      recorder.start(500);
      setAudioStatus("recording");
      setAudioMessage("Recording is active. The microphone indicator is visible while recording.");
    } catch (error) {
      stream?.getTracks().forEach((track) => track.stop());
      const message = error instanceof Error ? error.message : "Could not start recording.";
      setAudioStatus("denied");
      setAudioMessage(message);
      notify(message, "error");
    }
  }

  function stopRecording(): Promise<void> {
    const recorder = recorderRef.current;
    if (!recorder || recorder.state !== "recording") return Promise.resolve();
    return new Promise((resolve) => {
      stopResolverRef.current = resolve;
      recorder.stop();
      const startedAtMs = recorderStartedAtRef.current;
      if (startedAtMs !== null) {
        const elapsed = Math.max(0, Math.floor((Date.now() - startedAtMs) / 1000));
        elapsedSecondsRef.current = elapsed;
        setElapsedSeconds(elapsed);
      }
    });
  }

  async function exitFlow(): Promise<void> {
    if (recorderRef.current?.state === "recording") await stopRecording();
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    onClose();
  }

  function toggleConsent(checked: boolean): void {
    setConsented(checked);
    setConsentedAt(checked ? new Date().toISOString() : null);
    if (!checked) {
      setLocation(null);
      setLocationMessage("");
      setDraft({});
      try {
        window.localStorage.removeItem(draftStorageKey(user.id));
      } catch (error) {
        console.error("Could not clear the withdrawn survey draft:", error);
      }
      void stopRecording().then(() => {
        audioCapturedRef.current = false;
        setAudioCaptured(false);
        setAudioStatus("idle");
        setAudioMessage("");
        setAudioUrl((currentUrl) => {
          if (currentUrl) URL.revokeObjectURL(currentUrl);
          return null;
        });
      });
    }
  }

  function startNewSurvey(): void {
    if (restoredDraft && !window.confirm("Start a fresh survey and discard the saved answer draft?")) return;
    if (restoredDraft) {
      try {
        window.localStorage.removeItem(draftStorageKey(user.id));
      } catch (error) {
        console.error("Could not discard the saved survey draft:", error);
        setValidationMessage("The saved draft could not be cleared. Exit the survey if you do not want to continue it.");
        return;
      }
      setDraft({});
      setRestoredDraft(false);
    }
    setStartedAt(new Date().toISOString());
    setStage("consent");
  }

  function updateAnswer(question: SurveyQuestion, answer: DraftAnswer): void {
    setDraft((current) => ({ ...current, [question.id]: answer }));
    setValidationMessage("");
  }

  function answerIsPresent(question: SurveyQuestion): boolean {
    const answer = draft[question.id];
    return Boolean(answer && (
      question.type === "text"
        ? answer.textValue.trim()
        : answer.selectedOption !== null
    ));
  }

  function goNext(): void {
    const question = questions[questionIndex];
    if (question?.isRequired && !answerIsPresent(question)) {
      setValidationMessage("This question is required. Add an answer before continuing.");
      return;
    }
    setValidationMessage("");
    if (questionIndex >= questions.length - 1) setStage("review");
    else setQuestionIndex((current) => current + 1);
  }

  function goPrevious(): void {
    setValidationMessage("");
    if (questionIndex === 0) setStage("permissions");
    else setQuestionIndex((current) => current - 1);
  }

  async function submitSurvey(): Promise<void> {
    if (!consented || !consentedAt) {
      setValidationMessage("Consent is required before a survey can be submitted.");
      setStage("consent");
      return;
    }
    setSubmitting(true);
    setValidationMessage("");
    try {
      if (recorderRef.current?.state === "recording") await stopRecording();
      const answers = buildSurveyAnswers(questions, draft);
      const now = new Date().toISOString();
      const survey = createDemoSurvey({
        panchayatId: user.panchayatId ?? "",
        operatorId: user.id,
        operatorName: user.fullName,
        consentedAt,
        startedAt,
        location,
        audio: {
          status: audioCapturedRef.current ? "recorded_local" : "none",
          recordedAt: audioCapturedRef.current ? now : null,
          durationSeconds: audioCapturedRef.current ? elapsedSecondsRef.current : null,
        },
        answers,
      });
      setSubmittedAt(survey.finishedAt);
      try {
        window.localStorage.removeItem(draftStorageKey(user.id));
      } catch (error) {
        console.error("Could not clear the completed survey draft:", error);
      }
      setStage("complete");
      notify("Survey saved in this browser’s demo data. It has not been uploaded.", "success");
    } catch (error) {
      const message = error instanceof Error ? error.message : "Could not save this survey.";
      setValidationMessage(message);
      notify(message, "error");
    } finally {
      setSubmitting(false);
    }
  }

  const progress = questions.length ? Math.round(((questionIndex + 1) / questions.length) * 100) : 100;
  const activeQuestion = questions[questionIndex];

  return (
    <div className="survey-overlay">
      <header className="survey-topbar">
        <div className="survey-brand"><span className="brand-symbol">P</span><span><b>Panchayat Survey</b><small>Field interview · demo mode</small></span></div>
        <div className="survey-topbar-center"><StatusBadge tone="warning">Local demo — not uploaded</StatusBadge></div>
        <button className="icon-button" onClick={() => setExitConfirmation(true)} aria-label="Exit survey"><X size={20} /></button>
      </header>

      <div className="survey-content">
        {stage === "welcome" ? <section className="survey-welcome-card">
          <div className="survey-welcome-icon"><ClipboardIllustration /></div>
          <p className="eyebrow">HOUSEHOLD INTERVIEW</p>
          <h1>Welcome to the community survey</h1>
          <p className="survey-lead">You’ll ask a short set of questions for <strong>{panchayat?.name ?? "your Panchayat"}</strong>. The participant’s answers stay in this browser in demo mode.</p>
          <div className="survey-welcome-facts"><span><CheckCircle2 size={17} /> One question at a time</span><span><ShieldCheck size={17} /> Consent before sensors</span><span><CircleHelp size={17} /> Optional GPS and audio</span></div>
          {restoredDraft ? <div className="saved-draft-banner"><span><CheckCircle2 size={16} /> Saved answers were found in this browser.</span><small>Consent must be confirmed again before accessing any sensor.</small></div> : null}
          {!panchayat || panchayat.status !== "active" ? <div className="survey-inline-error">Your demo profile is not assigned to an active Panchayat. Ask an administrator to update it.</div> : null}
          {restoredDraft ? <div className="survey-welcome-actions"><button className="button button-primary button-large" onClick={() => setStage("consent")} disabled={!draftLoaded || !panchayat || panchayat.status !== "active"}>Resume saved survey <ArrowRight size={17} /></button><button className="button button-quiet" onClick={startNewSurvey} disabled={!draftLoaded}>Start a fresh survey</button></div> : <button className="button button-primary button-large" onClick={startNewSurvey} disabled={!draftLoaded || !panchayat || panchayat.status !== "active"}>Continue to consent <ArrowRight size={17} /></button>}
          <p className="survey-small-note">No location or microphone access is requested on this screen.</p>
        </section> : null}

        {stage === "consent" ? <section className="survey-step-card">
          <div className="survey-step-heading"><span className="step-count">STEP 1 OF 3</span><span className="step-progress"><i style={{ width: "33%" }} /></span></div>
          <div className="survey-step-title"><span className="step-icon"><ShieldCheck size={21} /></span><div><h1>Participant consent</h1><p>Explain the collection clearly and ask before continuing.</p></div></div>
          <div className="consent-copy">
            <h2>What this survey collects</h2>
            <p>The participant’s answers about household services and community needs will be collected to support local planning and improve Panchayat services.</p>
            <div className="consent-reasons"><div><MapPin size={18} /><span><b>GPS location</b><small>If allowed, a one-time location helps associate responses with the right area. It is optional.</small></span></div><div><Mic size={18} /><span><b>Audio recording</b><small>If allowed, a recording can help verify the interview. It is optional and is not uploaded in this demo.</small></span></div></div>
            <p className="consent-privacy">In this Phase 1 demo, typed answers and submitted survey metadata are stored only in this browser. No data is sent to Supabase or shared with the mobile app. The temporary audio preview is discarded when you leave this page.</p>
          </div>
          <label className="consent-check"><input type="checkbox" checked={consented} onChange={(event) => toggleConsent(event.target.checked)} /><span><b>The participant has understood this notice and freely agrees to take part.</b><small>Do not continue if they do not agree.</small></span></label>
          {validationMessage ? <div className="survey-inline-error">{validationMessage}</div> : null}
          <div className="survey-step-actions"><button className="button button-quiet" onClick={() => setStage("welcome")}><ArrowLeft size={16} /> Back</button><button className="button button-primary" disabled={!consented} onClick={() => setStage("permissions")}>Continue to permissions <ArrowRight size={16} /></button></div>
        </section> : null}

        {stage === "permissions" ? <section className="survey-step-card">
          <div className="survey-step-heading"><span className="step-count">STEP 2 OF 3</span><span className="step-progress"><i style={{ width: "66%" }} /></span></div>
          <div className="survey-step-title"><span className="step-icon"><MapPin size={21} /></span><div><h1>Optional permissions</h1><p>Consent is recorded. You choose whether to request each browser permission.</p></div></div>
          {!consented ? <div className="survey-inline-error">Participant consent is required before requesting location or microphone access.</div> : null}
          <div className="permission-cards">
            <article className="permission-card">
              <div className="permission-card-icon permission-location"><MapPin size={20} /></div><div className="permission-card-copy"><h2>Location</h2><p>Capture a single GPS point for this survey. The browser will ask you to allow access.</p>
                {location ? <div className="permission-result"><CheckCircle2 size={16} /><span>{location.latitude.toFixed(5)}, {location.longitude.toFixed(5)}<small>±{location.accuracyM ?? "—"} m accuracy</small></span></div> : null}
                {locationMessage ? <p className={location ? "permission-message permission-message-success" : "permission-message"}>{locationMessage}</p> : null}
                <button className="button button-secondary" disabled={!consented || locationBusy || Boolean(location)} onClick={() => void getLocation()}>{locationBusy ? "Requesting…" : location ? "Location captured" : "Request location"}</button>
              </div>
            </article>
            <article className="permission-card">
              <div className="permission-card-icon permission-audio"><Mic size={20} /></div><div className="permission-card-copy"><h2>Audio recording</h2><p>Only starts after you click below. A visible timer remains while the microphone is recording.</p>
                {audioStatus === "recording" ? <div className="recording-indicator"><span className="recording-pulse" /> Recording · {formatDuration(elapsedSeconds)}</div> : null}
                {audioMessage ? <p className={audioStatus === "recorded" ? "permission-message permission-message-success" : "permission-message"}>{audioMessage}</p> : null}
                {audioStatus === "recording" ? <button className="button button-danger" onClick={() => void stopRecording()}><Pause size={15} /> Stop recording</button> : audioStatus === "recorded" ? <button className="button button-secondary" onClick={() => { audioCapturedRef.current = false; setAudioCaptured(false); setAudioStatus("idle"); setAudioUrl((currentUrl) => { if (currentUrl) URL.revokeObjectURL(currentUrl); return null; }); }}>Record again</button> : <button className="button button-secondary" disabled={!consented || audioStatus === "requesting"} onClick={() => void startRecording()}>{audioStatus === "requesting" ? "Requesting…" : <><Mic size={15} /> Allow microphone &amp; start</>}</button>}
                {audioUrl ? <audio className="audio-preview" src={audioUrl} controls aria-label="Private in-session recording preview" /> : null}
              </div>
            </article>
          </div>
          <p className="permission-footnote"><ShieldCheck size={16} /> Both permissions are optional in this demo. You can continue without GPS or audio; access is not requested automatically.</p>
          {validationMessage ? <div className="survey-inline-error">{validationMessage}</div> : null}
          <div className="survey-step-actions"><button className="button button-quiet" onClick={() => setStage("consent")}><ArrowLeft size={16} /> Back</button><button className="button button-primary" disabled={!consented} onClick={() => setStage("questions")}>Begin questions <ArrowRight size={16} /></button></div>
        </section> : null}

        {stage === "questions" ? <section className="survey-question-card">
          <div className="survey-question-top"><div><span className="step-count">STEP 3 OF 3 · QUESTION {questions.length ? questionIndex + 1 : 0} OF {questions.length}</span><h1>Household questions</h1></div><span className="question-count-pill">{questions.length ? `${questionIndex + 1} / ${questions.length}` : "No active questions"}</span></div>
          <div className="survey-progress-track"><i style={{ width: `${progress}%` }} /></div>
          {audioStatus === "recording" ? <div className="recording-banner"><span className="recording-pulse" /> Audio is recording · {formatDuration(elapsedSeconds)}<button className="text-button" onClick={() => void stopRecording()}>Stop</button></div> : null}
          {activeQuestion ? <div className="question-prompt">
            <div className="question-prompt-label"><span>QUESTION {String(questionIndex + 1).padStart(2, "0")}</span>{activeQuestion.isRequired ? <StatusBadge tone="blue">Required</StatusBadge> : <StatusBadge>Optional</StatusBadge>}</div>
            <h2>{activeQuestion.text}</h2>
            {activeQuestion.type === "text" ? <label className="visually-hidden" htmlFor="survey-text-answer">Answer</label> : null}
            {activeQuestion.type === "text" ? <textarea id="survey-text-answer" className="survey-answer-text" value={draft[activeQuestion.id]?.textValue ?? ""} maxLength={2000} onChange={(event) => updateAnswer(activeQuestion, { textValue: event.target.value, selectedOption: null })} placeholder="Write the participant’s response…" /> : <div className="survey-choice-list">{activeQuestion.options?.map((option, optionIndex) => {
              const selected = draft[activeQuestion.id]?.selectedOption === optionIndex + 1;
              return <button type="button" className={`survey-choice ${selected ? "survey-choice-selected" : ""}`} key={optionIndex} onClick={() => updateAnswer(activeQuestion, { textValue: "", selectedOption: optionIndex + 1 })}><span className="choice-radio">{selected ? <i /> : null}</span><span>{option}</span>{selected ? <Check size={17} className="choice-check" /> : null}</button>;
            })}</div>}
            {!activeQuestion.isRequired ? <p className="optional-hint">This question is optional. You can continue without an answer.</p> : null}
          </div> : <div className="survey-no-questions"><CircleHelp size={28} /><h2>No active questions yet</h2><p>You can still review and save a demo survey. Add active questions in Question management to test the full flow.</p></div>}
          {validationMessage ? <div className="survey-inline-error">{validationMessage}</div> : null}
          <div className="survey-question-footer"><button className="button button-quiet" onClick={goPrevious}><ArrowLeft size={16} /> Previous</button><span>{Object.keys(draft).filter((id) => questions.some((question) => question.id === id && answerIsPresent(question))).length} answered</span><button className="button button-primary" onClick={goNext}>{questionIndex >= questions.length - 1 ? "Review answers" : "Next question"} <ArrowRight size={16} /></button></div>
        </section> : null}

        {stage === "review" ? <section className="survey-step-card survey-review-card">
          <div className="survey-step-heading"><span className="step-count">FINAL CHECK</span><span className="step-progress"><i style={{ width: "100%" }} /></span></div>
          <div className="survey-step-title"><span className="step-icon"><CheckCircle2 size={21} /></span><div><h1>Review before saving</h1><p>Check the participant’s responses. You can go back and change any answer.</p></div></div>
          <div className="review-summary"><span><MapPin size={16} />{location ? "GPS captured" : "No GPS"}</span><span><FileAudio2 size={16} />{audioCaptured ? "Audio preview recorded" : "No audio"}</span><span><CheckCircle2 size={16} />Consent confirmed</span></div>
          <div className="review-answer-list">{questions.map((question, index) => {
            const answer = draft[question.id];
            const text = answer?.selectedOption ? question.options?.[answer.selectedOption - 1] : answer?.textValue.trim();
            return <article className="review-answer" key={question.id}><div><span>Question {index + 1}{question.isRequired ? " · Required" : " · Optional"}</span><button className="text-button" onClick={() => { setQuestionIndex(index); setStage("questions"); }}>Edit</button></div><h3>{question.text}</h3><p className={text ? "" : "review-unanswered"}>{text || "No answer provided"}</p></article>;
          })}{!questions.length ? <p className="field-hint">No active questions are currently configured.</p> : null}</div>
          {validationMessage ? <div className="survey-inline-error">{validationMessage}</div> : null}
          <div className="survey-submit-note"><ShieldCheck size={17} /><span>Saving stores survey answers and metadata in this browser only. Audio is not saved after this page closes.</span></div>
          <div className="survey-step-actions"><button className="button button-quiet" onClick={() => setStage(questions.length ? "questions" : "permissions")}><ArrowLeft size={16} /> Back</button><button className="button button-primary" disabled={submitting} onClick={() => void submitSurvey()}>{submitting ? "Saving locally…" : "Confirm and save"} <Check size={16} /></button></div>
        </section> : null}

        {stage === "complete" ? <section className="survey-complete-card">
          <div className="complete-mark"><CheckCircle2 size={34} /></div><StatusBadge tone="warning">Saved locally</StatusBadge><h1>Survey complete</h1><p>The survey is saved in this browser only. It has <strong>not</strong> been uploaded or shared with another device.</p>
          <div className="complete-details"><div><span>Participant consent</span><b>{consentedAt ? new Date(consentedAt).toLocaleString() : "Confirmed"}</b></div><div><span>GPS information</span><b>{location ? `${location.latitude.toFixed(5)}, ${location.longitude.toFixed(5)}` : "Not collected"}</b></div><div><span>Audio recording</span><b>{audioCaptured ? "Preview discarded when this page closes" : "Not collected"}</b></div><div><span>Saved at</span><b>{submittedAt ? new Date(submittedAt).toLocaleString() : "Just now"}</b></div></div>
          <button className="button button-primary button-large" onClick={() => { void exitFlow(); }}>Return to workspace <ArrowRight size={17} /></button>
        </section> : null}
      </div>

      {exitConfirmation ? <div className="modal-backdrop" role="presentation"><section className="modal-card modal-card-narrow exit-confirm" role="dialog" aria-modal="true" aria-labelledby="exit-survey-title"><div className="modal-heading"><div><p className="eyebrow">LEAVE SURVEY</p><h2 id="exit-survey-title">Exit this interview?</h2></div><button className="icon-button" onClick={() => setExitConfirmation(false)} aria-label="Keep survey open"><X size={19} /></button></div><p>Your typed answers are saved as a browser-local draft. GPS and the temporary audio recording are not saved as a draft.</p><div className="modal-actions"><button className="button button-quiet" onClick={() => setExitConfirmation(false)}>Keep working</button><button className="button button-danger" onClick={() => { setExitConfirmation(false); void exitFlow(); }}>Exit survey</button></div></section></div> : null}
    </div>
  );
}

function ClipboardIllustration() {
  return <div className="clipboard-art"><span className="clipboard-clip" /><span className="clipboard-line" /><span className="clipboard-line short" /><span className="clipboard-check"><Check size={15} /></span></div>;
}
