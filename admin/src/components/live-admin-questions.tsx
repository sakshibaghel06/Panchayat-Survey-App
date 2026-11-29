"use client";

import { useEffect, useState } from "react";
import { getSupabaseClient, isSupabaseConfigured } from "@/lib/supabase";

type Question = {
  id: string;
  sort_order: number;
  text: string;
  type: "text" | "multiple_choice";
  option_1: string | null;
  option_2: string | null;
  option_3: string | null;
  option_4: string | null;
  is_active: boolean;
  is_required: boolean;
};

export function LiveAdminQuestions() {
  const [rows, setRows] = useState<Question[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [text, setText] = useState("");
  const [type, setType] = useState<"text" | "multiple_choice">("text");
  const [options, setOptions] = useState(["", "", "", ""]);
  const [required, setRequired] = useState(true);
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

  async function createQuestion(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      if (type === "multiple_choice" && options.some((option) => !option.trim())) {
        throw new Error("All four multiple-choice options are required.");
      }
      const supabase = getSupabaseClient();
      const { error: insertError } = await supabase.from("questions").insert({
        text: text.trim(),
        type,
        sort_order: rows.length ? Math.max(...rows.map((row) => row.sort_order)) + 1 : 1,
        is_active: true,
        is_required: required,
        option_1: type === "multiple_choice" ? options[0].trim() : null,
        option_2: type === "multiple_choice" ? options[1].trim() : null,
        option_3: type === "multiple_choice" ? options[2].trim() : null,
        option_4: type === "multiple_choice" ? options[3].trim() : null,
      });
      if (insertError) throw insertError;
      setText("");
      setOptions(["", "", "", ""]);
      await load();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not create question.");
    } finally {
      setBusy(false);
    }
  }

  async function toggleQuestion(row: Question) {
    setBusy(true);
    setError("");
    try {
      const supabase = getSupabaseClient();
      const { error: updateError } = await supabase.from("questions").update({ is_active: !row.is_active }).eq("id", row.id);
      if (updateError) throw updateError;
      await load();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not update question.");
    } finally {
      setBusy(false);
    }
  }

  async function deleteQuestion(row: Question) {
    if (!window.confirm(`Deactivate or delete "${row.text}"? Deactivation is reversible.`)) return;
    setBusy(true);
    setError("");
    try {
      const supabase = getSupabaseClient();
      const { error: updateError } = await supabase.from("questions").update({ is_active: false }).eq("id", row.id);
      if (updateError) throw updateError;
      await load();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not deactivate question.");
    } finally {
      setBusy(false);
    }
  }

  async function editQuestion(row: Question) {
    const nextText = window.prompt("Question text", row.text);
    if (nextText === null) return;
    const nextRequired = window.confirm("Keep this question required? Choose Cancel for optional.");
    let nextOptions: [string | null, string | null, string | null, string | null] = [row.option_1, row.option_2, row.option_3, row.option_4];
    if (row.type === "multiple_choice") {
      const options = [
        window.prompt("Option 1", row.option_1 ?? ""),
        window.prompt("Option 2", row.option_2 ?? ""),
        window.prompt("Option 3", row.option_3 ?? ""),
        window.prompt("Option 4", row.option_4 ?? ""),
      ];
      if (options.some((option) => option === null || !option.trim())) return;
      nextOptions = options.map((option) => option!.trim()) as [string, string, string, string];
    }
    setBusy(true);
    setError("");
    try {
      const supabase = getSupabaseClient();
      const { error: updateError } = await supabase
        .from("questions")
        .update({
          text: nextText.trim(),
          is_required: nextRequired,
          option_1: nextOptions[0],
          option_2: nextOptions[1],
          option_3: nextOptions[2],
          option_4: nextOptions[3],
        })
        .eq("id", row.id);
      if (updateError) throw updateError;
      await load();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not edit question.");
    } finally {
      setBusy(false);
    }
  }

  async function moveQuestion(row: Question, direction: -1 | 1) {
    const sorted = [...rows].sort((a, b) => a.sort_order - b.sort_order);
    const index = sorted.findIndex((item) => item.id === row.id);
    const swap = sorted[index + direction];
    if (!swap) return;
    setBusy(true);
    setError("");
    try {
      const supabase = getSupabaseClient();
      const first = await supabase.from("questions").update({ sort_order: swap.sort_order }).eq("id", row.id);
      if (first.error) throw first.error;
      const second = await supabase.from("questions").update({ sort_order: row.sort_order }).eq("id", swap.id);
      if (second.error) throw second.error;
      await load();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not reorder questions.");
    } finally {
      setBusy(false);
    }
  }

  if (loading) return <main className="loading-screen"><span className="loading-spinner" /><p>Loading questions...</p></main>;

  return (
    <main style={{ minHeight: "100vh", padding: 24, background: "var(--canvas)" }}>
      <section style={{ maxWidth: 1000, margin: "0 auto" }}>
        <h1>Survey questions</h1>
        {error ? <p role="alert" style={{ color: "var(--red)" }}>{error}</p> : null}
        <form onSubmit={createQuestion} style={{ background: "white", border: "1px solid var(--line)", borderRadius: 14, padding: 18, display: "grid", gap: 12 }}>
          <h2>Add question</h2>
          <label className="field-label">Question text<textarea required rows={3} value={text} onChange={(event) => setText(event.target.value)} /></label>
          <label className="field-label">Answer type<select value={type} onChange={(event) => setType(event.target.value as "text" | "multiple_choice")}><option value="text">Text</option><option value="multiple_choice">Multiple choice</option></select></label>
          {type === "multiple_choice" ? options.map((option, index) => (
            <label className="field-label" key={index}>Option {index + 1}<input required value={option} onChange={(event) => setOptions((current) => current.map((value, optionIndex) => optionIndex === index ? event.target.value : value))} /></label>
          )) : null}
          <label className="check-option"><input type="checkbox" checked={required} onChange={(event) => setRequired(event.target.checked)} /><span><b>Required</b></span></label>
          <button className="button button-primary" disabled={busy}>{busy ? "Saving..." : "Add question"}</button>
        </form>
        <section style={{ marginTop: 20, display: "grid", gap: 10 }}>
          {rows.map((row) => (
            <article key={row.id} style={{ background: "white", border: "1px solid var(--line)", borderRadius: 12, padding: 16 }}>
              <b>{row.sort_order}. {row.text}</b>
              <p>{row.type === "text" ? "Text answer" : [row.option_1, row.option_2, row.option_3, row.option_4].join(" · ")}</p>
              <p>Status: {row.is_active ? "Active" : "Inactive"} · {row.is_required ? "Required" : "Optional"}</p>
              <button className="button button-secondary" disabled={busy} onClick={() => moveQuestion(row, -1)}>Move up</button>{" "}
              <button className="button button-secondary" disabled={busy} onClick={() => moveQuestion(row, 1)}>Move down</button>{" "}
              <button className="button button-secondary" disabled={busy} onClick={() => editQuestion(row)}>Edit</button>{" "}
              <button className="button button-secondary" disabled={busy} onClick={() => toggleQuestion(row)}>{row.is_active ? "Deactivate" : "Activate"}</button>{" "}
              <button className="button button-secondary" disabled={busy || !row.is_active} onClick={() => deleteQuestion(row)}>Delete</button>
            </article>
          ))}
        </section>
      </section>
    </main>
  );
}
