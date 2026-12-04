"use client";

import { useEffect, useMemo, useState } from "react";
import { getSupabaseClient, isSupabaseConfigured } from "@/lib/supabase";
import { isApplicationRole, type ApplicationRole } from "@/lib/application-roles";
import { getProductionIdentity } from "@/lib/production-session";

type Panchayat = {
  id: string;
  name: string;
  username: string;
  auth_user_id: string | null;
  is_active: boolean;
  created_at: string;
};

type ManagedAccount = {
  id: string;
  role: string;
  panchayat_id: string | null;
  is_active: boolean;
  created_at: string;
  username: string;
};

type PasswordResetTarget = {
  kind: "account" | "panchayat";
  id: string;
  label: string;
};

const accountRoleLabels: Record<string, string> = {
  super_admin: "Super Admin",
  panchayat_admin: "Panchayat Administrator",
  panchayat: "Survey Operator",
  admin: "Legacy admin (review required)",
};

export function LiveAdminPanchayats() {
  const [rows, setRows] = useState<Panchayat[]>([]);
  const [accounts, setAccounts] = useState<ManagedAccount[]>([]);
  const [accountPage, setAccountPage] = useState(1);
  const [accountTotal, setAccountTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [name, setName] = useState("");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [role, setRole] = useState<ApplicationRole | null>(null);
  const [ownPanchayatId, setOwnPanchayatId] = useState("");
  const [currentUserId, setCurrentUserId] = useState("");
  const [accountUsername, setAccountUsername] = useState("");
  const [accountPassword, setAccountPassword] = useState("");
  const [accountSearch, setAccountSearch] = useState("");
  const [resetTarget, setResetTarget] = useState<PasswordResetTarget | null>(null);
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [accountRole, setAccountRole] = useState<ApplicationRole>("panchayat_admin");
  const [accountPanchayatId, setAccountPanchayatId] = useState("");

  async function load(page = 1) {
    if (!isSupabaseConfigured) throw new Error("Supabase is not configured.");
    const supabase = getSupabaseClient();
    const identityResult = await getProductionIdentity();
    if (identityResult.status !== "ready") {
      throw new Error("This account is not authorized to manage Panchayat accounts.");
    }
    setRole(identityResult.identity.role);
    setOwnPanchayatId(identityResult.identity.panchayatId ?? "");
    setCurrentUserId(identityResult.identity.user.id);
    const { data, error: loadError } = await supabase
      .from("panchayats")
      .select("id,name,username,auth_user_id,is_active,created_at")
      .order("name");
    if (loadError) throw loadError;
    setRows((data ?? []) as Panchayat[]);
    const { data: accountData, error: accountError } = await supabase.functions.invoke("panchayat-admin", {
      body: { action: "list_accounts", page },
    });
    if (accountError) throw accountError;
    if (accountData?.error) throw new Error(accountData.error);
    setAccounts((accountData?.accounts ?? []) as ManagedAccount[]);
    setAccountPage(Number(accountData?.page ?? page));
    setAccountTotal(Number(accountData?.total ?? 0));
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
    if (role !== "super_admin") {
      setError("Only a Super Admin may manage Panchayat accounts.");
      return;
    }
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
    if (role !== "panchayat_admin") {
      setError("Only a Panchayat Administrator may create Survey Operators here.");
      return;
    }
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
  const visibleAccounts = useMemo(() => {
    const needle = accountSearch.trim().toLowerCase();
    return accounts.filter((account) =>
      (!needle
        || account.username.toLowerCase().includes(needle)
        || (accountRoleLabels[account.role] ?? account.role).toLowerCase().includes(needle)
        || (account.panchayat_id ?? "").toLowerCase().includes(needle))
      && (statusFilter === "all" || (statusFilter === "active" ? account.is_active : !account.is_active))
    );
  }, [accounts, accountSearch, statusFilter]);

  async function createAdministrativeAccount(event: React.FormEvent) {
    event.preventDefault();
    if (role !== "super_admin") {
      setError("Only a Super Admin may create administrative accounts.");
      return;
    }
    if ((accountRole === "panchayat_admin" || accountRole === "survey_operator") && !accountPanchayatId) {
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
          role: accountRole === "survey_operator" ? "panchayat" : accountRole,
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
    if (role !== "super_admin") {
      setError("Only a Super Admin may change Panchayat account status.");
      return;
    }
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

  function requestPanchayatPasswordReset(row: Panchayat) {
    if (role !== "super_admin") {
      setError("Only a Super Admin may reset a Panchayat account password.");
      return;
    }
    setError("");
    setNewPassword("");
    setConfirmPassword("");
    setResetTarget({ kind: "panchayat", id: row.id, label: row.username });
  }

  async function setAccountActive(account: ManagedAccount, isActive: boolean) {
    if (account.role === "admin" && isActive) {
      setError("Legacy administrator accounts require role review and cannot be reactivated here.");
      return;
    }
    if (role !== "super_admin" && (role !== "panchayat_admin" || account.role !== "panchayat")) {
      setError("You are not authorized to change this account.");
      return;
    }
    const action = isActive ? "activate" : "deactivate";
    if (!window.confirm(`${action[0].toUpperCase()}${action.slice(1)} ${accountRoleLabels[account.role] ?? "account"} ${account.username}?`)) return;
    setBusy(true);
    setError("");
    try {
      const supabase = getSupabaseClient();
      const { data, error: invokeError } = await supabase.functions.invoke("panchayat-admin", {
        body: { action: "set_account_active", profile_id: account.id, is_active: isActive },
      });
      if (invokeError) throw invokeError;
      if (data?.error) throw new Error(data.error);
      await load(accountPage);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not update account status.");
    } finally {
      setBusy(false);
    }
  }

  function requestAccountPasswordReset(account: ManagedAccount) {
    if (role !== "super_admin" && (role !== "panchayat_admin" || account.role !== "panchayat")) {
      setError("You are not authorized to reset this account.");
      return;
    }
    setError("");
    setNewPassword("");
    setConfirmPassword("");
    setResetTarget({ kind: "account", id: account.id, label: account.username });
  }

  async function submitPasswordReset(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!resetTarget) return;
    if (newPassword.length < 8) {
      setError("Password must contain at least 8 characters.");
      return;
    }
    if (newPassword !== confirmPassword) {
      setError("The password entries do not match.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const supabase = getSupabaseClient();
      const { data, error: invokeError } = await supabase.functions.invoke("panchayat-admin", {
        body: resetTarget.kind === "account"
          ? { action: "reset_account_password", profile_id: resetTarget.id, password: newPassword }
          : { action: "reset_password", panchayat_id: resetTarget.id, password: newPassword },
      });
      if (invokeError) throw invokeError;
      if (data?.error) throw new Error(data.error);
      setResetTarget(null);
      setNewPassword("");
      setConfirmPassword("");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not reset the password.");
    } finally {
      setBusy(false);
    }
  }

  async function changeAccountPage(page: number) {
    setBusy(true);
    setError("");
    try {
      await load(page);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not load accounts.");
    } finally {
      setBusy(false);
    }
  }

  async function editRow(row: Panchayat) {
    if (role !== "super_admin") {
      setError("Only a Super Admin may edit Panchayat accounts.");
      return;
    }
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
  if (role !== "super_admin" && role !== "panchayat_admin") {
    return <main className="loading-screen" role="alert"><p>{error || "This account is not authorized to manage Panchayat accounts."}</p></main>;
  }

  return (
    <main style={{ minHeight: "100vh", padding: 24, background: "var(--canvas)" }}>
      <section style={{ maxWidth: 1000, margin: "0 auto" }}>
        <h1>{role === "panchayat_admin" ? "Field team management" : "Panchayat and user management"}</h1>
        {error ? <p role="alert" style={{ color: "var(--red)" }}>{error}</p> : null}
        {resetTarget ? (
          <form onSubmit={submitPasswordReset} style={{ background: "white", border: "1px solid var(--line)", borderRadius: 14, padding: 18, marginBottom: 14, display: "grid", gap: 12 }}>
            <h2>Reset password for {resetTarget.label}</h2>
            <label className="field-label">New password<input required type="password" autoComplete="new-password" minLength={8} value={newPassword} onChange={(event) => setNewPassword(event.target.value)} /></label>
            <label className="field-label">Confirm new password<input required type="password" autoComplete="new-password" minLength={8} value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} /></label>
            <div style={{ display: "flex", gap: 8 }}>
              <button className="button button-primary" disabled={busy}>{busy ? "Updating..." : "Update password"}</button>
              <button type="button" className="button button-secondary" disabled={busy} onClick={() => setResetTarget(null)}>Cancel</button>
            </div>
          </form>
        ) : null}
        {role === "super_admin" ? <form onSubmit={createPanchayat} style={{ background: "white", border: "1px solid var(--line)", borderRadius: 14, padding: 18, display: "grid", gap: 12 }}>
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
        {role === "super_admin" ? (
          <form onSubmit={createAdministrativeAccount} style={{ background: "white", border: "1px solid var(--line)", borderRadius: 14, padding: 18, marginTop: 14, display: "grid", gap: 12 }}>
            <h2>Create administrative account</h2>
            <label className="field-label">Account role<select value={accountRole} onChange={(event) => {
              const nextRole = event.target.value;
              if (isApplicationRole(nextRole)) setAccountRole(nextRole);
            }}>
              {role === "super_admin" ? <option value="super_admin">Super Admin</option> : null}
              <option value="panchayat_admin">Panchayat Administrator</option>
              <option value="survey_operator">Survey Operator</option>
            </select></label>
            {(accountRole === "panchayat_admin" || accountRole === "survey_operator") ? (
              <label className="field-label">Panchayat<select required value={accountPanchayatId} onChange={(event) => setAccountPanchayatId(event.target.value)}><option value="">Select Panchayat</option>{rows.map((row) => <option key={row.id} value={row.id}>{row.name}</option>)}</select></label>
            ) : null}
            <label className="field-label">Username<input required pattern="[a-zA-Z0-9._-]{3,100}" value={accountUsername} onChange={(event) => setAccountUsername(event.target.value)} /></label>
            <label className="field-label">Initial password<input required type="password" minLength={8} value={accountPassword} onChange={(event) => setAccountPassword(event.target.value)} /></label>
            <button className="button button-primary" disabled={busy}>{busy ? "Working..." : "Create account"}</button>
          </form>
        ) : null}
        <section style={{ marginTop: 20 }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
            <div>
              <h2>{role === "panchayat_admin" ? "Survey Operators" : "User accounts"}</h2>
              <p style={{ color: "var(--muted)" }}>
                {role === "panchayat_admin"
                  ? "Only operators assigned to your active Panchayat are shown."
                  : "Manage application accounts. Legacy roles remain restricted pending review."}
              </p>
            </div>
            <button className="button button-secondary" disabled={busy || accountPage <= 1} onClick={() => void changeAccountPage(accountPage - 1)}>Previous</button>
            <button className="button button-secondary" disabled={busy || accountPage * 50 >= accountTotal} onClick={() => void changeAccountPage(accountPage + 1)}>Next</button>
          </div>
          <input
            aria-label="Search user accounts"
            value={accountSearch}
            onChange={(event) => setAccountSearch(event.target.value)}
            placeholder="Search username, role, or Panchayat"
            style={{ width: "100%", margin: "8px 0", padding: 10, borderRadius: 8, border: "1px solid var(--line-strong)" }}
          />
          <section style={{ marginTop: 12, background: "white", border: "1px solid var(--line)", borderRadius: 14, overflowX: "auto" }}>
            <table className="data-table" style={{ width: "100%" }}>
              <thead><tr><th>Username</th><th>Role</th><th>Panchayat</th><th>Status</th><th>Actions</th></tr></thead>
              <tbody>{visibleAccounts.map((account) => (
                <tr key={account.id}>
                  <td>{account.username}</td>
                  <td>{accountRoleLabels[account.role] ?? "Unrecognized role"}</td>
                  <td>{rows.find((row) => row.id === account.panchayat_id)?.name ?? account.panchayat_id ?? "—"}</td>
                  <td>{account.is_active ? "Active" : "Disabled"}</td>
                  <td>
                    <button className="button button-secondary" disabled={busy || account.id === currentUserId} onClick={() => requestAccountPasswordReset(account)}>Reset password</button>{" "}
                    {!(account.role === "admin" && !account.is_active) ? (
                      <button className="button button-secondary" disabled={busy || account.id === currentUserId} onClick={() => void setAccountActive(account, !account.is_active)}>
                        {account.is_active ? "Deactivate" : "Activate"}
                      </button>
                    ) : null}
                  </td>
                </tr>
              ))}</tbody>
            </table>
            {!visibleAccounts.length ? <p style={{ padding: 18 }}>No accounts match the current filters on this page.</p> : null}
            <p style={{ padding: "0 18px 12px", color: "var(--muted)" }}>Page {accountPage} · {accountTotal} accounts</p>
          </section>
        </section>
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
            <thead><tr><th>Panchayat</th><th>Username</th><th>Status</th>{role === "super_admin" ? <th>Actions</th> : null}</tr></thead>
            <tbody>{visibleRows.map((row) => (
              <tr key={row.id}>
                <td>{row.name}</td><td>{row.username}</td><td>{row.is_active ? "Active" : "Disabled"}</td>
                {role === "super_admin" ? <td>
                  <button className="button button-secondary" disabled={busy} onClick={() => editRow(row)}>Edit</button>{" "}
                  <button className="button button-secondary" disabled={busy} onClick={() => requestPanchayatPasswordReset(row)}>Reset password</button>{" "}
                  <button className="button button-secondary" disabled={busy} onClick={() => setActive(row, !row.is_active)}>{row.is_active ? "Disable" : "Activate"}</button>
                </td> : null}
              </tr>
            ))}</tbody>
          </table>
          {!visibleRows.length ? <p style={{ padding: 18 }}>No Panchayats match the current filters.</p> : null}
        </section>
      </section>
    </main>
  );
}
