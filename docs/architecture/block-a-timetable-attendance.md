
# Block A timetable and attendance

## Persistence and mutations

Migration 006 extends `timetable_rules` and `lecture_occurrences` in place. The existing semantics of `attendance_records`, `attendance_policies`, `opening_attendance_balances`, `academic_exceptions`, `assignments` and `academic_revisions` remain authoritative. Legacy rows are retained. A null lecture policy identifies legacy data without counting evidence. Its facts remain visible and the application flags impacts that require reconciliation. Opening balances cover evidence through their inclusive academic date.

`POST /api/v1/schedule` uses the existing verified SSR session, bounded JSON parsing, exact Origin, UUID idempotency key and private API envelope. Its `academic_schedule_write(request_key,body)` RPC checks the real session, derives owner identity, scopes each reference to the owned semester, rate limits writes and locks the semester. RPC access is authenticated. Student table reads retain RLS and the restrictive live-session policy. Scheduling and attendance writes run through the RPC. Legacy SQL suites run against their historical baseline and the new suite applies 006 over populated data before checking the new permissions.

| Operation | Effect |
| --- | --- |
| `rule` | Add a weekly rule or supersede a previous version as of an effective date. |
| `retire` | End a weekly rule as of an effective date. |
| `extra` | Create a single planned class, including on a non-teaching date. |
| `reschedule` | Create the replacement and link the original in one transaction. Original time and policy evidence stay in history. |
| `mark` | Check every expected lecture version, then save the outcomes atomically. Correcting a held class to cancelled archives the old attendance row in revisions before deleting it. |

Repeated successful requests replay the original response. Changed payloads under the same key and stale versions return conflicts. No request can infer held status automatically. Present and Absent confirm a started class was held. The student can separately confirm it was held with attendance unrecorded. Resetting a mark on a held lecture keeps the held fact. A cancellation can be corrected with a new reason, subject to overlap checks. Reschedule replaces an unconfirmed original with one dated class. A replacement can still have an outcome recorded.

## Calendar lifecycle

Rules carry course, lecture type, batch, room, optional teacher, period count, cadence, effective start, timezone and a stable series ID. Dated plans carry the rule ID, resolved instants, academic date, delivered type, counted category, periods and the immutable policy ID covering their date. The calendar displays one personal schedule per semester. A rule's week starts on Monday. Alternating recurrence starts in the week containing its effective date.

The generator enumerates inclusive local semester dates, applies working weekdays, then chooses the most specific matching exception. Course, batch and recurring-weekday restrictions each add specificity. Teaching suspension wins ties. Batch matching is case insensitive and explicit extra or rescheduled classes may use a non-teaching date. PostgreSQL resolves the stored semester timezone. Spring-forward gaps reject a conflicting schedule submission. Fall-back folds use the earlier instant.

Effective rule changes and republished teaching calendars suppress invalid unconfirmed future plans. A suppressed plan retains its identity and audit entries and can be revived if the same rule/date becomes eligible again. Past and started classes, explicit cancellations, rescheduled originals and confirmed attendance stay in place. A recorded outcome in the same rule series and date takes precedence when a rule version changes. Rule overlap checks include alternating-week parity. Dated overlap checks include ad hoc and replacement classes. Both comparisons allow classes that touch at an endpoint.

Weekly mutations require an effective date from the current local date or semester start through semester end, with up to 730 days remaining. An initial rule can generate a class earlier on its effective date if that date is today. Edit and end require a later date once the affected class has started. Use extra classes to capture earlier dates. A semester can have up to 80 active weekly rules.

## Attendance and dashboard

`src/domain/attendance.ts` calculates counted facts from held lectures and opening balances. `src/domain/semester-attendance.ts` adds countable future sessions or periods, provisional states, recovery, absence allowance and inclusive leave projections. Calendar plans are distinct from held records. Cancelled, replaced and suppressed sessions contribute no held or future units. Unresolved historical plans and unrecorded held outcomes make forecasting incomplete. Unknown records do not count as absences. Mixed or missing policy evidence and future opening balances defer definitive forecasts. Exact integer comparisons determine eligibility. Displayed percentages are rounded.

A leave simulation selects only upcoming plans and reports the total missed classes across each independent course scope, the percentage after adding their absences to existing records, and the best possible semester-end result if all other scheduled classes occur and are attended. It never writes attendance. The dashboard groups today in the profile timezone. Timetable navigation and leave dates use the saved academic date in the semester timezone. Deadlines use existing upcoming open assignments.

Protected pages use the existing SSR Supabase client and canonical owner-scoped reads. The header selector changes the current URL context. Settings persists the default semester separately. The dashboard and check-in provide in-app unresolved reminders. Notification delivery remains a separate module.

## Release and handoff

Follow the hosted migration mapping by name. Migration 006 was exercised locally. The hosted application configuration available in this task supplied only the public URL and publishable key. Apply 006 with migration access, regenerate authoritative hosted types, and verify the workflow against two disposable live Auth accounts. The app retains access to published subjects and setup if it detects the earlier schema. See [verification](../testing/block-a-verification.md).
