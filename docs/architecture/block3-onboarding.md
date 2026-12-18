# Block 3 architecture and operational contract

## Implemented integration

The wizard reuses `authenticatedStudent()`, the student-scoped Supabase SSR client, protected layout, account HTTP envelopes, Origin checks, bounded request parsing, rate limiting and private idempotency storage. The client is now parameterized by the actual hosted `Database` type. JSON RPC responses are validated with Zod; the generated type file is not handwritten.

Canonical `student_profiles`, `semesters`, `courses`, `academic_revisions` and account deletion/export infrastructure remain authoritative. No competing profile/subject model, privileged client in student routes, OAuth service, AI feature or background worker was introduced.

## Ordered migrations

| File suffix | Purpose |
|---|---|
| 001_foundation | Pre-existing canonical tables, ownership FKs and academic audit |
| 002_accounts | Pre-existing verified-session restriction, profiles, private replay/rate controls and account RPCs |
| 003_onboarding_foundation | Additive semester/course fields, policy snapshots, exceptions, balances, versioned drafts, expanded export |
| 004_onboarding_publication | Draft baseline stamp, snapshot context, canonical publication and atomic Finish, semester conflict stamps |
| 005_publication_integrity | Explicit exception-scope replacement; initial legacy timezone configuration only when compatible with historical timezone records |

The hosted project already had 001/002's schema without migration ledger records. Management API application of 003–005 assigned server timestamps; the read-only mapping is in `docs/testing/hosted-migrations.json`. Automatic approval review rejected ledger normalization; no ledger records were altered or fabricated. Apply future changes additively using observed history, not blind replay of local filenames.

## Schema and access

All new entities use UUID IDs, immutable ownership, owner-composite parent FKs, timestamps and restrictive live-session RLS. Students can SELECT their records; new canonical tables have no direct student write grants. Authenticated RPCs derive identity from the current live session and validate all privileged changes in PostgreSQL. Private replay/rate tables remain inaccessible to clients.

- **Semesters:** academic year, timezone, nonempty unique ISO weekdays, institution/program, branch/section/batch/student identifier and onboarding completion timestamp. Optional fields remain nullable for old records. Existing boundary locks after courses remain. A previously unset timezone may be initialized only if existing rules/occurrences do not contradict it; historical occurrence zones never change. Existing owner/start index supports workspace lookup.
- **Courses:** delivery type, optional credits/instructor and separated attendance. Combined delivery is required for separated theory/practical tracking. Existing exact case-sensitive code uniqueness is scoped to owner+semester. Stored thresholds remain authoritative. Existing owner/semester index and IDs are preserved on updates.
- **Attendance policies:** owner/course composite FK, immutable numbered/effective-date snapshots, session/period units, excused handling, separation and original threshold. Unique course/revision and course/effective date. Counting/grouping changes after publication require explicit future-effective revisions, not rewriting snapshots. Retain until parent/account erasure.
- **Academic exceptions:** owner/semester/course composite references, bounded reason/category, inclusive range, optional batch/weekdays, suspension flag, version and archive timestamp. Date ranges must remain inside the semester. Scope changes require replacing the row; an upsert cannot silently ignore them. Omitted exceptions archive, retaining history. Owner/semester/date index supports scheduling lookup.
- **Opening balances:** one row per owner/course/category, owner/course/policy FK, inclusive cutoff, nonnegative bounded integer totals, attended+excused<=conducted, source and correction reason. Policy/category/cutoff validation rejects incompatible or overlapping imports. Existing balance IDs must be retained during edits. Corrections increment version and append audit evidence. The unique scope index supports totals lookup.
- **Drafts:** owner/profile and optional owner/semester FKs, bounded JSON proposal, step 1–7, version, lifecycle status, completion time and captured semester timestamp. Partial unique indexes permit one active new-semester draft and one active draft per existing semester. Owner/updated index supports resume. Draft saving is not completion. All saved drafts, including discarded/completed proposals, remain exportable until account erasure; replay responses retain the existing 24-hour lifecycle. No cleanup worker is introduced.

All new canonical tables cascade through their parent/profile to account deletion. `account_export()` includes all new tables, and application export schemas include new fields. Drafts do not generate a full audit copy for every keystroke/save. Timestamp-only semester touches do not create redundant academic audit rows.

## Mutation protocol

`PUT /api/v1/onboarding` accepts a strict draft body, UUID idempotency header, expected draft version and (on first save for an existing semester) the timestamp of the loaded semester snapshot. Incomplete academic values may be saved; structural size/type limits still apply. Back/Next save before changing step. Cross-device conflicts retain local edits and require loading the newer version. Discard draft and reload explicitly closes a draft and reloads published settings, allowing recovery from an outdated semester baseline. Only confirmed saves survive refresh; unsaved changes show an unload warning.

`GET /api/v1/onboarding?semester_id=...` calls the owner-scoped `onboarding_context` RPC. A single database snapshot returns the semester timestamp and canonical subjects, policy settings, exceptions and balances. This avoids claiming a new baseline for stale data loaded by separate queries.

`POST /api/v1/onboarding/finish` takes only draft ID, expected version and explicit active-workspace preference. The transaction:

1. Checks the live session, request envelope, rate limit and payload fingerprint; replays an identical successful request.
2. Locks the profile and draft, checks draft version/status, and validates the complete proposal inside PostgreSQL.
3. Locks the existing semester and compares the captured timestamp, or creates a new canonical semester. Parent changes are never implied by editing.
4. Creates or updates the canonical course IDs and initial immutable policies, writes exceptions, and applies validated opening balances. Existing courses/balances cannot vanish through omission. Policy snapshots remain intact.
5. Marks the semester and draft complete only after every dependent write succeeds. New drafts can acquire their final semester link only in this completed transition.
6. Changes `active_semester_id` only if selected by the student. Otherwise null/current preference remains valid. Returns the semester ID for workspace navigation.

Any SQL exception rolls back all publication changes and completion. The prior saved draft remains. Semester stamps advance monotonically when courses, policies, exceptions or balances change, preventing stale academic publication. Duplicate concurrent Finish calls serialize and return one result without duplicate rows. Retry after an uncertain HTTP response uses the same key; completed drafts also safely resolve subsequent retries. No partial publishing action is exposed.

## Attendance calculation semantics

`src/domain/attendance.ts` remains the shared authority. Its weighted `summarizeAttendance` preserves legacy unit-one behavior; `summarizeAttendanceScope` adds immutable policy evidence and opening balances for a single counted scope.

Effective totals = one valid opening balance + held events whose local academic date is **strictly after** the inclusive cutoff. Backdated/on-cutoff events remain evidence but do not add to totals. A session-based double period counts once; a period-based double period counts twice. Mixing units requires explicit reconciliation. Separate theory/practical scopes are calculated independently.

Excused units are included in raw conducted, never attended. `absence` includes them as known absent denominator units; `exclude` removes them from the denominator. Unknown attendance remains explicit: known percentage is provisional, coverage and bounds are returned, and eligibility is unknown until evidence is complete. Empty history has no invented percentage. Exact integer basis points determine eligibility; rounding is presentation-only. Corrections recompute derived totals instead of accumulating adjustment rows.

Live lecture generation/attendance CRUD is still downstream. That module must persist per-occurrence policy/category/period evidence before using this policy-aware calculation contract. Existing occurrence and attendance tables must be extended rather than duplicated. No timetable slot implies a conducted or attended class.

## Exception precedence and future dependencies

Match date range, optional recurring weekday and course/batch scope. More matching scope restrictions win; teaching suspension wins at equal specificity. Semester working weekdays apply if no exception matches. Course/batch-specific makeup days may override general breaks. Scheduling evaluation and recurrence generation are future work.

Future schema additions retain owner-composite relationships, timestamps, RLS and account cleanup coverage:

| Domain | Minimal next extension and lifecycle |
|---|---|
| Scheduling | Timetable versions with effective ranges, version uniqueness and draft/published/retired status; connect existing timetable_rules rather than duplicate slots; keep actual occurrences separate and preserve confirmed history. |
| Attendance | Extend existing occurrences with immutable policy/category/counting evidence; preserve unique attendance-per-occurrence and academic_revisions. Transactional correction RPCs must handle cancellation and backdating consistently. |
| Academic work | Reuse assignments for tasks. Add optional semester/course relations to exams, assessments and study sessions only when needed; bounded scores/statuses and owner/due-date indexes. |
| AI | Owned documents with processing state; chunks with unique document/order; conversations/messages with owned parent relations and ordinal uniqueness. Storage/retrieval cleanup must exist before uploads or indexing. |
| Integrations | Public owned connection metadata separate from private encrypted credentials; owner/provider/external-ID mapping uniqueness; private bounded retry/sync records. Revoke/clean external data on erasure. |
| Operations | Reuse profile reminder preference. Private idempotent jobs/deliveries with bounded attempts, lease/delivery state and queue indexes only when a delivery module is implemented. No privileged operational client queries. |

## Remaining operational setup

The local code and hosted schema are updated; no production hosting deployment was requested or performed. Account-deletion OTP/SMTP and its server-only admin key remain the existing account module's deployment requirements. The management token and preset password were used only in process environments/requests, not written to files. Browser automation used a local Auth/RPC stub; separate tests used real Supabase users and JWTs. Screen-reader and backup/restore drills remain manual checks.

