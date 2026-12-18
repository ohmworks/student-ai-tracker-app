# Module handoff

Block 2 adds verified Supabase authentication, student profiles, semester creation and selection, and account export and deletion. Apply the foundation and accounts migrations in order before running the account-enabled app. Follow the [authentication setup](../contracts/authentication.md) and the [remaining verification gates](../testing/verification-results.md).

```mermaid
flowchart LR
 FND[Foundation] --> AUTH[Accounts and profile]
 FND --> DATA[DB verification and mutation primitives]
 AUTH --> ACAD[Semesters and courses]
 DATA --> ACAD
 ACAD --> TIME[Manual timetable]
 TIME --> ATT[Attendance]
 ACAD --> DEAD[Deadlines]
 ATT --> DASH[Dashboard]
 DATA --> JOB[Jobs and quotas]
 JOB --> OCR[OCR review]
 TIME --> OCR
 JOB --> SYNC[Classroom and reminders]
 JOB --> DOC[Document indexing]
 DOC --> QA[Grounded answers]
```

## Block 3

- Use `authenticatedStudent()` and the student-scoped Supabase client for courses and academic operations. Keep owner predicates, restrictive live-session RLS and owner-composite foreign keys.
- Read `student_profiles.active_semester_id` as a workspace preference. Students may have no active semester. For future archive operations, clear or replace the active selection in the same transaction and preserve existing `courses.semester_id` associations.
- Profile timezone supplies defaults for new records. Preserve historical dates and zones. Profile attendance target supplies a default for new courses when Block 3 implements course creation. Keep stored course thresholds authoritative. Reminder preference is available for a later delivery module.
- Use the canonical `semesters` and `courses` tables and versioned mutation conventions. Generate database types from the migrated Supabase test project before course CRUD. The account replay/rate tables are private, and subsequent modules must implement appropriate transactional mutations against the established contract.
- Extend export and erasure coverage whenever a module adds owned persisted data. Complete a durable cleanup workflow before launching Storage uploads, external credentials, or background jobs.
- Verify against two real, disposable Supabase users in staging before public release. Run both SQL suites and confirm the Auth and API checks in the verification record.

## Earlier Block 3 preview boundary

The additive migration and seven-step durable draft preview now exist; see [implementation and release prerequisites](../architecture/block3-onboarding.md). Hosted schema generation remains a hard prerequisite before course CRUD. Atomic canonical publication/completion and live settings editing are pending; draft saving is not completion. Apply migration 003 before using the updated account export. No additional profile table is needed: Block 2 already provides it.

## Publication delivered

The generated-types gate has been satisfied using the migrated hosted project. The wizard now publishes canonical subjects and completes setup atomically; existing academic settings load through a consistent context snapshot. See [current architecture](../architecture/block3-onboarding.md) and [verification](../testing/block3-verification.md). Future attendance work must add per-occurrence policy/category/unit evidence; do not infer historical counts or replace canonical tables. The hosted ledger has server-assigned timestamps; consult its mapping before applying future migrations.

## Block A handoff

- The responsive workspace links to the overview, timetable, attendance, subjects, leave planner and settings. Use a preset verified Supabase account for the default demo. SMTP-dependent options are separately configured.
- The dated calendar reuses the original rule and lecture tables. Use the schedule RPC for generation, effective changes, extra classes, rescheduling, cancellations and bulk outcomes. The semester setup publication transaction also refreshes future plans when teaching days or exceptions change.
- Use the shared policy-aware attendance functions for any future dashboard, import or notification consumer. Respect inclusive opening-balance cutoffs, immutable per-lecture grouping and counting evidence, and explicit unresolved status. Leave simulation is read-only.
- For future OCR or sync work, start from the authenticated schedule mutation and canonical rule/occurrence identities. The next deadlines module can extend the existing assignments workflow and dashboard section.
- Migration 006 and local database types were verified. The hosted ledger was consulted by name. Hosting migration, authoritative hosted types and live two-Auth-account verification require migration access and disposable credentials in the execution environment. [Architecture](../architecture/block-a-timetable-attendance.md) · [Verification](../testing/block-a-verification.md)

## Block B handoff

- Apply migrations 007–009 after the Block A schema. Reuse the existing verified session, subjects, assignments and schedule procedure. The [architecture and setup](../architecture/block-b-study-workspace.md) record the new data ownership, limits, worker and provider configuration.
- Imports go through an editable review and atomic confirmation. Deadline and planner civil times resolve using the profile zone. Existing dated classes and attendance remain in their academic zone.
- Private originals, extraction jobs, tutor history, Classroom mappings and inbox records now have export and erasure coverage. The full account export includes original bytes. Private provider and push credentials stay on the server.
- Use the [Block B verification record](../testing/block-b-verification.md) to replay local acceptance. Hosted migration and live AI, Classroom and push acceptance are pending the credentials and staging setup listed there.
