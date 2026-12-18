# API contract v1

Runtime request authority: src/contracts/schemas.ts. Reject unknown fields, including owner_id; derive types with z.infer. All resources use UUIDs. Implemented account routes are listed below. The planned rows describe subsequent modules.

| Method /api/v1 path | Input schema / semantics | Success data | State |
|---|---|---|---|
| GET /profile | Verified session | Profile with additive account fields. Idempotently provisions missing profiles. | Implemented |
| PATCH /profile | profilePatch, optional expected_updated_at | Profile | Implemented |
| GET /semesters | limit/cursor, keyset | Semester[] | Implemented |
| POST /semesters | semesterCreate | Semester | Implemented |
| PUT /semesters/active | activeSemester | Profile | Implemented |
| GET /account/export | Verified session | Versioned JSON attachment | Implemented |
| POST /account/deletion | Empty JSON object | sent=true | Implemented |
| DELETE /account/deletion | deletionCode | deleted=true | Implemented |
| POST /account/reset | resetConfirmation (`{"confirmation":"RESET"}`) | reset=true, removed per-table counts; revokes Classroom grant; keeps sign-in and profile | Implemented (needs migration 010) |
| GET /courses | listQuery, semester_id | Course[] | Planned |
| POST /courses | courseCreate | Course | Planned |
| GET /timetable-rules | listQuery, course_id | TimetableRule[] | Planned |
| POST /timetable-rules | timetableCreate | TimetableRule | Planned |
| GET /lectures | listQuery, course_id | Lecture[] | Planned |
| POST /lectures | lectureCreate; creates planned only | Lecture | Planned |
| PATCH /lectures/:id/status | lectureTransition, transactional correction | Lecture | Planned |
| PUT /lectures/:id/attendance | attendancePut; 0 means no existing row | Attendance | Planned |
| GET /courses/:id/attendance | No body | summarizeAttendance return type | Planned |
| GET /courses/:id/projection?futureHeld=N | integer 0..100000; threshold from course | projectAttendance return type | Planned |
| GET /assignments | listQuery, course_id | Assignment[] | Planned |
| POST /assignments | assignmentCreate | Assignment | Planned |
| POST /semesters/:id/archive | Empty strict body | Semester | Planned |
| POST /courses/:id/archive | Empty strict body | Course | Planned |
| POST /timetable-rules/:id/retire | Empty strict body | TimetableRule | Planned |
| POST /assignments/:id/complete | Empty strict body | Assignment | Planned |

Resource response fields are the corresponding public SQL row except owner_id (implicit session) and internal audit/reason fields unless a history endpoint explicitly requests them. Add a runtime output schema when each route is implemented and generate OpenAPI from the same schemas; do not create a second handwritten TS model. Account response schemas are in `src/contracts/accounts.ts`. Profile retains the five Block 1 properties and adds new fields. Date/time representation is ISO 8601, snake_case storage fields. meta uses requestId and optional nextCursor.

Success: {"data":{"id":"123e4567-e89b-42d3-a456-426614174000"},"meta":{"requestId":"123e4567-e89b-42d3-a456-426614174001"}}.

Error: {"error":{"code":"RESOURCE_NOT_FOUND","message":"The requested resource was not found.","details":null},"meta":{"requestId":"123e4567-e89b-42d3-a456-426614174001"}}.

Example POST semesters: {"id":"123e4567-e89b-42d3-a456-426614174000","name":"Autumn 2026","starts_on":"2026-08-01","ends_on":"2026-12-31"}. Owner is always session-derived. Profile bootstrap upserts only the verified user ID and uses database defaults. It leaves existing preferences intact.

## Transport and errors

All endpoints require verified Supabase cookie session. Mutations additionally require exact Origin=APP_URL, JSON Content-Type, 64 KiB maximum body, strict schema and server-derived owner. No permissive CORS; reject absent Origin for browser mutations. Separate service-to-service routes require dedicated credentials; never bypass this with a client flag. Public login flows use Supabase protections and server-side throttling when introduced.

200 read/update, 201 create, 401 UNAUTHENTICATED, 403 PERMISSION_DENIED (known authorized context only), 404 RESOURCE_NOT_FOUND (including foreign-owned IDs), 409 RESOURCE_CONFLICT (uniqueness, stale version, changed idempotency payload), 422 VALIDATION_ERROR, 429 RATE_LIMITED, 503 EXTERNAL_SERVICE_UNAVAILABLE, 502 PROCESSING_FAILED, 500 INTERNAL_ERROR. Oversized body: 413 VALIDATION_ERROR; malformed JSON: 400 VALIDATION_ERROR. Details are null by default; validation may return sanitized field paths/codes, never submitted values or SQL messages. Request IDs are generated server-side. No stack traces, token values or provider bodies in responses.

The account routes return 503 for configuration, backend service and Auth network failures, and 401 for a missing, invalid or revoked account session.

## Paging and filtering

limit default 25, max 100. Sort by created_at,id ascending; cursor encodes last tuple and normalized filter fingerprint as base64url JSON. Reject malformed or filter-mismatched cursors with 422. Never trust an owner in a cursor; reapply RLS and session owner every time. For lecture chronologies use starts_at,id and bind sort in cursor. Dates range by [from,to) instants derived from the configured academic zone; add range schemas with the route, never local browser Date parsing. List response data is an array; meta.nextCursor is null when finished. No total-count query by default.

## Retried writes and limits

Mutations require Idempotency-Key UUID. Before write routes launch, implement a transactional idempotency ledger keyed (owner,route,key), normalized request hash, safe response and 24h expiry. Same key/same body replays committed response; same key/different body returns 409. Unique client resource IDs provide an additional barrier, not a replacement for ledger atomicity. Attendance PUT and updates compare expected_version in the same transaction; lost response replay must return original success, not spuriously conflict. Worker job creation and mutation commit in one transaction.

Before public exposure: PostgreSQL atomic rate buckets for writes (60/student/minute), expensive jobs (5/student/hour, two active) and login abuse controls (Supabase plus hosting IP controls). Expose Retry-After seconds on 429. Reads initially use hosting controls, with per-student budgeting at 120/minute when enabled. Counters must not live only in server memory. Account writes use the private PostgreSQL ledger and rate limiter. OCR remains planned. Breaking changes require /api/v2; additive fields preserve v1.

Profile changes, semester creation and active selection share a 60/student/minute database bucket and replay the recorded business response for 24 hours. Export and deletion each use 3/student/minute buckets (code send and verify share the deletion bucket). The deletion challenge uses the Supabase email cooldown and a single-use verification code. A failed or ambiguous deletion requires a new code if the account still exists. After erasure, retries receive 401 once the revoked session is rejected.
