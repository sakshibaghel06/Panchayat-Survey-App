# Panchayat Election Survey App

The repository contains a Next.js production PWA, an Expo mobile application, and Supabase migrations and an account-management Edge Function.

## Application entry points

- `/login` is the production sign-in entry point. `/` redirects here.
- `/register` accepts account access requests; it does not create an account or let requesters choose a role or Panchayat.
- Production workspaces are routed to their role dashboard after the server-verified profile and active Panchayat checks.

The application has exactly three roles:

| Database role | Application role |
| --- | --- |
| `super_admin` | Super Admin |
| `panchayat_admin` | Panchayat Administrator |
| `panchayat` | Survey Operator |

Historical `admin` profiles are not mapped to an application role. Do not convert, reactivate, or delete legacy accounts without a separately reviewed migration.

## Repository structure

- `admin/` — production Next.js PWA and Supabase-backed workflows.
- `mobile/` — Expo mobile client; this work has not changed its files.
- `supabase/migrations/` — local, forward-only database migration proposals.
- `supabase/functions/panchayat-admin/` — authenticated account and Panchayat management.

## Local web development

```powershell
Set-Location D:\Panchayat-Survey-App\admin
npm install
npm run dev
```

Set `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY` in `admin/.env.local` to use production-backed routes. These must be the public project URL and public anon/publishable key only. Never put a service-role key, secret key, or database password in frontend code or environment files.

For local checks, run from `admin/`:

```powershell
npm run lint
npx tsc --noEmit
npm run build
```

## Supabase deployment safety

The migrations in this repository are not proof of the live project's current schema and have not been applied by this work. Review the live schema, policies, grants, Auth configuration, and backups before applying any migration. The newer migrations contain preflight checks and intentionally stop when the expected database contract differs. Do not use `supabase db reset`, and do not apply migrations blindly with `supabase db push`.

The Edge Function requires exact deployment origins in `PANCHAYAT_ADMIN_ALLOWED_ORIGINS` as comma-separated origins (scheme and host, no path). Set `PANCHAYAT_ADMIN_ALLOW_LOCALHOST=true` only for local development. The service-role/secret key must remain in the Supabase function runtime.

For email-based password recovery and account invitations, add the deployed `/auth/update-password` URL to the Supabase Auth redirect allowlist and configure Supabase Auth email delivery. Accounts provisioned with username-only `@panchayat.local` identities have no recovery mailbox; an authorized administrator must reset those passwords.

The public registration form requires local migrations `20261203173000_registration_approval_workflow.sql`, `20261203174000_registration_request_audit.sql`, `20261203176000_registration_request_claims.sql`, and `20261203177000_registration_claim_leases.sql`, plus the updated `panchayat-admin` Edge Function. The claim lease lasts 15 minutes; expired claims can be atomically reclaimed, and approval finalization rejects expired claim IDs. Until the migrations and function are reviewed and deployed, submissions will return a backend error. The form inserts through the public Supabase REST endpoint; configure abuse protection for direct project API traffic (not only the website/CDN), and consider CAPTCHA before opening `/register` broadly.

No SQL was executed and no migration was applied. Local forward-only migration files were added; no live Auth identities, database records, storage policies, or Edge Function deployment were changed.

## PWA and offline behavior

The service worker caches the offline page, manifest, icon, versioned static assets, and the generic static survey-entry shell. It does not cache personalized workspaces or API responses; authentication and data-bearing routes remain network-only. The survey workflow keeps user-scoped drafts and pending submissions in browser IndexedDB for synchronization after reconnecting. Survey-answer consent is required; GPS and audio consent are optional and recorded separately for new browser submissions. Historic rows are not retroactively assigned media-consent records.

The current local audio-storage policy limits uploads to the active operator's Panchayat but does not bind object creation to a survey row or its media-consent record. Enforcing that requires changing the mobile app's upload-before-submission workflow; no mobile files were changed. Registration requests are reviewed by Super Admins, who explicitly assign one of the three roles and (when applicable) an active Panchayat before an invitation is issued.

Question history is proposed in `20261203175000_question_version_history.sql`. It records the current question content as a baseline when applied, captures later changes and restores, and associates new answer rows with the version current at submission time without changing the existing RPC payload. Historical answers remain unversioned, and offline drafts submitted after an edit may have been completed against an earlier question text; no retroactive version is inferred. The survey-results workspace uses historical snapshots where present and explicitly labels legacy responses whose question version was not captured.

## Mobile app

The Expo client remains in `mobile/` and uses the same Supabase project when configured. Install dependencies and run the mobile checks from `mobile/`; a device/emulator and valid backend configuration are needed for live integration testing.

See [admin/README.md](admin/README.md) for web application setup and workflow details.
