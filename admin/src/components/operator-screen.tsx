import { Activity, ArrowRight, ClipboardCheck, MapPin, Plus, Radio, UsersRound } from "lucide-react";
import type { DemoData, DemoUser } from "@/types/models";
import { EmptyState, PageHeading, StatusBadge, formatDate, getInitials } from "@/components/ui";

export function OperatorScreen({
  data,
  user,
  onStartSurvey,
}: {
  data: DemoData;
  user: DemoUser;
  onStartSurvey: () => void;
}) {
  const panchayat = data.panchayats.find((item) => item.id === user.panchayatId);
  const ownSurveys = data.surveys
    .filter((survey) => survey.operatorId === user.id)
    .sort((a, b) => (b.finishedAt ?? b.startedAt).localeCompare(a.finishedAt ?? a.startedAt));
  const completed = ownSurveys.filter((survey) => Boolean(survey.finishedAt)).length;
  const pending = ownSurveys.filter((survey) => survey.syncStatus === "local" || survey.syncStatus === "pending").length;
  const teammates = data.users.filter((item) => item.panchayatId === user.panchayatId && item.role === "survey_operator" && item.isActive);

  return (
    <>
      <PageHeading eyebrow="FIELD WORKSPACE" title={`Welcome, ${user.fullName.split(" ")[0]}`} description="Your Panchayat survey workspace and recent activity." />
      <section className="operator-welcome">
        <div className="operator-welcome-copy"><span className="operator-kicker"><span className="live-dot" /> FIELD TEAM</span><h2>{panchayat?.name ?? "Panchayat not assigned"}</h2><p>{panchayat ? `${panchayat.block} block · ${panchayat.district} district` : "Ask your administrator to assign your demo profile."}</p><div className="operator-welcome-meta"><span><MapPin size={15} />{panchayat?.code ?? "No Panchayat code"}</span><span><UsersRound size={15} />{teammates.length} active operator{teammates.length === 1 ? "" : "s"}</span></div></div>
        <div className="operator-illustration" aria-hidden="true"><div className="operator-sun" /><div className="operator-hill operator-hill-back" /><div className="operator-hill operator-hill-front" /><div className="operator-illustration-card"><ClipboardCheck size={25} /><span>Community<br />survey</span></div></div>
      </section>
      <div className="operator-metrics">
        <article className="metric-card"><div className="metric-icon metric-icon-green"><ClipboardCheck size={19} /></div><span className="metric-label">Completed surveys</span><strong className="operator-metric-value">{completed}</strong><span className="metric-footnote">All saved in browser demo</span></article>
        <article className="metric-card"><div className="metric-icon metric-icon-amber"><Radio size={19} /></div><span className="metric-label">Pending synchronization</span><strong className="operator-metric-value">{pending}</strong><span className="metric-footnote">Not shared across devices</span></article>
        <article className="metric-card"><div className="metric-icon metric-icon-blue"><Activity size={19} /></div><span className="metric-label">Active questions</span><strong className="operator-metric-value">{data.questions.filter((question) => question.isActive).length}</strong><span className="metric-footnote">Latest local question set</span></article>
      </div>
      <section className="operator-cta">
        <div><span className="eyebrow">READY TO BEGIN?</span><h2>Start a new household survey</h2><p>Consent is required before requesting location or microphone access.</p></div>
        <button className="button button-primary button-large" onClick={onStartSurvey}><Plus size={18} /> Start new survey <ArrowRight size={17} /></button>
      </section>
      <section className="panel activity-panel">
        <div className="panel-heading"><div><h2>My recent submissions</h2><p>Your latest saved survey records</p></div><StatusBadge tone="warning">Local demo</StatusBadge></div>
        {ownSurveys.length ? <div className="table-scroll"><table className="data-table"><thead><tr><th>Survey ID</th><th>Date</th><th>Responses</th><th>GPS</th><th>Audio</th><th>Status</th></tr></thead><tbody>{ownSurveys.slice(0, 6).map((survey) => <tr key={survey.id}><td><span className="table-primary">{survey.id.slice(-8).toUpperCase()}</span></td><td>{formatDate(survey.finishedAt, { day: "numeric", month: "short", year: "numeric" })}</td><td>{survey.answers.length}</td><td>{survey.location ? `${survey.location.latitude.toFixed(3)}, ${survey.location.longitude.toFixed(3)}` : "Not captured"}</td><td>{survey.audio.status === "recorded_local" ? "Metadata only" : "Not recorded"}</td><td><StatusBadge tone="warning">Not synced</StatusBadge></td></tr>)}</tbody></table></div> : <EmptyState title="No submissions yet" description="Your completed surveys will appear here. Start with a new survey when you are ready." action={<button className="button button-primary" onClick={onStartSurvey}><Plus size={16} /> Start first survey</button>} />}
      </section>
      <div className="operator-profile-card"><span className="avatar">{getInitials(user.fullName)}</span><div><b>{user.fullName}</b><span>{user.email}</span></div><StatusBadge tone="success">Demo profile</StatusBadge></div>
    </>
  );
}
