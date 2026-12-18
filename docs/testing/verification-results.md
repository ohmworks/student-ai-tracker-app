# Executed verification · 2026-11-16

| Check | Result | Evidence / limit |
|---|---|---|
| Repository inspection | PASS | Root initially contained AGENTS.md and empty sources; no existing implementation or credentials found |
| Dependency installation | PASS | npm install --ignore-scripts; package-lock.json created; 69 packages audited after test runtime added |
| Dependency audit at install | PASS | npm reported zero known vulnerabilities at execution time; not a perpetual security guarantee |
| Domain/API-schema suite | PASS | 14 tests, 0 failures; includes 4,950 brute-force forecast combinations |
| TypeScript | PASS | npm run typecheck, no diagnostics |
| Production build | PASS | Next.js 16.4.6 compiled and generated public route; /app and /api/v1/profile dynamic; proxy registered |
| Local PostgreSQL migration / RLS | PASS | PGlite PostgreSQL runtime applied actual SQL; all eight public tables have RLS; two-student SQL suite passed and fixtures rolled back |
| Strengthened SQL rerun | PASS | Added versioned historical correction/audit assertions; suite rerun successfully |
| Production HTTP smoke | PASS | Built homepage returns 200 and truthful foundation copy; unconfigured protected API returns safe 503 with private,no-store |
| Hosted Supabase migrations/RLS | NOT RUN | No Supabase project URL/key, database connection, psql or Docker supplied/available; local simulated identity schema is not hosted verification |
| Real authentication lifecycle / JWT isolation | NOT RUN | Supabase credentials absent; signup/login/recovery/callback/profile bootstrap are next-block implementation |
| Rendered mobile/desktop and accessibility | NOT RUN | No browser visual/a11y audit performed; HTTP and build checks do not establish layout quality |
| Recurrence DST tests | NOT RUN | Recurrence generator is specified but not implemented in this foundation |
| Job crash/retry/worker authorization | NOT RUN | Job migration and executable worker intentionally deferred until OCR prerequisite block |
| AI, upload/storage, OAuth, retrieval, notifications | NOT RUN | Later modules not implemented or provisioned; no provider credentials supplied |
| Deployment, backup restore and rollback drill | NOT RUN | No hosted environment or backup service provisioned |
| Remote CI workflow | NOT RUN | Workflow supplied, but no Git remote or CI execution configured |

Node runtime used: v24.22.1. Initial shell and persistent JS tool startup failed with CreateProcessSecurityEnvironment; shell checks then ran successfully with approved permissions. npm was not preinstalled, so a temporary local package-manager bootstrap was downloaded under ignored .tooling. No system-wide installation, live deployment, external account mutation or synced source changes were performed.

The test suite comprises 16 passing test cases across three commands (14 domain/schema + one database integration + one HTTP smoke). The database case contains multiple SQL assertions. There are no unresolved failures in the executed suite. The remaining NOT RUN gates prevent claiming a completed MVP or production-ready deployment.


## Block 2 verification · 2026-11-16

| Check | Result | Evidence and limits |
|---|---|---|
| `npm test` | PASS | 16 tests, including unsafe return URLs and unchanged foundation domain and validation coverage |
| `npm run test:db` | PASS | Both migrations and both SQL suites ran in PGlite. Assertions cover two owned datasets, forged references, profile bootstrap replay, stale and changed writes, rate limits, private export in both directions, historical semester preservation, revoked sessions and hard-delete cascade |
| `npm run typecheck` | PASS | No TypeScript diagnostics on Node 24.22.1 |
| `npm run build` | PASS | Next.js 16.4.6 production bundle. Workspace, auth, and account API routes are dynamic |
| `npm run test:smoke` | PASS | Two scenarios against the production build. Covers safe failure without configuration, signed-out workspace return path, failed OAuth callback, missing recovery proof, anonymous and revoked private API calls, wrong Origin, malformed/oversized JSON, forged identifiers, missing and mismatched deletion proof, same-user stubbed deletion, and repeat deletion |
| Hosted Auth and data plane | NOT RUN | No configured Supabase project or provider credentials were available. PGlite uses simulated claims and session rows. The HTTP tests stub Auth and RPC responses and do not exercise email delivery, Google OAuth or the hosted REST/RLS boundary |
| Hosted database types, browser accessibility and backup restore | NOT RUN | Supabase CLI/Docker and a configured test project were unavailable. Browser keyboard/reflow and backup restore were not exercised |

### Staging acceptance run

1. Apply both migrations to a disposable Supabase project and configure it using the [authentication setup](../contracts/authentication.md). As the migration owner, run `psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f tests/database-isolation.sql -f tests/database-accounts.sql`. Inspect both public policies and private table/function grants. Generate DB types from the migrated project before course CRUD.
2. Register two disposable students. Verify email confirmation and resend, duplicate signup feedback, expired and reused links, missing/invalid recovery proof, successful recovery and revoked previous sessions. Exercise first-time and returning Google sign-in, denied consent and verified identity linking. Review the Google consent screen for the basic scopes.
3. Save profiles and semesters for both students. Reload and re-login to check persistence. Attempt cross-user selection, profile writes with another student's identifiers, and exports with forged query parameters in both directions. Include direct Supabase requests using each student's real JWT. Verify each export contains that student's data only and keeps historical course associations after switching semesters.
4. Refresh a live session, sign out with two tabs open, and replay the old JWT against the account API and Supabase data API. Test mobile and desktop form layout, keyboard interaction, feedback announcements and session expiry.
5. Use a wrong and expired deletion code, then delete one disposable student with a fresh code. Check that sign-in and old JWTs fail, that active database rows and sessions are gone, and that the second student remains intact. Confirm backup and Auth audit retention with the configured project and run the staging restore drill.

## Block 3 verification record

See [Block 3 verification](block3-verification.md) for the current 27 domain/contract tests, three local SQL suites, production build and two HTTP smoke scenarios. Earlier statements above about absent application connection settings describe the earlier blocks; a public Supabase connection is now configured, but hosted migration access and staging users remain unavailable. Block 3 is a draft preview and database foundation, not completed onboarding.

## Block 3 publication follow-up

The original draft-only gate is resolved: migrations 003–005 have been applied to the configured Supabase project, authoritative types generated, and subject publication/atomic Finish implemented and tested. Use [the current verification report](block3-verification.md); earlier Block 3 limitations describe the preceding preview. Hosted ledger versions are mapped without rewriting metadata.

## Block A verification

The timetable and attendance implementation has its own [verification record](block-a-verification.md), including the Chrome screenshots, changed files, and hosted acceptance status.

## Block B verification

See the [Block B verification record](block-b-verification.md) for the local walkthrough, the distinction between real extraction and the tutor test transport, and pending live-provider acceptance.
