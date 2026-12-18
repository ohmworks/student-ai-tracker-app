# Block B verification · 16 November 2026

Follow-up localhost inspection and live-provider status are recorded in [live integration acceptance](live-integrations.md). The prior hosted-acceptance section below is historical; the current migration mapping records 006–009 applied. Provider acceptance remains blocked by missing server settings.

## Local checks

The production build, TypeScript, 32 domain and contract tests, three local database suites, two HTTP smoke tests, three Chromium suites and the dependency audit passed. The existing onboarding, timetable, attendance and leave flows ran alongside the Block B walkthrough.

| Area | Coverage |
| --- | --- |
| Upload and worker | Checks rejected file signatures and limits, embedded PDF text and page previews, authenticated cron access, retry backoff, expired leases, failed-attempt fencing, duplicate reservation and owner-scoped downloads. |
| Timetable | Checks manual correction of an ambiguous subject and a time, explicit confirmation, atomic rollback on an overlapping row, idempotent request replay, and activated classes in the existing timetable. |
| Deadlines and planning | Checks persisted manual tasks, dashboard display, timezone conversion across UTC midnight, a nonexistent civil time and a DST fold. Planner checks cover splitting work, accounting for class conflicts, identifying unscheduled effort, editing proposals and persisting accepted sessions. |
| Tutor | Checks actual PDF indexing, subject- and owner-scoped retrieval, question-image forwarding, a valid page reference and rejection of an invented ID. The browser suite uses a test-only transport for the model response. |
| Classroom | Local PostgreSQL checks cover single-use session-bound state, owner-only mapping, connection/token fencing, duplicate prevention, changed deadlines, and preservation of local task completion. The browser walkthrough covers manual tasks while Classroom is unavailable. |
| Notifications and data rights | Checks cross-account inbox access, notice deduplication, quiet hours, snooze and real Chrome permission denial. Also checks original documents in the full export, removal of source-linked answers, and cascaded account erasure. |

## Replay the walkthrough

Run a production build, then run `node --test tests/study-ui.test.mjs`. The suite starts the app, a disposable PostgreSQL database and two isolated browser sessions. Set `BLOCK_B_SCREENSHOTS` to a directory to capture review screens.

1. Sign in and open **Timetable → Import timetable**. Upload the provided test PDF, preview the original page and map its ambiguous “CS 03” label to Data Structures. Correct the end time and confirm. The class appears in the normal timetable.
2. Add an exam under **Deadlines**. Open **Overview** to see the persisted deadline. The Classroom page shows its unavailable state in this local walkthrough.
3. Under **AI tutor → Data Structures**, upload the stack notes PDF and wait for indexing. Ask how a stack removes data. The app validates a page reference using the test transport. A second question with an image and an invented reference checks the insufficient-evidence path.
4. In **Study planner**, generate plan sessions, edit the first title and accept the plan. Reload and check that the sessions survived and the first one leaves room for the imported class.
5. Sign in with the second fixture account. Check that the original-document URL returns 404, the first account’s notes are absent and denied browser push still leaves the inbox accessible.

[Timetable preview and correction](screenshots/block-b/01-timetable-review.png) · [Activated timetable](screenshots/block-b/activated-timetable.png) · [Deadline on Overview](screenshots/block-b/deadline-overview.png) · [Tutor with test transport](screenshots/block-b/02-tutor-test-transport.png) · [Study plan review](screenshots/block-b/03-study-plan.png) · [Browser permission denied](screenshots/block-b/04-notifications-denied.png)

## Hosted acceptance remaining

The workspace exposes the Supabase URL and publishable key. Migration permissions, disposable hosted account credentials, a worker service key, scheduler credentials, AI provider credentials (the provider at the time was OpenAI; the app now uses the Claude API), Google Classroom OAuth credentials and VAPID delivery credentials were unavailable. No hosted database or external service was changed. The local provider transport demonstrates request and response handling. Live AI answers, scanned-page transcription, Google consent and sync, and delivery with a closed browser require staging acceptance.

Follow the [exact setup](../architecture/block-b-study-workspace.md#setup), then repeat the walkthrough with two disposable accounts and a real note and scan. Map one Classroom course and refresh twice, then change a test coursework deadline and refresh again. Confirm there is one imported task with the updated external deadline and the prior tracker completion. Test push with permission denied, then opt in with a supported browser and verify a real closed-browser delivery. Record provider and migration results separately from this local run.

