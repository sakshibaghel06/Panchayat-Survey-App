"use client";

import { useEffect, useState } from "react";
import { getSupabaseClient, isSupabaseConfigured } from "@/lib/supabase";

type RecordingRow = { id: string; panchayat_id: string; audio_path: string; finished_at: string | null };

export function LiveAdminRecordings() {
  const [rows, setRows] = useState<RecordingRow[]>([]);
  const [names, setNames] = useState<Record<string, string>>({});
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void (async () => {
        if (!isSupabaseConfigured) throw new Error("Supabase is not configured.");
        const supabase = getSupabaseClient();
        const [surveyResult, panchayatResult] = await Promise.all([
          supabase.from("surveys").select("id,panchayat_id,audio_path,finished_at").not("audio_path", "is", null).order("finished_at", { ascending: false }),
          supabase.from("panchayats").select("id,name"),
        ]);
        if (surveyResult.error) throw surveyResult.error;
        if (panchayatResult.error) throw panchayatResult.error;
        setRows((surveyResult.data ?? []) as RecordingRow[]);
        setNames(Object.fromEntries((panchayatResult.data ?? []).map((row) => [row.id, row.name])));
        setLoading(false);
      })().catch((caught) => {
        setError(caught instanceof Error ? caught.message : "Could not load recordings.");
        setLoading(false);
      });
    }, 0);
    return () => window.clearTimeout(timer);
  }, []);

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
        {error ? <p role="alert" style={{ color: "var(--red)" }}>{error}</p> : null}
        {!rows.length ? <p>No authorized recordings are available.</p> : rows.map((row) => (
          <article key={row.id} style={{ background: "white", border: "1px solid var(--line)", borderRadius: 12, padding: 16, marginTop: 10 }}>
            <b>{names[row.panchayat_id] ?? "Unknown Panchayat"}</b>
            <p>{row.finished_at ?? "Unknown date"} · Survey {row.id.slice(0, 8)}</p>
            <button className="button button-secondary" onClick={() => play(row.audio_path)}>Open authorized recording</button>
          </article>
        ))}
      </section>
    </main>
  );
}
