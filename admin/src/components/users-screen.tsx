"use client";

import { useMemo, useState } from "react";
import { KeyRound, Pencil, Plus, Search, ShieldCheck, ToggleLeft, ToggleRight, UserRound, X } from "lucide-react";
import { createUser, requestAccessReset, setUserActive, updateUser, type UserInput } from "@/services/user-service";
import { roleLabels, type AppRole, type DemoData, type DemoUser } from "@/types/models";
import { EmptyState, PageHeading, StatusBadge, formatDate, getInitials, type NoticeKind } from "@/components/ui";

type Notify = (message: string, kind?: NoticeKind) => void;

function UserEditor({
  user,
  data,
  scopeId,
  role,
  onClose,
  notify,
}: {
  user: DemoUser | null;
  data: DemoData;
  scopeId: string | null;
  role: AppRole;
  onClose: () => void;
  notify: Notify;
}) {
  const [fullName, setFullName] = useState(user?.fullName ?? "");
  const [email, setEmail] = useState(user?.email ?? "");
  const [accountRole, setAccountRole] = useState<"panchayat_admin" | "survey_operator">(
    user?.role === "panchayat_admin" ? "panchayat_admin" : "survey_operator",
  );
  const [panchayatId, setPanchayatId] = useState(scopeId ?? user?.panchayatId ?? "");
  const [saving, setSaving] = useState(false);
  const canChooseRole = role === "super_admin";
  const panchayats = data.panchayats.filter((item) => item.status === "active");

  function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    const input: UserInput = {
      fullName,
      email,
      role: canChooseRole ? accountRole : "survey_operator",
      panchayatId: scopeId ?? (panchayatId || null),
    };
    try {
      if (user) updateUser(user.id, input);
      else createUser(input);
      notify(
        user
          ? "Account details updated in the local demo workspace."
          : "Demo account added. No real sign-in credentials were created.",
        "success",
      );
      onClose();
    } catch (error) {
      notify(error instanceof Error ? error.message : "Could not save this account.", "error");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="modal-backdrop" role="presentation" onMouseDown={(event) => {
      if (event.target === event.currentTarget) onClose();
    }}>
      <section className="modal-card" role="dialog" aria-modal="true" aria-labelledby="user-form-title">
        <div className="modal-heading">
          <div><p className="eyebrow">TEAM ACCESS</p><h2 id="user-form-title">{user ? "Edit account" : "Add account"}</h2></div>
          <button className="icon-button" onClick={onClose} aria-label="Close dialog"><X size={19} /></button>
        </div>
        <form className="form-stack" onSubmit={save}>
          <label className="field-label">Full name<input required minLength={2} maxLength={120} value={fullName} onChange={(event) => setFullName(event.target.value)} placeholder="Enter full name" /></label>
          <label className="field-label">Email address<input required type="email" maxLength={160} value={email} onChange={(event) => setEmail(event.target.value)} placeholder="name@example.org" /></label>
          {canChooseRole ? <label className="field-label">Role<select value={accountRole} onChange={(event) => setAccountRole(event.target.value as "panchayat_admin" | "survey_operator")}><option value="survey_operator">Survey Operator</option><option value="panchayat_admin">Panchayat Administrator</option></select></label> : <div className="field-info"><ShieldCheck size={17} /> Panchayat administrators can add survey operators for their own Panchayat.</div>}
          {scopeId ? (
            <div className="field-label">Assigned Panchayat<input readOnly value={data.panchayats.find((item) => item.id === scopeId)?.name ?? "Assigned Panchayat"} /></div>
          ) : (
            <label className="field-label">Assigned Panchayat<select required value={panchayatId} onChange={(event) => setPanchayatId(event.target.value)}><option value="">Choose a Panchayat</option>{panchayats.map((item) => <option value={item.id} key={item.id}>{item.name} · {item.district}</option>)}</select></label>
          )}
          <div className="security-note"><KeyRound size={17} /><span>This creates a local demo profile only. Real account creation and password resets require a protected backend workflow.</span></div>
          <div className="modal-actions"><button type="button" className="button button-quiet" onClick={onClose}>Cancel</button><button type="submit" className="button button-primary" disabled={saving}>{saving ? "Saving…" : user ? "Save changes" : "Add demo account"}</button></div>
        </form>
      </section>
    </div>
  );
}

export function UsersScreen({
  data,
  role,
  scopeId,
  currentUserId,
  notify,
}: {
  data: DemoData;
  role: AppRole;
  scopeId: string | null;
  currentUserId: string;
  notify: Notify;
}) {
  const [search, setSearch] = useState("");
  const [roleFilter, setRoleFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState("all");
  const [panchayatFilter, setPanchayatFilter] = useState("all");
  const [editor, setEditor] = useState<DemoUser | null | undefined>(undefined);
  const filtered = useMemo(() => data.users.filter((user) => {
    const needle = search.trim().toLowerCase();
    const matchesText = !needle || [user.fullName, user.email].some((value) => value.toLowerCase().includes(needle));
    const matchesRole = roleFilter === "all" || user.role === roleFilter;
    const matchesStatus = statusFilter === "all" || (statusFilter === "active" ? user.isActive : !user.isActive);
    const matchesPanchayat = panchayatFilter === "all" || user.panchayatId === panchayatFilter;
    return matchesText && matchesRole && matchesStatus && matchesPanchayat;
  }), [data.users, search, roleFilter, statusFilter, panchayatFilter]);
  const isPanchayatManager = role === "panchayat_admin";

  function toggleActive(user: DemoUser) {
    try {
      setUserActive(user.id, !user.isActive);
      notify(`${user.fullName}’s demo account is now ${user.isActive ? "disabled" : "active"}.`, "success");
    } catch (error) {
      notify(error instanceof Error ? error.message : "Could not update account status.", "error");
    }
  }

  function requestReset(user: DemoUser) {
    try {
      requestAccessReset(user.id);
      notify("Demo reset request recorded locally. No password was changed.", "info");
    } catch (error) {
      notify(error instanceof Error ? error.message : "Could not record this request.", "error");
    }
  }

  return (
    <>
      <PageHeading
        eyebrow="ACCESS MANAGEMENT"
        title={isPanchayatManager ? "My field team" : "User management"}
        description={isPanchayatManager ? "Manage operator profiles assigned to your Panchayat." : "Create demo profiles, assign roles, and manage account status."}
        action={<button className="button button-primary" onClick={() => setEditor(null)}><Plus size={17} /> Add {isPanchayatManager ? "operator" : "user"}</button>}
      />
      <section className="panel table-panel">
        <div className="table-toolbar">
          <div className="toolbar-search"><Search size={17} aria-hidden="true" /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search name or email" aria-label="Search users" /></div>
          {!isPanchayatManager ? <label className="select-filter"><span className="visually-hidden">Filter by role</span><select value={roleFilter} onChange={(event) => setRoleFilter(event.target.value)}><option value="all">All roles</option><option value="super_admin">Super Admin</option><option value="panchayat_admin">Panchayat Administrator</option><option value="survey_operator">Survey Operator</option></select></label> : null}
          {!isPanchayatManager ? <label className="select-filter"><span className="visually-hidden">Filter by Panchayat</span><select value={panchayatFilter} onChange={(event) => setPanchayatFilter(event.target.value)}><option value="all">All Panchayats</option>{data.panchayats.map((item) => <option value={item.id} key={item.id}>{item.name}</option>)}</select></label> : null}
          <label className="select-filter"><span className="visually-hidden">Filter by status</span><select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)}><option value="all">All statuses</option><option value="active">Active</option><option value="disabled">Disabled</option></select></label>
          <span className="result-count">{filtered.length} account{filtered.length === 1 ? "" : "s"}</span>
        </div>
        {filtered.length ? (
          <div className="table-scroll">
            <table className="data-table">
              <thead><tr><th>Account</th><th>Role</th><th>Panchayat</th><th>Last active</th><th>Status</th><th>Access</th><th><span className="visually-hidden">Actions</span></th></tr></thead>
              <tbody>
                {filtered.map((user) => {
                  const panchayat = data.panchayats.find((item) => item.id === user.panchayatId);
                  return (
                    <tr key={user.id}>
                      <td><div className="entity-cell"><span className="avatar">{getInitials(user.fullName)}</span><span><b>{user.fullName}</b><small>{user.email}</small></span></div></td>
                      <td><span className={`role-label role-${user.role}`}>{roleLabels[user.role]}</span></td>
                      <td>{panchayat?.name ?? "All Panchayats"}</td>
                      <td>{formatDate(user.lastActiveAt, { day: "numeric", month: "short", year: "numeric" })}</td>
                      <td><StatusBadge tone={user.isActive ? "success" : "danger"}>{user.isActive ? "Active" : "Disabled"}</StatusBadge></td>
                      <td>{user.accessResetRequestedAt ? <StatusBadge tone="warning">Reset requested</StatusBadge> : <span className="cell-caption">No request</span>}</td>
                      <td><div className="row-actions">
                        <button className="icon-button" onClick={() => setEditor(user)} aria-label={`Edit ${user.fullName}`} title={user.role === "super_admin" ? "The demo super admin profile is fixed" : "Edit"} disabled={user.role === "super_admin"}><Pencil size={16} /></button>
                        <button className="icon-button" onClick={() => requestReset(user)} aria-label={`Request access reset for ${user.fullName}`} title="Request secure reset" disabled={Boolean(user.accessResetRequestedAt)}><KeyRound size={16} /></button>
                        {user.id !== currentUserId ? <button className="icon-button" onClick={() => toggleActive(user)} aria-label={`${user.isActive ? "Disable" : "Enable"} ${user.fullName}`} title={user.isActive ? "Disable" : "Enable"}>{user.isActive ? <ToggleRight size={17} /> : <ToggleLeft size={17} />}</button> : <span className="icon-button icon-button-disabled" title="You cannot disable the current demo identity"><UserRound size={16} /></span>}
                      </div></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : <EmptyState title="No accounts match" description="Try a different search or filter, or add a new demo account." />}
      </section>
      <div className="page-footnote">Demo profiles do not authenticate anyone. Password creation, reset, and real access enforcement need the Phase 2 backend.</div>
      {editor !== undefined ? <UserEditor user={editor} data={data} scopeId={scopeId} role={role} onClose={() => setEditor(undefined)} notify={notify} /> : null}
    </>
  );
}
