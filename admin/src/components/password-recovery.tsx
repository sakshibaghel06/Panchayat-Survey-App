"use client";

import { useEffect, useState } from "react";
import {
  getSupabaseClient,
  isSupabaseConfigured,
  supabaseConfigurationError,
} from "@/lib/supabase";

export function PasswordRecoveryRequest() {
  const [email, setEmail] = useState("");
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setLoading(true);
    setMessage("");
    setError("");

    if (!isSupabaseConfigured) {
      setError(supabaseConfigurationError ?? "Password recovery is not available because the backend is not configured.");
      setLoading(false);
      return;
    }

    try {
      const redirectTo = new URL("/auth/update-password", window.location.origin).toString();
      const { error: recoveryError } = await getSupabaseClient().auth.resetPasswordForEmail(
        email.trim(),
        { redirectTo },
      );
      if (recoveryError) {
        setError("We could not process this request. Please try again later or contact your administrator.");
        return;
      }
      setMessage("If an account is registered with this email, password reset instructions will be sent. Username-only field accounts must contact their administrator.");
    } catch {
      setError("We could not process this request. Please try again later or contact your administrator.");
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
            <span><b>Panchayat Survey</b><small>Account recovery</small></span>
          </div>
          <div className="premium-auth-story-copy">
            <span className="premium-auth-kicker">SECURE ACCOUNT ACCESS</span>
            <h1>Recover your<br />workspace access.</h1>
            <p>Use the email address registered to your account. For username-only field accounts, contact your Panchayat Administrator or Super Admin.</p>
          </div>
        </aside>
        <section className="premium-auth-panel">
          <form className="premium-auth-form" onSubmit={submit}>
            <p className="eyebrow">PASSWORD RECOVERY</p>
            <h2>Reset your password</h2>
            <p className="premium-auth-description">Enter your registered email address. We use the same response whether or not an account matches it.</p>
            <label className="premium-field">
              <span>Email address</span>
              <input
                type="email"
                required
                autoComplete="email"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                placeholder="name@example.com"
              />
            </label>
            {error ? <p className="premium-auth-error" role="alert">{error}</p> : null}
            {message ? <p className="premium-auth-warning" role="status">{message}</p> : null}
            <button className="premium-auth-submit" disabled={loading}>
              {loading ? "Sending request..." : "Send reset instructions"}
            </button>
            <p className="premium-auth-footer"><a href="/login">Return to sign in</a></p>
          </form>
        </section>
      </section>
    </main>
  );
}

export function PasswordRecoveryUpdate() {
  const [ready, setReady] = useState(false);
  const [loading, setLoading] = useState(true);
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void (async () => {
        if (!isSupabaseConfigured) {
          setError(supabaseConfigurationError ?? "Supabase configuration is incomplete.");
          setLoading(false);
          return;
        }
        try {
          const { data, error: sessionError } = await getSupabaseClient().auth.getUser();
          if (sessionError) {
            setError(sessionError.status === 400 || sessionError.status === 401
              ? "This reset link is invalid or has expired. Request a new reset link or contact your administrator."
              : "The reset link could not be verified right now. Check your connection and try again.");
            return;
          }
          if (!data.user) {
            setError("This reset link is invalid or has expired. Request a new reset link or contact your administrator.");
            return;
          }
          setReady(true);
        } catch {
          setError("The reset link could not be verified right now. Check your connection and try again.");
        } finally {
          setLoading(false);
        }
      })();
    }, 0);
    return () => window.clearTimeout(timer);
  }, []);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setMessage("");
    if (password.length < 8) {
      setError("Choose a password with at least 8 characters.");
      return;
    }
    if (password !== confirmation) {
      setError("The password entries do not match.");
      return;
    }

    setLoading(true);
    try {
      const supabase = getSupabaseClient();
      const { error: updateError } = await supabase.auth.updateUser({ password });
      if (updateError) throw updateError;

      setReady(false);
      const { error: signOutError } = await supabase.auth.signOut({ scope: "global" });
      if (signOutError) {
        setMessage("Your password was changed. We could not confirm that other sessions were signed out; contact your administrator if you did not initiate this change.");
      } else {
        setMessage("Your password has been changed. Sign in again with your new password.");
      }
    } catch {
      setError("The password could not be changed. Request a new reset link or try again later.");
      setReady(true);
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="premium-auth-page">
      <section className="premium-auth-shell">
        <section className="premium-auth-panel">
          <form className="premium-auth-form" onSubmit={submit}>
            <p className="eyebrow">SECURE ACCOUNT ACCESS</p>
            <h2>Choose a new password</h2>
            {loading && !ready ? <p className="premium-auth-description">Verifying your recovery link...</p> : null}
            {ready ? (
              <>
                <label className="premium-field">
                  <span>New password</span>
                  <input type="password" required minLength={8} autoComplete="new-password" value={password} onChange={(event) => setPassword(event.target.value)} />
                </label>
                <label className="premium-field">
                  <span>Confirm new password</span>
                  <input type="password" required minLength={8} autoComplete="new-password" value={confirmation} onChange={(event) => setConfirmation(event.target.value)} />
                </label>
                <button className="premium-auth-submit" disabled={loading}>{loading ? "Updating password..." : "Update password"}</button>
              </>
            ) : null}
            {error ? <p className="premium-auth-error" role="alert">{error}</p> : null}
            {message ? <p className="premium-auth-warning" role="status">{message}<br /><a href="/login">Return to sign in</a></p> : null}
          </form>
        </section>
      </section>
    </main>
  );
}
