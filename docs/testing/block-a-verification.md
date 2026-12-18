
# Block A verification · 16 November 2026

## Executed checks

| Check | Result | Coverage |
| --- | --- | --- |
| Domain and contracts | 30 passed | Original coverage plus cumulative leave, weighted periods, opening cutoff, separate scopes, unrecorded classes, and 100% targets. |
| Local PostgreSQL | 2 suites passed | Existing account, isolation and publication checks. Populated upgrade through 006, recurrence and parity, holiday/no-teaching and scoped makeup precedence, DST edges, overlap and duplicate detection, optimistic versions, idempotent replay, atomic bulk writes, correction audit, reschedule, effective changes, preservation of a dated cancellation across rule revisions, end of a weekly rule, export, revocation and erasure. Two accounts exercise owned reads, cross-semester and cross-owner writes in the schedule RPC, and denied direct updates. |
| Database types | Regenerated locally | PGlite applied all six migrations and provided the PostgreSQL catalog for affected columns, the policy relationship and the schedule RPC. The unchanged baseline types and their hosted generation provenance remain recorded. |
| TypeScript and production build | Passed | Next.js 16.4.6 production build includes timetable, attendance, leave, subjects, and the schedule endpoint. |
| HTTP smoke | 2 passed | Existing account and onboarding authorization checks, optional recovery and existing deletion protection with configured test flags. |
| Real browser | 2 passed | Chrome at 1440×1000 and 390×844. Existing mobile wizard save/resume, validation, retry and publication. New demo sign-in → semester selector → weekly and extra classes → bulk and individual check-in → dashboard update → leave simulation. Also checked keyboard dialog open/Escape/focus restoration, overflow, optional deletion, and second-account workspace isolation. |

The browser checks use the compiled app, fixture Auth responses and a local PostgreSQL database for schedule reads and writes. They exercise the browser and application mutation paths using the same database constraints and RLS as the SQL suites. They do not exercise the hosted Auth provider or hosted REST implementation.

## Commands

```text
node --experimental-strip-types --test tests/*.test.ts
node --test tests/database.test.mjs tests/schedule-database.test.mjs
node scripts/generate-local-schedule-types.mjs
node node_modules/typescript/bin/tsc --noEmit
node node_modules/next/dist/bin/next build
node --test tests/smoke.test.mjs tests/onboarding-ui.test.mjs tests/schedule-ui.test.mjs
```

Screenshots were inspected from the Chrome runs. The desktop duplicate brand, mobile semester name truncation and mobile leave-result alignment were corrected. [Desktop login](screenshots/block-a/desktop-login.png) · [Desktop overview](screenshots/block-a/desktop-overview.png) · [Desktop timetable](screenshots/block-a/desktop-timetable.png) · [Class dialog](screenshots/block-a/desktop-class-dialog.png) · [Desktop settings](screenshots/block-a/desktop-settings.png) · [Mobile onboarding](screenshots/block-a/mobile-onboarding.png) · [Mobile subjects](screenshots/block-a/mobile-subjects.png) · [Mobile check-in](screenshots/block-a/mobile-check-in.png) · [Mobile leave](screenshots/block-a/mobile-leave.png)

## Hosted acceptance remaining

The [hosted migration map](hosted-migrations.json) records the two inherited baseline migrations and server-assigned entries for 003–005. Migration 006 was verified locally. The execution environment supplied the hosted URL and publishable key. The authoritative generator reported the missing `SUPABASE_ACCESS_TOKEN`, and no preset-account acceptance credentials were available. The hosted schema, hosted Auth settings, ledger, and hosted data were left as found.

With authorized migration access, apply `202611160006_timetable_attendance.sql` once by name, fetch the authoritative schema types and updated map with `npm run db:types`, and verify the workflow against two disposable confirmed Supabase Auth users. Check through two browser sessions that each account can create, read and mark its own lectures, and that attempts to open or mutate another account's semester or lecture fail. Verify the demo's hosted self-signup setting using the [Auth setup](../contracts/authentication.md).

## Changed files

| Area | Files |
| --- | --- |
| Migration and generated types | `supabase/migrations/202611160006_timetable_attendance.sql`, `src/types/database.generated.ts`, `src/types/database.provenance.json`, `scripts/generate-database-types.mjs`, `scripts/generate-local-schedule-types.mjs` |
| API, data and calculations | `src/app/api/v1/schedule/route.ts`, `src/contracts/schedule.ts`, `src/domain/semester-attendance.ts`, `src/server/workspace.ts` |
| Workspace and presentation | `src/app/globals.css`, `src/app/page.tsx`, `src/app/app/layout.tsx`, `src/app/app/page.tsx`, `src/app/app/navigation.tsx`, `src/app/app/ui.tsx`, `src/app/app/schedule-client.ts`, `src/app/app/timetable/page.tsx`, `src/app/app/timetable/timetable-editor.tsx`, `src/app/app/attendance/page.tsx`, `src/app/app/attendance/check-in.tsx`, `src/app/app/leave/page.tsx`, `src/app/app/subjects/page.tsx`, `src/app/app/onboarding/page.tsx`, `src/app/app/onboarding/wizard.tsx`, `src/app/app/settings/page.tsx`, `src/app/app/settings/settings.tsx` |
| Demo authentication and account security | `.env.example`, `src/server/environment.ts`, `src/app/auth/[screen]/page.tsx`, `src/app/auth/actions.ts`, `src/app/auth/callback/route.ts`, `src/app/api/v1/account/deletion/route.ts`, `src/app/app/security/page.tsx`, `src/app/app/security/security.tsx` |
| Verification | `package.json`, `tests/fixtures/schedule-db.mjs`, `tests/fixtures/schedule-supabase.mjs`, `scripts/preview-block-a.mjs`, `tests/semester-attendance.test.ts`, `tests/schedule-database.test.mjs`, `tests/schedule-ui.test.mjs`, `tests/onboarding-ui.test.mjs`, `tests/smoke.test.mjs`, `docs/testing/screenshots/block-a/` |
| Documentation | `README.md`, `docs/architecture/block-a-timetable-attendance.md`, `docs/contracts/academic-domain.md`, `docs/contracts/authentication.md`, `docs/contracts/timezone.md`, `docs/planning/module-dependencies.md`, `docs/testing/verification-results.md`, `docs/testing/block-a-verification.md` |
