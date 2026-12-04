"use client";

import { useEffect, useState } from "react";
import { getSupabaseClient, isSupabaseConfigured } from "@/lib/supabase";
import { ReportPagination } from "@/components/report-pagination";
import { getReportDateBounds, getReportRange, REPORT_PAGE_SIZE } from "@/lib/report-query";

type RecordingRow = { id: string; panchayat_id: string; audio_path: string; finished_at: string | null };

export function LiveAdminRecordings() {
  const [rows, setRows] = useState<RecordingRow[]>([]);
  const [names, setNames] = useState<Record<string, string>>({});
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [page, setPage] = useState(0);
  const [total, setTotal] = useState(0);
  const [panchayatId, setPanchayatId] = useState("");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [reload, setReload] = useState(0);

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
        .select("id,panchayat_id,audio_path,finished_at", { count: "exact" })
        .not("audio_path", "is", null)
        .order("finished_at", { ascending: false, nullsFirst: false })
        .range(from, to);
      if (panchayatId) surveyQuery = surveyQuery.eq("panchayat_id", panchayatId);
      if (dateBounds.from) surveyQuery = surveyQuery.gte("finished_at", dateBounds.from);
      if (dateBounds.toExclusive) surveyQuery = surveyQuery.lt("finished_at", dateBounds.toExclusive);
      const [surveyResult, panchayatResult] = await Promise.all([
        surveyQuery,
        supabase.from("panchayats").select("id,name").order("name"),
      ]);
      if (surveyResult.error) throw surveyResult.error;
      if (panchayatResult.error) throw panchayatResult.error;
      if (!active) return;
      setRows((surveyResult.data ?? []) as RecordingRow[]);
      setTotal(surveyResult.count ?? 0);
      setNames(Object.fromEntries((panchayatResult.data ?? []).map((row) => [row.id, row.name])));
      setLoading(false);
      })().catch((caught) => {
        if (!active) return;
        setRows([]);
        setTotal(0);
        setError(caught instanceof Error ? caught.message : "Could not load recordings.");
        setLoading(false);
      });
    }, 0);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [page, panchayatId, dateFrom, dateTo, reload]);

  async function play(path: string) {
    try {
      const supabase = getSupabaseClient();
      const { data, error: signedError } = await supabase.storage.from("survey-audio").createSignedUrl(path, 300);
      if (signedError || !data?.signedUrl) throw signedError ?? new Error("Recording is unavailable.");
      window.open(data.signedUrl, "_blank", "noopener,noreferrer");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not open recording.");
    }
  }

  if (loading) return <main className="loading-screen"><span className="loading-spinner" /><p>Loading recordings...</p></main>;
  return (
    <main style={{ minHeight: "100vh", padding: 24, background: "var(--canvas)" }}>
      <section style={{ maxWidth: 1000, margin: "0 auto" }}>
        <h1>Audio recordings</h1>
        {error ? <p role="alert" style={{ color: "var(--red)" }}>{error} <button className="button button-secondary" onClick={() => setReload((value) => value + 1)}>Try again</button></p> : null}
        <div className="report-filters">
          <select aria-label="Filter Panchayat" value={panchayatId} onChange={(event) => { setPanchayatId(event.target.value); setPage(0); }}>
            <option value="">All Panchayats</option>
            {Object.entries(names).map(([id, name]) => <option key={id} value={id}>{name}</option>)}
          </select>
          <input aria-label="Start date" type="date" value={dateFrom} max={dateTo || undefined} onChange={(event) => { setDateFrom(event.target.value); setPage(0); }} />
          <input aria-label="End date" type="date" value={dateTo} min={dateFrom || undefined} onChange={(event) => { setDateTo(event.target.value); setPage(0); }} />
        </div>
        {!rows.length ? <p>No authorized recordings are available.</p> : rows.map((row) => (
          <article key={row.id} style={{ background: "white", border: "1px solid var(--line)", borderRadius: 12, padding: 16, marginTop: 10 }}>
            <b>{names[row.panchayat_id] ?? "Unknown Panchayat"}</b>
            <p>{row.finished_at ?? "Unknown date"} · Survey {row.id.slice(0, 8)}</p>
            <button className="button button-secondary" onClick={() => play(row.audio_path)}>Open authorized recording</button>
          </article>
        ))}
        <ReportPagination page={page} pageSize={REPORT_PAGE_SIZE} total={total} onPageChange={setPage} />
      </section>
    </main>
  );
}
