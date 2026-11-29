# Panchayat Survey Admin — Phase 1

This Next.js application is an interactive **local demo**. It does not authenticate against Supabase or call a production API.

## Start the web application

Open PowerShell and run each command in the `admin` folder:

```powershell
Set-Location D:\Panchayat-Survey-App\admin
```

```powershell
npm install
```

```powershell
npm run dev
```

Open [http://localhost:3000](http://localhost:3000). No Supabase credentials are needed to explore Phase 1.

## Explore the three demo roles

Choose a role from the welcome page. You can also switch roles from the profile menu.

- **Super Admin:** program-wide summary, Panchayat directory, account management, question library, results, and reports.
- **Panchayat Administrator:** a scoped Panchayat summary, field-team management, results, and reports.
- **Survey Operator:** field dashboard, recent local submissions, and consent-led survey workflow.

These are demo identities, not real user accounts. Role-specific navigation is only a product preview; real authorization must be enforced by the Phase 2 backend.

## Try the main workflows

1. In **Panchayat directory**, search, add, edit, view, assign demo operators, and enable/disable a Panchayat.
2. In **User management**, add or edit demo profiles, assign roles and Panchayats, toggle demo status, and record a clearly labelled local access-reset request. It does not change a password.
3. In **Question library**, add text or four-option multiple-choice questions, mark questions required/optional, reorder, activate/deactivate, delete, and preview the active survey.
4. As a **Survey Operator**, start an interview, read the consent notice, confirm consent, and proceed. Location and microphone are optional and are requested only after consent and an explicit click. Complete questions one at a time, review answers, and save.
5. In **Survey results** and **Reports**, search, filter by Panchayat/date, inspect answers and GPS links, and export CSV.

For browser GPS and microphone APIs, use `localhost` (or a real HTTPS deployment). Denying either permission does not prevent a demo survey. Audio is recorded only after pressing the recording button, previewed in the page, and discarded when the page closes. No audio file is uploaded or placed in a public folder.

## Browser-local data

Panchayats, users, questions, and submitted survey metadata are stored in this browser's local storage. Refreshing the page keeps changes, but they are **not shared across browsers, devices, the Android app, or Supabase**. Survey draft text answers are saved locally; GPS and the temporary audio recording are not stored as drafts. Use **Reset demo data** to restore the starter dataset.

## Architecture

- `src/types/models.ts` defines the typed Panchayat, user, question, survey, answer, GPS, and audio metadata models.
- `src/data/demo-seed.ts` and `src/data/demo-store.ts` provide the sample dataset and browser-local persistence.
- `src/services/` keeps demo authentication, management operations, reports, and browser media helpers outside the UI components.
- `src/services/api-client.ts` reads the optional `NEXT_PUBLIC_API_BASE_URL` setting from the environment. It is a typed HTTP boundary only; no production API or endpoints are currently implemented.
- `src/lib/supabase.ts` is retained from the existing project for future work; the Phase 1 interface does not use it.

An example environment file is available at `.env.example`. The Phase 1 demo runs without copying it. Do not put service-role keys, database passwords, or secret tokens into this frontend.

## Phase 2 integration work still needed

Before connecting real records, build and test a trusted backend that provides authentication, authorization, input validation, and data access. The existing migration's `profiles.role` values are `admin` and `panchayat`; the demo roles are `super_admin`, `panchayat_admin`, and `survey_operator`. The current `questions` table also lacks the demo's `isRequired` field. Review and migrate these differences before enabling synchronization.

Audio upload and playback need a private storage workflow, server-side authorization, and short-lived signed URLs. `uploadPrivateAudio` intentionally reports that this is not connected. Never send a service-role key to this browser app.

The existing Expo app remains unchanged. In a later phase, both clients can use the same Supabase project/backend, with data access enforced by backend authorization and database RLS; browser local storage is not a shared backend.

## Checks

From `admin`, run:

```powershell
npx tsc --noEmit
npm run lint
npm run build
```
