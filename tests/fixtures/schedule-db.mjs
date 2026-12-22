
import { PGlite } from '@electric-sql/pglite';
import { readdir, readFile } from 'node:fs/promises';

export const owner = '16000000-0000-4000-8000-000000000001';
export const other = '16000000-0000-4000-8000-000000000002';
export const semester = '26000000-0000-4000-8000-000000000001';
export const secondSemester = '26000000-0000-4000-8000-000000000002';
export const computing = '36000000-0000-4000-8000-000000000001';
export const statistics = '36000000-0000-4000-8000-000000000002';
export const otherCourse = '36000000-0000-4000-8000-000000000003';
export const sessionFor = actor => actor.replace(/^16/, '96');

export function academicDate(offset = 0) {
  const today = new Intl.DateTimeFormat('en-CA', { timeZone:'Asia/Kolkata', year:'numeric',month:'2-digit',day:'2-digit' }).format(new Date());
  const day = new Date(today+'T12:00:00Z');
  day.setUTCDate(day.getUTCDate()+offset);
  return day.toISOString().slice(0,10);
}
export const weekday = date => (new Date(date+'T12:00:00Z').getUTCDay()+6)%7+1;

export async function migrate(db, through = 6) {
  const folder = new URL('../../supabase/migrations/',import.meta.url);
  for (const name of (await readdir(folder)).filter(name=>name.endsWith('.sql')).sort().slice(0,through)) {
    await db.exec(await readFile(new URL(name,folder),'utf8'));
  }
}

export async function createDatabase() {
  const db = new PGlite();
  await db.exec(`
    create role anon nologin;
    create role authenticated nologin;
    create schema auth;
    create table auth.users(id uuid primary key, email text unique, raw_user_meta_data jsonb, created_at timestamptz default now());
    create table auth.sessions(id uuid primary key, user_id uuid references auth.users(id) on delete cascade, not_after timestamptz);
    create function auth.jwt() returns jsonb language sql stable as
      $$ select nullif(current_setting('request.jwt.claims',true),'')::jsonb $$;
    create function auth.uid() returns uuid language sql stable as
      $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
    grant usage on schema auth,public to anon,authenticated;
  `);
  return db;
}

export async function seedSchedule(db) {
  await db.exec(`
    insert into auth.users(id) values ('${owner}'),('${other}');
    insert into auth.sessions(id,user_id) values ('${sessionFor(owner)}','${owner}'),('${sessionFor(other)}','${other}');
    insert into public.student_profiles(id,display_name) values ('${owner}','Avery Shah'),('${other}','Second account');
    insert into public.semesters(id,owner_id,name,starts_on,ends_on,timezone,working_weekdays,academic_year,onboarding_completed_at) values
    ('${semester}','${owner}','Semester 3 · Computing','${academicDate(-28)}','${academicDate(45)}','Asia/Kolkata',array[1,2,3,4,5,6,7],'2026–27',now()),
    ('${secondSemester}','${other}','Private semester','${academicDate(-28)}','${academicDate(45)}','Asia/Kolkata',array[1,2,3,4,5,6,7],'2026–27',now());
    update public.student_profiles set active_semester_id=case when id='${owner}' then '${semester}'::uuid else '${secondSemester}'::uuid end;
    insert into public.courses(id,owner_id,semester_id,name,code,delivery_type,separate_attendance) values
      ('${computing}','${owner}','${semester}','Data Structures','CS301','combined',true),
      ('${statistics}','${owner}','${semester}','Applied Statistics','ST302','theory',false),
      ('${otherCourse}','${other}','${secondSemester}','Private subject','PV001','theory',false);
    insert into public.attendance_policies(owner_id,course_id,revision,effective_from,counting_unit,excused_handling,separate_attendance,threshold_bps)
      select owner_id,id,1,'${academicDate(-28)}',case when owner_id='${owner}' then 'period' else 'session' end,
        'exclude',separate_attendance,7500 from public.courses;
    insert into public.opening_attendance_balances(owner_id,course_id,policy_id,category,cutoff_on,conducted,attended,excused,correction_reason)
      select owner_id,course_id,id,'theory','${academicDate(-7)}',12,9,0,'Registrar records'
      from public.attendance_policies where course_id='${computing}';
  `);
}

export async function identity(db, actor) {
  await db.exec('set role authenticated');
  await db.query("select set_config('request.jwt.claim.sub',$1,false),set_config('request.jwt.claims',$2,false)",
    [actor,JSON.stringify({sub:actor,session_id:sessionFor(actor)})]);
}

export async function rpc(db, name, body, key=crypto.randomUUID()) {
  return (await db.query('select public.'+name+'($1::uuid,$2::jsonb) as result',[key,JSON.stringify(body)])).rows[0].result;
}

export function extra(date, values={}) {
  return { operation:'extra',semester_id:semester,course_id:computing,date,local_start:'09:00',local_end:'10:30',
    lecture_type:'theory',periods:2,room:'B-204',batch:'',teacher:'Dr. Rao',...values };
}
export function weekly(date, values={}) {
  return { operation:'rule',semester_id:semester,course_id:computing,effective_on:date,weekday:weekday(date),
    local_start:'09:00',local_end:'10:30',lecture_type:'theory',periods:2,room:'B-204',batch:'B2',teacher:'Dr. Rao',cadence:1,...values };
}
