"use client";

import { useEffect, useState } from "react";
import { getSupabaseClient, isSupabaseConfigured } from "@/lib/supabase";
import { ReportPagination } from "@/components/report-pagination";
import { getReportDateBounds, getReportRange, REPORT_PAGE_SIZE } from "@/lib/report-query";

type SurveyLocation = {
  id: string;
  panchayat_id: string;
  latitude: number | null;
  longitude: number | null;
  finished_at: string | null;
};

export function LiveAdminMap() {
  const [rows, setRows] = useState<SurveyLocation[]>([]);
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
        .select("id,panchayat_id,latitude,longitude,finished_at", { count: "exact" })
        .not("latitude", "is", null)
        .not("longitude", "is", null)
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
      setRows((surveyResult.data ?? []) as SurveyLocation[]);
      setTotal(surveyResult.count ?? 0);
      setNames(Object.fromEntries((panchayatResult.data ?? []).map((row) => [row.id, row.name])));
      setLoading(false);
      })().catch((caught) => {
        if (!active) return;
        setRows([]);
        setTotal(0);
        setError(caught instanceof Error ? caught.message : "Could not load locations.");
        setLoading(false);
      });
    }, 0);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [page, panchayatId, dateFrom, dateTo, reload]);

  if (loading) return <main className="loading-screen"><span className="loading-spinner" /><p>Loading locations...</p></main>;
  const valid = rows.filter((row) => row.latitude != null && row.longitude != null);
  const center = valid[0];
  const mapUrl = center
    ? `https://www.openstreetmap.org/export/embed.html?bbox=${center.longitude! - 0.15}%2C${center.latitude! - 0.15}%2C${center.longitude! + 0.15}%2C${center.latitude! + 0.15}&marker=${center.latitude}%2C${center.longitude}`
    : null;
  return (
    <main style={{ minHeight: "100vh", padding: 24, background: "var(--canvas)" }}>
      <section style={{ maxWidth: 1000, margin: "0 auto" }}>
        <h1>Survey locations</h1>
        {error ? <p role="alert" style={{ color: "var(--red)" }}>{error} <button className="button button-secondary" onClick={() => setReload((value) => value + 1)}>Try again</button></p> : null}
        <div className="report-filters">
          <select aria-label="Filter Panchayat" value={panchayatId} onChange={(event) => { setPanchayatId(event.target.value); setPage(0); }}>
            <option value="">All Panchayats</option>
            {Object.entries(names).map(([id, name]) => <option key={id} value={id}>{name}</option>)}
          </select>
          <input aria-label="Start date" type="date" value={dateFrom} max={dateTo || undefined} onChange={(event) => { setDateFrom(event.target.value); setPage(0); }} />
          <input aria-label="End date" type="date" value={dateTo} min={dateFrom || undefined} onChange={(event) => { setDateTo(event.target.value); setPage(0); }} />
        </div>
        {!valid.length ? <p>No valid GPS coordinates are available.</p> : (
          <div style={{ display: "grid", gap: 14 }}>
            {mapUrl ? <iframe title="Recorded survey locations" src={mapUrl} style={{ width: "100%", height: 420, border: "1px solid var(--line)", borderRadius: 12 }} /> : null}
            {valid.map((row) => (
              <article key={row.id} style={{ background: "white", border: "1px solid var(--line)", borderRadius: 12, padding: 16 }}>
                <b>{names[row.panchayat_id] ?? "Unknown Panchayat"}</b>
                <p>{row.finished_at ?? "In progress"} · {row.latitude?.toFixed(6)}, {row.longitude?.toFixed(6)}</p>
                <a className="button button-secondary" href={`https://www.google.com/maps?q=${row.latitude},${row.longitude}`} target="_blank" rel="noreferrer">Open in maps</a>
              </article>
            ))}
          </div>
        )}
        <ReportPagination page={page} pageSize={REPORT_PAGE_SIZE} total={total} onPageChange={setPage} />
      </section>
    </main>
  );
}
