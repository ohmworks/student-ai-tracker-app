# Student Tracker

A private web app for college students to manage a semester: timetable, attendance and leave planning, deadlines, study plans, subject notes with an AI tutor, and read-only Google Classroom import. It is built with Next.js 16.5, React 19 and Supabase (PostgreSQL and Auth). Students create an account with a username, email and password, sign in with either name, and database row-level security limits them to their own records.

## Set up in 10 minutes

Restoring the original project, or want email confirmation? Follow the click-by-click guide: [Supabase and email](docs/setup/supabase-and-email.md).

You need Node 22.18 or later and a [Supabase](https://supabase.com) account.

**1. Install**

```sh
npm ci
```

**2. Create the database**

For a new, empty Supabase project, open the SQL Editor and run every file in `supabase/migrations/` in filename order, from `202611160001_foundation.sql` to `202612220013_account_protection.sql`. There are thirteen, and each runs in its own transaction. To paste them all at once, copy them in PowerShell from the project folder:

```powershell
Get-Content supabase\migrations\*.sql -Encoding UTF8 | Set-Clipboard
```

With `psql` and Git Bash, use your project's connection string instead:

```sh
for f in supabase/migrations/*.sql; do
  psql "<connection string>" -v ON_ERROR_STOP=1 -f "$f" || break
done
```

Already have the project's original database? Do not run them all again. See [Existing database](#existing-database).

**3. Allow sign-up**

In Supabase, open Authentication → Sign In / Providers. Keep the email provider and new sign-ups on, and turn **Confirm email** off. Students can then choose Create an account and start straight away, with any email address. Because the address is not checked, someone can register an address that is not theirs; to prevent that, set up [email confirmation](docs/setup/supabase-and-email.md#part-b-email-confirmation).

Usernames need `TRACKER_WORKER_SERVICE_KEY`, because only the server may match a username to an email address.

For a private deployment, set `TRACKER_SIGN_UP=false`, turn off new sign-ups in Supabase, and add accounts yourself under Authentication → Users → Add user with the email confirmed automatically. Those accounts have no username and sign in with their email.

Forgot password appears once email confirmation is set up. Until then, to help a student who is locked out, set a new password for them in Supabase.

**4. Fill in the settings**

```sh
cp .env.example .env.local
```

Every variable is explained in [`.env.example`](.env.example). What you need depends on what you want to use:

| Feature | Variables |
| --- | --- |
| Email sign-in, timetable, attendance, leave, deadlines, study planner | `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, `APP_URL` |
| Creating accounts and username sign-in | the above, plus `TRACKER_WORKER_SERVICE_KEY` |
| Timetable and notes uploads | the above, `TRACKER_WORKER_SERVICE_KEY`, `TRACKER_CRON_SECRET`, and [the scheduler](#the-scheduler) |
| Scanned pages and images | the uploads row, plus an AI key |
| AI tutor | the first row, `TRACKER_WORKER_SERVICE_KEY`, `TRACKER_CRON_SECRET`, and an AI key |
| Google Classroom | the first row, `TRACKER_WORKER_SERVICE_KEY`, `TRACKER_GOOGLE_CLIENT_ID`, `TRACKER_GOOGLE_CLIENT_SECRET`, `TRACKER_CLASSROOM_TOKEN_KEY` |
| Browser push | the uploads row, plus the three `TRACKER_VAPID_*` values |

An AI key alone does not turn on the tutor. It also needs the two worker values.

**AI key.** Gemini is the free default. Open [Google AI Studio](https://aistudio.google.com), choose Get API key, and set `GEMINI_API_KEY`. Free-tier limits apply, and Google may use free-tier content to improve its products. To switch, set `AI_PROVIDER` to `groq`, `openrouter`, `ollama` (local, no key) or `anthropic` (paid).

**Google Classroom.** Follow the Google Cloud steps in `.env.example`. The OAuth client's authorized redirect URI must be exactly `APP_URL` followed by `/api/v1/classroom/callback`. Locally that is:

```text
http://localhost:3000/api/v1/classroom/callback
```

Add the deployed URL as a second redirect URI when you deploy.

**Browser push.** Generate the key pair with `npx web-push generate-vapid-keys`, and set `TRACKER_VAPID_SUBJECT` to a `mailto:` or HTTPS contact.

**5. Check the settings**

```sh
npm run verify:live
```

This prints the names of missing settings, never their values. It lists Classroom settings too, so ignore those if you are not using Classroom. Add `-- --ai` to send a small fictional test to your AI provider.

### Upgrading an older .env.local

`TRACKER_OPENAI_API_KEY` and `TRACKER_OPENAI_MODEL` are no longer read. Delete both and add `GEMINI_API_KEY` with a new key from Google AI Studio. An OpenAI key does not work in its place. `DATABASE_URL`, `LOG_LEVEL` and `ERROR_MONITORING_DSN` are also unused.

## Run locally

```sh
npm run dev
```

Open the address in `APP_URL`, normally <http://localhost:3000>. The cover page leads to sign-in at `/auth/login`. Use the same host and port as `APP_URL`, because requests from any other origin are refused.

To process uploads locally, keep this running in a second terminal. It calls the worker once a minute:

```sh
npm run verify:live -- --worker --watch
```

### Preview with sample data

This needs no keys or Supabase project. It uses a temporary local database that resets on every start:

```sh
node scripts/preview-block-a.mjs --study --dev
```

Open <http://localhost:3441> and sign in as `student-a@example.test` or `student-b@example.test` with the password `browser-fixture-only`. AI answers, scanned pages, Classroom and push are off in the preview. Without `--dev` it serves the production build, so run `npm run build` first.

## Deploy

The app runs on Vercel or any host that runs Node 22.18 or later.

1. Import the GitHub repository. The build command is `npm run build`; outside Vercel, start the app with `npm start`.
2. Add the variables from `.env.local` to the host. Set `APP_URL` to the exact HTTPS origin, such as `https://tracker.example.com`, with no trailing slash.
3. If you use Classroom, add the deployed callback URL to the Google OAuth client.
4. Set up the scheduler if you use uploads or push.

Use one stable domain. Sign-in and saving fail on any address that differs from `APP_URL`, which includes Vercel preview URLs. Uploads and the worker need the Node.js runtime, and the worker requests up to 120 seconds, so check your plan's function limit.

### The scheduler

Uploads and push are processed by a `POST` to `/api/internal/study-worker` once a minute, with the header `Authorization: Bearer <TRACKER_CRON_SECRET>`. Any scheduler that can send that request works. Vercel Cron does not, because it sends `GET` requests. Classroom does not need a scheduler: it syncs when a student opens the Classroom page or chooses Sync now.

Supabase can run it. Enable the `pg_cron` and `pg_net` extensions, then run this in the SQL Editor with your own values:

```sql
select vault.create_secret('<TRACKER_CRON_SECRET>', 'tracker_cron_secret');

select cron.schedule('study-worker', '* * * * *', $$
  select net.http_post(
    url := 'https://<your domain>/api/internal/study-worker',
    headers := jsonb_build_object('Authorization', 'Bearer ' ||
      (select decrypted_secret from vault.decrypted_secrets where name = 'tracker_cron_secret')),
    timeout_milliseconds := 120000
  );
$$);
```

A `404` from the worker means the secret does not match or one of the two worker values is missing on the host.

## Verify

| Command | What it checks |
| --- | --- |
| `npm run typecheck` | TypeScript |
| `npm test` | Contracts, attendance calculations, planning and import rules |
| `npm run test:db` | All migrations, account isolation, scheduling, study jobs, reset and Classroom, in a local PostgreSQL |
| `npm run test:integrations` | AI and Classroom adapters against stubbed responses, plus the study and Classroom database tests |
| `npm run build` | Production build |
| `npm run test:smoke` | HTTP behaviour of the build |
| `npm run test:ui` | Browser walkthroughs of the build |

None of these need keys. Run the build before the last two. On Windows, `test:ui` uses installed Chrome, or the browser in `BROWSER_EXECUTABLE`. On Linux, install one with `node node_modules/playwright-core/cli.js install --with-deps chromium`. GitHub Actions runs every check on each push and pull request.

These tests cannot confirm that your own keys work. After adding them, sign in to the real app and check an AI answer, a scanned upload, a Classroom sync, and a push notification if you use them. The [live integration checklist](docs/testing/live-integrations.md) gives the steps. No live Gemini, Groq, OpenRouter, Ollama or Claude request, and no live push delivery, has been recorded for this version.

## Push to GitHub

The remote `origin` is <https://github.com/giggasauras/student-ai-tracker.git>. The redesign is on `redesign/unslop-cover-signin`.

```sh
git status
git push -u origin redesign/unslop-cover-signin
```

Commit any changes `git status` lists before pushing, then open a pull request into `main`. `npm run dev` rewrites two paths in `next-env.d.ts`; `npm run build` restores them.

`.env.local` is git-ignored and must never be committed. If a key is ever pushed, revoke it with its provider. Deleting the file afterwards does not remove it from history.

## Account security

- **Passwords** are 10 to 64 characters with a letter, a number and a symbol. The rule is in `src/auth-policy.ts` and applies to new passwords only. In Supabase, set the minimum length to 10 and require letters and digits, so the two agree. Supabase stores a one-way hash, never the password.
- **One account per mailbox.** Aliases such as `name+2@example.com`, or added dots in a Gmail address, count as the same address.
- **Attempt limits**, kept in the database: 10 sign-in tries per account and network in 15 minutes, 200 per network in 15 minutes, 30 new accounts per network in an hour. They are set in migration 013 and need `TRACKER_WORKER_SERVICE_KEY`. They rely on the host's proxy setting `X-Forwarded-For`, as Vercel does. Supabase has its own limits too, and sees every student as coming from the app's server, so raise its sign-in limit under Authentication → Rate Limits before a whole class joins at once.
- **Other websites** cannot submit the forms or show the app in a frame.
- **Encryption.** Supabase encrypts the database on disk and the app connects over HTTPS. Google tokens are encrypted again by the app. Row-level security keeps each student to their own rows. None of this helps if the secret key leaks, so keep it out of the repository and turn on two-step sign-in for your Supabase and GitHub accounts.

## Existing database

The project's original Supabase database already has migrations 001 to 009. The [hosted migration map](docs/testing/hosted-migrations.json) records 003 to 009 under server-assigned versions. The 001 and 002 schema was there before the ledger, so it has no entries for them. For that reason, do not run `supabase db push` against it.

Four migrations are not in the map and must be applied, in this order, using the SQL Editor:

1. `202612180010_workspace_reset.sql`, for Settings → Danger zone and the reset script
2. `202612180011_classroom_completion.sql`, for Classroom sync
3. `202612220012_usernames.sql`, for creating accounts and username sign-in
4. `202612220013_account_protection.sql`, for one account per mailbox and limits on repeated attempts

If you are not sure whether they were applied, run this first. A null means that migration is missing:

```sql
select to_regprocedure('public.account_reset(text)') as migration_010,
       to_regprocedure('public.block_b_claim_classroom(uuid,boolean)') as migration_011,
       to_regprocedure('public.account_sign_in_email(text)') as migration_012,
       to_regprocedure('public.account_attempt(text,text,boolean)') as migration_013;
```

The SQL Editor does not write to the migration ledger, so the map will not list them automatically. `npm run db:types` rebuilds the map from the ledger and refreshes the generated types. It needs `SUPABASE_ACCESS_TOKEN` in your shell.

## Maintenance

**Clear one account's data.** Students can do this in Settings → Danger zone. From the command line, set `RESET_ACCOUNT_PASSWORD` in your shell to the account's password, then run:

```sh
node --env-file=.env.local scripts/reset-account-data.mjs --email <email>
```

That only prints row counts. Add `--execute` to delete the rows. The sign-in and profile are kept.

**Optional account features.** `TRACKER_EMAIL_LINKS=true` adds email confirmation and password recovery. `TRACKER_OPEN_AUTH=true` adds those and Google sign-in. Account deletion needs `TRACKER_ACCOUNT_DELETION_ENABLED=true`, `SUPABASE_ACCOUNT_ADMIN_KEY` and working email codes. Set up both in Supabase first, as described in [authentication](docs/contracts/authentication.md).

**Hosted checks.** `npm run test:hosted` and `npm run test:hosted:sql` run against a real Supabase project. Use disposable accounts and data. They need `SUPABASE_ACCESS_TOKEN`, and the first also needs `TEST_EMAIL_A` and `TEST_PASSWORD_A`.

**Dependencies held on purpose.** web-push stays at 3.6.7 because version 4 has no default export or matching types. TypeScript stays at 5.9 and `@types/node` at 22.

More detail: [study workspace](docs/architecture/block-b-study-workspace.md), [timetable and attendance](docs/architecture/block-a-timetable-attendance.md), [deployment and operations](docs/architecture/deployment.md), [database](docs/contracts/database.md).

## Design

The interface follows the unslop skill by Damir Sokolovsky ([@heydamir](https://x.com/heydamir)), licensed under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Styles are plain CSS with no Tailwind or PostCSS; Tailwind's reset is vendored in `src/app/styles/reset.css`.
