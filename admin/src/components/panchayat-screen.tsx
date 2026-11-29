"use client";

import { useMemo, useState } from "react";
import { Building2, Eye, Pencil, Plus, Search, ToggleLeft, ToggleRight, UsersRound, X } from "lucide-react";
import { createPanchayat, setPanchayatActive, updatePanchayat } from "@/services/panchayat-service";
import type { DemoData, Panchayat, DemoUser } from "@/types/models";
import { EmptyState, PageHeading, StatusBadge, formatDate, getInitials, type NoticeKind } from "@/components/ui";

type Notify = (message: string, kind?: NoticeKind) => void;

function PanchayatEditor({
  panchayat,
  operators,
  onClose,
  notify,
}: {
  panchayat: Panchayat | null;
  operators: DemoUser[];
  onClose: () => void;
  notify: Notify;
}) {
  const [name, setName] = useState(panchayat?.name ?? "");
  const [district, setDistrict] = useState(panchayat?.district ?? "");
  const [block, setBlock] = useState(panchayat?.block ?? "");
  const [selectedOperators, setSelectedOperators] = useState<string[]>(
    operators.filter((operator) => operator.panchayatId === panchayat?.id).map((operator) => operator.id),
  );
  const [saving, setSaving] = useState(false);

  function toggleOperator(id: string) {
    setSelectedOperators((current) => current.includes(id)
      ? current.filter((item) => item !== id)
      : [...current, id]);
  }

  function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    try {
      if (panchayat) {
        updatePanchayat(panchayat.id, { name, district, block }, selectedOperators);
        notify("Panchayat details and operator assignments were saved in this browser.", "success");
      } else {
        createPanchayat({ name, district, block }, selectedOperators);
        notify("Panchayat added to the local demo workspace.", "success");
      }
      onClose();
    } catch (error) {
      notify(error instanceof Error ? error.message : "Could not save this Panchayat.", "error");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="modal-backdrop" role="presentation" onMouseDown={(event) => {
      if (event.target === event.currentTarget) onClose();
    }}>
      <section className="modal-card" role="dialog" aria-modal="true" aria-labelledby="panchayat-form-title">
        <div className="modal-heading">
          <div><p className="eyebrow">PANCHAYAT DIRECTORY</p><h2 id="panchayat-form-title">{panchayat ? "Edit Panchayat" : "Add Panchayat"}</h2></div>
          <button className="icon-button" onClick={onClose} aria-label="Close dialog"><X size={19} /></button>
        </div>
        <form onSubmit={save} className="form-stack">
          <label className="field-label">Panchayat name<input required minLength={2} maxLength={100} value={name} onChange={(event) => setName(event.target.value)} placeholder="e.g. Nandipur" /></label>
          <div className="form-grid-two">
            <label className="field-label">District<input required maxLength={80} value={district} onChange={(event) => setDistrict(event.target.value)} placeholder="District name" /></label>
            <label className="field-label">Block<input required maxLength={80} value={block} onChange={(event) => setBlock(event.target.value)} placeholder="Block name" /></label>
          </div>
          <div className="field-label">Assign survey operators <span className="field-hint">Optional. User access is demo-only.</span></div>
          <div className="assignment-list">
            {operators.length ? operators.map((operator) => (
              <label className="assignment-option" key={operator.id}>
                <input type="checkbox" checked={selectedOperators.includes(operator.id)} onChange={() => toggleOperator(operator.id)} />
                <span className="avatar avatar-small">{getInitials(operator.fullName)}</span>
                <span><b>{operator.fullName}</b><small>{operator.email}</small></span>
              </label>
            )) : <p className="field-hint">Create an operator account first to assign one here.</p>}
          </div>
          <div className="modal-actions"><button type="button" className="button button-quiet" onClick={onClose}>Cancel</button><button type="submit" className="button button-primary" disabled={saving}>{saving ? "Saving…" : panchayat ? "Save changes" : "Add Panchayat"}</button></div>
        </form>
      </section>
    </div>
  );
}

function PanchayatDetails({
  panchayat,
  operators,
  onClose,
  onEdit,
}: {
  panchayat: Panchayat;
  operators: DemoUser[];
  onClose: () => void;
  onEdit: () => void;
}) {
  return (
    <div className="modal-backdrop" role="presentation" onMouseDown={(event) => {
      if (event.target === event.currentTarget) onClose();
    }}>
      <section className="modal-card modal-card-narrow" role="dialog" aria-modal="true" aria-labelledby="panchayat-details-title">
        <div className="modal-heading">
          <div className="panchayat-title"><span className="entity-mark"><Building2 size={20} /></span><div><p className="eyebrow">PANCHAYAT PROFILE</p><h2 id="panchayat-details-title">{panchayat.name}</h2></div></div>
          <button className="icon-button" onClick={onClose} aria-label="Close dialog"><X size={19} /></button>
        </div>
        <div className="detail-grid">
          <div><span>District</span><b>{panchayat.district}</b></div><div><span>Block</span><b>{panchayat.block}</b></div>
          <div><span>Reference code</span><b>{panchayat.code}</b></div><div><span>Created</span><b>{formatDate(panchayat.createdAt)}</b></div>
          <div><span>Account status</span><StatusBadge tone={panchayat.status === "active" ? "success" : "danger"}>{panchayat.status}</StatusBadge></div>
        </div>
        <div className="modal-section-heading"><h3>Assigned operators</h3><span>{operators.length} people</span></div>
        {operators.length ? <div className="people-list">{operators.map((operator) => <div className="person-row" key={operator.id}><span className="avatar avatar-small">{getInitials(operator.fullName)}</span><span><b>{operator.fullName}</b><small>{operator.email}</small></span><StatusBadge tone={operator.isActive ? "success" : "neutral"}>{operator.isActive ? "Active" : "Disabled"}</StatusBadge></div>)}</div> : <p className="field-hint">No operators are assigned to this Panchayat yet.</p>}
        <div className="modal-actions"><button className="button button-quiet" onClick={onClose}>Close</button><button className="button button-primary" onClick={onEdit}><Pencil size={15} /> Edit details</button></div>
      </section>
    </div>
  );
}

export function PanchayatScreen({
  data,
  notify,
}: {
  data: DemoData;
  notify: Notify;
}) {
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [editor, setEditor] = useState<Panchayat | null | undefined>(undefined);
  const [detailsId, setDetailsId] = useState<string | null>(null);
  const filtered = useMemo(() => data.panchayats.filter((item) => {
    const needle = search.trim().toLowerCase();
    const matchesText = !needle || [item.name, item.block, item.district, item.code].some((value) => value.toLowerCase().includes(needle));
    return matchesText && (statusFilter === "all" || item.status === statusFilter);
  }), [data.panchayats, search, statusFilter]);
  const activeOperators = data.users.filter((user) => user.role === "survey_operator");
  const details = data.panchayats.find((item) => item.id === detailsId) ?? null;

  function toggleStatus(item: Panchayat) {
    const active = item.status !== "active";
    try {
      setPanchayatActive(item.id, active);
      notify(`${item.name} ${active ? "enabled" : "disabled"} in the local demo workspace.`, "success");
    } catch (error) {
      notify(error instanceof Error ? error.message : "Could not update Panchayat status.", "error");
    }
  }

  return (
    <>
      <PageHeading
        eyebrow="ORGANIZATION"
        title="Panchayat directory"
        description="Manage local authorities, their status, and assigned field operators."
        action={<button className="button button-primary" onClick={() => setEditor(null)}><Plus size={17} /> Add Panchayat</button>}
      />
      <section className="panel table-panel">
        <div className="table-toolbar">
          <div className="toolbar-search"><Search size={17} aria-hidden="true" /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search name, district or code" aria-label="Search Panchayats" /></div>
          <label className="select-filter"><span className="visually-hidden">Filter by status</span><select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)}><option value="all">All statuses</option><option value="active">Active</option><option value="inactive">Disabled</option></select></label>
          <span className="result-count">{filtered.length} Panchayat{filtered.length === 1 ? "" : "s"}</span>
        </div>
        {filtered.length ? (
          <div className="table-scroll">
            <table className="data-table">
              <thead><tr><th>Panchayat</th><th>Location</th><th>Operators</th><th>Surveys</th><th>Status</th><th>Created</th><th><span className="visually-hidden">Actions</span></th></tr></thead>
              <tbody>
                {filtered.map((item) => {
                  const operators = activeOperators.filter((user) => user.panchayatId === item.id);
                  const surveys = data.surveys.filter((survey) => survey.panchayatId === item.id).length;
                  return (
                    <tr key={item.id}>
                      <td><div className="entity-cell"><span className="entity-mark"><Building2 size={18} /></span><span><b>{item.name}</b><small>{item.code}</small></span></div></td>
                      <td>{item.block}, {item.district}</td>
                      <td><span className="count-cell"><UsersRound size={15} />{operators.length}</span></td>
                      <td><b>{surveys}</b><span className="cell-caption"> local</span></td>
                      <td><StatusBadge tone={item.status === "active" ? "success" : "danger"}>{item.status === "active" ? "Active" : "Disabled"}</StatusBadge></td>
                      <td>{formatDate(item.createdAt)}</td>
                      <td><div className="row-actions">
                        <button className="icon-button" onClick={() => setDetailsId(item.id)} aria-label={`View ${item.name}`} title="View details"><Eye size={16} /></button>
                        <button className="icon-button" onClick={() => setEditor(item)} aria-label={`Edit ${item.name}`} title="Edit"><Pencil size={16} /></button>
                        <button className="icon-button" onClick={() => toggleStatus(item)} aria-label={`${item.status === "active" ? "Disable" : "Enable"} ${item.name}`} title={item.status === "active" ? "Disable" : "Enable"}>{item.status === "active" ? <ToggleRight size={17} /> : <ToggleLeft size={17} />}</button>
                      </div></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : <EmptyState title="No Panchayats match" description="Try a different search or status filter." />}
      </section>
      <div className="page-footnote">Changes are saved only in this browser. No user account or server record is created.</div>
      {editor !== undefined ? <PanchayatEditor panchayat={editor} operators={activeOperators} onClose={() => setEditor(undefined)} notify={notify} /> : null}
      {details ? <PanchayatDetails panchayat={details} operators={activeOperators.filter((user) => user.panchayatId === details.id)} onClose={() => setDetailsId(null)} onEdit={() => { setDetailsId(null); setEditor(details); }} /> : null}
    </>
  );
}
