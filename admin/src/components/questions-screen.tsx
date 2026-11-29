"use client";

import { useState } from "react";
import { ArrowDown, ArrowUp, Eye, EyeOff, Pencil, Plus, Trash2, X } from "lucide-react";
import { createQuestion, deleteQuestion, moveQuestion, setQuestionActive, updateQuestion } from "@/services/question-service";
import type { DemoData, SurveyQuestion } from "@/types/models";
import { EmptyState, PageHeading, StatusBadge, type NoticeKind } from "@/components/ui";

type Notify = (message: string, kind?: NoticeKind) => void;
type EditorState = { question: SurveyQuestion | null } | null;
type QuestionForm = {
  text: string;
  type: "text" | "multiple_choice";
  order: number;
  options: [string, string, string, string];
  isRequired: boolean;
  isActive: boolean;
};

function QuestionEditor({
  question,
  order,
  onClose,
  notify,
}: {
  question: SurveyQuestion | null;
  order: number;
  onClose: () => void;
  notify: Notify;
}) {
  const [form, setForm] = useState<QuestionForm>({
    text: question?.text ?? "",
    type: question?.type ?? "text",
    order: question?.order ?? order,
    options: question?.options ? [...question.options] : ["", "", "", ""],
    isRequired: question?.isRequired ?? true,
    isActive: question?.isActive ?? true,
  });
  const [saving, setSaving] = useState(false);

  function setOption(index: number, value: string) {
    setForm((current) => ({
      ...current,
      options: current.options.map((option, optionIndex) => optionIndex === index ? value : option) as QuestionForm["options"],
    }));
  }

  function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    try {
      const input = {
        ...form,
        text: form.text.trim(),
        options: form.type === "multiple_choice" ? form.options : null,
      };
      if (question) updateQuestion(question.id, input);
      else createQuestion(input);
      notify(question ? "Question updated in the local demo." : "Question added to the local survey.", "success");
      onClose();
    } catch (error) {
      notify(error instanceof Error ? error.message : "Could not save this question.", "error");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="modal-backdrop" role="presentation" onMouseDown={(event) => {
      if (event.target === event.currentTarget) onClose();
    }}>
      <section className="modal-card" role="dialog" aria-modal="true" aria-labelledby="question-editor-title">
        <div className="modal-heading">
          <div><p className="eyebrow">SURVEY BUILDER</p><h2 id="question-editor-title">{question ? "Edit question" : "Create question"}</h2></div>
          <button className="icon-button" onClick={onClose} aria-label="Close dialog"><X size={19} /></button>
        </div>
        <form className="form-stack" onSubmit={save}>
          <label className="field-label">Question text<textarea required maxLength={500} rows={3} value={form.text} onChange={(event) => setForm((current) => ({ ...current, text: event.target.value }))} placeholder="Write a clear question for the survey participant" /></label>
          <div className="form-grid-two">
            <label className="field-label">Answer format<select value={form.type} onChange={(event) => setForm((current) => ({ ...current, type: event.target.value as QuestionForm["type"] }))}><option value="text">Text answer</option><option value="multiple_choice">Multiple choice</option></select></label>
            <label className="field-label">Display order<input type="number" min={1} step={1} required value={form.order} onChange={(event) => setForm((current) => ({ ...current, order: Number(event.target.value) }))} /></label>
          </div>
          {form.type === "multiple_choice" ? <fieldset className="option-fieldset"><legend>Four answer options</legend><div className="option-fields">{form.options.map((option, index) => <label className="field-label" key={index}>Option {index + 1}<input required maxLength={140} value={option} onChange={(event) => setOption(index, event.target.value)} placeholder={`Enter option ${index + 1}`} /></label>)}</div></fieldset> : null}
          <div className="form-toggle-row">
            <label className="check-option"><input type="checkbox" checked={form.isRequired} onChange={(event) => setForm((current) => ({ ...current, isRequired: event.target.checked }))} /><span><b>Required question</b><small>Operators must answer before they can continue.</small></span></label>
            <label className="check-option"><input type="checkbox" checked={form.isActive} onChange={(event) => setForm((current) => ({ ...current, isActive: event.target.checked }))} /><span><b>Active in survey</b><small>Inactive questions are hidden from new surveys.</small></span></label>
          </div>
          <div className="modal-actions"><button type="button" className="button button-quiet" onClick={onClose}>Cancel</button><button type="submit" className="button button-primary" disabled={saving}>{saving ? "Saving…" : question ? "Save changes" : "Add question"}</button></div>
        </form>
      </section>
    </div>
  );
}

function QuestionPreview({ questions, onClose }: { questions: SurveyQuestion[]; onClose: () => void }) {
  const active = questions.filter((question) => question.isActive).sort((a, b) => a.order - b.order);
  return (
    <div className="modal-backdrop" role="presentation" onMouseDown={(event) => {
      if (event.target === event.currentTarget) onClose();
    }}>
      <section className="modal-card modal-card-narrow" role="dialog" aria-modal="true" aria-labelledby="preview-title">
        <div className="modal-heading">
          <div><p className="eyebrow">PARTICIPANT VIEW</p><h2 id="preview-title">Survey preview</h2></div>
          <button className="icon-button" onClick={onClose} aria-label="Close preview"><X size={19} /></button>
        </div>
        <p className="field-hint">Preview of the active questions shown one at a time in the survey workflow.</p>
        <div className="preview-list">
          {active.map((question, index) => (
            <article className="preview-question" key={question.id}>
              <span className="preview-index">{String(index + 1).padStart(2, "0")}</span>
              <div><h3>{question.text} {question.isRequired ? <span className="required-mark">*</span> : null}</h3>
                {question.type === "text"
                  ? <div className="preview-answer-placeholder">Participant’s text response</div>
                  : <div className="preview-options">{question.options?.map((option, optionIndex) => <span key={optionIndex}><i />{option}</span>)}</div>}
                <small>{question.isRequired ? "Required" : "Optional"} · {question.type === "text" ? "Text answer" : "Multiple choice"}</small>
              </div>
            </article>
          ))}
          {!active.length ? <EmptyState title="No active questions" description="Activate a question to include it in new surveys." /> : null}
        </div>
        <div className="modal-actions"><button className="button button-primary" onClick={onClose}>Done</button></div>
      </section>
    </div>
  );
}

export function QuestionsScreen({ data, notify }: { data: DemoData; notify: Notify }) {
  const [editor, setEditor] = useState<EditorState>(null);
  const [previewOpen, setPreviewOpen] = useState(false);
  const questions = [...data.questions].sort((a, b) => a.order - b.order);

  function handleDelete(question: SurveyQuestion) {
    if (!window.confirm(`Delete “${question.text}” from the question library? Existing demo answers remain as saved snapshots.`)) return;
    try {
      deleteQuestion(question.id);
      notify("Question removed from the local survey library.", "success");
    } catch (error) {
      notify(error instanceof Error ? error.message : "Could not delete the question.", "error");
    }
  }

  function handleMove(question: SurveyQuestion, direction: -1 | 1) {
    try {
      moveQuestion(question.id, direction);
    } catch (error) {
      notify(error instanceof Error ? error.message : "Could not reorder questions.", "error");
    }
  }

  function toggleActive(question: SurveyQuestion) {
    try {
      setQuestionActive(question.id, !question.isActive);
      notify(`Question ${question.isActive ? "deactivated" : "activated"}.`, "success");
    } catch (error) {
      notify(error instanceof Error ? error.message : "Could not change question status.", "error");
    }
  }

  return (
    <>
      <PageHeading
        eyebrow="SURVEY DESIGN"
        title="Question library"
        description="Build and preview the questions field operators use during interviews."
        action={<div className="heading-actions"><button className="button button-secondary" onClick={() => setPreviewOpen(true)}><Eye size={16} /> Preview</button><button className="button button-primary" onClick={() => setEditor({ question: null })}><Plus size={17} /> Add question</button></div>}
      />
      <section className="panel question-library">
        <div className="panel-heading">
          <div><h2>Survey questions <span className="subtle-count">{questions.length}</span></h2><p>Drag-free reordering is available with the up and down controls.</p></div>
          <div className="question-legend"><StatusBadge tone="success">Active</StatusBadge><StatusBadge>Inactive</StatusBadge></div>
        </div>
        {questions.length ? <div className="question-list">
          {questions.map((question, index) => (
            <article className={`question-item ${question.isActive ? "" : "question-item-inactive"}`} key={question.id}>
              <div className="question-order">{String(index + 1).padStart(2, "0")}<span><button className="icon-button compact" onClick={() => handleMove(question, -1)} disabled={index === 0} aria-label={`Move question ${index + 1} up`}><ArrowUp size={14} /></button><button className="icon-button compact" onClick={() => handleMove(question, 1)} disabled={index === questions.length - 1} aria-label={`Move question ${index + 1} down`}><ArrowDown size={14} /></button></span></div>
              <div className="question-copy">
                <div className="question-title-row"><h3>{question.text}</h3><span className={`question-required ${question.isRequired ? "" : "optional"}`}>{question.isRequired ? "Required" : "Optional"}</span></div>
                <div className="question-meta"><span>{question.type === "text" ? "Text answer" : "Multiple choice"}</span><span className="dot-separator" />{question.type === "multiple_choice" ? <span>{question.options?.join(" · ")}</span> : <span>Long-form response</span>}</div>
              </div>
              <div className="question-status"><StatusBadge tone={question.isActive ? "success" : "neutral"}>{question.isActive ? "Active" : "Inactive"}</StatusBadge></div>
              <div className="row-actions">
                <button className="icon-button" onClick={() => setEditor({ question })} aria-label={`Edit question ${index + 1}`} title="Edit"><Pencil size={16} /></button>
                <button className="icon-button" onClick={() => toggleActive(question)} aria-label={`${question.isActive ? "Deactivate" : "Activate"} question ${index + 1}`} title={question.isActive ? "Deactivate" : "Activate"}>{question.isActive ? <EyeOff size={16} /> : <Eye size={16} />}</button>
                <button className="icon-button icon-danger" onClick={() => handleDelete(question)} aria-label={`Delete question ${index + 1}`} title="Delete"><Trash2 size={16} /></button>
              </div>
            </article>
          ))}
        </div> : <EmptyState title="Your question library is empty" description="Add a question to start building a survey." action={<button className="button button-primary" onClick={() => setEditor({ question: null })}><Plus size={16} /> Add question</button>} />}
      </section>
      <div className="page-footnote">Question changes affect new demo surveys only. The existing Supabase schema does not yet include a required/optional flag.</div>
      {editor ? <QuestionEditor question={editor.question} order={Math.max(0, ...questions.map((question) => question.order)) + 1} onClose={() => setEditor(null)} notify={notify} /> : null}
      {previewOpen ? <QuestionPreview questions={questions} onClose={() => setPreviewOpen(false)} /> : null}
    </>
  );
}
