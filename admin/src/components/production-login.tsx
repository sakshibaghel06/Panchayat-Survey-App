"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { getSupabaseClient, isSupabaseConfigured } from "@/lib/supabase";

type ProductionLoginProps = {
  admin?: boolean;
  allowedRole?: "super_admin" | "admin" | "panchayat_admin" | "panchayat";
  roleTitle?: string;
};

export function ProductionLogin({ admin = false, allowedRole, roleTitle }: ProductionLoginProps) {
  const router = useRouter();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  async function login(event: React.FormEvent) {
    event.preventDefault();
    setError("");
    if (!isSupabaseConfigured) {
      setError("Supabase is not configured. Set NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY.");
      return;
    }
    setLoading(true);
    try {
      const email = admin ? username.trim() : `${username.trim().toLowerCase()}@panchayat.local`;
      const supabase = getSupabaseClient();
      const { data, error: authError } = await supabase.auth.signInWithPassword({ email, password });
      if (authError) throw new Error("Invalid username or password.");
      const { data: profile, error: profileError } = await supabase
        .from("profiles")
        .select("role,panchayat_id")
        .eq("id", data.user.id)
        .single();
      if (profileError) throw new Error("Your account profile could not be verified.");
      const role = profile.role as "super_admin" | "admin" | "panchayat_admin" | "panchayat";
      if (allowedRole ? role !== allowedRole : admin ? role !== "admin" && role !== "super_admin" : role !== "panchayat") {
        await supabase.auth.signOut();
        throw new Error(roleTitle ? `This account is not a ${roleTitle}.` : "This account is not authorized for this login.");
      }
      if (role === "panchayat") {
        const { data: panchayat } = await supabase
          .from("panchayats")
          .select("is_active")
          .eq("id", profile.panchayat_id)
          .single();
        if (!panchayat?.is_active) {
          await supabase.auth.signOut();
          throw new Error("This Panchayat account is disabled.");
        }
      }
      if (role === "super_admin") router.replace("/super-admin/dashboard");
      else if (role === "admin") router.replace("/admin/dashboard");
      else if (role === "panchayat_admin") router.replace("/panchayat-admin/dashboard");
      else router.replace("/dashboard");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Login failed.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="auth-page">
      <form className="auth-card" onSubmit={login}>
        <div className="auth-brand"><div className="brand-symbol">P</div><div><b>Panchayat Survey</b><small>Secure public-service portal</small></div></div>
        <p className="eyebrow">{admin ? "ADMINISTRATION" : "FIELD SURVEY"}</p>
        <h1>{admin ? "Administrator login" : "Panchayat Survey Portal"}</h1>
        <p className="auth-description">{admin ? "Sign in to manage the survey program." : "Sign in with the username and password assigned to your Panchayat."}</p>
        <label className="field-label">{admin ? "Email" : "Username"}<input required value={username} onChange={(event) => setUsername(event.target.value)} autoComplete={admin ? "username" : "username"} placeholder={admin ? "admin@example.com" : "Enter username"} /></label>
        <label className="field-label password-label">Password
          <div className="password-input"><input required type={showPassword ? "text" : "password"} value={password} onChange={(event) => setPassword(event.target.value)} autoComplete="current-password" placeholder="Enter password" /><button type="button" onClick={() => setShowPassword((value) => !value)} aria-label={showPassword ? "Hide password" : "Show password"}>{showPassword ? "Hide" : "Show"}</button></div>
        </label>
        {error ? <p role="alert" style={{ color: "var(--red)", marginTop: 14 }}>{error}</p> : null}
        <button className="button button-primary button-full" style={{ marginTop: 20 }} disabled={loading}>{loading ? "Signing in..." : "Login"}</button>
      </form>
    </main>
  );
}
