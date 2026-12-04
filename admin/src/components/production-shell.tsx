"use client";

import { useEffect, useState, type ReactNode } from "react";
import { usePathname, useRouter } from "next/navigation";
import {
  Building2,
  ClipboardCheck,
  LayoutDashboard,
  LogOut,
  MapPinned,
  Menu,
  Mic2,
  Settings,
  ShieldCheck,
  UsersRound,
  X,
  FileBarChart,
  ClipboardList,
} from "lucide-react";
import { getSupabaseClient, isSupabaseConfigured } from "@/lib/supabase";
import { loginPathForRole, type ApplicationRole } from "@/lib/application-roles";
import { signOutProductionSession } from "@/lib/production-session";

type NavigationItem = {
  label: string;
  href: string;
  icon: typeof LayoutDashboard;
};

const roleNavigation: Record<ApplicationRole, NavigationItem[]> = {
  super_admin: [
    { label: "Overview", href: "/super-admin/dashboard", icon: LayoutDashboard },
    { label: "Panchayats", href: "/admin/panchayats", icon: Building2 },
    { label: "User management", href: "/admin/panchayats", icon: UsersRound },
    { label: "Registration requests", href: "/admin/registrations", icon: ClipboardCheck },
    { label: "Questions", href: "/admin/questions", icon: ClipboardList },
    { label: "Survey results", href: "/admin/surveys", icon: ClipboardCheck },
    { label: "Location map", href: "/admin/map", icon: MapPinned },
    { label: "Audio recordings", href: "/admin/recordings", icon: Mic2 },
    { label: "Reports", href: "/admin/export", icon: FileBarChart },
  ],
  panchayat_admin: [
    { label: "Overview", href: "/panchayat-admin/dashboard", icon: LayoutDashboard },
    { label: "Field team", href: "/admin/panchayats", icon: UsersRound },
    { label: "Survey results", href: "/admin/surveys", icon: ClipboardCheck },
    { label: "Location map", href: "/admin/map", icon: MapPinned },
    { label: "Reports", href: "/admin/export", icon: FileBarChart },
  ],
  survey_operator: [
    { label: "Home", href: "/dashboard", icon: LayoutDashboard },
    { label: "New survey", href: "/survey/consent", icon: ClipboardCheck },
  ],
};

const roleLabels: Record<ApplicationRole, string> = {
  super_admin: "Super Admin",
  panchayat_admin: "Panchayat Administrator",
  survey_operator: "Survey Operator",
};

function initialFor(value: string): string {
  return value
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase())
    .join("");
}

export function ProductionShell({
  children,
  role,
  title,
}: {
  children: ReactNode;
  role: ApplicationRole;
  title: string;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [profileName, setProfileName] = useState(roleLabels[role]);
  const [logoutError, setLogoutError] = useState("");

  useEffect(() => {
    if (!isSupabaseConfigured) return;
    void getSupabaseClient()
      .auth.getUser()
      .then(({ data }) => {
        const userName = data.user?.user_metadata?.full_name;
        if (typeof userName === "string" && userName.trim()) setProfileName(userName);
      })
      .catch((error: unknown) => {
        console.error("Could not load the signed-in user name:", error);
      });
  }, []);

  async function logout() {
    setLogoutError("");
    try {
      await signOutProductionSession("global");
      router.replace(loginPathForRole(role));
    } catch (error) {
      console.error("Could not end the authenticated session:", error);
      try {
        await signOutProductionSession("local");
        router.replace(loginPathForRole(role));
        return;
      } catch (localSignOutError) {
        console.error("Could not clear the local authenticated session:", localSignOutError);
        setLogoutError("Sign out could not be confirmed and this browser could not clear the session. Please retry before leaving this device.");
      }
    }
  }

  const navigation = roleNavigation[role];

  return (
    <div className="production-shell">
      {open ? <button className="production-sidebar-scrim" onClick={() => setOpen(false)} aria-label="Close navigation" /> : null}
      <aside className={`production-sidebar ${open ? "production-sidebar-open" : ""}`}>
        <div className="production-sidebar-brand">
          <span className="brand-symbol">P</span>
          <span><b>Panchayat Survey</b><small>{roleLabels[role]}</small></span>
          <button className="production-sidebar-close" onClick={() => setOpen(false)} aria-label="Close navigation"><X size={18} /></button>
        </div>
        <div className="production-workspace">
          <span><ShieldCheck size={17} /></span>
          <div><small>ACTIVE WORKSPACE</small><b>{roleLabels[role]}</b></div>
        </div>
        <nav className="production-nav" aria-label={`${roleLabels[role]} navigation`}>
          {navigation.map(({ label, href, icon: Icon }) => (
            <a key={`${label}-${href}`} href={href} className={`production-nav-link ${pathname === href ? "production-nav-link-active" : ""}`} aria-current={pathname === href ? "page" : undefined} onClick={() => setOpen(false)}>
              <Icon size={18} />
              <span>{label}</span>
            </a>
          ))}
        </nav>
        {role === "super_admin" ? (
          <a className="production-nav-link production-settings-link" href="/admin/settings" onClick={() => setOpen(false)}>
            <Settings size={18} />
            <span>Settings</span>
          </a>
        ) : null}
        <div className="production-profile">
          <span className="production-avatar">{initialFor(profileName)}</span>
          <div><b>{profileName}</b><small>{roleLabels[role]}</small></div>
          <button onClick={logout} aria-label="Sign out" title="Sign out"><LogOut size={17} /></button>
        </div>
        {logoutError ? <p className="premium-auth-error" role="alert">{logoutError}</p> : null}
      </aside>
      <div className="production-main-column">
        <header className="production-topbar">
          <div>
            <button className="production-menu-button" onClick={() => setOpen(true)} aria-label="Open navigation"><Menu size={20} /></button>
            <div><span>Workspace</span><b>{title}</b></div>
          </div>
          <div className="production-topbar-status"><span /> Live workspace</div>
        </header>
        <main className="production-main">{children}</main>
      </div>
    </div>
  );
}
