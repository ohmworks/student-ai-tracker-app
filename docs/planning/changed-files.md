# Complete delivery inventory

The following inventory records the foundation delivery. Block 2 changes follow it. package.json/package-lock.json were updated during dependency installation; tsconfig.json and next-env.d.ts were normalized by the successful Next.js build. AGENTS.md and sources/ were treated as read-only.

| Path | Purpose |
|---|---|
| README.md | Entry point, status and local commands |
| .gitignore | Exclude credentials, dependencies, builds and temporary tools |
| .env.example | Public/server/migration/worker configuration boundaries |
| package.json | Application dependencies and verification scripts |
| package-lock.json | Reproducible resolved dependency graph |
| tsconfig.json | Strict TypeScript and Next.js configuration |
| next-env.d.ts | Next.js type references |
| postcss.config.mjs | Tailwind v4 processing (removed December 2026 with Tailwind) |
| .github/workflows/ci.yml | Automated tests, build and audit; remote CI not executed |
| src/domain/attendance.ts | Deterministic counts, coverage, bounds and forecasts |
| src/contracts/schemas.ts | Strict API/AI validation and derived shared types |
| src/server/supabase.ts | Per-request cookie database client |
| src/server/auth.ts | Central verified-student helper |
| src/server/http.ts | Safe response envelopes and HTTP status mapping |
| src/proxy.ts | Session cookie refresh and private cache policy |
| src/app/layout.tsx | Root layout and skip link |
| src/app/page.tsx | Truthful public foundation landing page |
| src/app/globals.css | Semantic light/dark tokens and responsive base styles |
| src/app/loading.tsx | Accessible loading state |
| src/app/error.tsx | Safe error and retry state |
| src/app/app/layout.tsx | Protected workspace boundary |
| src/app/app/page.tsx | Authenticated foundation empty state |
| src/app/api/v1/profile/route.ts | Authenticated private profile read endpoint |
| supabase/migrations/202611160001_foundation.sql | Eight-table schema, constraints, RLS, grants and revision triggers |
| tests/attendance.test.ts | Nine domain tests including brute-force forecasting |
| tests/contracts.test.ts | Five input/error contract tests |
| tests/database-isolation.sql | Transactional two-student RLS/integrity assertions |
| tests/database.test.mjs | Local PostgreSQL migration/isolation runner |
| tests/smoke.test.mjs | Production HTTP homepage and fail-closed API check |
| docs/architecture/overview.md | Scope, assessment, topology, diagrams and source references |
| docs/architecture/decisions.md | Twelve architecture decisions with tradeoffs |
| docs/architecture/repository-structure.md | Directory ownership and import rules |
| docs/architecture/deployment.md | Environments, release, secrets, recovery and rollback |
| docs/contracts/database.md | ER diagram, schema authority, lifecycle and future model boundaries |
| docs/contracts/api.md | Endpoint inventory, schemas, errors, paging and retry rules |
| docs/contracts/authentication.md | Canonical session and authorization lifecycle |
| docs/contracts/academic-domain.md | Academic invariants, corrections and calculation semantics |
| docs/contracts/background-jobs.md | Future durable leases, fencing, retries and cancellation |
| docs/contracts/integrations.md | AI ports, private storage, OAuth and manual fallbacks |
| docs/contracts/timezone.md | Civil recurrence, DST, rescheduling and reminders |
| docs/contracts/design-system.md | Tokens, responsive components and accessibility conventions |
| docs/security/threat-model.md | Threats, controls and adversarial release gates |
| docs/security/rls-policy.md | Ownership policy and privileged-access rules |
| docs/planning/phased-backlog.md | Ordered three-phase work with dependencies and acceptance |
| docs/planning/module-dependencies.md | Dependency diagram and next-agent handoff |
| docs/planning/compatibility-checklist.md | Required future module compatibility checks |
| docs/planning/changed-files.md | This complete source delivery inventory |
| docs/testing/verification-strategy.md | Executable checks and future release test matrix |
| docs/testing/verification-results.md | Actual results and explicit unexecuted gates |

49 delivered source/configuration/documentation files. Generated local artifacts, excluded from source delivery: node_modules/ (installed dependencies), .next/ (production build and Next types), tsconfig.tsbuildinfo (typecheck cache), .tooling/npm.tgz and .tooling/npm/package/ (temporary package manager). These are reproducible tooling outputs, not additional application modules. No database service, worker service or hosted site was created.


## Block 2 changes

| Path | Change |
|---|---|
| `supabase/migrations/202611160002_accounts.sql` | Profile extension, owner-constrained active semester, revoked-session policies, write replay and rate limits, export RPC |
| `src/auth-policy.ts`, `src/server/auth.ts`, `src/server/auth-flow.ts`, `src/server/supabase.ts`, `src/proxy.ts` | Allowlisted redirects, cookies, recovery proof, profile provisioning, verified sessions and server-side route protection |
| `src/app/auth/actions.ts`, `src/app/auth/auth-form.tsx`, `src/app/auth/[screen]/page.tsx`, `src/app/auth/callback/route.ts` | Email and Google authentication, email confirmation and resend, recovery, logout and PKCE callback |
| `src/contracts/accounts.ts`, `src/contracts/schemas.ts`, `src/server/account-http.ts`, `src/server/http.ts` | Account schemas, request guards, response envelopes, paging and RPC error mapping |
| `src/app/api/v1/profile/route.ts` | Profile bootstrap, private profile read, validated update |
| `src/app/api/v1/semesters/route.ts`, `src/app/api/v1/semesters/active/route.ts` | Semester list/create and active selection |
| `src/app/api/v1/account/export/route.ts`, `src/app/api/v1/account/deletion/route.ts` | JSON export, email reauthentication and hard deletion |
| `src/app/page.tsx`, `src/app/globals.css`, `src/app/app/layout.tsx`, `src/app/app/page.tsx`, `src/app/app/session-watch.tsx`, `src/app/app/account-client.ts` | Entry links, form styles, protected navigation, other-tab refresh and shared account fetch |
| `src/app/app/settings/page.tsx`, `src/app/app/settings/settings.tsx`, `src/app/app/security/page.tsx`, `src/app/app/security/security.tsx` | Profile and semester settings, export and account deletion forms |
| `tests/auth-policy.test.ts`, `tests/database.test.mjs`, `tests/database-isolation.sql`, `tests/database-accounts.sql`, `tests/smoke.test.mjs` | Redirect tests, foundation and account SQL verification, HTTP guards |
| `.env.example`, `README.md`, `docs/architecture/deployment.md`, `docs/contracts/authentication.md`, `docs/contracts/api.md`, `docs/contracts/database.md`, `docs/contracts/design-system.md`, `docs/security/rls-policy.md`, `docs/planning/changed-files.md`, `docs/planning/module-dependencies.md`, `docs/testing/verification-results.md` | Configuration, lifecycle, operations, compatibility and verified results |

## Block 3 additions

- `supabase/migrations/202611160003_onboarding_foundation.sql`: additive canonical fields, read-isolated policy/exception/balance tables, versioned durable drafts, export coverage and grants.
- `src/contracts/onboarding.ts`, `src/app/api/v1/onboarding/route.ts`, `src/app/app/onboarding/`: validation, authenticated save/resume API and seven-step draft preview.
- `src/contracts/accounts.ts`, `src/domain/attendance.ts`: export parsing and shared policy-aware weighted attendance contract.
- `src/server/environment.ts`, existing student client/proxy/deletion configuration: runtime connection lookup so isolated tests and promoted builds do not retain another environment's project connection.
- Existing workspace page and global styles: preview link and accessible form styling.
- `tests/database-onboarding.sql`, `tests/onboarding.test.ts`, `tests/fixtures/onboarding.ts`: SQL assertions and fictional fixtures; existing database/smoke runners extended.
- README, Block 3 architecture/verification reports and module handoff: implementation boundary and remaining hosted/completion gates.

## Publication completion · 2026-11-16

Added migrations 004/005 for atomic publishing, snapshot conflict checks and integrity guards; generated hosted database types and provenance; enabled Finish and published subject workspace; added safe draft discard/reload. Added typed RPC envelopes, context loading for existing subjects, a headless mobile browser test, hosted Auth/RLS/concurrency verification scripts and read-only migration mapping. Updated README, architecture, verification and CI commands. No supplied password or management token is stored in project artifacts.
