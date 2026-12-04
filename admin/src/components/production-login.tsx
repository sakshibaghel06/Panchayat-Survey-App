"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { getSupabaseClient, isSupabaseConfigured, supabaseConfigurationError } from "@/lib/supabase";
import { Building2, Eye, EyeOff, ShieldCheck, WifiOff } from "lucide-react";
import { dashboardPathForRole, type ApplicationRole } from "@/lib/application-roles";
import { getProductionIdentity, ProductionIdentityUnavailableError, signOutProductionSession } from "@/lib/production-session";

type ProductionLoginProps = {
  admin?: boolean;
  allowedRole?: ApplicationRole;
  roleTitle?: string;
};

export function ProductionLogin({ admin = false, allowedRole, roleTitle }: ProductionLoginProps) {
  const router = useRouter();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [rememberUsername, setRememberUsername] = useState(true);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [warning, setWarning] = useState("");

  useEffect(() => {
    const timer = window.setTimeout(() => {
      try {
        setUsername(window.localStorage.getItem("panchayat-survey-remembered-username") ?? "");
      } catch (storageError) {
        console.error("Could not read the remembered username preference:", storageError);
        setWarning("Remembered username is unavailable in this browser.");
      }
    }, 0);
    return () => window.clearTimeout(timer);
  }, []);

  async function login(event: React.FormEvent) {
    event.preventDefault();
    setError("");
    setWarning("");
    if (!isSupabaseConfigured) {
      setError(supabaseConfigurationError ?? "Supabase configuration is incomplete.");
      return;
    }
    setLoading(true);
    let sessionEstablished = false;
    try {
      const identifier = username.trim();
      const email = admin || identifier.includes("@")
        ? identifier.toLowerCase()
        : `${identifier.toLowerCase()}@panchayat.local`;
      const supabase = getSupabaseClient();
      const authResult = await supabase.auth.signInWithPassword({ email, password }).catch(() => null);
      if (!authResult) {
        throw new Error("The authentication service is temporarily unavailable. Check your connection and try again.");
      }
      const { data: authData, error: authError } = authResult;
      if (authError) {
        if (authError.status === 400 || authError.status === 401) {
          throw new Error("Invalid username or password.");
        }
        throw new Error("The authentication service is temporarily unavailable. Check your connection and try again.");
      }
      if (!authData.user || !authData.session) {
        throw new Error("The authentication service did not establish a valid session. Please try again.");
      }
      sessionEstablished = true;

      const identityResult = await getProductionIdentity();
      if (identityResult.status !== "ready") {
        await signOutProductionSession("local");
        sessionEstablished = false;
        if (identityResult.status === "account_inactive") {
          throw new Error("This account is currently disabled. Contact your administrator.");
        }
        if (identityResult.status === "panchayat_inactive") {
          throw new Error("This account is not assigned to an active Panchayat.");
        }
        if (identityResult.status === "role_unrecognized") {
          throw new Error("This account requires administrator review before it can access the application.");
        }
        throw new Error("Your account profile could not be verified.");
      }

      const { role } = identityResult.identity;
      if (allowedRole && role !== allowedRole) {
        await signOutProductionSession("local");
        sessionEstablished = false;
        throw new Error(roleTitle ? `This account is not a ${roleTitle}.` : "This account is not authorized for this login.");
      }
      try {
        if (rememberUsername) {
          window.localStorage.setItem("panchayat-survey-remembered-username", username.trim());
        } else {
          window.localStorage.removeItem("panchayat-survey-remembered-username");
        }
      } catch (storageError) {
        console.error("Could not save the remembered username preference:", storageError);
        setWarning("Sign-in succeeded, but this browser could not save the username preference.");
      }
      router.replace(dashboardPathForRole(role));
    } catch (caught) {
      let message = caught instanceof Error ? caught.message : "Login failed.";
      if (sessionEstablished && !(caught instanceof ProductionIdentityUnavailableError)) {
        try {
          await signOutProductionSession("local");
        } catch (signOutError) {
          console.error("Could not clear a session after login verification failed:", signOutError);
          message = "Account verification failed and this browser could not clear the session. Close this browser session and contact your administrator.";
        }
      }
      setError(caught instanceof ProductionIdentityUnavailableError
        ? caught.message
        : message);
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="premium-auth-page">
      <section className="premium-auth-shell">
        <aside className="premium-auth-story">
          <div className="premium-auth-brand">
            <span className="brand-symbol">P</span>
            <span><b>Panchayat Survey</b><small>Community data platform</small></span>
          </div>
          <div className="premium-auth-story-copy">
            <span className="premium-auth-kicker"><ShieldCheck size={16} /> SECURE FIELD PROGRAM</span>
            <h1>Better field data.<br />Stronger local decisions.</h1>
            <p>A secure workspace for Panchayat teams to collect surveys, manage field operations and review community insights.</p>
          </div>
          <div className="premium-auth-story-foot">
            <div><Building2 size={18} /><span><b>Panchayat-first</b><small>Scoped access for every team</small></span></div>
            <div><WifiOff size={18} /><span><b>Field-ready</b><small>Designed for low-connectivity areas</small></span></div>
          </div>
        </aside>
        <section className="premium-auth-panel">
          <form className="premium-auth-form" onSubmit={login}>
            <div className="premium-auth-mobile-brand">
              <span className="brand-symbol">P</span>
              <span><b>Panchayat Survey</b></span>
            </div>
            <p className="eyebrow">{admin ? "ADMINISTRATION" : "SECURE SIGN IN"}</p>
            <h2>{admin ? "Administrator login" : "Welcome back"}</h2>
            <p className="premium-auth-description">{admin ? "Sign in to manage the survey program." : "Enter the username and password assigned to your account."}</p>
            <label className="premium-field">
              <span>{admin ? "Email" : "Username or email"}</span>
              <input required value={username} onChange={(event) => setUsername(event.target.value)} autoComplete="username" placeholder={admin ? "admin@example.com" : "Enter username or email"} />
            </label>
            <label className="premium-field">
              <span>Password</span>
              <div className="premium-password-input">
                <input required type={showPassword ? "text" : "password"} value={password} onChange={(event) => setPassword(event.target.value)} autoComplete="current-password" placeholder="Enter password" />
                <button type="button" onClick={() => setShowPassword((value) => !value)} aria-label={showPassword ? "Hide password" : "Show password"}>
                  {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                </button>
              </div>
            </label>
            <div className="premium-auth-options">
              <label className="premium-check"><input type="checkbox" checked={rememberUsername} onChange={(event) => setRememberUsername(event.target.checked)} /><span>Remember username</span></label>
              <a className="premium-link-button" href="/password-reset">Forgot password?</a>
            </div>
            {error ? <p className="premium-auth-error" role="alert">{error}</p> : null}
            {warning ? <p className="premium-auth-warning" role="status">{warning}</p> : null}
            {!isSupabaseConfigured ? <p className="premium-auth-warning" role="status">{supabaseConfigurationError}</p> : null}
            <button className="premium-auth-submit" disabled={loading}>{loading ? <><span className="button-spinner" /> Signing in...</> : "Sign in"}</button>
            <p className="premium-auth-footer"><span>Need an account?</span><a href="/register">Request registration</a></p>
          </form>
        </section>
      </section>
    </main>
  );
}
