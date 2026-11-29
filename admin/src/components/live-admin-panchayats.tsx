"use client";

import { useEffect, useMemo, useState } from "react";
import { getSupabaseClient, isSupabaseConfigured } from "@/lib/supabase";

type Panchayat = {
  id: string;
  name: string;
  username: string;
  auth_user_id: string | null;
  is_active: boolean;
  created_at: string;
};

export function LiveAdminPanchayats() {
  const [rows, setRows] = useState<Panchayat[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [name, setName] = useState("");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [role, setRole] = useState("");
  const [ownPanchayatId, setOwnPanchayatId] = useState("");
  const [accountUsername, setAccountUsername] = useState("");
  const [accountPassword, setAccountPassword] = useState("");
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [accountRole, setAccountRole] = useState("panchayat_admin");
  const [accountPanchayatId, setAccountPanchayatId] = useState("");

  async function load() {
    if (!isSupabaseConfigured) throw new Error("Supabase is not configured.");
    const supabase = getSupabaseClient();
    const { data: session } = await supabase.auth.getSession();
    if (session.session) {
      const { data: profile } = await supabase
        .from("profiles")
        .select("role,panchayat_id")
        .eq("id", session.session.user.id)
        .single();
      setRole(profile?.role ?? "");
      setOwnPanchayatId(profile?.panchayat_id ?? "");
    }
    const { data, error: loadError } = await supabase
      .from("panchayats")
      .select("id,name,username,auth_user_id,is_active,created_at")
      .order("name");
    if (loadError) throw loadError;
    setRows((data ?? []) as Panchayat[]);
  }

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void load().then(() => setLoading(false)).catch((caught) => {
        setError(caught instanceof Error ? caught.message : "Could not load Panchayats.");
        setLoading(false);
      });
    }, 0);
    return () => window.clearTimeout(timer);
  }, []);

  async function createPanchayat(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const supabase = getSupabaseClient();
      const { data, error: invokeError } = await supabase.functions.invoke("panchayat-admin", {
        body: { action: "create", name: name.trim(), username: username.trim().toLowerCase(), password },
      });
      if (invokeError) throw invokeError;
      if (data?.error) throw new Error(data.error);
      setName("");
      setUsername("");
      setPassword("");
      await load();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not create the Panchayat.");
    } finally {
      setBusy(false);
    }
  }

  async function createOperator(event: React.FormEvent) {
    event.preventDefault();
    if (!ownPanchayatId) {
      setError("This account is not assigned to a Panchayat.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const supabase = getSupabaseClient();
      const { data, error: invokeError } = await supabase.functions.invoke("panchayat-admin", {
        body: {
          action: "create_account",
          role: "panchayat",
          panchayat_id: ownPanchayatId,
          username: accountUsername.trim().toLowerCase(),
          password: accountPassword,
        },
      });
      if (invokeError) throw invokeError;
      if (data?.error) throw new Error(data.error);
      setAccountUsername("");
      setAccountPassword("");
      await load();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not create the operator account.");
    } finally {
      setBusy(false);
    }
  }

  const visibleRows = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return rows.filter((row) =>
      (!needle || row.name.toLowerCase().includes(needle) || row.username.toLowerCase().includes(needle))
      && (statusFilter === "all" || (statusFilter === "active" ? row.is_active : !row.is_active))
    );
  }, [rows, search, statusFilter]);

  async function createAdministrativeAccount(event: React.FormEvent) {
    event.preventDefault();
    if ((accountRole === "panchayat_admin" || accountRole === "panchayat") && !accountPanchayatId) {
      setError("Select a Panchayat for this account.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const supabase = getSupabaseClient();
      const { data, error: invokeError } = await supabase.functions.invoke("panchayat-admin", {
        body: {
          action: "create_account",
          role: accountRole,
          panchayat_id: accountPanchayatId || null,
          username: accountUsername.trim().toLowerCase(),
          password: accountPassword,
        },
      });
      if (invokeError) throw invokeError;
      if (data?.error) throw new Error(data.error);
      setAccountUsername("");
      setAccountPassword("");
      await load();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not create the account.");
    } finally {
      setBusy(false);
    }
  }

  async function setActive(row: Panchayat, isActive: boolean) {
    setBusy(true);
    setError("");
    try {
      const supabase = getSupabaseClient();
      const { error: invokeError } = await supabase.functions.invoke("panchayat-admin", {
        body: { action: "set_active", panchayat_id: row.id, is_active: isActive },
      });
      if (invokeError) throw invokeError;
      await load();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not update account status.");
    } finally {
      setBusy(false);
    }
  }

  async function resetPassword(row: Panchayat) {
    const passwordValue = window.prompt("Enter a new password of at least 8 characters:");
    if (!passwordValue) return;
    if (passwordValue.length < 8) {
      setError("Password must contain at least 8 characters.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const supabase = getSupabaseClient();
      const { error: invokeError } = await supabase.functions.invoke("panchayat-admin", {
        body: { action: "reset_password", panchayat_id: row.id, password: passwordValue },
      });
      if (invokeError) throw invokeError;
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not reset password.");
    } finally {
      setBusy(false);
    }
  }

  async function editRow(row: Panchayat) {
    const nextName = window.prompt("Panchayat name", row.name);
    if (nextName === null) return;
    const nextUsername = window.prompt("Unique worker username", row.username);
    if (nextUsername === null) return;
    setBusy(true);
    setError("");
    try {
      const supabase = getSupabaseClient();
      const { error: invokeError } = await supabase.functions.invoke("panchayat-admin", {
        body: { action: "update", panchayat_id: row.id, name: nextName.trim(), username: nextUsername.trim().toLowerCase() },
      });
      if (invokeError) throw invokeError;
      await load();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not update the Panchayat.");
    } finally {
      setBusy(false);
    }
  }

  if (loading) return <main className="loading-screen"><span className="loading-spinner" /><p>Loading Panchayats...</p></main>;

  return (
    <main style={{ minHeight: "100vh", padding: 24, background: "var(--canvas)" }}>
      <section style={{ maxWidth: 1000, margin: "0 auto" }}>
        <h1>Panchayat management</h1>
        {error ? <p role="alert" style={{ color: "var(--red)" }}>{error}</p> : null}
        {role !== "panchayat_admin" ? <form onSubmit={createPanchayat} style={{ background: "white", border: "1px solid var(--line)", borderRadius: 14, padding: 18, display: "grid", gap: 12 }}>
          <h2>Create Panchayat account</h2>
          <label className="field-label">Panchayat name<input required minLength={2} value={name} onChange={(event) => setName(event.target.value)} /></label>
          <label className="field-label">Username<input required pattern="[a-zA-Z0-9._-]{3,100}" value={username} onChange={(event) => setUsername(event.target.value)} /></label>
          <label className="field-label">Initial password<input required type="password" minLength={8} value={password} onChange={(event) => setPassword(event.target.value)} /></label>
          <button className="button button-primary" disabled={busy}>{busy ? "Working..." : "Create account"}</button>
        </form> : (
          <form onSubmit={createOperator} style={{ background: "white", border: "1px solid var(--line)", borderRadius: 14, padding: 18, display: "grid", gap: 12 }}>
            <h2>Create survey operator</h2>
            <label className="field-label">Operator username<input required pattern="[a-zA-Z0-9._-]{3,100}" value={accountUsername} onChange={(event) => setAccountUsername(event.target.value)} /></label>
            <label className="field-label">Initial password<input required type="password" minLength={8} value={accountPassword} onChange={(event) => setAccountPassword(event.target.value)} /></label>
            <button className="button button-primary" disabled={busy}>{busy ? "Working..." : "Create operator"}</button>
          </form>
        )}
        {role !== "panchayat_admin" ? (
          <form onSubmit={createAdministrativeAccount} style={{ background: "white", border: "1px solid var(--line)", borderRadius: 14, padding: 18, marginTop: 14, display: "grid", gap: 12 }}>
            <h2>Create administrative account</h2>
            <label className="field-label">Account role<select value={accountRole} onChange={(event) => setAccountRole(event.target.value)}>
              {role === "super_admin" ? <option value="super_admin">Super Admin</option> : null}
              {role === "super_admin" ? <option value="admin">Admin</option> : null}
              <option value="panchayat_admin">Panchayat Administrator</option>
              <option value="panchayat">Survey Operator</option>
            </select></label>
            {(accountRole === "panchayat_admin" || accountRole === "panchayat") ? (
              <label className="field-label">Panchayat<select required value={accountPanchayatId} onChange={(event) => setAccountPanchayatId(event.target.value)}><option value="">Select Panchayat</option>{rows.map((row) => <option key={row.id} value={row.id}>{row.name}</option>)}</select></label>
            ) : null}
            <label className="field-label">Username<input required pattern="[a-zA-Z0-9._-]{3,100}" value={accountUsername} onChange={(event) => setAccountUsername(event.target.value)} /></label>
            <label className="field-label">Initial password<input required type="password" minLength={8} value={accountPassword} onChange={(event) => setAccountPassword(event.target.value)} /></label>
            <button className="button button-primary" disabled={busy}>{busy ? "Working..." : "Create account"}</button>
          </form>
        ) : null}
        <div style={{ display: "flex", gap: 10, marginTop: 16, flexWrap: "wrap" }}>
          <input aria-label="Search Panchayats" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search Panchayat or username" style={{ padding: 10, borderRadius: 8, border: "1px solid var(--line-strong)", minWidth: 220 }} />
          <select aria-label="Filter Panchayat status" value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)} style={{ padding: 10, borderRadius: 8, border: "1px solid var(--line-strong)" }}>
            <option value="all">All statuses</option>
            <option value="active">Active</option>
            <option value="inactive">Disabled</option>
          </select>
        </div>
        <section style={{ marginTop: 20, background: "white", border: "1px solid var(--line)", borderRadius: 14, overflowX: "auto" }}>
          <table className="data-table" style={{ width: "100%" }}>
            <thead><tr><th>Panchayat</th><th>Username</th><th>Status</th><th>Actions</th></tr></thead>
            <tbody>{visibleRows.map((row) => (
              <tr key={row.id}><td>{row.name}</td><td>{row.username}</td><td>{row.is_active ? "Active" : "Disabled"}</td><td>
                <button className="button button-secondary" disabled={busy} onClick={() => editRow(row)}>Edit</button>{" "}
                <button className="button button-secondary" disabled={busy} onClick={() => resetPassword(row)}>Reset password</button>{" "}
                <button className="button button-secondary" disabled={busy} onClick={() => setActive(row, !row.is_active)}>{row.is_active ? "Disable" : "Activate"}</button>
              </td></tr>
            ))}</tbody>
          </table>
          {!visibleRows.length ? <p style={{ padding: 18 }}>No Panchayats match the current filters.</p> : null}
        </section>
      </section>
    </main>
  );
}
