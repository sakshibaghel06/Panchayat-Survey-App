"use client";

import { useEffect, useState } from "react";
import { getSupabaseClient, isSupabaseConfigured } from "@/lib/supabase";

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

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void (async () => {
        if (!isSupabaseConfigured) throw new Error("Supabase is not configured.");
        const supabase = getSupabaseClient();
        const [surveyResult, panchayatResult] = await Promise.all([
          supabase.from("surveys").select("id,panchayat_id,latitude,longitude,finished_at").not("latitude", "is", null).not("longitude", "is", null),
          supabase.from("panchayats").select("id,name"),
        ]);
        if (surveyResult.error) throw surveyResult.error;
        if (panchayatResult.error) throw panchayatResult.error;
        setRows((surveyResult.data ?? []) as SurveyLocation[]);
        setNames(Object.fromEntries((panchayatResult.data ?? []).map((row) => [row.id, row.name])));
        setLoading(false);
      })().catch((caught) => {
        setError(caught instanceof Error ? caught.message : "Could not load locations.");
        setLoading(false);
      });
    }, 0);
    return () => window.clearTimeout(timer);
  }, []);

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
        {error ? <p role="alert" style={{ color: "var(--red)" }}>{error}</p> : null}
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
      </section>
    </main>
  );
}
