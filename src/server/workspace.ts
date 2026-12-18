
import 'server-only';
import { cache } from 'react';
import { authenticatedStudent } from './auth';
import { uuid } from '../contracts/schemas';
import { calculateScope, type CountedClass, type ScopeSummary } from '../domain/semester-attendance';
import type { AttendanceCategory } from '../domain/attendance';
import type { Tables } from '../types/database.generated';

export type Lecture = Tables<'lecture_occurrences'> & {
  attendance: 'present' | 'absent' | 'unknown' | undefined;
};
export type Course = Tables<'courses'>;
export type Semester = Tables<'semesters'>;
export type Rule = Tables<'timetable_rules'>;
export type Subject = { course: Course; scopes: ScopeSummary[] };

function check<T>(result: { data: T | null; error: unknown }): T {
  if (result.error || result.data===null) throw result.error ?? new Error('Workspace query returned no data.');
  return result.data;
}
async function paginate<T>(page: (from: number, through: number) => PromiseLike<{ data: T[] | null; error: unknown }>) {
  const rows: T[] = [];
  const size = 500;
  for (let from=0;;from+=size) {
    const batch = check(await page(from, from+size-1));
    rows.push(...batch);
    if (batch.length<size) return rows;
  }
}

export const getStudent = cache(authenticatedStudent);
export const getWorkspaceIndex = cache(async () => {
  const student = await getStudent();
  if (!student) return null;
  const profileQuery = student.db.from('student_profiles').select('display_name,active_semester_id,timezone,reminders_enabled').eq('id',student.userId).maybeSingle();
  const [profile, rawSemesters] = await Promise.all([
    profileQuery,
    paginate((from, to) => student.db.from('semesters').select('*').eq('owner_id',student.userId)
      .is('archived_at',null).order('starts_on',{ ascending: false }).order('id').range(from,to)),
  ]);
  if (profile.error) throw profile.error;
  const semesters = Array.isArray(rawSemesters) ? rawSemesters : [];
  return { student, profile: profile.data, semesters };
});

export function localDate(instant: string, zone: string) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(new Date(instant));
}

export async function getWorkspace(requested?: string, includeRules = false) {
  const index = await getWorkspaceIndex();
  if (!index) return null;
  const { student: { db, userId }, profile, semesters } = index;
  const query = uuid.safeParse(requested);
  const id = query.success ? query.data : profile?.active_semester_id ?? semesters[0]?.id;
  const semester = semesters.find(item => item.id===id);
  if (!semester) return { ...index, semester: null };
  const zone = semester.timezone ?? profile?.timezone ?? 'Asia/Kolkata';
  const now = new Date().toISOString();
  const today = localDate(now, zone);
  const courses = check(await db.from('courses').select('*').eq('owner_id',userId).eq('semester_id',semester.id).is('archived_at',null).order('name'));
  const ids = courses.map(row => row.id);
  let scheduleReady = true;
  const [rawLectures, policies, balances, deadlines, rules, exceptions] = ids.length && semester.onboarding_completed_at
    ? await Promise.all([
      paginate((from, to) => db.from('lecture_occurrences').select('*, attendance_records(status)').eq('owner_id',userId)
        .in('course_id',ids).eq('schedule_suppressed',false).order('starts_at').order('id').range(from,to)).catch(error => {
          if (error?.code!=='42703' || !String(error.message).includes('schedule_suppressed')) throw error;
          scheduleReady=false;
          return [];
        }),
      paginate((from, to) => db.from('attendance_policies').select('*').eq('owner_id',userId).in('course_id',ids)
        .order('effective_from').order('id').range(from,to)),
      paginate((from, to) => db.from('opening_attendance_balances').select('*').eq('owner_id',userId).in('course_id',ids).order('id').range(from,to)),
      db.from('assignments').select('*').eq('owner_id',userId).in('course_id',ids).is('archived_at',null)
        .eq('status','todo').gte('due_at',now).order('due_at').limit(5).then(check),
      includeRules ? paginate((from, to) => db.from('timetable_rules').select('*').eq('owner_id',userId).in('course_id',ids)
        .is('retired_at',null).order('weekday').order('local_start').order('id').range(from,to)) : [],
      includeRules ? db.from('academic_exceptions').select('*').eq('owner_id',userId).eq('semester_id',semester.id)
        .is('archived_at',null).order('starts_on').then(check) : [],
    ]) : [[], [], [], [], [], []];
  const lectures: Lecture[] = [...new Map(rawLectures.map(lecture => [lecture.id,lecture])).values()].map(lecture => {
    const value = lecture.attendance_records?.[0]?.status;
    return { ...lecture, attendance: value==='present' || value==='absent' || value==='unknown' ? value : undefined };
  });
  const subjects: Subject[] = courses.map(course => {
    const classes = lectures.filter(item => item.course_id===course.id);
    const counted = classes.flatMap((lecture): CountedClass[] => {
      const { policy_id, attendance_category, periods, status } = lecture;
      if (!policy_id || !periods || (attendance_category!=='combined' && attendance_category!=='theory' && attendance_category!=='practical')) return [];
      if (status!=='planned' && status!=='held' && status!=='cancelled' && status!=='rescheduled' && status!=='unknown') return [];
      return [{ id: lecture.id, policyId: policy_id, academicDate: lecture.academic_date, category: attendance_category,
        startsAt: lecture.starts_at, periods, status, attendance: lecture.attendance }];
    });
    const applicable = policies.filter(policy => policy.course_id===course.id).map(policy => ({
      id: policy.id, unit: policy.counting_unit==='period' ? 'period' as const : 'session' as const,
      excused: policy.excused_handling==='absence' ? 'absence' as const : 'exclude' as const, separate: policy.separate_attendance,
    }));
    const categories: AttendanceCategory[] = course.separate_attendance ? ['theory','practical'] : ['combined'];
    return { course, scopes: categories.map(category => {
      const balance = balances.find(row => row.course_id===course.id && row.category===category);
      return calculateScope({
        category, policies: applicable, classes: counted, thresholdBps: course.threshold_bps,
        opening: balance ? { policyId: balance.policy_id, cutoff: balance.cutoff_on, conducted: balance.conducted,
          attended: balance.attended, excused: balance.excused } : null,
        legacyCount: classes.filter(row => !row.policy_id && !['cancelled','rescheduled'].includes(row.status) &&
          (!balance || row.academic_date>balance.cutoff_on)).length,
        today, now,
      });
    }) };
  });
  return { ...index, semester, zone, now, today, courses, rules, lectures, subjects, deadlines, exceptions, scheduleReady };
}
