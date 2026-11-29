import {
  Activity,
  ArrowDownRight,
  ArrowUpRight,
  ClipboardCheck,
  MapPinned,
  UsersRound,
} from "lucide-react";
import type { DemoData, DemoUser, Survey } from "@/types/models";
import { PageHeading, StatusBadge, formatDate } from "@/components/ui";

function monthSeries(surveys: Survey[]): Array<{ label: string; count: number }> {
  const current = new Date();
  return Array.from({ length: 7 }, (_, index) => {
    const date = new Date(current.getFullYear(), current.getMonth() - (6 - index), 1);
    const year = date.getFullYear();
    const month = date.getMonth();
    return {
      label: new Intl.DateTimeFormat("en", { month: "short" }).format(date),
      count: surveys.filter((survey) => {
        const finished = survey.finishedAt ? new Date(survey.finishedAt) : null;
        return finished && finished.getFullYear() === year && finished.getMonth() === month;
      }).length,
    };
  });
}

function CompletionChart({ surveys }: { surveys: Survey[] }) {
  const series = monthSeries(surveys);
  const max = Math.max(...series.map((item) => item.count), 1);
  const points = series.map((item, index) => ({
    x: 32 + index * 64,
    y: 170 - (item.count / max) * 124,
    ...item,
  }));
  const line = points.map((point, index) => `${index ? "L" : "M"} ${point.x} ${point.y}`).join(" ");
  const area = `${line} L 416 188 L 32 188 Z`;

  return (
    <div className="chart-wrap">
      <div className="chart-summary"><strong>{surveys.length.toLocaleString("en-IN")}</strong><span>surveys in this demo dataset</span></div>
      <svg className="line-chart" viewBox="0 0 448 220" role="img" aria-label="Completed surveys by month in the local demo dataset">
        <defs>
          <linearGradient id="chartFill" x1="0" x2="0" y1="0" y2="1">
            <stop offset="0%" stopColor="#2d7b70" stopOpacity=".2" />
            <stop offset="100%" stopColor="#2d7b70" stopOpacity="0" />
          </linearGradient>
        </defs>
        {[48, 92, 136, 180].map((y) => <line key={y} x1="28" x2="420" y1={y} y2={y} className="chart-grid-line" />)}
        <path d={area} fill="url(#chartFill)" />
        <path d={line} className="chart-line" />
        {points.map((point) => (
          <g key={point.label}>
            <circle cx={point.x} cy={point.y} r="4" className="chart-dot" />
            <text x={point.x} y="210" textAnchor="middle" className="chart-label">{point.label}</text>
          </g>
        ))}
      </svg>
    </div>
  );
}

export function OverviewScreen({
  data,
  user,
  onNavigate,
}: {
  data: DemoData;
  user: DemoUser;
  onNavigate: (section: "panchayats" | "users" | "results") => void;
}) {
  const completed = data.surveys.filter((survey) => Boolean(survey.finishedAt)).length;
  const pending = data.surveys.filter((survey) => survey.syncStatus === "local" || survey.syncStatus === "pending").length;
  const activePanchayats = data.panchayats.filter((item) => item.status === "active").length;
  const activeOperators = data.users.filter((item) => item.role === "survey_operator" && item.isActive).length;
  const recent = [...data.surveys]
    .sort((a, b) => (b.finishedAt ?? b.startedAt).localeCompare(a.finishedAt ?? a.startedAt))
    .slice(0, 6);
  const bars = data.panchayats
    .map((panchayat) => ({
      name: panchayat.name,
      count: data.surveys.filter((survey) => survey.panchayatId === panchayat.id).length,
    }))
    .sort((a, b) => b.count - a.count);
  const highest = Math.max(...bars.map((item) => item.count), 1);

  return (
    <>
      <PageHeading
        eyebrow="PROGRAM OVERVIEW"
        title={`Good morning, ${user.fullName.split(" ")[0]}`}
        description="Here is the latest activity across your survey program."
        action={<span className="date-chip">{formatDate(new Date().toISOString(), { dateStyle: "full" })}</span>}
      />
      <div className="metric-grid">
        <article className="metric-card">
          <div className="metric-icon metric-icon-blue"><MapPinned size={20} aria-hidden="true" /></div>
          <span className="metric-label">Active Panchayats</span>
          <div className="metric-value">{activePanchayats}<span className="metric-trend"><ArrowUpRight size={14} />{data.panchayats.length} total</span></div>
          <span className="metric-footnote">Across {new Set(data.panchayats.map((item) => item.district)).size} districts</span>
        </article>
        <article className="metric-card">
          <div className="metric-icon metric-icon-violet"><UsersRound size={20} aria-hidden="true" /></div>
          <span className="metric-label">Registered operators</span>
          <div className="metric-value">{activeOperators}<span className="metric-trend"><ArrowUpRight size={14} />Active</span></div>
          <span className="metric-footnote">Field teams in the demo workspace</span>
        </article>
        <article className="metric-card">
          <div className="metric-icon metric-icon-green"><ClipboardCheck size={20} aria-hidden="true" /></div>
          <span className="metric-label">Completed surveys</span>
          <div className="metric-value">{completed}<span className="metric-trend"><ArrowUpRight size={14} />All records</span></div>
          <span className="metric-footnote">Saved in this browser’s demo data</span>
        </article>
        <article className="metric-card">
          <div className="metric-icon metric-icon-amber"><Activity size={20} aria-hidden="true" /></div>
          <span className="metric-label">Pending synchronization</span>
          <div className="metric-value">{pending}<span className="metric-trend metric-trend-muted"><ArrowDownRight size={14} />Demo only</span></div>
          <span className="metric-footnote">Local records are not sent to a server</span>
        </article>
      </div>

      <div className="dashboard-grid">
        <section className="panel chart-panel">
          <div className="panel-heading">
            <div><h2>Survey completion</h2><p>Monthly activity · sample and browser-local records</p></div>
            <StatusBadge tone="blue">Demo data</StatusBadge>
          </div>
          <CompletionChart surveys={data.surveys} />
        </section>
        <section className="panel panchayat-chart-panel">
          <div className="panel-heading">
            <div><h2>Panchayat activity</h2><p>Survey submissions by location</p></div>
            <button className="text-button" onClick={() => onNavigate("panchayats")}>View all</button>
          </div>
          <div className="horizontal-bars">
            {bars.map((item, index) => (
              <div className="bar-row" key={item.name}>
                <div className="bar-label"><span>{item.name}</span><b>{item.count}</b></div>
                <div className="bar-track"><span className={`bar-fill bar-fill-${index % 4}`} style={{ width: `${Math.max((item.count / highest) * 100, 4)}%` }} /></div>
              </div>
            ))}
          </div>
        </section>
      </div>

      <section className="panel activity-panel">
        <div className="panel-heading">
          <div><h2>Recent survey activity</h2><p>Latest submissions recorded in this browser</p></div>
          <button className="text-button" onClick={() => onNavigate("results")}>All results <span aria-hidden="true">→</span></button>
        </div>
        <div className="table-scroll">
          <table className="data-table">
            <thead><tr><th>Survey ID</th><th>Panchayat</th><th>Operator</th><th>Submitted</th><th>Location</th><th>Sync status</th></tr></thead>
            <tbody>
              {recent.map((survey) => {
                const panchayat = data.panchayats.find((item) => item.id === survey.panchayatId);
                return (
                  <tr key={survey.id}>
                    <td><span className="table-primary">{survey.id.slice(-8).toUpperCase()}</span></td>
                    <td>{panchayat?.name ?? "Unknown"}</td>
                    <td>{survey.operatorName}</td>
                    <td>{formatDate(survey.finishedAt, { day: "numeric", month: "short", year: "numeric" })}</td>
                    <td>{survey.location ? <span className="location-value">{survey.location.latitude.toFixed(3)}, {survey.location.longitude.toFixed(3)}</span> : "Not captured"}</td>
                    <td><StatusBadge tone="warning">Local demo</StatusBadge></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {recent.length === 0 ? <p className="table-empty">No survey activity yet. Start a demo survey to add one.</p> : null}
        </div>
      </section>
    </>
  );
}
