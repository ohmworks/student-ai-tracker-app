# Database authority

Executable DDL is in the ordered `supabase/migrations/` files. It defines exact columns, defaults, keys, checks, indexes, grants and policies. SQL, not this summary, is the column-level authority. Use snake_case plural tables, UUID resource identifiers, timestamptz instants, date civil dates, time local clock values and integer basis-point thresholds.

```mermaid
erDiagram
  student_profiles ||--o{ semesters : owns
  semesters ||--o{ courses : contains
  courses ||--o{ timetable_rules : schedules
  courses ||--o{ lecture_occurrences : holds
  timetable_rules o|--o{ lecture_occurrences : generates
  lecture_occurrences ||--o| attendance_records : records
  courses ||--o{ assignments : tracks
  student_profiles ||--o{ academic_revisions : audits
```

| Immediate table | Purpose and key integrity |
|---|---|
| student_profiles | PK auth.users.id, IANA zone validated in DB, display name, timestamps; idempotent verified profile bootstrap, profile preferences and optional owner-constrained active-semester reference |
| semesters | Owner, inclusive dates, name, archive marker; unique(owner,id) |
| courses | Owner-semester composite FK, code unique within semester, threshold 1..10000 |
| timetable_rules | Owner-course FK, weekday 1=Monday..7=Sunday, same-day local times, zone, effective dates; immutable scheduling fields |
| lecture_occurrences | Owner-course and owner-course-rule FKs; optional same-course replacement; explicit lifecycle; version/reason; unique course/start and rule/date |
| attendance_records | Owner-lecture-status FK requires held; exactly one per owner/lecture; status, version, reason |
| assignments | Owner-course FK, title, nullable instant deadline, todo/done, archive marker |
| academic_revisions | Protected append-only trigger output, owner, entity, actor, operation and JSON before/after; private academic history |

Every child FK includes owner_id. A UUID FK alone is insufficient. Additional course_id in rule/replacement keys prevents linking another course of the same owner. Defaults set owner_id=auth.uid(); RLS WITH CHECK rejects spoofing even when clients supply owner_id directly. API strict schemas reject it entirely. API operations must validate current version and use update WHERE version=expected; zero affected means conflict or not found, resolved without revealing other owners.

Ordinary grants permit select/insert/update only; no authenticated DELETE or TRUNCATE, and audit grants select only. Internal helpers use empty search_path and no client execution grant. Archive fields preserve resources. Account erasure is an explicit privileged workflow: revoke credentials, stop jobs, delete storage objects, delete Auth user and cascade all owned DB rows, then verify no remaining storage/credentials. Cascades are for erasure, not interactive deletes. A cleanup outbox is required before uploads launch because storage and database deletion are not atomic. Active data deletion target 30 days; backup expiry at most 35 days; audit disappears with account. Legal holds are not implemented and cannot be silently introduced.

## Migration boundaries

1. This core migration, applied to a new dedicated Supabase database, plus two-user SQL tests.
2. `202611160002_accounts.sql` adds profile fields, active semester, account RPCs, private replay/rate tables and restrictive live-session policies. Versioned correction and reschedule RPCs remain prerequisites for the respective academic APIs.

Account fields include college, university, course/branch, academic year, optional enrollment number, attendance target in basis points (default 7500), and a reminder opt-in (default false). Nullable fields allow Block 1 profiles to complete setup. Active semester FK binds profile ID to semester owner ID. Selection updates only the preference. The account profile update timestamp advances monotonically to allow stale-write detection.

Hard deletion removes `auth.users` and cascades to the account data, session, rate/replay records and academic revisions. The account module creates no Storage objects or external integration credentials. Supabase Auth audit logs and provider records follow their own retention configuration. Configure and verify project backup expiry (policy maximum 35 days). Before modules add uploads or third-party credentials, extend deletion with a durable cleanup workflow. Purge expired idempotency rows with an operator-owned scheduled database task before public launch if physical deletion after 24 hours is required. The writer ignores and deletes expired rows for the current student when they write again.
3. Before OCR: durable jobs, upload metadata and private Storage policies, quota/idempotency primitives.
4. Beta: integrations, documents/chunks/embeddings, notifications and push subscriptions.
5. Expansion: grades and study plans via new decisions.

Applied files never edited in production. Expand → backfill → deploy readers → contract in a later release. Review SQL diff, locks, transaction duration and restores in staging. No seed runs in production; tests use disposable Auth users inside rolled-back transactions. A future demo uses a separate project/account with a persistent “Demo data” banner, never automatic fallbacks in real student queries.

## Reserved later-phase models (NOT migrated)

| Table | Proposed column-level contract |
|---|---|
| background_jobs | uuid id PK, uuid owner_id FK, text type, uuid payload_ref, text status, int attempts/max_attempts, timestamptz run_after/lease_expires_at/completed_at/created_at/updated_at, uuid lease_token, text worker_id, int progress 0..100, text safe_error_code, text dedupe_key; unique(owner_id,type,dedupe_key), partial index(status,run_after) for queued, index lease expiry for running |
| upload_assets | uuid id PK, uuid owner_id FK, text object_path unique(owner_id,object_path), text mime_type, bigint byte_size, text sha256, text status, timestamptz expires_at/created_at; ownership path owner/id/random-name, checks for limits |
| integration_connections | uuid id PK, uuid owner_id FK, text provider/provider_subject, text[] scopes, text sync_cursor, text status, timestamptz last_sync_at/created_at; unique(owner_id,provider,provider_subject); encrypted secrets in separate private credential table inaccessible to clients |
| integration_credentials | uuid connection_id PK FK cascade, bytea ciphertext, text kms_key_version, timestamptz expires_at; private schema, no client grants |
| notification_records | uuid id PK, uuid owner_id FK, text kind/title, uuid resource_id, text dedupe_key, timestamptz scheduled_at/read_at/sent_at/created_at; unique(owner_id,dedupe_key), owner/scheduled index; no provider token fields |
| documents | uuid id PK, uuid owner_id FK, uuid course_id composite FK, uuid upload_id composite FK, text status/parser_version, text safe_error_code, timestamptz created_at/deleted_at; unique(owner_id,id), owner/course index |
| document_chunks | uuid id PK, uuid owner_id, uuid document_id composite FK cascade, int ordinal/page, text content/content_hash, text embedding_model, int embedding_version; unique(owner_id,document_id,ordinal,embedding_version); no global retrieval |
| document_embeddings | uuid chunk_id PK composite owner/chunk FK, uuid owner_id, vector(N) embedding where N chosen with provider ADR; index owner then retrieval; do not invent dimensions now |

Each later table gets explicit per-operation RLS before any grant. Job and credential writes are server-only; owners see safe job projections, not payload or lease secrets. Future schemas must resolve exact vector dimension and indexes before migration, not adopt a generic incompatible vector column silently.
