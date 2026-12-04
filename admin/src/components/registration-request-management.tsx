"use client";

import { useCallback, useEffect, useState } from "react";
import { getSupabaseClient, isSupabaseConfigured } from "@/lib/supabase";
import { EmptyState, Notice, PageHeading } from "@/components/ui";

type RegistrationRequest = {
  id: string;
  full_name: string;
  email: string;
  phone: string | null;
  requested_panchayat_name: string | null;
  message: string | null;
  created_at: string;
};

type PanchayatOption = { id: string; name: string };
type AssignedRole = "super_admin" | "panchayat_admin" | "panchayat";
type Assignment = { role: AssignedRole; panchayatId: string; note: string };
type RequestPage = { requests: RegistrationRequest[]; total: number };

const PAGE_SIZE = 50;

export function RegistrationRequestManagement() {
  const [requests, setRequests] = useState<RegistrationRequest[]>([]);
  const [panchayats, setPanchayats] = useState<PanchayatOption[]>([]);
  const [assignments, setAssignments] = useState<Record<string, Assignment>>({});
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const loadRequests = useCallback(async (requestedPage: number) => {
    if (!isSupabaseConfigured) throw new Error("Supabase is not configured.");
    const supabase = getSupabaseClient();
    const [{ data, error: requestError }, { data: panchayatData, error: panchayatError }] = await Promise.all([
      supabase.functions.invoke<RequestPage>("panchayat-admin", {
        body: { action: "list_registration_requests", page: requestedPage },
      }),
      supabase.from("panchayats").select("id,name").eq("is_active", true).order("name"),
    ]);
    if (requestError) throw requestError;
    if (panchayatError) throw panchayatError;
    if (!data || !Array.isArray(data.requests)) {
      throw new Error("The registration request response was invalid.");
    }
    const updatedTotal = data.total ?? 0;
    const lastPage = Math.max(1, Math.ceil(updatedTotal / PAGE_SIZE));
    if (requestedPage > lastPage) {
      setTotal(updatedTotal);
      setLoading(true);
      setPage(lastPage);
      return;
    }
    setRequests(data.requests);
    setTotal(updatedTotal);
    setPanchayats(panchayatData ?? []);
    setAssignments((current) => {
      const next = { ...current };
      for (const request of data.requests) {
        if (!next[request.id]) next[request.id] = { role: "panchayat", panchayatId: "", note: "" };
      }
      return next;
    });
  }, []);

  useEffect(() => {
    let active = true;
    const timer = window.setTimeout(() => {
      void loadRequests(page).catch((caught: unknown) => {
        if (active) setError(caught instanceof Error ? caught.message : "Could not load registration requests.");
      }).finally(() => {
        if (active) setLoading(false);
      });
    }, 0);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [loadRequests, page]);

  function updateAssignment(requestId: string, patch: Partial<Assignment>) {
    setAssignments((current) => ({
      ...current,
      [requestId]: { ...current[requestId], ...patch },
    }));
  }

  function retryLoad() {
    setLoading(true);
    setError("");
    void loadRequests(page).catch((caught: unknown) => {
      setError(caught instanceof Error ? caught.message : "Could not load registration requests.");
    }).finally(() => setLoading(false));
  }

  async function review(request: RegistrationRequest, decision: "approve" | "reject") {
    if (decision === "reject" && !window.confirm(`Reject the registration request from ${request.full_name}?`)) return;
    const assignment = assignments[request.id];
    if (decision === "approve" && assignment.role !== "super_admin" && !assignment.panchayatId) {
      setError("Select an active Panchayat before approving this account.");
      return;
    }

    setBusyId(request.id);
    setError("");
    setNotice("");
    try {
      const { data, error: reviewError } = await getSupabaseClient().functions.invoke<{ success: boolean }>("panchayat-admin", {
        body: {
          action: "review_registration_request",
          request_id: request.id,
          decision,
          role: decision === "approve" ? assignment.role : null,
          panchayat_id: decision === "approve" && assignment.role !== "super_admin" ? assignment.panchayatId : null,
          decision_note: assignment.note,
        },
      });
      if (reviewError) throw reviewError;
      if (data?.success !== true) throw new Error("The review action was not confirmed by the server.");
      setNotice(decision === "approve"
        ? `Approved ${request.full_name}; an account invitation was sent to ${request.email}.`
        : `Rejected the registration request from ${request.full_name}.`);
      try {
        await loadRequests(page);
      } catch (caught) {
        console.error("The registration request was reviewed, but the list could not be refreshed:", caught);
        setError("The request was reviewed successfully, but the list could not be refreshed. Reload the page to see the latest requests.");
      }
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "The registration request could not be reviewed.");
    } finally {
      setBusyId("");
    }
  }

  const pageCount = Math.max(1, Math.ceil(total / PAGE_SIZE));

  return (
    <>
      <PageHeading eyebrow="ACCOUNT ACCESS" title="Registration requests" description="Review public requests, then explicitly assign an application role and Panchayat." />
      {error ? <Notice kind="error" onDismiss={() => setError("")}>{error}</Notice> : null}
      {notice ? <Notice kind="success" onDismiss={() => setNotice("")}>{notice}</Notice> : null}
      {loading ? (
        <main className="loading-screen"><span className="loading-spinner" /><p>Loading registration requests...</p></main>
      ) : error && requests.length === 0 ? (
        <EmptyState
          title="Registration requests could not be loaded"
          description="Check the connection and try again. No request status has been changed."
          action={<button className="button button-secondary" onClick={retryLoad}>Try again</button>}
        />
      ) : requests.length === 0 ? (
        <EmptyState title="No pending registration requests" description="New public requests will appear here for Super Admin review." />
      ) : (
        <>
          <section className="production-panel">
            <div className="production-panel-heading">
              <div><p className="eyebrow">PENDING REVIEW</p><h2>{total} request{total === 1 ? "" : "s"}</h2></div>
            </div>
            <div className="registration-request-list">
              {requests.map((request) => {
                const assignment = assignments[request.id] ?? { role: "panchayat" as const, panchayatId: "", note: "" };
                return (
                  <article className="registration-request-card" key={request.id}>
                    <div className="registration-request-details">
                      <h3>{request.full_name}</h3>
                      <a href={`mailto:${encodeURIComponent(request.email)}`}>{request.email}</a>
                      <p>Submitted {new Date(request.created_at).toLocaleString()}</p>
                      {request.phone ? <p>Phone: {request.phone}</p> : null}
                      {request.requested_panchayat_name ? <p>Requested Panchayat context: {request.requested_panchayat_name}</p> : null}
                      {request.message ? <p>{request.message}</p> : null}
                    </div>
                    <div className="registration-request-controls">
                      <label className="premium-field">
                        <span>Application role</span>
                        <select
                          value={assignment.role}
                          onChange={(event) => updateAssignment(request.id, { role: event.target.value as AssignedRole, panchayatId: "" })}
                        >
                          <option value="panchayat">Survey Operator</option>
                          <option value="panchayat_admin">Panchayat Administrator</option>
                          <option value="super_admin">Super Admin</option>
                        </select>
                      </label>
                      {assignment.role !== "super_admin" ? (
                        <label className="premium-field">
                          <span>Active Panchayat</span>
                          <select value={assignment.panchayatId} onChange={(event) => updateAssignment(request.id, { panchayatId: event.target.value })}>
                            <option value="">Select a Panchayat</option>
                            {panchayats.map((panchayat) => <option key={panchayat.id} value={panchayat.id}>{panchayat.name}</option>)}
                          </select>
                        </label>
                      ) : null}
                      <label className="premium-field">
                        <span>Decision note <small>(optional)</small></span>
                        <textarea rows={2} maxLength={1000} value={assignment.note} onChange={(event) => updateAssignment(request.id, { note: event.target.value })} />
                      </label>
                      <div className="registration-request-actions">
                        <button className="button button-primary" disabled={busyId === request.id} onClick={() => review(request, "approve")}>
                          {busyId === request.id ? "Processing..." : "Approve and invite"}
                        </button>
                        <button className="button button-secondary" disabled={busyId === request.id} onClick={() => review(request, "reject")}>Reject</button>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          </section>
          <nav className="pagination-controls" aria-label="Registration request pages">
            <button className="button button-secondary" disabled={page <= 1 || busyId !== ""} onClick={() => { setLoading(true); setError(""); setPage((value) => value - 1); }}>Previous</button>
            <span>Page {page} of {pageCount}</span>
            <button className="button button-secondary" disabled={page >= pageCount || busyId !== ""} onClick={() => { setLoading(true); setError(""); setPage((value) => value + 1); }}>Next</button>
          </nav>
        </>
      )}
    </>
  );
}
