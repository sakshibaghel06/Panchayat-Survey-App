"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  BarChart3,
  Building2,
  Check,
  ChevronDown,
  ClipboardList,
  FileText,
  LayoutDashboard,
  LogOut,
  MapPinned,
  Menu,
  RotateCcw,
  ShieldCheck,
  UsersRound,
  X,
} from "lucide-react";
import { hydrateDemoStore, resetDemoStore, useDemoSnapshot } from "@/data/demo-store";
import { selectDemoIdentity } from "@/services/auth-service";
import { OverviewScreen } from "@/components/overview-screen";
import { OperatorScreen } from "@/components/operator-screen";
import { PanchayatScreen } from "@/components/panchayat-screen";
import { QuestionsScreen } from "@/components/questions-screen";
import { ReportsScreen } from "@/components/reports-screen";
import { ResultsScreen } from "@/components/results-screen";
import { SurveyFlow } from "@/components/survey-flow";
import { UsersScreen } from "@/components/users-screen";
import { Notice, getInitials, type NoticeKind } from "@/components/ui";
import { roleLabels, type AppRole, type DashboardSection, type DemoData, type DemoUser } from "@/types/models";

const navigation: Record<AppRole, Array<{ id: DashboardSection; label: string; icon: typeof LayoutDashboard }>> = {
  super_admin: [
    { id: "overview", label: "Overview", icon: LayoutDashboard },
    { id: "panchayats", label: "Panchayats", icon: MapPinned },
    { id: "users", label: "User management", icon: UsersRound },
    { id: "questions", label: "Question library", icon: ClipboardList },
    { id: "results", label: "Survey results", icon: FileText },
    { id: "reports", label: "Reports", icon: BarChart3 },
  ],
  panchayat_admin: [
    { id: "overview", label: "Overview", icon: LayoutDashboard },
    { id: "users", label: "Field team", icon: UsersRound },
    { id: "results", label: "Survey results", icon: FileText },
    { id: "reports", label: "Reports", icon: BarChart3 },
  ],
  survey_operator: [
    { id: "operator", label: "My workspace", icon: LayoutDashboard },
    { id: "results", label: "My submissions", icon: FileText },
  ],
};

const titles: Record<DashboardSection, string> = {
  overview: "Overview",
  panchayats: "Panchayat directory",
  users: "User management",
  questions: "Question library",
  results: "Survey results",
  reports: "Reports",
  operator: "Field workspace",
};

const demoRoleCards: Array<{ role: AppRole; description: string; icon: typeof ShieldCheck; tone: string }> = [
  { role: "super_admin", description: "Program-wide overview, Panchayat and team management, questions, and reporting.", icon: ShieldCheck, tone: "role-card-blue" },
  { role: "panchayat_admin", description: "Manage one Panchayat’s field team and review its survey activity.", icon: Building2, tone: "role-card-green" },
  { role: "survey_operator", description: "Run the consent-led survey workflow and see your local submissions.", icon: ClipboardList, tone: "role-card-violet" },
];

function scopeDemoData(data: DemoData, role: AppRole, user: DemoUser): DemoData {
  if (role === "super_admin") return data;
  const panchayatId = user.panchayatId;
  return {
    panchayats: data.panchayats.filter((item) => item.id === panchayatId),
    users: data.users.filter((item) => item.panchayatId === panchayatId && item.role === "survey_operator"),
    questions: data.questions,
    surveys: data.surveys.filter((survey) => role === "survey_operator"
      ? survey.operatorId === user.id
      : survey.panchayatId === panchayatId),
  };
}

function LoginScreen({
  onChooseRole,
  loadError,
  onReset,
}: {
  onChooseRole: (role: AppRole) => void;
  loadError: string | null;
  onReset: () => void;
}) {
  return (
    <main className="demo-login-page">
      <section className="demo-login-shell">
        <div className="demo-login-brand"><span className="brand-symbol">P</span><span><b>Panchayat Survey</b><small>Community data platform</small></span></div>
        <div className="demo-login-main">
          <div className="demo-login-copy"><span className="demo-pill"><span className="demo-pill-dot" /> PHASE 1 · INTERACTIVE DEMO</span><h1>A clearer view of every community.</h1><p>Explore the Panchayat Survey workspace with sample data. Choose a demo role to see the navigation and tools designed for that team.</p><div className="demo-login-foot"><ShieldCheck size={17} /><span>Demo access only · No password or real account is used</span></div></div>
          <div className="role-picker">
            <div className="role-picker-heading"><span className="eyebrow">CHOOSE A WORKSPACE</span><span>3 demo roles</span></div>
            {demoRoleCards.map(({ role, description, icon: Icon, tone }) => (
              <button className={`role-card ${tone}`} key={role} onClick={() => onChooseRole(role)}>
                <span className="role-card-icon"><Icon size={20} /></span>
                <span className="role-card-copy"><b>{roleLabels[role]}</b><small>{description}</small></span>
                <span className="role-card-arrow" aria-hidden="true">→</span>
              </button>
            ))}
            <p className="role-picker-note">This role switcher is for preview only. A real backend must enforce authentication and permissions.</p>
          </div>
        </div>
        <footer className="demo-login-footer"><span>Designed for public-service survey programs</span><span>Browser-local demo workspace</span></footer>
        {loadError ? <div className="login-storage-warning"><span>{loadError}</span><button className="button button-quiet" onClick={onReset}><RotateCcw size={15} /> Reset demo data</button></div> : null}
      </section>
    </main>
  );
}

export default function DemoApp() {
  const snapshot = useDemoSnapshot();
  const [role, setRole] = useState<AppRole | null>(null);
  const [currentUser, setCurrentUser] = useState<DemoUser | null>(null);
  const [section, setSection] = useState<DashboardSection>("overview");
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const [surveyOpen, setSurveyOpen] = useState(false);
  const [notice, setNotice] = useState<{ message: string; kind: NoticeKind } | null>(null);
  const noticeTimer = useRef<number | null>(null);

  useEffect(() => {
    hydrateDemoStore();
  }, []);

  useEffect(() => () => {
    if (noticeTimer.current !== null) window.clearTimeout(noticeTimer.current);
  }, []);

  function notify(message: string, kind: NoticeKind = "info"): void {
    setNotice({ message, kind });
    if (noticeTimer.current !== null) window.clearTimeout(noticeTimer.current);
    noticeTimer.current = window.setTimeout(() => setNotice(null), 5200);
  }

  function chooseRole(nextRole: AppRole): void {
    try {
      const selected = selectDemoIdentity(nextRole);
      setRole(nextRole);
      setCurrentUser(selected.user);
      setSection(nextRole === "survey_operator" ? "operator" : "overview");
      setProfileMenuOpen(false);
    } catch (error) {
      notify(error instanceof Error ? error.message : "Could not open this demo workspace.", "error");
    }
  }

  function logout(): void {
    setRole(null);
    setCurrentUser(null);
    setSection("overview");
    setSurveyOpen(false);
    setProfileMenuOpen(false);
  }

  function resetData(): void {
    if (!window.confirm("Reset this browser’s demo data to the original sample? Your local changes and demo surveys will be removed.")) return;
    try {
      resetDemoStore();
      setRole(null);
      setCurrentUser(null);
      notify("Browser-local demo data has been reset.", "success");
    } catch (error) {
      notify(error instanceof Error ? error.message : "Could not reset demo data.", "error");
    }
  }

  const visibleData = useMemo(() => (
    role && currentUser ? scopeDemoData(snapshot.data, role, currentUser) : snapshot.data
  ), [snapshot.data, role, currentUser]);
  const nav = role ? navigation[role] : [];
  const activeSection = nav.some((item) => item.id === section) ? section : nav[0]?.id ?? "overview";
  const activeLabel = nav.find((item) => item.id === activeSection)?.label ?? titles[activeSection];
  const panchayatScopeId = role === "super_admin" ? null : currentUser?.panchayatId ?? null;

  if (!snapshot.hydrated) {
    return <main className="loading-screen"><span className="loading-spinner" /><p>Opening the local demo workspace…</p></main>;
  }

  if (!role || !currentUser) {
    return <>{notice ? <div className="toast-wrap"><Notice kind={notice.kind} onDismiss={() => setNotice(null)}>{notice.message}</Notice></div> : null}<LoginScreen onChooseRole={chooseRole} loadError={snapshot.loadError} onReset={resetData} /></>;
  }

  const scopedPanchayat = visibleData.panchayats[0];
  const canStartSurvey = role === "survey_operator";

  return (
    <div className="app-shell">
      {sidebarOpen ? <button className="mobile-sidebar-scrim" onClick={() => setSidebarOpen(false)} aria-label="Close navigation" /> : null}
      <aside className={`app-sidebar ${sidebarOpen ? "app-sidebar-open" : ""}`}>
        <div className="sidebar-brand">
          <span className="brand-symbol">P</span>
          <span><b>Panchayat Survey</b><small>Community insights</small></span>
          <button className="icon-button sidebar-close" onClick={() => setSidebarOpen(false)} aria-label="Close navigation"><X size={18} /></button>
        </div>
        <div className="workspace-switcher"><span className="workspace-icon"><Building2 size={16} /></span><span><small>DEMO WORKSPACE</small><b>{role === "super_admin" ? "All Panchayats" : scopedPanchayat?.name ?? "No Panchayat assigned"}</b></span><ChevronDown size={15} /></div>
        <div className="nav-caption">WORKSPACE</div>
        <nav className="sidebar-nav" aria-label="Main navigation">
          {nav.map(({ id, label, icon: Icon }) => <button key={id} className={`sidebar-link ${activeSection === id ? "sidebar-link-active" : ""}`} onClick={() => { setSection(id); setSidebarOpen(false); }} aria-current={activeSection === id ? "page" : undefined}><Icon size={18} /><span>{label}</span>{id === "results" && role === "survey_operator" ? <span className="nav-count">{visibleData.surveys.length}</span> : null}</button>)}
        </nav>
        {canStartSurvey ? <div className="sidebar-quick-action"><div className="quick-action-mark"><ClipboardList size={17} /></div><b>Need to collect a response?</b><p>Start a new interview with clear consent.</p><button className="button button-primary button-full" onClick={() => setSurveyOpen(true)}>Start a survey <span aria-hidden="true">→</span></button></div> : null}
        <div className="sidebar-bottom">
          <div className="sidebar-demo-note"><span className="demo-pill-dot" /><span>Demo data is stored in this browser</span></div>
          <button className="sidebar-link sidebar-reset-link" onClick={resetData}><RotateCcw size={17} /><span>Reset demo data</span></button>
          <div className="sidebar-profile">
            <span className="avatar">{getInitials(currentUser.fullName)}</span>
            <span className="sidebar-profile-copy"><b>{currentUser.fullName}</b><small>{roleLabels[role]}</small></span>
            <button className="icon-button sidebar-logout" onClick={logout} aria-label="Exit demo workspace" title="Exit demo"><LogOut size={17} /></button>
          </div>
        </div>
      </aside>

      <div className="main-column">
        <header className="app-topbar">
          <div className="topbar-title-area"><button className="icon-button mobile-menu-button" onClick={() => setSidebarOpen(true)} aria-label="Open navigation"><Menu size={20} /></button><div className="topbar-breadcrumb"><span>Workspace</span><span className="breadcrumb-separator">/</span><b>{activeLabel}</b></div></div>
          <div className="topbar-actions"><span className="topbar-mode"><span className="demo-pill-dot" />Local demo</span><span className="topbar-divider" /><div className="profile-menu-wrap">
            <button className="topbar-profile" onClick={() => setProfileMenuOpen((open) => !open)} aria-expanded={profileMenuOpen}><span className="avatar">{getInitials(currentUser.fullName)}</span><span className="topbar-profile-copy"><b>{currentUser.fullName}</b><small>{roleLabels[role]}</small></span><ChevronDown size={15} /></button>
            {profileMenuOpen ? <div className="profile-menu"><div className="profile-menu-caption">SWITCH DEMO ROLE</div>{demoRoleCards.map(({ role: switchRole }) => <button key={switchRole} className={switchRole === role ? "profile-menu-active" : ""} onClick={() => chooseRole(switchRole)}>{roleLabels[switchRole]}{switchRole === role ? <Check size={15} /> : null}</button>)}<button className="profile-menu-exit" onClick={logout}><LogOut size={15} /> Exit demo workspace</button></div> : null}
          </div></div>
        </header>
        <main className="app-main">
          {snapshot.loadError ? <div className="persistent-warning"><Notice kind="error">{snapshot.loadError} Current changes may not persist.</Notice></div> : null}
          <div className="demo-data-banner"><span className="banner-icon"><ShieldCheck size={17} /></span><span><b>Demo workspace</b> — changes stay in this browser. No real authentication, backend API, or shared database is connected.</span><button className="text-button" onClick={() => notify("This workspace is for product preview only. Supabase and the API are not connected.", "info")}>Learn more</button></div>
          {notice ? <div className="toast-wrap"><Notice kind={notice.kind} onDismiss={() => setNotice(null)}>{notice.message}</Notice></div> : null}
          {activeSection === "overview" ? <OverviewScreen data={visibleData} user={currentUser} onNavigate={(target) => setSection(target)} /> : null}
          {activeSection === "panchayats" ? <PanchayatScreen data={visibleData} notify={notify} /> : null}
          {activeSection === "users" ? <UsersScreen data={visibleData} role={role} scopeId={panchayatScopeId} currentUserId={currentUser.id} notify={notify} /> : null}
          {activeSection === "questions" ? <QuestionsScreen data={visibleData} notify={notify} /> : null}
          {activeSection === "results" ? <ResultsScreen data={visibleData} notify={notify} /> : null}
          {activeSection === "reports" ? <ReportsScreen data={visibleData} notify={notify} /> : null}
          {activeSection === "operator" ? <OperatorScreen data={visibleData} user={currentUser} onStartSurvey={() => setSurveyOpen(true)} /> : null}
          <footer className="app-footer"><span>© {new Date().getFullYear()} Panchayat Survey · Phase 1 demo</span><span>Browser-local data · Not connected to a server</span></footer>
        </main>
      </div>
      {surveyOpen ? <SurveyFlow data={snapshot.data} user={currentUser} notify={notify} onClose={() => setSurveyOpen(false)} /> : null}
    </div>
  );
}
