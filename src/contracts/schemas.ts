import { z } from 'zod';

export const uuid = z.uuid();
export const date = z.iso.date();
export const instant = z.iso.datetime({ offset: true });
export const timezone = z.string().max(100).refine(value => { try { new Intl.DateTimeFormat('en', { timeZone: value }); return !/^[+-]/.test(value); } catch { return false; } }, 'Use an IANA timezone');
const name = z.string().trim().min(1).max(120);
const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
export const profilePatch = z.strictObject({
  display_name: name.optional(), timezone: timezone.optional(), college: name.optional(), university: name.optional(),
  course_branch: name.optional(), academic_year: name.optional(), enrollment_number: name.nullable().optional(),
  attendance_target_bps: z.number().int().min(1).max(10000).optional(), reminders_enabled: z.boolean().optional(),
  expected_updated_at: instant.optional(),
}).refine(value => Object.keys(value).some(key => key !== 'expected_updated_at'), 'Provide a profile field to update');
export const semesterCreate = z.strictObject({ id: uuid, name, starts_on: date, ends_on: date }).refine(v => v.ends_on >= v.starts_on, 'Invalid date range');
export const courseCreate = z.strictObject({ id: uuid, semester_id: uuid, name, code: z.string().trim().min(1).max(30), threshold_bps: z.number().int().min(1).max(10000).default(7500) });
export const timetableCreate = z.strictObject({ id: uuid, course_id: uuid, weekday: z.number().int().min(1).max(7), local_start: time, local_end: time, timezone, valid_from: date, valid_until: date }).refine(v => v.local_end > v.local_start && v.valid_until >= v.valid_from, 'Use a same-day class and valid date range');
export const lectureCreate = z.strictObject({ id: uuid, course_id: uuid, starts_at: instant, ends_at: instant, academic_date: date, timezone, timetable_rule_id: uuid.optional() }).refine(v => Date.parse(v.ends_at) > Date.parse(v.starts_at));
export const lectureTransition = z.strictObject({ status: z.enum(['planned', 'held', 'cancelled', 'rescheduled', 'unknown']), reason: z.string().trim().min(1).max(500), expected_version: z.number().int().positive(), replacement_id: uuid.optional() });
export const attendancePut = z.strictObject({ status: z.enum(['present', 'absent', 'unknown']), reason: z.string().trim().min(1).max(500), expected_version: z.number().int().nonnegative() });
export const assignmentCreate = z.strictObject({ id: uuid, course_id: uuid, title: name, due_at: instant.nullable(), status: z.enum(['todo', 'done']).default('todo') });
export const listQuery = z.strictObject({ limit: z.coerce.number().int().min(1).max(100).default(25), cursor: z.string().max(512).optional(), course_id: uuid.optional(), semester_id: uuid.optional() });
export const extractionResult = z.strictObject({ rows: z.array(z.strictObject({ course_label: name, weekday: z.number().int().min(1).max(7), local_start: time, local_end: time, confidence: z.number().min(0).max(1), source_page: z.number().int().positive() })).max(200) });
export type SemesterCreate = z.infer<typeof semesterCreate>;
export type CourseCreate = z.infer<typeof courseCreate>;
export type ExtractionResult = z.infer<typeof extractionResult>;
export const errorCodes = ['UNAUTHENTICATED', 'PERMISSION_DENIED', 'VALIDATION_ERROR', 'RESOURCE_NOT_FOUND', 'RESOURCE_CONFLICT', 'RATE_LIMITED', 'EXTERNAL_SERVICE_UNAVAILABLE', 'PROCESSING_FAILED', 'INTERNAL_ERROR'] as const;
export const errorEnvelope = z.strictObject({ error: z.strictObject({ code: z.enum(errorCodes), message: z.string(), details: z.unknown().nullable() }), meta: z.strictObject({ requestId: uuid }) });
export const successEnvelope = <T extends z.ZodType>(schema: T) => z.strictObject({ data: schema, meta: z.strictObject({ requestId: uuid, nextCursor: z.string().nullable().optional() }) });
