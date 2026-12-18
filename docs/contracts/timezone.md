# Civil time and instant contract

Profiles and each recurring rule preserve an IANA zone. Default Asia/Kolkata is a product assumption; onboarding confirms it. All absolute timestamps use timestamptz and APIs emit ISO 8601 UTC or explicit offsets. Database connections use UTC. Date-only semester boundaries are SQL date, never midnight UTC instants. Deadlines are nullable absolute instants; a date-only deadline editor must ask for local time or show an explicit chosen end-of-day policy before saving.

Rules store weekday, local_start/local_end, timezone and validity dates. Expand by enumerating local dates and converting each matching date/time through the IANA database. Never add 7*24h to UTC instants. Future occurrence generator must use a pinned timezone-aware library with DST fixtures; raw JavaScript Date is not a recurrence implementation.

DST policy: reject/non-materialize nonexistent local times and present a student resolution task. For ambiguous fall-back times choose the earlier offset, display the resolved offset and allow explicit correction. Validate end instant > start after conversion. Store resolved UTC times, source rule, academic_date and zone on each occurrence. One source rule has at most one occurrence per academic_date. Test America/New_York spring and fall transitions, Asia/Kolkata non-DST, midnight date crossover and timezone database version changes.

Changing a profile zone affects display and new default rules only. Existing rule zones and occurrences do not move. Editing a course schedule retires/replaces a rule; confirmed history remains fixed. Reschedule creates a new occurrence with its own zone/academic_date, inside semester boundaries, and preserves original history. Academic dates use the occurrence/rule zone; dashboard “today” and day grouping use profile zone and label differing course zones. Never recalculate historical academic_date from the current profile zone.

Future reminders materialize a UTC scheduled_at from the deadline and student's explicit reminder preferences. Profile timezone changes reschedule only pending local-time reminder jobs transactionally; already sent notices stay sent. DST gaps require confirmation, not silent time shifts. At dispatch re-check cancellation, current deadline version, owner and send dedupe key. Long-lived workers do not assume their host timezone is the student zone.

## Block A implementation

Dated classes resolve local civil time transactionally using PostgreSQL's IANA timezones. The local database suite checks spring gaps, fall folds and the UTC date crossover. The dashboard uses the profile timezone for today and timetable and leave keep the stored academic dates. [Block A architecture](../architecture/block-a-timetable-attendance.md)
