"use client";

import { useState } from "react";
import { getSupabaseClient, isSupabaseConfigured } from "@/lib/supabase";

export function RegistrationRequestForm() {
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [panchayatName, setPanchayatName] = useState("");
  const [message, setMessage] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [error, setError] = useState("");

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    if (!isSupabaseConfigured) {
      setError("Registration is unavailable because Supabase is not configured.");
      return;
    }

    setSubmitting(true);
    try {
      const { error: insertError } = await getSupabaseClient()
        .from("registration_requests")
        .insert({
          full_name: fullName.trim(),
          email: email.trim().toLowerCase(),
          phone: phone.trim() || null,
          requested_panchayat_name: panchayatName.trim() || null,
          message: message.trim() || null,
        });
      if (insertError) throw insertError;
      setSubmitted(true);
    } catch (caught) {
      console.error("Could not submit the registration request:", caught);
      setError("The request could not be submitted. Please try again later or contact the program administrator.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <main className="premium-auth-page">
      <section className="premium-auth-shell">
        <aside className="premium-auth-story">
          <div className="premium-auth-brand">
            <span className="brand-symbol">P</span>
            <span><b>Panchayat Survey</b><small>Account access request</small></span>
          </div>
          <div className="premium-auth-story-copy">
            <span className="premium-auth-kicker">ACCOUNT REGISTRATION</span>
            <h1>Request secure<br />workspace access.</h1>
            <p>A Super Admin reviews every request and assigns any approved application role and Panchayat.</p>
          </div>
        </aside>
        <section className="premium-auth-panel">
          {submitted ? (
            <div className="premium-auth-form" role="status">
              <p className="eyebrow">REQUEST RECEIVED</p>
              <h2>Thank you</h2>
              <p className="premium-auth-description">Your request was submitted for Super Admin review. This request does not create an account or grant access. Do not send a password in this form.</p>
              <p className="premium-auth-footer"><a href="/login">Return to sign in</a></p>
            </div>
          ) : (
            <form className="premium-auth-form" onSubmit={submit}>
              <p className="eyebrow">REQUEST ACCESS</p>
              <h2>Registration request</h2>
              <p className="premium-auth-description">Provide contact details only. Do not select or claim a role or Panchayat; a Super Admin makes those assignments.</p>
              <label className="premium-field">
                <span>Full name</span>
                <input required minLength={2} maxLength={120} autoComplete="name" value={fullName} onChange={(event) => setFullName(event.target.value)} />
              </label>
              <label className="premium-field">
                <span>Email address</span>
                <input required type="email" maxLength={254} autoComplete="email" value={email} onChange={(event) => setEmail(event.target.value)} />
              </label>
              <label className="premium-field">
                <span>Phone number <small>(optional)</small></span>
                <input type="tel" maxLength={40} autoComplete="tel" value={phone} onChange={(event) => setPhone(event.target.value)} />
              </label>
              <label className="premium-field">
                <span>Panchayat name <small>(optional request context only)</small></span>
                <input maxLength={120} value={panchayatName} onChange={(event) => setPanchayatName(event.target.value)} />
              </label>
              <label className="premium-field">
                <span>Additional information <small>(optional)</small></span>
                <textarea rows={3} maxLength={1000} value={message} onChange={(event) => setMessage(event.target.value)} />
              </label>
              {error ? <p className="premium-auth-error" role="alert">{error}</p> : null}
              <button className="premium-auth-submit" disabled={submitting}>
                {submitting ? "Submitting request..." : "Submit registration request"}
              </button>
              <p className="premium-auth-footer"><a href="/login">Return to sign in</a></p>
            </form>
          )}
        </section>
      </section>
    </main>
  );
}
