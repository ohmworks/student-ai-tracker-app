
import { z } from 'zod';
import { date, uuid } from './schemas';

const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const reason = z.string().trim().min(1).max(500);
const version = z.number().int().positive().max(2147483647);
const semester = { semester_id: uuid };
const localTimes = { local_start: time, local_end: time };
const classDetails = {
  ...semester, ...localTimes,
  course_id: uuid,
  lecture_type: z.enum(['theory', 'practical']),
  batch: z.string().trim().max(120),
  room: z.string().trim().max(120),
  teacher: z.string().trim().max(240),
  periods: z.number().int().min(1).max(24),
};
export const outcomes = ['present', 'absent', 'cancelled', 'unrecorded', 'held_unknown'] as const;
export const scheduleMutation = z.discriminatedUnion('operation', [
  z.strictObject({ operation: z.literal('rule'), ...classDetails, rule_id: uuid.optional(), effective_on: date,
    weekday: z.number().int().min(1).max(7), cadence: z.union([z.literal(1), z.literal(2)]) }),
  z.strictObject({ operation: z.literal('retire'), ...semester, rule_id: uuid, effective_on: date }),
  z.strictObject({ operation: z.literal('extra'), ...classDetails, date }),
  z.strictObject({ operation: z.literal('reschedule'), ...semester, ...localTimes, date, lecture_id: uuid, version, reason }),
  z.strictObject({ operation: z.literal('mark'), ...semester,
    entries: z.array(z.strictObject({ lecture_id: uuid, version, outcome: z.enum(outcomes), reason })).min(1).max(100) }),
]).refine(input => !('local_start' in input) || input.local_start < input.local_end, 'End time must follow start time');
export type ScheduleMutation = z.infer<typeof scheduleMutation>;
export type Outcome = typeof outcomes[number];
