import type { ExtractedRow } from '../contracts/study';

const dayNames = ['mon','tue','wed','thu','fri','sat','sun'];
const dayPattern = /^(mon(?:day)?|tue(?:sday)?|wed(?:nesday)?|thu(?:rsday)?|fri(?:day)?|sat(?:urday)?|sun(?:day)?)\b[\s:|,]*/i;
const timePattern = /\b(\d{1,2}):(\d{2})\s*([ap]m)?\s*(?:[-–—]|to)\s*(\d{1,2}):(\d{2})\s*([ap]m)?\b/i;
function time(hourText: string, minuteText: string, meridiem?: string) {
  const hour = Number(hourText);
  if (Number(minuteText) > 59 || hour > 23 || (meridiem && (hour < 1 || hour > 12))) return null;
  const resolved = meridiem ? hour % 12 + (meridiem.toLowerCase() === 'pm' ? 12 : 0) : hour;
  return String(resolved).padStart(2, '0') + ':' + minuteText;
}
export function extractEmbeddedTimetable(text: string) {
  const rows: ExtractedRow[] = [];
  let weekday: number | null = null;
  let omitted = 0;
  for (const raw of text.split('\n')) {
    const line = raw.trim();
    const day = line.match(dayPattern);
    if (day) weekday = dayNames.indexOf(day[1].slice(0, 3).toLowerCase()) + 1;
    const rest = day ? line.slice(day[0].length) : line;
    const match = rest.match(timePattern);
    if (!match) {
      if (rest && /\d:\d|\d\s*[ap]m/i.test(rest)) omitted++;
      continue;
    }
    if (rows.length === 25) { omitted++; continue; }
    const [whole, h1, m1, a1, h2, m2, a2] = match;
    if (timePattern.test(rest.slice((match.index ?? 0)+whole.length))) omitted++;
    const start = time(h1, m1, a1 ?? a2);
    const end = time(h2, m2, a2 ?? a1);
    const description = rest.replace(whole, ' ').replace(/^[\s,;|:-]+/, '').trim();
    const fields = description.split(/\s*[|;]\s*/);
    const group = description.match(/\bbatch\s*[:=]?\s*([\w-]+)/i)?.[1] ?? null;
    const room = description.match(/\broom\s*[:=]?\s*([\w-]+)/i)?.[1] ?? null;
    const type = /\b(lab|practical)\b/i.test(description) ? 'practical' : /\b(lecture|theory)\b/i.test(description) ? 'theory' : null;
    const subject = (fields[0] ?? '').replace(/\b(?:lab|practical|lecture|theory|batch|room)\b.*$/i, '').trim().slice(0, 160);
    const issues: string[] = [];
    if (!weekday) issues.push('Confirm the weekday.');
    if (!start || !end || start >= end || !!a1 !== !!a2) issues.push('Confirm the start and end times.');
    if (!type) issues.push('Choose lecture or practical.');
    if (!subject) issues.push('Choose the subject.');
    if (!group) issues.push('Confirm the batch or leave it blank for all students.');
    rows.push({ subject, weekday, local_start: start, local_end: end, lecture_type: type, batch: group, room, issues });
  }
  return { rows, warning: omitted ? 'Some lines could not be imported. Compare the preview with the original and add missing classes manually.' : null };
}
export function matchSubject(label: string, courses: { code: string; name: string; id: string }[]) {
  const normalize = (value: string) => value.trim().toLowerCase().replace(/[\s_-]+/g, '');
  const candidate = normalize(label);
  const matches = courses.filter(course => candidate &&
    (normalize(course.code) === candidate || normalize(course.name) === candidate));
  return matches.length === 1 ? matches[0].id : '';
}
