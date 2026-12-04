"use client";

import { useEffect, useState } from "react";
import { getSupabaseClient, isSupabaseConfigured } from "@/lib/supabase";
import { EmptyState, Notice, PageHeading } from "@/components/ui";

type QuestionType = "text" | "multiple_choice";
type Question = {
  id: string;
  sort_order: number;
  text: string;
  type: QuestionType;
  option_1: string | null;
  option_2: string | null;
  option_3: string | null;
  option_4: string | null;
  is_active: boolean;
  is_required: boolean;
};

type QuestionVersion = Omit<Question, "id"> & {
  id: string;
  question_id: string;
  version_number: number;
  change_kind: "baseline" | "created" | "edited" | "activated" | "deactivated" | "reordered";
  changed_by: string | null;
  created_at: string;
};

const EMPTY_OPTIONS = ["", "", "", ""];

export function LiveAdminQuestions() {
  const [rows, setRows] = useState<Question[]>([]);
  const [history, setHistory] = useState<Record<string, QuestionVersion[]>>({});
  const [expandedHistory, setExpandedHistory] = useState<Record<string, boolean>>({});
  const [historyLoadingId, setHistoryLoadingId] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [text, setText] = useState("");
  const [type, setType] = useState<QuestionType>("text");
  const [options, setOptions] = useState([...EMPTY_OPTIONS]);
  const [required, setRequired] = useState(true);
  const [editingId, setEditingId] = useState("");
  const [busy, setBusy] = useState(false);

  async function load() {
    if (!isSupabaseConfigured) throw new Error("Supabase is not configured.");
    const supabase = getSupabaseClient();
    const { data, error: loadError } = await supabase
      .from("questions")
      .select("id,sort_order,text,type,option_1,option_2,option_3,option_4,is_active,is_required")
      .order("sort_order");
    if (loadError) throw loadError;
    setRows((data ?? []) as Question[]);
  }

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void load().then(() => setLoading(false)).catch((caught) => {
        setError(caught instanceof Error ? caught.message : "Could not load questions.");
        setLoading(false);
      });
    }, 0);
    return () => window.clearTimeout(timer);
  }, []);

  function resetEditor() {
    setText("");
    setType("text");
    setOptions([...EMPTY_OPTIONS]);
    setRequired(true);
    setEditingId("");
  }

  function editQuestion(row: Question) {
    setEditingId(row.id);
    setText(row.text);
    setType(row.type);
    setOptions([row.option_1 ?? "", row.option_2 ?? "", row.option_3 ?? "", row.option_4 ?? ""]);
    setRequired(row.is_required);
    setError("");
    setNotice("");
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  async function saveQuestion(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    setNotice("");
    try {
      if (!text.trim()) throw new Error("Enter the question text.");
      if (type === "multiple_choice" && options.some((option) => !option.trim())) {
        throw new Error("All four multiple-choice options are required.");
      }
      const supabase = getSupabaseClient();
      const currentQuestion = rows.find((row) => row.id === editingId);
      const values = {
        text: text.trim(),
        type,
        sort_order: currentQuestion?.sort_order ?? (rows.length ? Math.max(...rows.map((row) => row.sort_order)) + 1 : 1),
        is_active: currentQuestion?.is_active ?? true,
        is_required: required,
        option_1: type === "multiple_choice" ? options[0].trim() : null,
        option_2: type === "multiple_choice" ? options[1].trim() : null,
        option_3: type === "multiple_choice" ? options[2].trim() : null,
        option_4: type === "multiple_choice" ? options[3].trim() : null,
      };
      const result = editingId
        ? await supabase.from("questions").update(values).eq("id", editingId)
        : await supabase.from("questions").insert(values);
      if (result.error) throw result.error;
      const savedQuestionId = editingId;
      setNotice(editingId ? "Question updated. A new version was recorded." : "Question added.");
      resetEditor();
      try {
        await load();
        if (savedQuestionId && expandedHistory[savedQuestionId]) await refreshHistory(savedQuestionId);
      } catch (refreshError) {
        console.error("Question saved but the list could not be refreshed:", refreshError);
        setError("The question was saved, but the list could not be refreshed. Reload the page to see the latest data.");
      }
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not create question.");
    } finally {
      setBusy(false);
    }
  }

  async function setQuestionActive(row: Question, isActive: boolean) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const supabase = getSupabaseClient();
      const { error: updateError } = await supabase.from("questions").update({ is_active: isActive }).eq("id", row.id);
      if (updateError) throw updateError;
      setNotice(isActive ? "Question activated. A new version was recorded." : "Question deactivated. Its history and prior responses remain preserved.");
      try {
        await load();
        if (expandedHistory[row.id]) await refreshHistory(row.id);
      } catch (refreshError) {
        console.error("Question status updated but the list could not be refreshed:", refreshError);
        setError("The question status was updated, but the list could not be refreshed. Reload the page.");
      }
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not update question.");
    } finally {
      setBusy(false);
    }
  }

  async function toggleHistory(row: Question) {
    if (expandedHistory[row.id]) {
      setExpandedHistory((current) => ({ ...current, [row.id]: false }));
      return;
    }

    setExpandedHistory((current) => ({ ...current, [row.id]: true }));
    if (history[row.id]) return;

    setHistoryLoadingId(row.id);
    setError("");
    try {
      const { data, error: historyError } = await getSupabaseClient()
        .from("question_versions")
        .select("id,question_id,version_number,sort_order,text,type,option_1,option_2,option_3,option_4,is_active,is_required,change_kind,changed_by,created_at")
        .eq("question_id", row.id)
        .order("version_number", { ascending: false });
      if (historyError) throw historyError;
      setHistory((current) => ({ ...current, [row.id]: (data ?? []) as QuestionVersion[] }));
    } catch (caught) {
      setExpandedHistory((current) => ({ ...current, [row.id]: false }));
      setError(caught instanceof Error
        ? `Question history could not be loaded: ${caught.message}`
        : "Question history could not be loaded. Confirm the question-version migration is applied.");
    } finally {
      setHistoryLoadingId("");
    }
  }

  async function restoreVersion(row: Question, version: QuestionVersion) {
    if (!window.confirm(`Restore version ${version.version_number} of this question? This creates a new version and restores its active/required status.`)) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const { error: restoreError } = await getSupabaseClient()
        .from("questions")
        .update({
          sort_order: version.sort_order,
          text: version.text,
          type: version.type,
          option_1: version.option_1,
          option_2: version.option_2,
          option_3: version.option_3,
          option_4: version.option_4,
          is_active: version.is_active,
          is_required: version.is_required,
        })
        .eq("id", row.id);
      if (restoreError) throw restoreError;
      setNotice(`Version ${version.version_number} restored as a new version.`);
      try {
        await Promise.all([load(), refreshHistory(row.id)]);
      } catch (refreshError) {
        console.error("Question version restored but the page could not be refreshed:", refreshError);
        setError("The version was restored, but the question or history list could not be refreshed. Reload the page.");
      }
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not restore the selected version.");
    } finally {
      setBusy(false);
    }
  }

  async function refreshHistory(questionId: string) {
    const { data, error: historyError } = await getSupabaseClient()
      .from("question_versions")
      .select("id,question_id,version_number,sort_order,text,type,option_1,option_2,option_3,option_4,is_active,is_required,change_kind,changed_by,created_at")
      .eq("question_id", questionId)
      .order("version_number", { ascending: false });
    if (historyError) throw historyError;
    setHistory((current) => ({ ...current, [questionId]: (data ?? []) as QuestionVersion[] }));
  }

  async function moveQuestion(row: Question, direction: -1 | 1) {
    const sorted = [...rows].sort((a, b) => a.sort_order - b.sort_order);
    const index = sorted.findIndex((item) => item.id === row.id);
    const swap = sorted[index + direction];
    if (!swap) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const supabase = getSupabaseClient();
      const first = await supabase.from("questions").update({ sort_order: swap.sort_order }).eq("id", row.id);
      if (first.error) throw first.error;
      const second = await supabase.from("questions").update({ sort_order: row.sort_order }).eq("id", swap.id);
      if (second.error) throw second.error;
      setNotice("Question order updated. New versions were recorded.");
      await load();
      await Promise.all(
        [row.id, swap.id]
          .filter((questionId) => expandedHistory[questionId])
          .map((questionId) => refreshHistory(questionId)),
      );
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not reorder questions.");
    } finally {
      setBusy(false);
    }
  }

  if (loading) return <main className="loading-screen"><span className="loading-spinner" /><p>Loading questions...</p></main>;

  return (
    <main className="question-admin-page">
      <PageHeading eyebrow="SURVEY DESIGN" title="Survey questions" description="Manage the active questionnaire and review immutable snapshots of each question change." />
      {error ? <Notice kind="error" onDismiss={() => setError("")}>{error}</Notice> : null}
      {notice ? <Notice kind="success" onDismiss={() => setNotice("")}>{notice}</Notice> : null}
      <form className="question-editor production-panel" onSubmit={saveQuestion}>
        <div className="production-panel-heading">
          <div><p className="eyebrow">{editingId ? "EDIT QUESTION" : "QUESTION LIBRARY"}</p><h2>{editingId ? "Update question" : "Add question"}</h2></div>
          {editingId ? <button type="button" className="button button-secondary" disabled={busy} onClick={resetEditor}>Cancel edit</button> : null}
        </div>
        <div className="question-editor-fields">
          <label className="premium-field"><span>Question text</span><textarea required maxLength={1000} rows={3} value={text} onChange={(event) => setText(event.target.value)} /></label>
          <label className="premium-field"><span>Answer type</span><select value={type} onChange={(event) => setType(event.target.value as QuestionType)}><option value="text">Text answer</option><option value="multiple_choice">Multiple choice</option></select></label>
          {type === "multiple_choice" ? options.map((option, index) => (
            <label className="premium-field" key={index}><span>Option {index + 1}</span><input required maxLength={500} value={option} onChange={(event) => setOptions((current) => current.map((value, optionIndex) => optionIndex === index ? event.target.value : value))} /></label>
          )) : null}
          <label className="question-required-toggle"><input type="checkbox" checked={required} onChange={(event) => setRequired(event.target.checked)} /><span>Required response</span></label>
          <div className="question-editor-actions">
            <button className="button button-primary" disabled={busy}>{busy ? "Saving..." : editingId ? "Save question" : "Add question"}</button>
          </div>
        </div>
      </form>
      <section className="question-list">
        <div className="question-list-heading"><div><p className="eyebrow">VERSIONED QUESTION BANK</p><h2>{rows.length} question{rows.length === 1 ? "" : "s"}</h2></div></div>
        {rows.length === 0 ? <EmptyState title="No questions configured" description="Add a question above. It will become available in the survey workflow once saved." /> : null}
        {rows.map((row) => (
          <article className="question-admin-card" key={row.id}>
            <div className="question-admin-card-header">
              <span className="question-order">{row.sort_order}</span>
              <div className="question-admin-summary">
                <h3>{row.text}</h3>
                <p>{row.type === "text" ? "Text answer" : [row.option_1, row.option_2, row.option_3, row.option_4].join(" · ")}</p>
                <span className={`question-state ${row.is_active ? "question-state-active" : "question-state-inactive"}`}>{row.is_active ? "Active" : "Inactive"} · {row.is_required ? "Required" : "Optional"}</span>
              </div>
            </div>
            <div className="question-admin-actions">
              <button className="button button-secondary" disabled={busy} onClick={() => moveQuestion(row, -1)}>Move up</button>
              <button className="button button-secondary" disabled={busy} onClick={() => moveQuestion(row, 1)}>Move down</button>
              <button className="button button-secondary" disabled={busy} onClick={() => editQuestion(row)}>Edit</button>
              <button className="button button-secondary" disabled={busy} onClick={() => setQuestionActive(row, !row.is_active)}>{row.is_active ? "Deactivate" : "Activate"}</button>
              <button className="button button-secondary" disabled={busy || historyLoadingId === row.id} onClick={() => toggleHistory(row)}>
                {historyLoadingId === row.id ? "Loading history..." : expandedHistory[row.id] ? "Hide history" : "Version history"}
              </button>
            </div>
            {expandedHistory[row.id] ? (
              <div className="question-version-history">
                <h4>Recorded versions</h4>
                {(history[row.id] ?? []).length === 0 ? <p>No version snapshots are available for this question.</p> : null}
                {(history[row.id] ?? []).map((version) => (
                  <article className="question-version-card" key={version.id}>
                    <div className="question-version-heading">
                      <div><b>Version {version.version_number}</b><span>{version.change_kind} · {new Date(version.created_at).toLocaleString()}</span></div>
                      <button className="button button-secondary" disabled={busy || version.version_number === history[row.id]?.[0]?.version_number} onClick={() => restoreVersion(row, version)}>Restore</button>
                    </div>
                    <p>{version.text}</p>
                    <p>{version.type === "text" ? "Text answer" : [version.option_1, version.option_2, version.option_3, version.option_4].join(" · ")}</p>
                    <small>{version.is_active ? "Active" : "Inactive"} · {version.is_required ? "Required" : "Optional"} · order {version.sort_order}{version.changed_by ? ` · editor ${version.changed_by.slice(0, 8)}` : ""}</small>
                  </article>
                ))}
              </div>
            ) : null}
          </article>
        ))}
      </section>
    </main>
  );
}
