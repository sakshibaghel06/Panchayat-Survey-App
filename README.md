# Panchayat Survey App

## Production PWA status

The repository now includes:

- Installable Next.js PWA metadata, SVG icon, service worker, and offline fallback.
- Worker login at `/login`, live Supabase session protection, and `/dashboard`.
- Consent-led browser survey routes at `/survey/consent`, `/survey/start`, `/survey/questions`, `/survey/review`, and `/survey/complete`.
- Browser GPS and MediaRecorder capture, IndexedDB question caching, and an IndexedDB pending-survey queue.
- Automatic browser synchronization after reconnecting.
- Admin login and live overview at `/admin/login` and `/admin/dashboard`.
- Idempotent server submission migration `20261128000000_panchayat_survey_hardening.sql`.
- Existing Expo mobile app with live Supabase login, cached questions, GPS/audio capture, and offline synchronization.

## Phase 2 Supabase activation checklist

Do not paste secret keys into this repository or into chat.

1. In Supabase Dashboard, open **Project Settings → API** and copy the project URL and public publishable/anon key.
2. Create `admin/.env.local` and `mobile/.env` from the checked-in `.env.example` files. Set the same public URL and public anon/publishable key in both.
3. Never put a service-role or secret key in either frontend `.env` file.
4. Apply migrations from the repository root:

```powershell
supabase login
supabase link --project-ref hoiyzfireqgdsjqnqkue
supabase db push
```

The included migrations preserve existing data and add only the hardening fields and RPC functions. Do not run `supabase db reset`.

5. Deploy the existing Edge Function:

```powershell
supabase functions deploy panchayat-admin
```

6. In Supabase Dashboard, confirm that the `survey-audio` bucket remains private.
7. Confirm RLS remains enabled on `profiles`, `panchayats`, `questions`, `surveys`, and `answers`.
8. Create the first administrator in Supabase Auth, then insert its profile in the SQL Editor:

```sql
insert into public.profiles (id, role)
select id, 'admin'
from auth.users
where email = 'THE_ADMIN_EMAIL';
```

9. Use `/admin/panchayats` to create real Panchayat accounts through the Edge Function. The function uses the Supabase service key only inside the deployed function runtime.
10. Use `/admin/questions` to create real active questions. Multiple-choice questions require exactly four options.

Live database operations are rejected until valid public environment values are configured and the migrations are applied. The browser-local demo remains available at `/`, but it is not a shared or live data source.

The repository contains an Expo Android app, a Next.js admin workspace, and the planned Supabase schema. The admin workspace is currently in **Phase 1: a responsive, interactive browser-local demo**. No Supabase login, linking, migration, or deployment is needed to explore it.

## Phase 1: run the web demo

Open PowerShell and run:

```powershell
Set-Location D:\Panchayat-Survey-App\admin
```

```powershell
npm install
```

```powershell
npm run dev
```

Open [http://localhost:3000](http://localhost:3000) and choose one of the clearly labelled demo roles:

- **Super Admin** — program overview, Panchayat and user management, questions, results, and reports.
- **Panchayat Administrator** — a scoped Panchayat overview, field-team management, results, and reports.
- **Survey Operator** — an operator dashboard and the full consent-led survey workflow.

Changes are saved in the current browser's local storage; they are not sent to Supabase, shared across devices, or visible to the Android app. Use **Reset demo data** in the sidebar to return to the sample data. The demo role selector is not production authentication or security.

During a demo survey, location and microphone access are requested only after consent and only when the operator presses the relevant permission/recording button. Both are optional. Browser sensor APIs generally require HTTPS or `localhost`. Audio preview is temporary and is not uploaded or persisted.

See [admin/README.md](admin/README.md) for role-by-role testing and implementation notes.

## Phase 2 backend setup (not required for the Phase 1 demo)

The following existing setup instructions are for a later backend integration. They do not need to be run to use the web demo.

The mobile app and admin dashboard must use the **same Supabase project URL and public anon/publishable key**. The project is not connected until you create the two local environment files below and fill them with values from your project. Do not put a service-role/secret key in either app.

### 1. Create a Supabase project

1. Sign in at [supabase.com/dashboard](https://supabase.com/dashboard) and choose **New project**.
2. Select or create an organization, enter a project name, choose a region, and set a strong database password. Save the database password somewhere secure; it is not an app key.
3. Wait until the project reports that it is ready.
4. Open **Project Settings → API**. Copy the project URL and the public `anon`/publishable key. These are the only Supabase values that go in the frontend environment files.
5. The project reference is the ID in the dashboard URL: `https://supabase.com/dashboard/project/PROJECT_REF`.

### 2. Create and fill the local environment files

Create these two files; neither exists in the checked-in project yet:

- `mobile/.env`
- `admin/.env.local`

From the project root, run these PowerShell commands separately. Each command only copies the example if the destination does not already exist:

```powershell
if (-not (Test-Path .\mobile\.env)) { Copy-Item .\mobile\.env.example .\mobile\.env }
```

```powershell
if (-not (Test-Path .\admin\.env.local)) { Copy-Item .\admin\.env.example .\admin\.env.local }
```

Open each new file and replace the example values with the **same** values from the Supabase project:

```text
EXPO_PUBLIC_SUPABASE_URL=https://YOUR_PROJECT_REF.supabase.co
EXPO_PUBLIC_SUPABASE_ANON_KEY=YOUR_PUBLIC_ANON_OR_PUBLISHABLE_KEY
```

In `admin/.env.local`, use the Next.js variable names instead:

```text
NEXT_PUBLIC_SUPABASE_URL=https://YOUR_PROJECT_REF.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=YOUR_PUBLIC_ANON_OR_PUBLISHABLE_KEY
```

Do not add quotes around the values. Restart either app after changing its environment file. Local environment files are ignored by Git.

### 3. Apply the existing database migration

The project already contains the schema and security migration at `supabase/migrations/20261127000000_panchayat_survey.sql`. It creates the profile, Panchayat, question, survey, and answer tables; their relationships, constraints and indexes; Row Level Security policies; and the private `survey-audio` bucket and policies.

On Windows, install the Supabase CLI using [Scoop](https://scoop.sh/) if it is not already installed. Then open PowerShell at the project root and run each command separately:

```powershell
scoop bucket add supabase https://github.com/supabase/scoop-bucket.git
```

```powershell
scoop install supabase
```

Initialize the existing Supabase folder. This adds the CLI config file and does not replace the migration, seed, or function:

```powershell
supabase init
```

Sign the CLI in to your Supabase account:

```powershell
supabase login
```

Link this folder to the project you created. Replace the placeholder with the project reference from the dashboard URL:

```powershell
supabase link --project-ref YOUR_PROJECT_REF
```

When prompted, enter the database password you saved when creating the project. Apply the checked-in migration:

```powershell
supabase db push --remote
```

Do not run `supabase db reset` against the hosted project. The optional `supabase/seed.sql` contains sample questions only; for real surveys, add approved questions from the admin dashboard after creating the administrator.

### 4. Deploy the account-management Edge Function

From the project root, deploy the existing function:

```powershell
supabase functions deploy panchayat-admin
```

The function verifies the caller's admin profile before using Supabase's server-side secret key to create, reset, or disable worker accounts. Supabase provides the function's project URL and API keys in its runtime environment; **do not create a frontend service-role key and do not paste a service-role/secret key into source code, terminal commands, or either app's `.env` file.**

### 5. Create the first administrator securely

1. In Supabase, open **Authentication → Users → Add user**. Create a user with the administrator's email and a strong password. Confirm the email if the dashboard offers that option.
2. Open **SQL Editor → New query**. Replace the example email with the exact email you just created, then run:

   ```sql
   insert into public.profiles (id, role)
   select id, 'admin'
   from auth.users
   where email = 'admin@example.com';
   ```

3. Confirm the profile was added:

   ```sql
   select id, role
   from public.profiles
   where role = 'admin';
   ```

Do not create an administrator by putting a service-role key in the dashboard app. The SQL above is a one-time bootstrap action in the Supabase SQL Editor.

## Run the existing mobile app

Use separate PowerShell terminals for the admin app and mobile app. Install dependencies if they are not already installed.

```powershell
Set-Location D:\Panchayat-Survey-App\mobile
```

```powershell
npm install
```

```powershell
npx expo start
```

Use the Expo CLI to open the app on an Android emulator or a compatible development build. The current mobile app expects the Phase 2 Supabase schema, an authenticated Panchayat account, and active questions. Its data is not connected to the Phase 1 browser-local demo.

## Phase 2: verify the live mobile/backend workflow

1. In the admin dashboard, create a Panchayat account and add at least one active question. Multiple-choice questions require four non-empty options.
2. Sign in to the mobile app with the worker username and password.
3. Start a survey, record the citizen's consent, grant location and microphone permissions, and complete the questions.
4. Submit while online. Confirm the completed-survey count increases and inspect the row in **Survey results**.
5. In the admin results, search by survey ID, Panchayat name, or username; filter by Panchayat/date; open the answer details; load the audio player; and export the visible results to CSV.
6. To test offline handling, first open the mobile app online so it caches questions. Then disconnect the device, complete and submit a survey, reconnect, and wait for the pending local submission to synchronize. Confirm it appears in the admin results and the mobile completed count updates.
7. For an access-boundary check, create two workers and confirm each mobile account only sees its own Panchayat's surveys. Admin visibility and management depend on the administrator profile created above.

## Checks available in this repository

Run these from their respective application directories:

```powershell
npx tsc --noEmit
```

```powershell
npm run lint
```

```powershell
npm run build
```

The admin app has lint and production-build scripts. Neither app currently has a configured automated test suite. Live authentication, database access, storage uploads, signed audio playback, and synchronization require a real backend and on-device testing.

## Phase 1 checks

From `admin`, run:

```powershell
npx tsc --noEmit
```

```powershell
npm run lint
```

```powershell
npm run build
```

Test each role from the role selector, edit demo records, refresh the page to confirm browser persistence, then use **Reset demo data**. In the operator role, complete a survey without permissions, then optionally repeat on `localhost` with GPS and microphone permission to test those browser APIs.

## Security notes

- The Phase 1 admin demo does not connect to Supabase; its role selection is only a UI demonstration and must not be used to protect real data.
- For the future backend, frontend apps must use only the public anon/publishable key. RLS must remain enabled.
- The private `survey-audio` bucket allows workers to upload/read only their own Panchayat folder; admins can read recordings through signed URLs.
- The service-role/secret key is privileged and must remain in Supabase's Edge Function runtime.
- The mobile app caches survey answers and pending submissions on-device. Protect shared devices with the device's normal lock-screen security.

## Phase 2 architecture notes

- The existing migration is [supabase/migrations/20261127000000_panchayat_survey.sql](supabase/migrations/20261127000000_panchayat_survey.sql); it has not been applied by this Phase 1 work.
- The existing [panchayat-admin Edge Function](supabase/functions/panchayat-admin/index.ts) is retained for a future secure account workflow; it has not been deployed by this Phase 1 work.
- The current database role check supports `admin` and `panchayat`, while this demo presents `super_admin`, `panchayat_admin`, and `survey_operator`. The API/schema must define and enforce the final role mapping.
- The current questions table does not include required/optional metadata. Add a reviewed migration before syncing the demo question model to the backend.
- The admin keeps a small Supabase client helper for future integration, but Phase 1 data services use browser-local demo data. The optional `NEXT_PUBLIC_API_BASE_URL` is only a configuration hook; no production API is implemented.
