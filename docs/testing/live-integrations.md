# Live integration setup and acceptance

## Provider change — 18 December 2026

The AI tutor and scanned OCR now call the Claude API through the official `@anthropic-ai/sdk` instead of OpenAI. Server settings are `ANTHROPIC_API_KEY` and an optional `ANTHROPIC_MODEL` (default `claude-opus-5-5`); the old `TRACKER_OPENAI_*` settings are no longer read. Local adapter tests pass against stubbed Claude responses. No live Claude request has been made yet, so AI tutor and OCR acceptance restart from the steps below with a funded Claude Console key. The 16 November results below describe the earlier OpenAI configuration.

## Status — 16 November 2026 (OpenAI configuration)

Authenticated live evidence: the user signed into the normal hosted-backed app in the acceptance browser. Uploading `fictional-stack-notes.pdf` returned HTTP 202. The once-per-minute worker subsequently attempted one real job and the document reached Ready with two indexed pages, without a manual tick. Downloaded original bytes matched the uploaded PDF; physical page 2 preview returned HTTP 200 and `image/png`. Switching subjects hid the document, and asking about its distinctive marker from that other subject produced insufficient-evidence feedback. A general tutor question hit the real provider and displayed actionable exhausted-credit feedback. Google refused sign-in in the automated browser (“browser may not be secure”); the user was handed off to start and finish the connection in their regular browser, without bypassing that restriction.

Follow-up after server settings were supplied: all seven settings are now present. An invalid `TRACKER_CLASSROOM_TOKEN_KEY` was replaced locally with a random 32-byte base64 key without displaying it. The app was rebuilt and restarted on localhost:3000 in production mode because development startup encountered an EPERM error on the protected AGENTS.md file. A local once-per-minute worker process is running for acceptance; it is not a durable deployment scheduler. The live Responses stream returned `credit_balance_exhausted` for the configured `gpt-5.4-mini`, so AI success and OCR success remain blocked by funding. The user completed Google consent in their regular browser, the callback saved the connection, and the scheduled worker completed a real Google sync. Google returned no active courses where that account is a student, so mapping and coursework acceptance need test-course enrollment.

| Integration | Status | Evidence / blocker |
| --- | --- | --- |
| AI tutor | Implemented; live check pending | Moved to the Claude API on 18 December. Needs `ANTHROPIC_API_KEY` with credits. Real answers, image understanding and app citations remain unverified. (The earlier OpenAI run returned `credit_balance_exhausted`.) |
| Scanned OCR | Implemented; live check pending | Worker authentication and hosted queue access succeeded. Moved to the Claude API; no real scanned timetable or scanned-notes job has completed in the hosted app. |
| Classroom | Implemented but blocked | Consent, exact callback and a real scheduled catalog sync succeeded. The connected Google account has zero active student courses. Mapping, coursework deduplication, deadline updates and disconnect acceptance remain unverified. |

The normal app is listening on localhost:3000. A fresh Chrome session visiting `/app/tutor` reaches preset sign-in; an unauthenticated worker POST returns 404. The supplied hosted migration mapping records 006–009 as applied. No migration or authentication-policy changes were made. Live tests added clearly labelled fictional documents and tutor test requests to the signed-in account and saved the user-approved Classroom connection. Existing student records were preserved. Earlier reports describing migrations as pending are historical.

## Server setup

1. Preserve the existing `.env.local` public Supabase connection and `APP_URL`. The seven integration settings are now populated in server-only configuration; for a fresh deployment, copy their names from `.env.example` and enter values privately. Do not paste values into chat or commit them. Use the existing project's service role key for `TRACKER_WORKER_SERVICE_KEY`. Generate a random cron secret and a stable base64-encoded 32-byte Classroom encryption key privately. Never rotate an existing token key without disconnecting/reconnecting affected accounts.
2. Restart the Next.js server so its process sees the updated settings. Do not enable `TRACKER_OPEN_AUTH`; Classroom consent is separate from preset tracker login.
3. Run `node scripts/verify-live-integrations.mjs` (or `npm run verify:live`). This prints missing variable names only and validates the encryption-key length. It does not certify credentials, model access or database privileges.
4. Run `node scripts/verify-live-integrations.mjs --ai`. This makes real, billable Claude API requests with fictional content only: streamed text, a raster image, and a PDF, with structured JSON output on both attachments. A pass establishes that the configured model and account support the operations currently used; it does not establish app retrieval, citations or OCR accuracy. The app also validates extracted JSON with Zod. Consult [Claude PDF support](https://platform.claude.com/docs/en/build-with-claude/pdf-support) and [Claude API errors](https://platform.claude.com/docs/en/api/errors).
5. Configure a scheduler to POST to `<APP_URL>/api/internal/study-worker` once per minute, with `Authorization: Bearer <TRACKER_CRON_SECRET>` supplied privately from environment settings. A remote scheduler cannot reach localhost; use a local scheduler for localhost or the deployed app URL for hosted scheduling. The endpoint needs up to 120 seconds. `node scripts/verify-live-integrations.mjs --worker` runs one authenticated tick for diagnosis. Its count is attempted jobs, not successful jobs. Verify a queued document reaches Ready, then repeat without manually ticking to prove scheduled processing.

For the local acceptance session, run `node scripts/verify-live-integrations.mjs --worker --watch`. It serializes ticks once per minute without overlap and runs only while that process remains open; a worker HTTP failure stops it with a safe error. Production still needs a durable scheduler.

The default `claude-opus-5-5` supports text, image and PDF input, streaming and structured outputs. This documentation check is separate from a successful runtime probe, which has not been run against the Claude API yet.

## AI tutor: real acceptance

1. Sign into the normal Supabase-backed app with a disposable preset student account and choose a published subject. Do not run the fixture preview on port 3441 for this acceptance.
2. Select General explanation and ask “How does a stack remove items?” Observe a real incremental answer, completion, and persistence after refresh.
3. Attach a clear fictional question image with a stack diagram and distinctive labels; ask which item is removed next. Confirm the answer uses the actual image labels.
4. Upload two-page fictional notes. Put a distinctive fact only on physical page 2 (for example, “The example stack pushes Elm, then Oak; its next pop returns Oak”). Wait for Ready. Ask about that fact using subject notes and open the resulting citation. Confirm it opens this document's physical page 2.
5. Ask about a topic absent from those notes. Confirm insufficient-evidence feedback. Switch subjects and use a second student to confirm the document and citation cannot be retrieved across subject/owner boundaries.
6. Record test time, model identifier, job/turn identifiers and outcome without keys, tokens or response headers. Provider errors now distinguish quota exhaustion, credentials, unsupported configuration, rate limiting and outages. Never deliberately exhaust paid quota for a test; the local tests cover that branch.

## Scanned OCR: real acceptance

1. Use a photo or image-only scan of a fictional timetable whose classes fit the disposable semester. Include weekday, times, subject and batch. Keep the original as the visual source of truth. Upload through Timetable → Import timetable.
2. Wait for the scheduled worker. Open Preview original and compare it with the extracted rows before saving. Confirm uncertain values are flagged. Correct one row's time or subject, select the proper batch, and explicitly confirm activation.
3. Open the normal timetable, refresh, and check the corrected class. Record class count/IDs. Reload the activated import: it must not offer a second activation. Replay the same activation request if using a test client and confirm unchanged class IDs/count; do not create a second upload as an idempotency test. A failed job's Retry processing must reuse its document, then allow one activation.
4. Upload an image-only scan of two-page fictional subject notes. Wait for indexing, ask about a distinctive page-2 fact, and verify the cited original page. This tests OCR indexing separately from embedded-text PDF indexing.
5. Verify manual timetable entry remains reachable when processing fails. Readable, confidently parsed PDFs stay local. Only scans and timetable layouts the local parser cannot reliably extract send the original to the configured provider.

## Google Classroom: real acceptance

1. Enable Classroom API in the Google Cloud project. Configure consent and add the disposable student as a test user if the OAuth app is in Testing. Ensure that student is enrolled in a real test course with published coursework. The tracker needs only the existing read-only scopes; see [Google coursework access](https://developers.google.com/workspace/classroom/reference/rest/v1/courses.courseWork/list).
2. Register the Web client's redirect URI as exactly `<APP_URL>/api/v1/classroom/callback`. For an app running at `http://localhost:3000`, it must be `http://localhost:3000/api/v1/classroom/callback`, including scheme, hostname, port and path, without a trailing slash. Inspect the actual Cloud registration; deriving the app URL alone is not verification.
3. While signed into the tracker, click Connect Google Classroom. The user signs into the disposable Google account and grants consent. Confirm the callback returns to Classroom with Connected status. Wait for the worker to load courses, then map one course to a tracker subject.
4. Sync, note imported task IDs/count, deadline and source link. Mark one imported task complete locally without changing its deadline. Sync again after the refresh cooldown; confirm unchanged IDs/count and local completion. Google submission state must remain a separate field.
5. In Classroom, a teacher with access changes the test assignment's deadline. The tracker OAuth connection remains read-only. Sync again; verify the same imported task receives the new external deadline and retains local completion. If a local deadline override exists, it should remain; choose a task without an override to verify the visible deadline update.
6. Disconnect. Confirm the connection and mappings are removed, future sync is unavailable, and existing tasks/manual deadlines remain usable after refresh. Confirm another scheduled tick does not recreate the connection or import new coursework.

## Local checks (not live acceptance)

After the PDF shutdown change, the five adapter tests passed three consecutive runs; the final production build (including TypeScript) and full Chrome Block B walkthrough passed again. The safe configuration checker still reported the same seven missing settings. Live acceptance remains pending.

Observed in this follow-up: 34 domain tests passed; five real-adapter tests with stubbed network responses passed; the Block B database suite passed (seven tests including its parent); TypeScript and the production build passed. Two HTTP smoke tests passed. The Chrome Block B walkthrough passed when run alone. The first combined smoke/UI run failed with `Failed to fetch` while testing a too-many-pages upload; an isolated rerun passed. A subsequent PDF adapter run exited unexpectedly. Successful PDF workers now close normally instead of being forcibly terminated immediately after reporting results; timeouts and errors still terminate them. This addresses a suspected native teardown race, not a proven root-cause diagnosis. No live-provider success is inferred from these results.

Run `npm test`, `npm run typecheck`, `npm run test:integrations`, `npm run build`, then run `node --test tests/study-ui.test.mjs` and `node --test tests/smoke.test.mjs` separately. If npm is absent from PATH, invoke the equivalent Node commands directly (`node --test tests/*.test.ts`, `node node_modules/typescript/bin/tsc --noEmit`, and `node node_modules/next/dist/bin/next build`). The browser suite uses a disposable local database and simulated provider transport. Keep those outcomes distinct from the three live statuses above.
