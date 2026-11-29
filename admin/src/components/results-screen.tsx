"use client";

import { useMemo, useState } from "react";
import { Download, ExternalLink, Eye, FileAudio2, MapPin, Search, X } from "lucide-react";
import type { DemoData, Survey } from "@/types/models";
import { EmptyState, PageHeading, StatusBadge, formatDate, type NoticeKind } from "@/components/ui";

type Notify = (message: string, kind?: NoticeKind) => void;

function csvCell(value: string | number | null | undefined): string {
  const text = String(value ?? "").replaceAll('"', '""');
  const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
  return `"${safe}"`;
}

function exportSurveys(surveys: Survey[], data: DemoData, notify: Notify): void {
  if (!surveys.length) {
    notify("There are no visible results to export.", "info");
    return;
  }
  const header = ["Survey ID", "Panchayat", "Operator", "Started", "Submitted", "Latitude", "Longitude", "GPS accuracy (m)", "Answers", "Audio metadata", "Storage status"];
  const rows = surveys.map((survey) => {
    const panchayat = data.panchayats.find((item) => item.id === survey.panchayatId);
    return [
      survey.id,
      panchayat?.name ?? "Unknown",
      survey.operatorName,
      survey.startedAt,
      survey.finishedAt ?? "",
      survey.location?.latitude ?? "",
      survey.location?.longitude ?? "",
      survey.location?.accuracyM ?? "",
      survey.answers.length,
      survey.audio.status === "recorded_local" ? "Sample metadata only; no file" : "Not recorded",
      "Browser-local demo; not uploaded",
    ];
  });
  const csv = [header, ...rows].map((row) => row.map(csvCell).join(",")).join("\r\n");
  const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = `panchayat-survey-results-${new Date().toISOString().slice(0, 10)}.csv`;
  anchor.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  notify(`${surveys.length} local demo result${surveys.length === 1 ? "" : "s"} exported.`, "success");
}

function SurveyDetails({ survey, data, onClose }: { survey: Survey; data: DemoData; onClose: () => void }) {
  const panchayat = data.panchayats.find((item) => item.id === survey.panchayatId);
  const mapsUrl = survey.location
    ? `https://www.google.com/maps?q=${survey.location.latitude},${survey.location.longitude}`
    : null;
  return (
    <div className="modal-backdrop" role="presentation" onMouseDown={(event) => {
      if (event.target === event.currentTarget) onClose();
    }}>
      <section className="modal-card modal-card-narrow result-detail-modal" role="dialog" aria-modal="true" aria-labelledby="survey-details-title">
        <div className="modal-heading">
          <div><p className="eyebrow">SURVEY RECORD · DEMO</p><h2 id="survey-details-title">Submission details</h2></div>
          <button className="icon-button" onClick={onClose} aria-label="Close dialog"><X size={19} /></button>
        </div>
        <div className="survey-id-strip"><span>Survey reference</span><strong>{survey.id}</strong></div>
        <div className="detail-grid">
          <div><span>Panchayat</span><b>{panchayat?.name ?? "Unknown"}</b></div>
          <div><span>Operator</span><b>{survey.operatorName}</b></div>
          <div><span>Started</span><b>{formatDate(survey.startedAt, { dateStyle: "medium", timeStyle: "short" })}</b></div>
          <div><span>Submitted</span><b>{formatDate(survey.finishedAt, { dateStyle: "medium", timeStyle: "short" })}</b></div>
          <div><span>Local data status</span><StatusBadge tone="warning">Not synced</StatusBadge></div>
          <div><span>Audio recording</span><b>{survey.audio.status === "recorded_local" ? "Sample metadata only" : "Not recorded"}</b></div>
        </div>
        <section className="location-detail">
          <div className="section-icon"><MapPin size={17} /></div>
          <div><b>GPS location</b>{survey.location ? <p>{survey.location.latitude.toFixed(6)}, {survey.location.longitude.toFixed(6)} · ±{survey.location.accuracyM ?? "—"} m</p> : <p>No GPS coordinates were captured for this record.</p>}</div>
          {mapsUrl ? <a href={mapsUrl} target="_blank" rel="noreferrer" className="icon-button" aria-label="Open coordinates in maps"><ExternalLink size={16} /></a> : null}
        </section>
        <section className="answer-section"><div className="modal-section-heading"><h3>Responses</h3><span>{survey.answers.length} answers</span></div>
          {survey.answers.length ? survey.answers.map((answer, index) => <article className="answer-detail" key={`${answer.questionId}-${index}`}><span>Question {index + 1}</span><h4>{answer.questionText}</h4><p>{answer.selectedLabel ?? answer.textValue ?? "No response"}</p></article>) : <p className="field-hint">No answer data is attached to this sample record.</p>}
        </section>
        <div className="security-note"><FileAudio2 size={17} /><span>Audio is never stored in public folders. Sample rows do not contain audio files; private playback needs the Phase 2 API and signed access.</span></div>
        <div className="modal-actions"><button className="button button-primary" onClick={onClose}>Close details</button></div>
      </section>
    </div>
  );
}

export function ResultsScreen({ data, notify }: { data: DemoData; notify: Notify }) {
  const [search, setSearch] = useState("");
  const [panchayatFilter, setPanchayatFilter] = useState("");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [selectedSurvey, setSelectedSurvey] = useState<Survey | null>(null);
  const [audioNotice, setAudioNotice] = useState(false);
  const filtered = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return [...data.surveys]
      .filter((survey) => {
        const panchayat = data.panchayats.find((item) => item.id === survey.panchayatId);
        const searchable = [survey.id, survey.operatorName, panchayat?.name, panchayat?.code].some((value) => value?.toLowerCase().includes(needle));
        const date = survey.finishedAt?.slice(0, 10) ?? survey.startedAt.slice(0, 10);
        return (!needle || searchable)
          && (!panchayatFilter || survey.panchayatId === panchayatFilter)
          && (!fromDate || date >= fromDate)
          && (!toDate || date <= toDate);
      })
      .sort((a, b) => (b.finishedAt ?? b.startedAt).localeCompare(a.finishedAt ?? a.startedAt));
  }, [data.surveys, data.panchayats, search, panchayatFilter, fromDate, toDate]);

  return (
    <>
      <PageHeading
        eyebrow="FIELD DATA"
        title="Survey results"
        description="Review submissions, responses, GPS metadata, and local recording status."
        action={<button className="button button-secondary" onClick={() => exportSurveys(filtered, data, notify)}><Download size={16} /> Export CSV</button>}
      />
      {audioNotice ? <div className="inline-notice"><FileAudio2 size={16} />This demo record has audio metadata only. Private audio playback is available after a secure backend upload flow is connected.<button className="text-button" onClick={() => setAudioNotice(false)} aria-label="Dismiss audio note">Dismiss</button></div> : null}
      <section className="panel table-panel">
        <div className="table-toolbar results-toolbar">
          <div className="toolbar-search"><Search size={17} aria-hidden="true" /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Survey ID, Panchayat or operator" aria-label="Search survey results" /></div>
          <label className="select-filter"><span className="visually-hidden">Filter by Panchayat</span><select value={panchayatFilter} onChange={(event) => setPanchayatFilter(event.target.value)}><option value="">All Panchayats</option>{data.panchayats.map((item) => <option value={item.id} key={item.id}>{item.name}</option>)}</select></label>
          <label className="date-filter"><span>From</span><input aria-label="Start date" type="date" value={fromDate} max={toDate || undefined} onChange={(event) => setFromDate(event.target.value)} /></label>
          <label className="date-filter"><span>To</span><input aria-label="End date" type="date" value={toDate} min={fromDate || undefined} onChange={(event) => setToDate(event.target.value)} /></label>
          <span className="result-count">{filtered.length} result{filtered.length === 1 ? "" : "s"}</span>
        </div>
        {filtered.length ? <div className="table-scroll">
          <table className="data-table">
            <thead><tr><th>Survey</th><th>Panchayat</th><th>Operator</th><th>Submitted</th><th>Responses</th><th>GPS</th><th>Audio</th><th><span className="visually-hidden">Actions</span></th></tr></thead>
            <tbody>{filtered.map((survey) => {
              const panchayat = data.panchayats.find((item) => item.id === survey.panchayatId);
              return <tr key={survey.id}>
                <td><span className="table-primary">{survey.id.slice(-8).toUpperCase()}</span></td>
                <td>{panchayat?.name ?? "Unknown"}</td>
                <td>{survey.operatorName}</td>
                <td>{formatDate(survey.finishedAt, { day: "numeric", month: "short", year: "numeric" })}</td>
                <td><span className="count-cell">{survey.answers.length} answers</span></td>
                <td>{survey.location ? <a className="location-link" href={`https://www.google.com/maps?q=${survey.location.latitude},${survey.location.longitude}`} target="_blank" rel="noreferrer"><MapPin size={14} /> View map</a> : <span className="cell-caption">Not captured</span>}</td>
                <td>{survey.audio.status === "recorded_local" ? <button className="audio-status-button" onClick={() => setAudioNotice(true)}><FileAudio2 size={15} /> Metadata</button> : <span className="cell-caption">None</span>}</td>
                <td><button className="icon-button" onClick={() => setSelectedSurvey(survey)} aria-label={`View survey ${survey.id}`} title="View survey"><Eye size={16} /></button></td>
              </tr>;
            })}</tbody>
          </table>
        </div> : <EmptyState title="No survey results found" description="Change the search or date filters, or complete a demo survey as an operator." />}
      </section>
      <div className="page-footnote">All visible records are stored in this browser only. They are not shared with the mobile app or a Supabase project.</div>
      {selectedSurvey ? <SurveyDetails survey={selectedSurvey} data={data} onClose={() => setSelectedSurvey(null)} /> : null}
    </>
  );
}
