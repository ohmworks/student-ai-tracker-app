import { z } from 'zod';
import { date, uuid } from './schemas';

export const clock = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
export const civil = z.string().refine(value => date.safeParse(value.slice(0, 10)).success &&
  value[10] === 'T' && clock.safeParse(value.slice(11)).success && value.length === 16);
export const taskKinds = ['assignment','project','practical','exam'] as const;
export const sessionKinds = ['study','revision','practice'] as const;
export const explanationModes = ['short','hints','steps'] as const;
export const documentKinds = ['timetable','notes','question'] as const;
export const uploadLimit = 3 * 1024 * 1024;
export const uploadPageLimit = 15;

const subject = { course_id: uuid };
const semester = { semester_id: uuid };
const title = z.string().trim().min(1).max(120);
const leadTime = z.number().int().min(0).max(10080).nullable();
const link = z.url({ protocol: /^https?$/ }).max(800).nullable();
const batch = z.string().trim().max(120);
export const extractedRow = z.object({
  subject: z.string().trim().max(160),
  weekday: z.number().int().min(1).max(7).nullable(),
  local_start: clock.nullable(), local_end: clock.nullable(),
  lecture_type: z.enum(['theory','practical']).nullable(),
  batch: batch.nullable(), room: batch.nullable(),
  issues: z.array(z.string().max(180)).max(6),
});
export type ExtractedRow = z.infer<typeof extractedRow>;
export const timetableExtraction = z.object({ rows: z.array(extractedRow).max(25), warning: z.string().max(500).nullable() });
export const noteExtraction = z.object({ pages: z.array(z.object({
  page: z.number().int().min(1).max(uploadPageLimit), text: z.string().trim().min(1).max(4200),
})).max(uploadPageLimit), warning: z.string().max(500).nullable() });

const activationRow = z.strictObject({
  ...subject, weekday: z.number().int().min(1).max(7),
  local_start: clock, local_end: clock, lecture_type: z.enum(['theory','practical']),
  batch, room: batch, teacher: z.string().max(240), periods: z.number().int().min(1).max(24),
  effective_on: date, cadence: z.union([z.literal(1),z.literal(2)]),
}).refine(row => row.local_start < row.local_end);
export const sessionRow = z.strictObject({
  ...subject, id: uuid.optional(), title, kind: z.enum(sessionKinds),
  start: civil, end: civil, assignment_id: uuid.nullable(), reminder_minutes: leadTime, done: z.boolean(),
}).refine(row => row.start < row.end);
export const studyMutation = z.discriminatedUnion('operation', [
  z.strictObject({ operation: z.literal('activate'), ...semester, document: uuid, rows: z.array(activationRow).min(1).max(25) }),
  z.strictObject({ operation: z.literal('task'), ...semester, ...subject, id: uuid.optional(), title,
    kind: z.enum(taskKinds), priority: z.number().int().min(1).max(3), effort_minutes: z.number().int().min(5).max(6000),
    status: z.enum(['todo','done']), due: civil.nullable(), keep_due: z.boolean().optional(), link, reminder_minutes: leadTime }),
  z.strictObject({ operation: z.literal('archive_task'), ...semester, ...subject, id: uuid }),
  z.strictObject({ operation: z.literal('sessions'), ...semester, rows: z.array(sessionRow).min(1).max(30) }),
  z.strictObject({ operation: z.literal('remove_session'), ...semester, ...subject, id: uuid }),
  z.strictObject({ operation: z.literal('topic'), ...semester, ...subject, id: uuid.optional(), title,
    progress: z.number().int().min(0).max(100), practice: z.string().max(2000) }),
  z.strictObject({ operation: z.literal('remove_topic'), ...semester, ...subject, id: uuid }),
]);
export const tutorQuestion = z.strictObject({
  ...subject, question: z.string().trim().min(1).max(3000), mode: z.enum(explanationModes),
  grounded: z.boolean(), image: uuid.nullable(),
});
const classroomCourse = z.string().regex(/^\d{1,40}$/);
export const classroomMappingLimit = 10;
export const classroomMutation = z.discriminatedUnion('operation', [
  z.strictObject({ operation: z.literal('connect') }),
  z.strictObject({ operation: z.literal('disconnect') }),
  z.strictObject({ operation: z.literal('refresh') }),
  // Page-load sync: runs only queued or stale work, without the manual refresh budget.
  z.strictObject({ operation: z.literal('sync') }),
  z.strictObject({ operation: z.literal('map'), external_course: classroomCourse, course_id: uuid.nullable() }),
  z.strictObject({ operation: z.literal('map_many'), mappings: z.array(z.strictObject({ external_course: classroomCourse,
    course_id: uuid })).min(1).max(classroomMappingLimit).refine(rows => new Set(rows.map(row => row.external_course)).size === rows.length) }),
]);
const endpoint = z.url({ protocol: /^https$/ }).max(2048).refine(value =>
  /^https:\/\/(fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|web\.push\.apple\.com|[a-z0-9-]+\.notify\.windows\.com)\//.test(value));
export const inboxMutation = z.discriminatedUnion('operation', [
  z.strictObject({ operation: z.literal('preferences'), attendance_time: clock.nullable(), quiet_start: clock.nullable(),
    quiet_end: clock.nullable() }).refine(row => !!row.quiet_start === !!row.quiet_end &&
      (!row.quiet_start || row.quiet_start !== row.quiet_end)),
  z.strictObject({ operation: z.literal('read'), id: uuid }),
  z.strictObject({ operation: z.literal('snooze'), id: uuid, minutes: z.number().int().min(5).max(1440) }),
  z.strictObject({ operation: z.literal('subscribe'), endpoint,
    public_key: z.string().regex(/^[\w-]{87}$/), auth_key: z.string().regex(/^[\w-]{22}$/) }),
  z.strictObject({ operation: z.literal('unsubscribe'), endpoint }),
]);
export type SessionDraft = z.infer<typeof sessionRow>;
export type StudyMutation = z.infer<typeof studyMutation>;
export type Task = {
  id: string; course_id: string; title: string; due_at: string | null; kind: typeof taskKinds[number];
  priority: number; effort_minutes: number; status: 'todo' | 'done'; link: string | null; reminder_minutes: number | null;
  external_work: string | null; due_override: boolean; external_due_at: string | null; submission_state: string | null;
};
export type StudySession = Omit<SessionDraft, 'id'|'start'|'end'> & { id: string; starts_at: string; ends_at: string };
export type Topic = { id: string; course_id: string; title: string; progress: number; practice: string };
export type Work = { tasks: Task[]; sessions: StudySession[]; topics: Topic[]; busy: { starts_at: string; ends_at: string }[] };
export type DocumentRecord = {
  id: string; filename: string; mime: string; state: 'queued'|'ready'|'failed'; pages: number;
  indexed_pages?: number; warning?: string; error_code: string | null; activated_at: string | null; extraction: z.infer<typeof timetableExtraction> | null;
};
export type SourceReference = { id: string; name: string; page: number };
export type TutorTurn = {
  id: string; question: string; answer: string | null; grounded: boolean; sources: SourceReference[]; state: 'pending'|'ready'|'failed';
};
export type ClassroomCourse = { id: string; name: string; section?: string; link?: string };
export type ClassroomImport = {
  id: string; course_id: string; external_course: string; title: string; due_at: string | null; status: 'todo'|'done';
  link: string | null; submission_state: string | null;
};
export type Classroom = {
  catalog: ClassroomCourse[]; mappings: { external_course: string; course_id: string }[];
  last_sync: string | null; next_poll?: string | null; sync_status: string; error_code: string | null;
  imported?: Record<string, number>; upcoming?: ClassroomImport[];
};
/** Suggests a subject for a Classroom course by code or name overlap; null when nothing is a clear match. */
export function matchClassroomCourse(course: { name: string; section?: string }, subjects: { id: string; code: string; name: string }[]) {
  const norm = (value: string) => value.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, ' ').trim();
  const words = (value: string) => new Set(norm(value).split(' ').filter(word => word.length > 2 &&
    !['and','the','for','lab','class','section','sem','semester','div'].includes(word)));
  const label = norm(course.name + ' ' + (course.section ?? ''));
  let best: { id: string; score: number } | null = null;
  let tied = false;
  for (const subject of subjects) {
    const code = norm(subject.code), name = norm(subject.name);
    let score = 0;
    if (name && (label === name || norm(course.name) === name)) score = 100;
    else if (code && (' ' + label + ' ').includes(' ' + code + ' ')) score = 90;
    else if (name.length > 3 && label.includes(name)) score = 80;
    else if (norm(course.name).length > 3 && name.includes(norm(course.name))) score = 70;
    else {
      const mine = words(subject.name), theirs = words(course.name);
      const shared = [...mine].filter(word => theirs.has(word)).length;
      if (shared && mine.size) score = Math.round(60 * shared / Math.max(mine.size, theirs.size));
    }
    if (score < 30) continue;
    if (!best || score > best.score) { best = { id: subject.id, score }; tied = false; }
    else if (score === best.score) tied = true;
  }
  return best && !tied ? best.id : null;
}
export type Inbox = {
  preferences: { attendance_time: string | null; quiet_start: string | null; quiet_end: string | null } | null;
  items: { id: string; category: 'task'|'study'|'attendance'; title: string; due_at: string; read_at: string | null }[];
  subscriptions: number;
};
