import { Temporal } from '@js-temporal/polyfill';
import type { SessionDraft, Work } from '../contracts/study';

export function civilTime(value: string, zone: string) {
  return Temporal.Instant.from(value).toZonedDateTimeISO(zone).toPlainDateTime().toString({ smallestUnit: 'minute' });
}
function toInstant(local: string, zone: string) {
  const value = Temporal.PlainDateTime.from(local);
  const zoned = value.toZonedDateTime(zone, { disambiguation: 'earlier' });
  return zoned.toPlainDateTime().equals(value) ? zoned.epochMilliseconds : null;
}
const minute = 60_000;
export function proposePlan(work: Work, window: { first: string; from: string; to: string; days: number; zone: string; now: number }) {
  const queue = work.tasks.filter(task => task.status === 'todo').map(task => ({
    task, deadline: task.due_at ? Date.parse(task.due_at) : Infinity,
    remaining: Math.max(0, task.effort_minutes - work.sessions.filter(session => session.assignment_id === task.id &&
      (session.done || Date.parse(session.ends_at) > window.now))
      .reduce((total, session) => total + (Date.parse(session.ends_at)-Date.parse(session.starts_at))/minute, 0)),
  })).sort((first, second) => first.deadline-second.deadline || second.task.priority-first.task.priority ||
    first.task.title.localeCompare(second.task.title));
  const sessions: SessionDraft[] = [];
  const busy = work.busy.map(item => ({ start: Date.parse(item.starts_at), end: Date.parse(item.ends_at) }))
    .sort((first,second) => first.start-second.start);
  let skippedDays = 0;
  for (let day = 0; day < window.days && sessions.length < 30; day++) {
    const date = Temporal.PlainDate.from(window.first).add({ days:day }).toString();
    const start = toInstant(date+'T'+window.from,window.zone);
    const end = toInstant(date+'T'+window.to,window.zone);
    if (start === null || end === null) { skippedDays++; continue; }
    let cursor = Math.max(start, Math.ceil(window.now/minute)*minute);
    while (cursor < end && sessions.length < 30) {
      const next = busy.find(block => block.end > cursor && block.start < end);
      const gapEnd = Math.min(end,next?.start ?? end);
      const item = queue.find(entry => entry.remaining > 0 && cursor < entry.deadline &&
        Math.min(gapEnd,entry.deadline)-cursor >= Math.min(5,entry.remaining)*minute);
      if (!item || gapEnd <= cursor) {
        if (!next) break;
        cursor = Math.max(Math.ceil(next.end/minute)*minute,cursor);
        continue;
      }
      const duration = Math.min(45,item.remaining,Math.floor((Math.min(gapEnd,item.deadline)-cursor)/minute));
      const last = cursor + duration*minute;
      const localStart = civilTime(new Date(cursor).toISOString(),window.zone);
      const localEnd = civilTime(new Date(last).toISOString(),window.zone);
      if (localStart < localEnd && toInstant(localStart,window.zone) === cursor && toInstant(localEnd,window.zone) === last) {
        sessions.push({ course_id:item.task.course_id, title:item.task.title,
          kind:item.task.kind === 'exam' ? 'revision' : 'study', assignment_id:item.task.id,
          start:localStart,end:localEnd,reminder_minutes:10,done:false });
        item.remaining -= duration;
      }
      cursor = last;
    }
  }
  return { sessions, skippedDays, unscheduled: queue.filter(item => item.remaining > 0)
    .map(({ task, remaining }) => ({ title:task.title, minutes:Math.ceil(remaining) })) };
}
