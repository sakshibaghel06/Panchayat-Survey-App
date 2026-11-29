"use client";

import { useMemo, useState } from "react";
import { Download, FileBarChart2 } from "lucide-react";
import type { DemoData } from "@/types/models";
import { buildPanchayatReport, filterSurveysByDate } from "@/services/report-service";
import { EmptyState, PageHeading, StatusBadge, formatDate, type NoticeKind } from "@/components/ui";

type Notify = (message: string, kind?: NoticeKind) => void;

function exportReport(data: DemoData, from: string, to: string, notify: Notify): void {
  const rows = buildPanchayatReport(data, from, to);
  const header = ["Panchayat", "District", "Block", "Surveys", "Completed", "Pending sync", "Completion rate"];
  const allRows = rows.map((row) => [
    row.panchayat.name,
    row.panchayat.district,
    row.panchayat.block,
    row.surveyCount,
    row.completedCount,
    row.pendingCount,
    `${row.completionRate}%`,
  ]);
  const encode = (value: string | number) => {
    const text = String(value).replaceAll('"', '""');
    return `"${/^[=+\-@\t\r]/.test(text) ? `'${text}` : text}"`;
  };
  const csv = [header, ...allRows].map((row) => row.map(encode).join(",")).join("\r\n");
  const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = `panchayat-survey-report-${new Date().toISOString().slice(0, 10)}.csv`;
  anchor.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  notify("Panchayat report downloaded as CSV.", "success");
}

export function ReportsScreen({ data, notify }: { data: DemoData; notify: Notify }) {
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const rows = useMemo(() => buildPanchayatReport(data, fromDate, toDate), [data, fromDate, toDate]);
  const filteredSurveys = useMemo(() => filterSurveysByDate(data.surveys, fromDate, toDate), [data.surveys, fromDate, toDate]);
  const total = filteredSurveys.length;
  const completed = filteredSurveys.filter((survey) => Boolean(survey.finishedAt)).length;
  const pending = filteredSurveys.filter((survey) => survey.syncStatus === "local" || survey.syncStatus === "pending").length;
  const maxCount = Math.max(...rows.map((row) => row.surveyCount), 1);

  return (
    <>
      <PageHeading
        eyebrow="ANALYTICS"
        title="Reports"
        description="Compare Panchayat activity and export a date-scoped summary."
        action={<button className="button button-secondary" onClick={() => exportReport(data, fromDate, toDate, notify)}><Download size={16} /> Download CSV</button>}
      />
      <section className="panel report-filter-panel">
        <div className="report-period-copy"><div className="report-icon"><FileBarChart2 size={18} /></div><div><b>Report period</b><span>Filter demo records by the date they were completed.</span></div></div>
        <div className="report-date-fields"><label className="date-filter"><span>From</span><input type="date" aria-label="Report start date" value={fromDate} max={toDate || undefined} onChange={(event) => setFromDate(event.target.value)} /></label><label className="date-filter"><span>To</span><input type="date" aria-label="Report end date" value={toDate} min={fromDate || undefined} onChange={(event) => setToDate(event.target.value)} /></label><span className="period-label">{fromDate || toDate ? `${fromDate || "Any time"} → ${toDate || "Today"}` : "All available dates"}</span></div>
      </section>
      <div className="report-metrics">
        <article className="report-metric"><span>Total surveys</span><strong>{total}</strong><small>Within selected period</small></article>
        <article className="report-metric"><span>Completed</span><strong>{completed}</strong><small>Survey responses saved</small></article>
        <article className="report-metric"><span>Awaiting sync</span><strong>{pending}</strong><small>Browser-local demo records</small></article>
        <article className="report-metric"><span>Completion rate</span><strong>{total ? `${Math.round((completed / total) * 100)}%` : "—"}</strong><small>For this demo dataset</small></article>
      </div>
      <section className="panel report-panel">
        <div className="panel-heading"><div><h2>Panchayat performance</h2><p>{fromDate || toDate ? "Filtered to selected dates" : "All dates in the local demo dataset"}</p></div><StatusBadge tone="blue">Browser-local</StatusBadge></div>
        {rows.length ? <>
          <div className="report-bars">{rows.map((row) => <div className="report-bar-row" key={row.panchayat.id}><div className="report-bar-name"><span>{row.panchayat.name}</span><small>{row.panchayat.district} · {row.surveyCount} surveys</small></div><div className="report-bar-track"><span style={{ width: `${Math.max((row.surveyCount / maxCount) * 100, row.surveyCount ? 4 : 0)}%` }} /></div><strong>{row.completionRate}%</strong></div>)}</div>
          <div className="table-scroll"><table className="data-table"><thead><tr><th>Panchayat</th><th>District / Block</th><th>Total surveys</th><th>Completed</th><th>Pending sync</th><th>Completion rate</th></tr></thead><tbody>{rows.map((row) => <tr key={row.panchayat.id}><td><b>{row.panchayat.name}</b></td><td>{row.panchayat.district} / {row.panchayat.block}</td><td>{row.surveyCount}</td><td>{row.completedCount}</td><td>{row.pendingCount}</td><td><span className="report-rate"><span style={{ width: `${row.completionRate}%` }} />{row.completionRate}%</span></td></tr>)}</tbody></table></div>
        </> : <EmptyState title="No Panchayats in this report" description="Add a Panchayat to the demo workspace to see report rows." />}
      </section>
      <div className="page-footnote">Report figures are calculated from the sample and browser-local records only; they are not live program statistics. Generated {formatDate(new Date().toISOString())}.</div>
    </>
  );
}
