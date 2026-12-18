# Block 3 verification — 2026-11-16

## Executed results

| Check | Result | Evidence and limits |
|---|---|---|
| Hosted migration 003 | PASS | Applied additive onboarding foundation through Supabase Management API; baseline tables were preserved |
| Hosted migrations 004/005 | PASS | Atomic publication, context/version checks and integrity guards applied after local SQL verification |
| Hosted type generation | PASS | Official Management API generated `src/types/database.generated.ts` before app course mutations, regenerated after final schema; provenance and hashes recorded |
| Domain/contracts | PASS, 27 tests | Existing authentication/domain contracts plus cutoff, double periods, separate scopes, excused handling, corrections, validation and fictional fixtures |
| Local PostgreSQL suite | PASS | All five migrations; three SQL suites plus publication checks: atomic success, edits, replay, stale writes, explicit exception scope, late rollback, export/erasure and cross-owner rejection |
| Hosted SQL suites | PASS | `database-isolation.sql`, `database-accounts.sql`, `database-onboarding.sql` ran on Supabase and rolled back fixtures; global cleanup assertions now scope to test IDs |
| Real Auth/API tests | PASS | Supplied preset account and a temporary second verified Auth user; live sessions, real JWT RLS, concurrent distinct-key Finish calls, persistence, replay, editing, invalid balance rollback, cross-owner read/update/reference/Finish rejection, export isolation and revoked JWT rejection |
| Production build / TypeScript | PASS | Build contains `/api/v1/onboarding/finish`, typed RPC calls, protected wizard and published subject workspace |
| Existing HTTP smoke | PASS, 2 scenarios | Production server with local Auth stub; previous account flows and protected APIs remain passing |
| Browser end-to-end | PASS, 1 scenario | Headless Chrome at 390×844: seven steps, saved refresh/resume, exception, subject, opening balance, review, no horizontal overflow, first Finish error, same-key retry and subjects workspace; no browser page errors |

The browser test uses isolated local Auth/RPC stubs; real database/authorization behavior is covered separately by the hosted tests. No full screen-reader audit or backup restore drill is claimed. Hosted tests restored the preset account's active selection, removed the disposable test semester/drafts, signed out only sessions they created, and deleted the temporary second Auth user. Existing preset account/profile/semester data was preserved. Audit and replay evidence follows established retention, rather than erasing accountability records.

## Commands

The environment has Node but no `npm` on PATH. Direct equivalents were used:

```
node --experimental-strip-types --test tests/*.test.ts
node --test tests/database.test.mjs
node node_modules/typescript/bin/tsc --noEmit
node node_modules/next/dist/bin/next build
node --test tests/smoke.test.mjs
node --test tests/onboarding-ui.test.mjs
node --env-file=.env.local scripts/generate-database-types.mjs
node --env-file=.env.local scripts/verify-hosted-sql.mjs
node --env-file=.env.local scripts/verify-hosted.mjs
```

Hosted commands require `SUPABASE_ACCESS_TOKEN`; real-user checks also require `TEST_EMAIL_A`/`TEST_PASSWORD_A` in the process environment. Credentials are not stored in test files. Browser tooling installation reported zero known dependency vulnerabilities at installation time; this is not a permanent security guarantee.

## Findings resolved during implementation

- Semester timestamp propagation initially produced extra audit entries; timestamp-only touches now preserve conflict detection without redundant audit copies.
- A PL/pgSQL variable/table alias ambiguity in Finish was found locally and fixed before hosted application.
- The browser test used an overly strict label selector for the course dropdown; the corrected combobox selector passed the complete flow.
- Exception-course changes could otherwise be silently ignored by upsert; migration 005 rejects those changes and requires explicit replacement.

## Migration history caveat

The existing Block 2 schema had no ledger entries. The Management API assigned timestamps to newly applied migrations, different from the local filenames. `hosted-migrations.json` records the actual mapping. Automatic approval review rejected rewriting hosted ledger metadata, so the ledger remains unchanged. This does **not** mean the migrations failed; avoid blindly replaying local migration filenames against this project.

Remaining setup: deploy/restart the web app using the new build when desired; configure the existing account deletion admin key and SMTP if that feature is required. Historical policy-definition changes remain explicit future-effective work, not an onboarding shortcut. No production web deployment was performed.

Final follow-up: added explicit **Discard draft and reload** recovery for stale semester drafts. A Windows encoding error introduced with the recovery copy was corrected; the production build, browser flow and both HTTP smoke checks were rerun and passed afterward. The final hosted SQL/Auth checks were rerun after migration 005 and passed with scoped cleanup.
