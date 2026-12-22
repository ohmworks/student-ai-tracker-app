import { z } from 'zod';
import { date, instant, uuid, timezone } from './schemas';

export const profileResponse = z.object({
  id: uuid, display_name: z.string(), timezone, created_at: instant, updated_at: instant,
  college: z.string().nullable(), university: z.string().nullable(), course_branch: z.string().nullable(),
  academic_year: z.string().nullable(), enrollment_number: z.string().nullable(),
  attendance_target_bps: z.number().int().min(1).max(10000), reminders_enabled: z.boolean(), active_semester_id: uuid.nullable(),
  username: z.string().nullable().optional(),
});
export const semesterResponse = z.object({
  id: uuid, name: z.string(), starts_on: date, ends_on: date,
  archived_at: instant.nullable(), created_at: instant, updated_at: instant,
  academic_year: z.string().nullable().optional(), timezone: timezone.nullable().optional(),
  working_weekdays: z.array(z.number()).nullable().optional(), institution: z.string().nullable().optional(),
  program: z.string().nullable().optional(), branch: z.string().nullable().optional(), section: z.string().nullable().optional(),
  lab_batch: z.string().nullable().optional(), student_identifier: z.string().nullable().optional(), onboarding_completed_at: instant.nullable().optional(),
});
export const activeSemester = z.strictObject({ semester_id: uuid });
export const deletionCode = z.strictObject({ confirmation: z.literal('DELETE'), code: z.string().regex(/^\d{6,10}$/) });
export const emptyBody = z.strictObject({});
export const deletionChallengeResponse = z.object({ sent: z.literal(true) });
export const deletionResponse = z.object({ deleted: z.literal(true) });
export const exportResponse = z.object({
  format_version: z.literal(1), exported_at: instant, profile: profileResponse.nullable(), semesters: z.array(semesterResponse),
  attendance_policies: z.array(z.record(z.string(), z.unknown())),
  academic_exceptions: z.array(z.record(z.string(), z.unknown())),
  opening_attendance_balances: z.array(z.record(z.string(), z.unknown())),
  onboarding_drafts: z.array(z.record(z.string(), z.unknown())),
  courses: z.array(z.record(z.string(), z.unknown())), timetable_rules: z.array(z.record(z.string(), z.unknown())),
  lecture_occurrences: z.array(z.record(z.string(), z.unknown())), attendance_records: z.array(z.record(z.string(), z.unknown())),
  block_b: z.record(z.string(), z.unknown()).optional(),
  assignments: z.array(z.record(z.string(), z.unknown())), academic_revisions: z.array(z.record(z.string(), z.unknown())),
});

export const resetConfirmation = z.strictObject({ confirmation: z.literal('RESET') });
export const resetResponse = z.object({ reset: z.literal(true), removed: z.record(z.string(), z.number().int().min(0)) });
