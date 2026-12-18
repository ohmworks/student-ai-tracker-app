# Ordered backlog

P0 = prerequisite/security or core flow, P1 = useful release capability, P2 = expansion. Foundation does not complete Phase 1.

| ID | Phase / priority | Work | Depends on | Acceptance / verification |
|---|---|---|---|---|
| FND-01 | Foundation/P0 | Shared architecture, core migration, contracts, attendance engine | None | Current artifacts; tests/build plus pending real SQL verification |
| AUTH-01 | MVP/P0 | Signup, verified email, login/logout, recovery, profile bootstrap/zone | FND-01, isolated Supabase | Register→confirm→login→refresh→logout works; two-user API/CSRF tests, no private cache |
| DATA-01 | MVP/P0 | Apply schema, generated DB types, idempotency/rate primitives | FND-01 | SQL suite and real JWT tests pass; parallel retries create one effect |
| ACAD-01 | MVP/P0 | Semester/course forms and APIs, archive | AUTH-01, DATA-01 | Owned CRUD, FK rejection, mobile/keyboard states and archive history |
| TIME-01 | MVP/P0 | Manual timetable and recurrence generator | ACAD-01 | Complete manual entry; DST/gaps/overlaps fixture tests, duplicate imports safe |
| ATT-01 | MVP/P0 | Held confirmation, attendance, audited correction/reschedule RPCs | TIME-01 | Unknown ≠ absence, stale versions conflict, history preserved; DB/domain regression |
| DEAD-01 | MVP/P0 | Manual assignments/deadlines | ACAD-01 | Zoned deadlines, done/archive, retries and empty/error views |
| DASH-01 | MVP/P0 | Dashboard and projections | ATT-01, DEAD-01 | Exact counts, coverage/assumptions shown; insufficient data honest, responsive E2E |
| JOB-01 | MVP/P0 | PostgreSQL queue, worker, leases/quotas | DATA-01 | Crash, fencing, cancellation, dedupe and cross-owner jobs verified |
| OCR-01 | MVP/P1 | Private upload, validated timetable extraction and review | TIME-01, JOB-01 | Manual editor works with AI disabled; malicious files rejected; explicit confirmation |
| SYNC-01 | Beta/P1 | Classroom OAuth/read-only sync | JOB-01, DEAD-01 | Replay rejection, encryption/rotation, reconnect and duplicate/override handling |
| NOTIFY-01 | Beta/P1 | Inbox, reminder scheduling and optional push | JOB-01, DEAD-01 | Zone/DST reminders, dispatch dedupe; denied push still yields inbox |
| DOC-01 | Beta/P1 | Document upload, scan, extraction and indexing | JOB-01, OCR-01 | Private retrieval, bounded processing, deletion/outbox, retry states |
| QA-01 | Beta/P1 | Grounded academic answers and citations | DOC-01 | Cross-user/injection tests, citation validity, unsupported-answer abstention |
| STUDY-01 | Expansion/P2 | Plans/revision/practice | DASH-01, QA-01 | Student-controlled plans; no invented authoritative academic facts |
| GRADE-01 | Expansion/P2 | Marks, grading rules and performance | ACAD-01 | Explicit grading ADR; deterministic tests and historical audit |
| EXTRA-01 | Expansion/P2 | Additional platforms/insights | SYNC-01 | Provider-specific consent/scopes, manual alternatives and existing-contract tests |

MVP gate: a student registers, configures semester/courses, manages timetable, records held lectures/attendance, sees honest forecasts and manages deadlines with all providers disabled. OCR accelerates entry but never gates this flow. Beta gate adds secure reliable integrations with fallback and tenant isolation. No billing, institutional roles or portals are implied.
