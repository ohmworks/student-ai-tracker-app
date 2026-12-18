# Verification strategy

Run npm test (Node test runner with TS stripping), npm run test:db, npm run typecheck, npm run build and npm run test:smoke. Domain tests exercise planned/cancelled/unknown exclusion, absent vs unknown, no-history null, exact counts, duplicate rejection, 100% edge case and integer brute-force forecast agreement. Contract tests exercise ownership injection, invalid dates/timezones, correction versions/reasons and error envelopes. The local PostgreSQL test applies the actual migration and SQL isolation suite with simulated Supabase auth.users/auth.uid. The production HTTP smoke test starts a local server, checks the truthful foundation homepage, and verifies the unconfigured profile endpoint returns a safe no-store 503. It uses no credentials and is not an authenticated integration test.

Run tests/database-isolation.sql with psql ON_ERROR_STOP against an isolated Supabase database after migrations. It creates two disposable Auth identities, switches real database roles/claims, checks ownership reads/writes, spoofed ownership, composite parent links, same-owner wrong-course links, held-only attendance, duplicates, date boundaries, deletion denial, audit and anon denial, then rolls back. A process error means failure, not skipped success. It does not substitute for actual HTTP/JWT integration testing. It requires migration-owner permission to create test identities and SET ROLE.

## Additional release tests by owning block

| Area | Concrete scenario and required result |
|---|---|
| Auth | Start fresh browser, protected API→401; register and confirm; refresh expired access token; logout/revoke→denied; wrong-origin POST rejected; invalid returnTo cannot leave app |
| API | Send unknown fields, malformed JSON and oversize body→shared safe error; resource B queried by A→404; list cursor bound to filter; concurrent same key/body→one resource and identical response; changed body→409 |
| DB | Fresh install and upgrade from previous release; all RLS/grants inspected; cross-student delete/update denied; simultaneous stale revisions→one winner; erasure preserves other owner and removes target objects |
| UI | 320px/768px/1440px widths and 200% zoom; keyboard-only signup and academic CRUD; labeled errors; simulate slow network, empty records, 403/500 and retry; demo banner cannot disappear |
| Time | Asia/Kolkata and New York DST spring gap/fall overlap; UTC date crossing; zone change preserves historical instants and source academic dates; no reminder duplicates |
| Jobs | Kill worker after claim→lease expires and reclaimed; old token cannot publish; crash after provider result→one domain effect; five transient failures→terminal; cancelled job cannot publish; forged foreign payload rejected |
| AI/storage | MIME spoof, oversize/pixel bomb, prompt injection, schema-invalid OCR, budget race and timeout; no timetable write before review; disabled AI still supports manual entry |
| Retrieval | B contains nearest vector to A's query; zero B content/citations; deleted document immediately excluded; source IDs constrained to actual supplied chunks |
| Operations | Restore DB and object backup in isolated environment; record RPO/RTO; roll back app against expanded schema; secret marker absent from browser bundles/logs |

A check with unavailable service/credentials/runtime is NOT RUN with exact blocker. A failed check remains FAIL until rerun succeeds. Visual QA needs a running browser and rendered pages, not merely a successful compile. Production approval requires the release-relevant test matrix, not just foundation unit tests.
