# Panchayat Survey PWA

The Next.js app is the production Supabase-backed workspace.

## Run locally

```powershell
Set-Location D:\Panchayat-Survey-App\admin
npm install
npm run dev
```

The production login is `/login`; `/` redirects there. Supabase is authoritative for accounts, surveys, and administrative data. Temporary offline drafts and queued submissions are stored in user-scoped browser IndexedDB until synchronization succeeds.

Create `admin/.env.local` (with the leading dot) using the Supabase project API URL and a public key. Next.js does not load a file named `env.local`. Restart the dev server after changing these values.

```text
NEXT_PUBLIC_SUPABASE_URL=https://YOUR_PROJECT_REF.supabase.co
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=YOUR_PUBLIC_PUBLISHABLE_KEY
```

For older projects, `NEXT_PUBLIC_SUPABASE_ANON_KEY` may be used instead of `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`. Never put a service-role key, secret key, or database password in either public variable. The account-management Edge Function uses privileged keys only in its Supabase runtime.

## Role and access model

The only application roles are `super_admin`, `panchayat_admin`, and `panchayat` (Survey Operator). Historical `admin` database profiles are not mapped to an application role and are not automatically elevated.

- Super Admins manage the program, Panchayats, users, questions, and survey administration.
- Panchayat Administrators manage Survey Operators assigned to their own active Panchayat.
- Survey Operators access their assigned survey workspace.

The client route guard improves navigation and session handling. Database RLS and the authenticated Edge Function must remain the authority for direct API access. Inactive profiles and inactive Panchayats are denied by database authorization helpers once the reviewed local migrations have been applied.

## Authentication and account management

Username-based accounts continue to sign in using their existing username. The login form also accepts an email address. The password-recovery form uses Supabase's recovery flow and returns a generic response that does not reveal whether an email is registered. Add the deployed `/auth/update-password` URL to the Supabase Auth redirect allowlist.

Accounts provisioned with the legacy username format (`<username>@panchayat.local`) do not have a deliverable recovery email. An authorized administrator must reset those passwords through account management. Do not promise email recovery for those accounts.

The public `/register` form stores a pending request only; it creates no Auth user and accepts no role or Panchayat assignment. Super Admins review requests at `/admin/registrations`, explicitly assign one of the three roles and (when applicable) an active Panchayat, and send an invitation email. This workflow requires migrations `20261203173000_registration_approval_workflow.sql`, `20261203174000_registration_request_audit.sql`, `20261203176000_registration_request_claims.sql`, and `20261203177000_registration_claim_leases.sql`, the updated `panchayat-admin` Edge Function, configured Supabase Auth email delivery, and `/auth/update-password` in the Auth redirect allowlist. Claims expire after 15 minutes and may be atomically reclaimed; database finalization rejects stale claim IDs. If invitation cleanup fails or a claim expires during the external Auth call, the claim can be recovered, but a Super Admin must reconcile any orphaned Auth identity before retrying approval. The form currently inserts through the public Supabase REST endpoint; configure limits/protection for direct project API traffic (not only the website/CDN), and consider CAPTCHA before broad public exposure.

The Edge Function's browser CORS allowlist is configured with `PANCHAYAT_ADMIN_ALLOWED_ORIGINS`, a comma-separated list of exact HTTPS origins (no URL paths). `PANCHAYAT_ADMIN_ALLOW_LOCALHOST=true` permits loopback origins for local development only. Configure these values in the function runtime, not the browser app.

The `panchayat-admin` function reads server-side `SUPABASE_URL`; either `SUPABASE_ANON_KEY` or `SUPABASE_PUBLISHABLE_KEYS` (JSON with a `default` string); and either `SUPABASE_SERVICE_ROLE_KEY` or `SUPABASE_SECRET_KEYS` (JSON with a `default` string). It also requires `PANCHAYAT_ADMIN_ALLOWED_ORIGINS` for browser origins; `PANCHAYAT_ADMIN_ALLOW_LOCALHOST=true` is optional and permits loopback origins only. Never copy a service-role or secret key into `admin/.env.local`.

### Authentication verification checklist

Run this checklist with dedicated, non-production QA accounts after the URL and public key are valid, required migrations are reviewed/applied, and the auth redirect URL is allowlisted. Do not use real survey respondents or share access tokens.

1. **Connection:** start the app after setting the local env file; the configuration warning should be absent, and a valid QA sign-in should reach profile verification.
2. **Valid login:** sign in with a QA account's email and password; verify its assigned dashboard.
3. **Invalid password / unknown username:** both should show the same generic credential error and grant no route access.
4. **Missing profile:** use a dedicated Auth-only QA identity; login must fail closed and clear the local session.
5. **Inactive account:** use a QA profile with `is_active=false`; login must be denied.
6. **Role routing:** test one active account for each of `super_admin`, `panchayat_admin`, and `panchayat` (Survey Operator); verify the actual dashboard and reject access to another role's workspace.
7. **Session persistence:** reload a protected route after a successful login; the Supabase session should refresh and profile authorization should be rechecked.
8. **Logout:** sign out, then open a protected route directly; it must return to the role's login page.
9. **Password recovery:** request a reset for a QA email, follow the link back to `/auth/update-password`, change the password, then sign in again; invalid/expired links must not update a password.
10. **Panchayat/RLS boundary:** using a QA operator/admin, try a read against a different Panchayat through the Supabase API; RLS must deny or return no rows.

## PWA, surveys, and local data

The service worker caches the offline fallback, manifest, icon, versioned static assets, and the generic static survey-entry shell. Authentication, personalized production workspaces, and API responses are network-only. Do not cache personalized routes or Supabase responses.

Survey results, map locations, and audio recordings use database-side 25-row pagination with date and Panchayat filters; their queries remain subject to the caller's RLS policies. CSV export from Survey Results covers the current visible page. A full-history export should use a separately reviewed server-side export path rather than loading every row into the browser.

The Super Admin question editor is version-aware when `20261203175000_question_version_history.sql` is reviewed and applied: edits, activation changes, reordering, and restores create immutable snapshots. Existing questions are recorded as a migration-time baseline, and existing answers are not assigned a guessed historical version. New answers are associated with the version current when the backend accepts the submission; an offline draft may have been filled against an earlier version. The survey-results view and CSV use the recorded snapshot for new answers and clearly mark older answers with no recorded version.

The production survey flow uses active questions, required survey-answer consent, independently optional GPS/audio consent, validated `submit_survey` RPC submission, private `survey-audio` storage, user-scoped IndexedDB drafts, and an IndexedDB queue for retrying pending submissions after reconnecting. The current local storage policy scopes uploads to the active operator's Panchayat but does not bind each object upload to a survey row or its media-consent record. Tightening that database rule requires changing the mobile app's current upload-before-submission order; the mobile client has not been changed. Historic surveys are not retroactively assigned GPS/audio consent timestamps. Local pending survey data can remain on a shared device; use the device's screen lock and sign out when finished.

## Database and deployment

Migration files are local proposals, not a guarantee of the live schema. Review the remote schema, policies, grants, Auth state, and backups before applying any migration. Preflight checks intentionally stop if the database differs from the reviewed policy/RPC contract. Never run `supabase db reset` against a hosted project or apply these migrations blindly.

No SQL was executed and no migration was applied. Local forward-only migration files were added; no live Auth identities, database records, storage policies, or Edge Function deployment were changed.

## Checks

Run from `admin/`:

```powershell
npm run lint
npx tsc --noEmit
npm run build
```
