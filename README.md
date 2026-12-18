
# Student Academic Tracker

A private Next.js and Supabase workspace for timetables, attendance, deadlines, study plans and subject tutoring.

## College demo

1. Use Node 22.18+ and install dependencies with `npm ci`.
2. Copy `.env.example` to `.env.local`. Set `APP_URL`, `NEXT_PUBLIC_SUPABASE_URL`, and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`.
3. Apply migrations 001–009 in order on a fresh database. On an existing database, consult the [hosted migration map](docs/testing/hosted-migrations.json) and apply only missing migrations by name. Preserve the two inherited baseline migrations and the server-assigned ledger versions.
4. Use preset email/password accounts whose emails are already confirmed in Supabase Auth. Keep email/password sign-in enabled. Disable self-registration in the hosted Auth settings for a private demo. The app defaults to preset sign-in and uses Supabase password authentication, verified user checks, and live sessions.
5. Run `npm run dev` and open the configured `APP_URL`.

SMTP and email recovery are optional for the demo. `TRACKER_OPEN_AUTH=true` restores the provider-backed registration, verification, recovery and Google entry points after their respective services are configured. Account deletion separately requires `TRACKER_ACCOUNT_DELETION_ENABLED=true`, `SUPABASE_ACCOUNT_ADMIN_KEY`, and working verified-email OTP delivery. See [authentication setup](docs/contracts/authentication.md).

### Local preview with sample data

After `npm run build`, run `node scripts/preview-block-a.mjs --study` and open [the Block B local preview](http://localhost:3441/auth/login). Sign in with `student-a@example.test` and password `browser-fixture-only`. Use `student-b@example.test` with the same password to see the separate sample workspace. The preview creates a temporary local database and resets its sample data on restart. It runs embedded-text PDF extraction, deadlines, planning and the inbox locally. Live AI and scanned OCR, Classroom sync, push, registration and account deletion require a separately configured deployment. The original Block A preview is still available at [port 3440](http://localhost:3440/auth/login) using `node scripts/preview-block-a.mjs`.

## Using the tracker

- **Semester setup.** Open Settings → Set up a semester. The seven-step wizard saves and resumes a versioned draft. Finish publishes subjects, teaching days, exceptions, policies and opening balances in one transaction. Existing semesters and their subject IDs remain available for editing.
- **Timetable.** Choose a semester and add weekly classes or individual extra classes. Weekly and alternating-week rules generate dated sessions in the semester’s timezone. Teaching calendar opens the holidays and exceptions step. Edit or end a weekly class from an effective date. Open a class in Agenda to reschedule or update its outcome.
- **Attendance.** Open daily check-in. Apply a bulk outcome, adjust individual results and save. A scheduled class counts only when explicitly confirmed held. The Unresolved view lists classes that still need an outcome. Subject views report recorded attendance, targets, recovery and remaining allowance.
- **Leave planner.** Choose an inclusive date range. The forecast uses existing records and the remaining scheduled classes. It identifies each affected subject and attendance scope and shows when the available records cannot support an estimate.

## Block B study tools

- Open **Timetable → Import timetable** to upload a PDF or image, correct the extracted classes and activate them. Scanned files require the configured AI provider. Manual entry remains available.
- Use **Deadlines** to add assignments and exams or connect selected Classroom courses. Use **Study planner** to review and accept proposed sessions.
- Use **AI tutor** to ask a subject question from private notes or request a general explanation. **Notifications** provides an inbox and optional browser push.

The [Block B setup](docs/architecture/block-b-study-workspace.md#setup) lists the worker, AI, Classroom and push settings. Manual deadlines, study planning and inbox checks work after the database migrations with the existing app connection. See the [verification and walkthrough](docs/testing/block-b-verification.md) for local and hosted acceptance status.

## Verification and maintenance

The AI tutor and scanned OCR work for free with a Google Gemini key: open [Google AI Studio](https://aistudio.google.com), choose **Get API key**, and add `GEMINI_API_KEY=<key>` to `.env.local`, then restart. Free-tier rate and daily limits apply. Groq, OpenRouter free models, a local [Ollama](https://ollama.com) model (`AI_PROVIDER=ollama`, offline, no key) or the paid Claude API can be chosen with `AI_PROVIDER`; see `.env.example`.

For live AI tutor, scanned OCR and Google Classroom setup, follow the [live integration acceptance checklist](docs/testing/live-integrations.md). It includes safe configuration checks and separate live-provider and browser acceptance steps.

- `npm test` covers contracts and deterministic attendance calculations.
- `npm run test:db` runs PGlite migrations, publication, scheduling, Block B jobs and the two-account ownership suites.
- `npm run typecheck`, `npm run build` and `npm run test:smoke` check the production app and HTTP behavior.
- `npm run test:ui` runs isolated Chrome tests for onboarding, Block A and Block B. Set `BLOCK_A_SCREENSHOTS` or `BLOCK_B_SCREENSHOTS` to save screenshots. On Windows the tests use installed Chrome or `BROWSER_EXECUTABLE`. On Linux install Chromium with `node node_modules/playwright-core/cli.js install --with-deps chromium`.
- `npm run db:types` fetches authoritative public schema types and the migration map after hosted migration 006. Set `SUPABASE_ACCESS_TOKEN` in the execution environment. `npm run db:types:local` updates the hosted baseline types from a locally migrated PostgreSQL catalog while hosted access is unavailable.
- `npm run test:hosted:sql` and `npm run test:hosted` are the established Block 3 hosted checks. The latter requires `TEST_EMAIL_A` and `TEST_PASSWORD_A` as well as management access. Use disposable data and accounts for additional hosted scheduling acceptance. Keep passwords and management tokens outside the project files.

The hosted migration map currently records 003–009. The configured project already had the 001/002 schema without matching ledger entries. Avoid a blind `supabase db push` against that project. The Block A report records local verification and its historical hosted acceptance work; consult the live integration checklist for current provider blockers. [Block A architecture](docs/architecture/block-a-timetable-attendance.md) · [Block A verification](docs/testing/block-a-verification.md) · [Module handoff](docs/planning/module-dependencies.md)

Workspace reset (Settings → Danger zone, `POST /api/v1/account/reset`) needs `supabase/migrations/202612180010_workspace_reset.sql`, which is not yet in the hosted map. Apply it by name in the Supabase SQL editor (or `psql "$DATABASE_URL" -f supabase/migrations/202612180010_workspace_reset.sql`), then record its version in docs/testing/hosted-migrations.json. To clear a preset account from the command line, run `node --env-file=.env.local scripts/reset-account-data.mjs --email <email>` for a dry run of that account's row counts, then add `--execute`. The script signs in as the account (`RESET_ACCOUNT_PASSWORD`, or `TEST_EMAIL_A`/`TEST_PASSWORD_A`); the sign-in and profile are kept.
