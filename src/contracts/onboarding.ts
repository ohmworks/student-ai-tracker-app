import { z } from 'zod';
import { date, instant, timezone, uuid } from './schemas.ts';
const text = z.string().max(120);
const weekdays = z.array(z.number().int().min(1).max(7)).max(7);
export const draftPayload = z.strictObject({
  semester: z.strictObject({ name: text, academic_year: text, starts_on: text, ends_on: text, timezone: text,
    working_weekdays: weekdays, institution: text, program: text }),
  identity: z.strictObject({ branch: text, section: text, lab_batch: text, student_identifier: text }),
  exceptions: z.array(z.strictObject({ id: uuid, name: text, starts_on: text, ends_on: text,
    category: z.enum(['holiday','break','exam','non_teaching','working_day']), teaching_suspended: z.boolean(),
    course_id: z.union([uuid,z.literal('')]), batch: text, weekdays })).max(100),
  courses: z.array(z.strictObject({ id: uuid, name: text, code: z.string().max(30),
    delivery_type: z.enum(['theory','practical','combined']), credits: z.string().max(10), instructor: z.string().max(240),
    threshold_bps: z.number().int().min(1).max(10000), separate_attendance: z.boolean() })).max(100),
  policy: z.strictObject({ default_threshold_bps: z.number().int().min(1).max(10000), counting_unit: z.enum(['session','period']),
    excused_handling: z.enum(['exclude','absence']) }),
  balances: z.array(z.strictObject({ id: uuid, course_id: z.union([uuid,z.literal('')]), category: z.enum(['combined','theory','practical']),
    conducted: z.string().max(10), attended: z.string().max(10), excused: z.string().max(10), cutoff_on: text, source: z.string().max(500) })).max(200),
});
export type OnboardingPayload = z.infer<typeof draftPayload>;
export const draftSave = z.strictObject({ id: uuid, semester_id: uuid.nullable(), step: z.number().int().min(1).max(7),
  semester_updated_at: instant.nullable().optional(), payload: draftPayload, expected_version: z.number().int().nonnegative(), discard: z.boolean().optional() });
export const draftResponse = z.object({ id: uuid, semester_id: uuid.nullable(), step: z.number().int(), payload: draftPayload,
  base_semester_updated_at: instant.nullable().optional(), version: z.number().int(), status: z.enum(['draft','discarded','completed']), updated_at: z.string() });
export type OnboardingDraft = z.infer<typeof draftResponse>;
export function emptyOnboarding(zone: string, threshold: number): OnboardingPayload {
  return { semester: { name:'',academic_year:'',starts_on:'',ends_on:'',timezone:zone,working_weekdays:[1,2,3,4,5],institution:'',program:'' },
    identity:{branch:'',section:'',lab_batch:'',student_identifier:''}, exceptions:[], courses:[],
    policy:{default_threshold_bps:threshold,counting_unit:'session',excused_handling:'absence'}, balances:[] };
}
/** The same review validation runs at step transitions and on the review screen. */
export function onboardingIssues(p: OnboardingPayload, step?: number) {
  const issues: { step: number; field: string; message: string }[]=[];
  const add=(s:number,field:string,message:string)=>{if(step===undefined || step===s) issues.push({step:s,field,message});};
  const inSemester=(start:string,end:string)=> date.safeParse(start).success && date.safeParse(end).success && start<=end && start>=p.semester.starts_on && end<=p.semester.ends_on;
  if(!p.semester.name.trim()) add(1,'name','Enter a semester name.');
  if(!p.semester.academic_year.trim()) add(1,'academic_year','Enter an academic year, such as 2026–27.');
  if(!date.safeParse(p.semester.starts_on).success || !date.safeParse(p.semester.ends_on).success || p.semester.starts_on>p.semester.ends_on) add(1,'dates','Enter valid teaching dates with the end on or after the start.');
  if(!timezone.safeParse(p.semester.timezone).success) add(1,'timezone','Use a valid timezone, such as Asia/Kolkata.');
  if(!p.semester.working_weekdays.length || new Set(p.semester.working_weekdays).size!==p.semester.working_weekdays.length) add(1,'weekdays','Select at least one working weekday without duplicates.');
  const courseIds=new Set(p.courses.map(c=>c.id));
  for(const e of p.exceptions) {
    if(!e.name.trim() || !inSemester(e.starts_on,e.ends_on)) add(2,e.id,'Give each exception a name and dates inside the semester.');
    if(e.course_id && !courseIds.has(e.course_id)) add(2,e.id,'Select a course that is included in this draft.');
    if(e.category==='working_day' && e.teaching_suspended) add(2,e.id,'An exceptional working day must allow teaching.');
  }
  if(!p.courses.length) add(4,'courses','Add at least one course.');
  const codes=new Set<string>();
  for(const c of p.courses) {
    if(!c.name.trim() || !c.code.trim()) add(4,c.id,'Each course needs a name and code.');
    if(codes.has(c.code.trim())) add(4,c.id,'Course codes must be unique within this semester (case-sensitive).');
    codes.add(c.code.trim());
    if(c.separate_attendance && c.delivery_type!=='combined') add(4,c.id,'Separate tracking requires a combined theory and practical course.');
    if(c.credits!=='' && (!/^\d+(\.\d{1,2})?$/.test(c.credits) || Number(c.credits)>100)) add(4,c.id,'Credits must be between 0 and 100 with at most two decimals.');
  }
  const scopes=new Set<string>();
  for(const b of p.balances) {
    const c=p.courses.find(c=>c.id===b.course_id); const scope=b.course_id+':'+b.category;
    if(!c || (c.separate_attendance ? b.category==='combined' : b.category!=='combined')) add(6,b.id,'Choose a course and a category that matches its tracking settings.');
    if(scopes.has(scope)) add(6,b.id,'Only one opening balance is allowed per course and attendance category.'); scopes.add(scope);
    if(!inSemester(b.cutoff_on,b.cutoff_on)) add(6,b.id,'Choose a cutoff date inside the semester.');
    const counts=[b.conducted,b.attended,b.excused];
    if(counts.some(n=>!/^\d+$/.test(n) || Number(n)>1000000) || Number(b.attended)+Number(b.excused)>Number(b.conducted)) add(6,b.id,'Use whole nonnegative counts; attended plus excused cannot exceed conducted.');
  }
  return issues;
}


export const finishRequest=z.strictObject({id:uuid,expected_version:z.number().int().positive(),set_active:z.boolean()});
export const finishResponse=z.object({semester_id:uuid,completed:z.literal(true)});
export const onboardingContext=z.object({semester_updated_at:instant,payload:draftPayload});
