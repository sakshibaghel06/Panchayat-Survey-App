"use client";

import { useEffect, useMemo, useState } from "react";
import { getSupabaseClient, isSupabaseConfigured } from "@/lib/supabase";
import { ReportPagination } from "@/components/report-pagination";
import { getReportDateBounds, getReportRange, REPORT_PAGE_SIZE } from "@/lib/report-query";

type SurveyRow = {
  id: string;
  panchayat_id: string;
  started_at: string;
  finished_at: string | null;
  latitude: number | null;
  longitude: number | null;
  accuracy_m: number | null;
  audio_path: string | null;
  sync_status: string;
  client_submission_id: string | null;
};

type PanchayatRow = { id: string; name: string };
type QuestionSnapshot = {
  text: string;
  option_1: string | null;
  option_2: string | null;
  option_3: string | null;
  option_4: string | null;
};
type AnswerRow = {
  survey_id: string;
  question_id: string;
  question_version_id: string | null;
  text_value: string | null;
  selected_option: number | null;
  questions: QuestionSnapshot | null;
  question_versions: (QuestionSnapshot & { version_number: number }) | null;
};

function csvCell(value: string | number | boolean | null | undefined): string {
  const text = String(value ?? "").replaceAll('"', '""');
  const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
  return `"${safe}"`;
}

export function LiveAdminSurveys() {
  const [surveys, setSurveys] = useState<SurveyRow[]>([]);
  const [panchayats, setPanchayats] = useState<PanchayatRow[]>([]);
  const [answers, setAnswers] = useState<AnswerRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [panchayatId, setPanchayatId] = useState("");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [status, setStatus] = useState("");
  const [selected, setSelected] = useState<SurveyRow | null>(null);
  const [page, setPage] = useState(0);
  const [total, setTotal] = useState(0);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    let active = true;
    void (async () => {
      if (!isSupabaseConfigured) throw new Error("Supabase is not configured.");
      const { data, error: panchayatError } = await getSupabaseClient()
        .from("panchayats")
        .select("id,name")
        .order("name");
      if (panchayatError) throw panchayatError;
      if (active) setPanchayats((data ?? []) as PanchayatRow[]);
    })().catch((caught) => {
      if (!active) return;
      setError(caught instanceof Error ? caught.message : "Could not load Panchayat filters.");
      setLoading(false);
    });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    let active = true;
    const timer = window.setTimeout(() => {
      setLoading(true);
      setError("");
      void (async () => {
      if (!isSupabaseConfigured) throw new Error("Supabase is not configured.");
      const supabase = getSupabaseClient();
      const { from, to } = getReportRange(page);
      const dateBounds = getReportDateBounds(dateFrom, dateTo);
      let surveyQuery = supabase
        .from("surveys")
        .select("id,panchayat_id,started_at,finished_at,latitude,longitude,accuracy_m,audio_path,sync_status,client_submission_id", { count: "exact" })
        .order("finished_at", { ascending: false, nullsFirst: false })
        .range(from, to);
      if (panchayatId) surveyQuery = surveyQuery.eq("panchayat_id", panchayatId);
      if (dateBounds.from) surveyQuery = surveyQuery.gte("finished_at", dateBounds.from);
      if (dateBounds.toExclusive) surveyQuery = surveyQuery.lt("finished_at", dateBounds.toExclusive);
      if (status) surveyQuery = surveyQuery.eq("sync_status", status);
      const { data: surveyData, count, error: surveyError } = await surveyQuery;
      if (surveyError) throw surveyError;
      const surveyRows = (surveyData ?? []) as SurveyRow[];
      const answerResult = surveyRows.length
        ? await supabase
          .from("answers")
          .select("survey_id,question_id,question_version_id,text_value,selected_option,questions(text,option_1,option_2,option_3,option_4),question_versions!answers_question_version_question_fk(version_number,text,option_1,option_2,option_3,option_4)")
          .in("survey_id", surveyRows.map((survey) => survey.id))
        : { data: [], error: null };
      if (answerResult.error) throw answerResult.error;
      if (!active) return;
      setSurveys(surveyRows);
      setAnswers((answerResult.data ?? []) as unknown as AnswerRow[]);
      setTotal(count ?? 0);
      if (surveyRows.length === 0 && page > 0 && count !== null && page * REPORT_PAGE_SIZE >= count) {
        setPage(Math.max(0, Math.ceil(count / REPORT_PAGE_SIZE) - 1));
      }
      setLoading(false);
      })().catch((caught) => {
        if (!active) return;
        setSurveys([]);
        setAnswers([]);
        setTotal(0);
        setError(caught instanceof Error ? caught.message : "Could not load survey results.");
        setLoading(false);
      });
    }, 0);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [page, panchayatId, dateFrom, dateTo, status, reload]);

  const visible = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return surveys.filter((survey) => {
      const panchayat = panchayats.find((row) => row.id === survey.panchayat_id);
      return !needle || [survey.id, survey.client_submission_id, panchayat?.name].some((value) => value?.toLowerCase().includes(needle));
    });
  }, [surveys, panchayats, search]);

  async function signedUrl(path: string) {
    try {
      const supabase = getSupabaseClient();
      const { data, error: urlError } = await supabase.storage.from("survey-audio").createSignedUrl(path, 300);
      if (urlError || !data?.signedUrl) throw urlError ?? new Error("Recording URL was unavailable.");
      window.open(data.signedUrl, "_blank", "noopener,noreferrer");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not open the recording.");
    }
  }

  function exportCsv() {
    const header = ["Survey ID","Panchayat","Started","Finished","Latitude","Longitude","Accuracy","Question","Question version","Answer","Audio available","Sync status"];
    const rows = visible.flatMap((survey) => {
      const panchayat = panchayats.find((row) => row.id === survey.panchayat_id)?.name ?? "Unknown";
      const surveyAnswers = answers.filter((answer) => answer.survey_id === survey.id);
      if (!surveyAnswers.length) {
        return [[survey.id,panchayat,survey.started_at,survey.finished_at ?? "",survey.latitude,survey.longitude,survey.accuracy_m,"","","",Boolean(survey.audio_path),"No private URL"]];
      }
      return surveyAnswers.map((answer) => {
        const question = answer.question_versions ?? answer.questions;
        let result = answer.text_value ?? "";
        if (answer.selected_option && question) result = question[`option_${answer.selected_option}` as "option_1" | "option_2" | "option_3" | "option_4"] ?? String(answer.selected_option);
        const questionLabel = question?.text ?? "";
        return [survey.id,panchayat,survey.started_at,survey.finished_at ?? "",survey.latitude,survey.longitude,survey.accuracy_m,questionLabel,answer.question_versions?.version_number ?? "Version unavailable",result,Boolean(survey.audio_path),survey.sync_status];
      });
    });
    const csv = [header, ...rows].map((row) => row.map(csvCell).join(",")).join("\r\n");
    const url = URL.createObjectURL(new Blob(["\ufeff" + csv], { type: "text/csv;charset=utf-8" }));
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `panchayat-survey-results-${new Date().toISOString().slice(0, 10)}.csv`;
    anchor.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  if (loading) return <main className="loading-screen"><span className="loading-spinner" /><p>Loading survey results...</p></main>;

  return (
    <main style={{ minHeight: "100vh", padding: 24, background: "var(--canvas)" }}>
      <section style={{ maxWidth: 1100, margin: "0 auto" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
          <h1>Survey results</h1>
          <button className="button button-secondary" onClick={exportCsv} disabled={!visible.length}>Export this page</button>
        </div>
        {error ? <p role="alert" style={{ color: "var(--red)" }}>{error} <button className="button button-secondary" onClick={() => setReload((value) => value + 1)}>Try again</button></p> : null}
        <div style={{ display: "flex", gap: 12, flexWrap: "wrap", marginBottom: 16 }}>
          <input aria-label="Search this page" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search this page" style={{ padding: 10, borderRadius: 8, border: "1px solid var(--line-strong)", minWidth: 220 }} />
          <select aria-label="Filter Panchayat" value={panchayatId} onChange={(event) => { setPanchayatId(event.target.value); setPage(0); }} style={{ padding: 10, borderRadius: 8, border: "1px solid var(--line-strong)" }}>
            <option value="">All Panchayats</option>
            {panchayats.map((row) => <option key={row.id} value={row.id}>{row.name}</option>)}
          </select>
          <input aria-label="Start date" type="date" value={dateFrom} max={dateTo || undefined} onChange={(event) => { setDateFrom(event.target.value); setPage(0); }} style={{ padding: 10, borderRadius: 8, border: "1px solid var(--line-strong)" }} />
          <input aria-label="End date" type="date" value={dateTo} min={dateFrom || undefined} onChange={(event) => { setDateTo(event.target.value); setPage(0); }} style={{ padding: 10, borderRadius: 8, border: "1px solid var(--line-strong)" }} />
          <select aria-label="Filter submission status" value={status} onChange={(event) => { setStatus(event.target.value); setPage(0); }} style={{ padding: 10, borderRadius: 8, border: "1px solid var(--line-strong)" }}>
            <option value="">All statuses</option>
            <option value="uploaded">Uploaded</option>
            <option value="pending">Pending</option>
            <option value="syncing">Syncing</option>
            <option value="failed">Failed</option>
          </select>
        </div>
        <div style={{ background: "white", border: "1px solid var(--line)", borderRadius: 14, overflowX: "auto" }}>
          <table className="data-table" style={{ width: "100%" }}>
            <thead><tr><th>Survey</th><th>Panchayat</th><th>Finished</th><th>Location</th><th>Recording</th><th>Status</th><th><span className="visually-hidden">Actions</span></th></tr></thead>
            <tbody>{visible.map((survey) => (
              <tr key={survey.id}>
                <td>{survey.id.slice(0, 8)}</td>
                <td>{panchayats.find((row) => row.id === survey.panchayat_id)?.name ?? "Unknown"}</td>
                <td>{survey.finished_at ?? "—"}</td>
                <td>{survey.latitude != null && survey.longitude != null ? <a href={`https://www.google.com/maps?q=${survey.latitude},${survey.longitude}`} target="_blank" rel="noreferrer">{survey.latitude.toFixed(5)}, {survey.longitude.toFixed(5)}</a> : "Not captured"}</td>
                <td>{survey.audio_path ? <button className="button button-secondary" onClick={() => signedUrl(survey.audio_path!)}>Play</button> : "Unavailable"}</td>
                <td>{survey.sync_status}</td>
                <td><button className="button button-secondary" onClick={() => setSelected(survey)}>View</button></td>
              </tr>
            ))}</tbody>
          </table>
          {!visible.length ? <p style={{ padding: 18 }}>{surveys.length ? "No current-page surveys match this search." : "No survey results match the selected filters."}</p> : null}
        </div>
        <ReportPagination page={page} pageSize={REPORT_PAGE_SIZE} total={total} onPageChange={setPage} />
        {selected ? (
          <div className="modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setSelected(null); }}>
            <section className="modal-card modal-card-narrow" role="dialog" aria-modal="true" aria-label="Survey details">
              <div className="modal-heading"><div><p className="eyebrow">LIVE SURVEY RECORD</p><h2>Submission details</h2></div><button className="icon-button" onClick={() => setSelected(null)} aria-label="Close survey details">×</button></div>
              <div className="detail-grid">
                <div><span>Survey ID</span><b>{selected.id}</b></div>
                <div><span>Panchayat</span><b>{panchayats.find((row) => row.id === selected.panchayat_id)?.name ?? "Unknown"}</b></div>
                <div><span>Started</span><b>{selected.started_at}</b></div>
                <div><span>Finished</span><b>{selected.finished_at ?? "Not completed"}</b></div>
                <div><span>Location</span><b>{selected.latitude != null && selected.longitude != null ? `${selected.latitude.toFixed(6)}, ${selected.longitude.toFixed(6)} ±${selected.accuracy_m ?? "—"} m` : "Not captured"}</b></div>
                <div><span>Status</span><b>{selected.sync_status}</b></div>
              </div>
              <section className="answer-section">
                <div className="modal-section-heading"><h3>Responses</h3><span>{answers.filter((answer) => answer.survey_id === selected.id).length} answers</span></div>
                {answers.filter((answer) => answer.survey_id === selected.id).map((answer) => {
                  const question = answer.question_versions ?? answer.questions;
                  const value = answer.selected_option && question
                    ? question[`option_${answer.selected_option}` as "option_1" | "option_2" | "option_3" | "option_4"] ?? String(answer.selected_option)
                    : answer.text_value ?? "No response";
                  return <article className="answer-detail" key={`${answer.survey_id}-${answer.question_id}`}><h4>{question?.text ?? "Question unavailable"}{answer.question_versions ? ` (version ${answer.question_versions.version_number})` : " (legacy answer; historical question version unavailable)"}</h4><p>{value}</p></article>;
                })}
              </section>
              {selected.audio_path ? <button className="button button-secondary" onClick={() => signedUrl(selected.audio_path!)}>Open authorized audio</button> : null}
              <div className="modal-actions"><button className="button button-primary" onClick={() => setSelected(null)}>Close</button></div>
            </section>
          </div>
        ) : null}
      </section>
    </main>
  );
}
