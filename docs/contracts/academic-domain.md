# Canonical academic domain

Student → Semester → Course → optional Timetable Rule → Lecture Occurrence → at most one Attendance Record. Occurrences can be ad hoc. Every academic row carries owner_id; ownership is immutable. Course membership and semester membership are immutable after creation. Archive instead of reparenting history.

## Lifecycle

| Status | Meaning | Counts as held? |
|---|---|---|
| planned | Expected session, including future timetable materialization | No |
| unknown | Scheduled time passed without verified outcome | No |
| held | Student explicitly confirms it occurred, start is not future | Yes |
| cancelled | Explicitly did not occur | No |
| rescheduled | Superseded original, links same-course replacement occurrence | No |

No clock-based job may infer held or absent. A missed planned session becomes unknown only as a display/lifecycle action, not a fact about attendance. Present/absent/unknown attendance rows exist only on held lectures. Missing attendance rows on held lectures mean unknown. Additional lectures are ad hoc held or planned occurrences with no rule ID. Reschedule uses a transaction: create replacement, mark original rescheduled and set replacement_id; never copy attendance automatically.

Historical corrections require a nonempty reason and optimistic expected_version. Trigger increments version and appends before/after revision. A held lecture with an attendance row cannot be changed to a non-held state through ordinary table updates because the FK includes status. A later, explicitly tested correction RPC must atomically archive/remove that attendance row into revisions before the transition. That RPC is not implemented in this block; direct privileged deletion is not the feature implementation. Initial MVP may expose held attendance corrections while deferring held-to-cancelled correction UI until the RPC exists.

Rules are immutable schedules; retire and create a new rule. Existing occurrences remain. Generation skips retired rules and explicitly reconciles only unconfirmed future occurrences with student confirmation; never re-generate past facts. Unique (owner,rule,academic_date) prevents repeated recurrence imports; unique (owner,course,starts_at) prevents duplicate ad hoc/import sessions. Two different same-course sessions at exactly the same instant are a conflict requiring review. Keep rescheduled originals and avoid chains/cycles in the future reschedule RPC by locking and rejecting a replacement already superseded.

Semester dates are inclusive. Rules and occurrence academic dates must be inside the owning semester. Semester boundary edits are blocked once courses exist; a future audited correction workflow may safely expand/reconcile them. Assignments may be due after semester end; that is a legitimate deadline, not an invalid lecture. Overlapping semesters are allowed for individual students. Overnight recurring classes are excluded from the initial schema and must be split into separate rules.

## Calculation contract

Authority: src/domain/attendance.ts. Let H=held, P=present, A=absent, U=H−P−A, K=P+A. Percentage=P/K×100 or null when K=0; coverage=K/H×100 or null if H=0. Always display H,K,U and coverage next to percentage. Label percentage provisional when U>0. Bounds P/H and (P+U)/H express possible full-history outcomes, not an assumption that U means absent. Render percentage to two decimal places only at the display boundary. Threshold comparisons use integer basis points and unrounded counts.

Forecast inputs: threshold t in 1..10000 basis points and F explicitly assumed future held sessions. Require K>0 and U=0, otherwise insufficient_information. Needed future present=max(0,ceil((t(K+F)−10000P)/10000)). If needed>F, unreachable_in_horizon; otherwise mayMiss=F−needed. Consecutive present needed to reach threshold=max(0,ceil((tK−10000P)/(10000−t))); when t=10000 and any past absence, finite recovery is impossible, represented by null plus unreachable status. Forecasts must show F and that all F sessions are assumed to occur. A timetable is one source of that assumption, never a confirmed count. Course-level policy exceptions such as excused absences require a new ADR, schema and tests; do not silently add them.

## Block A implementation

The schedule mutation now archives held attendance evidence before a cancellation, preserves effective versions, and resolves dated classes with the semester teaching calendar. Subject totals and forecasts include the policy evidence and opening-balance rules documented in the [Block A architecture](../architecture/block-a-timetable-attendance.md).
