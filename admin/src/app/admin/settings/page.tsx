"use client";

import { useEffect, useState } from "react";
import { getSupabaseClient, isSupabaseConfigured } from "@/lib/supabase";

export default function AdminSettingsPage() {
  const [role, setRole] = useState("Checking...");
  const [error, setError] = useState("");

  useEffect(() => {
    void (async () => {
      if (!isSupabaseConfigured) {
        setError("Supabase public environment values are not configured.");
        return;
      }
      const supabase = getSupabaseClient();
      const { data: session } = await supabase.auth.getSession();
      if (!session.session) {
        setError("You must sign in to view account settings.");
        return;
      }
      const { data: profile, error: profileError } = await supabase
        .from("profiles")
        .select("role")
        .eq("id", session.session.user.id)
        .single();
      if (profileError || !profile) {
        setError("The authenticated profile could not be loaded.");
        return;
      }
      setRole(profile.role);
    })();
  }, []);

  return (
    <main style={{ minHeight: "100vh", background: "var(--canvas)", padding: 24 }}>
      <section style={{ maxWidth: 900, margin: "0 auto" }}>
        <h1>Settings</h1>
        {error ? <p className="notice notice-error" role="alert">{error}</p> : null}
        <div className="panel" style={{ marginTop: 18 }}>
          <h2>Account</h2>
          <p>Authenticated role: <b>{role}</b></p>
        </div>
        <div className="panel" style={{ marginTop: 14 }}>
          <h2>Platform configuration</h2>
          <p>Supabase URL and authentication settings are managed through the deployment environment and Supabase Dashboard. No service-role key should be stored in this application.</p>
        </div>
      </section>
    </main>
  );
}
