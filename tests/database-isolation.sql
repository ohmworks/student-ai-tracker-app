-- Run only in a disposable Supabase database, after the migration:
-- psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f tests/database-isolation.sql
-- This script rolls back every fixture. A raised assertion aborts the run.
begin;
insert into auth.users(id) values ('10000000-0000-4000-8000-000000000001'),('10000000-0000-4000-8000-000000000002');
insert into auth.sessions(id,user_id) values
 ('90000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000001'),
 ('90000000-0000-4000-8000-000000000002','10000000-0000-4000-8000-000000000002');
insert into public.student_profiles(id) select id from auth.users where id in ('10000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000002');
set local role authenticated;
select set_config('request.jwt.claim.sub','10000000-0000-4000-8000-000000000001',true);
select set_config('request.jwt.claims','{"sub":"10000000-0000-4000-8000-000000000001","session_id":"90000000-0000-4000-8000-000000000001"}',true);
insert into public.semesters(id,name,starts_on,ends_on) values ('20000000-0000-4000-8000-000000000001','A','2020-01-01','2020-12-31');
insert into public.courses(id,semester_id,name,code) values ('30000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000001','A','A');
-- Fixture writes exercise table constraints as the migration owner.
reset role;
insert into public.lecture_occurrences(id,course_id,academic_date,timezone,starts_at,ends_at,status) values ('40000000-0000-4000-8000-000000000001','30000000-0000-4000-8000-000000000001','2020-02-03','Asia/Kolkata','2020-02-03T04:00:00Z','2020-02-03T05:00:00Z','held');
insert into public.attendance_records(lecture_id,status,correction_reason) values ('40000000-0000-4000-8000-000000000001','present','Initial confirmation');
set local role authenticated;
update public.student_profiles set timezone='UTC' where id=auth.uid();
do $$ begin
  if (select count(*) from public.academic_revisions) <> 4 then raise exception 'Audit missing'; end if;
  begin
    delete from public.courses;
    raise exception 'Hard deletion allowed';
  exception when insufficient_privilege then null; end;
  begin
    update public.semesters set ends_on='2019-12-31';
    raise exception 'Invalid semester edit accepted';
  exception when check_violation then null; end;
end $$;
reset role;
do $$ begin
  begin
    insert into public.attendance_records(lecture_id,status,correction_reason) values ('40000000-0000-4000-8000-000000000001','absent','Duplicate');
    raise exception 'Duplicate attendance accepted';
  exception when unique_violation then null; end;
end $$;
update public.attendance_records set status='unknown',correction_reason='Historical correction' where lecture_id='40000000-0000-4000-8000-000000000001' and version=1;
set local role authenticated;
do $$ begin
  if not exists(select 1 from public.attendance_records where status='unknown' and version=2) then raise exception 'Versioned correction failed'; end if;
  if (select count(*) from public.academic_revisions) <> 5 then raise exception 'Correction audit missing'; end if;
end $$;
select set_config('request.jwt.claim.sub','10000000-0000-4000-8000-000000000002',true);
select set_config('request.jwt.claims','{"sub":"10000000-0000-4000-8000-000000000002","session_id":"90000000-0000-4000-8000-000000000002"}',true);
do $$ declare changed integer; begin
  if exists(select 1 from public.semesters) or exists(select 1 from public.attendance_records) or exists(select 1 from public.academic_revisions) then raise exception 'Cross-owner read'; end if;
  update public.courses set name='Stolen' where id='30000000-0000-4000-8000-000000000001';
  get diagnostics changed=row_count;
  if changed <> 0 then raise exception 'Cross-owner update'; end if;
  begin
    insert into public.semesters(owner_id,name,starts_on,ends_on) values ('10000000-0000-4000-8000-000000000001','Spoof','2020-01-01','2020-12-31');
    raise exception 'Spoofed ownership accepted';
  exception when insufficient_privilege then null; end;
  begin
    insert into public.courses(semester_id,name,code) values ('20000000-0000-4000-8000-000000000001','Cross-owner','B');
    raise exception 'Cross-owner parent accepted';
  exception when foreign_key_violation then null; end;
end $$;
insert into public.semesters(id,name,starts_on,ends_on) values ('20000000-0000-4000-8000-000000000002','B','2020-01-01','2020-12-31');
insert into public.courses(id,semester_id,name,code) values ('30000000-0000-4000-8000-000000000002','20000000-0000-4000-8000-000000000002','B','B'),('30000000-0000-4000-8000-000000000003','20000000-0000-4000-8000-000000000002','C','C');
reset role;
insert into public.timetable_rules(id,course_id,weekday,local_start,local_end,timezone,valid_from,valid_until) values ('50000000-0000-4000-8000-000000000002','30000000-0000-4000-8000-000000000002',1,'09:30','10:30','Asia/Kolkata','2020-01-01','2020-12-31');
do $$ begin
  begin
    insert into public.lecture_occurrences(course_id,timetable_rule_id,academic_date,timezone,starts_at,ends_at) values ('30000000-0000-4000-8000-000000000003','50000000-0000-4000-8000-000000000002','2020-02-03','Asia/Kolkata','2020-02-03T04:00:00Z','2020-02-03T05:00:00Z');
    raise exception 'Wrong-course rule accepted';
  exception when foreign_key_violation or check_violation then null; end;
  begin
    insert into public.lecture_occurrences(course_id,academic_date,timezone,starts_at,ends_at) values ('30000000-0000-4000-8000-000000000002','2021-02-03','Asia/Kolkata','2021-02-03T04:00:00Z','2021-02-03T05:00:00Z');
    raise exception 'Out-of-semester lecture accepted';
  exception when check_violation then null; end;
end $$;
insert into public.lecture_occurrences(id,course_id,academic_date,timezone,starts_at,ends_at) values ('40000000-0000-4000-8000-000000000002','30000000-0000-4000-8000-000000000002','2020-02-03','Asia/Kolkata','2020-02-03T04:00:00Z','2020-02-03T05:00:00Z');
set constraints all immediate;
do $$ begin
  begin
    insert into public.attendance_records(lecture_id,status,correction_reason) values ('40000000-0000-4000-8000-000000000002','absent','Not held');
    raise exception 'Unheld attendance accepted';
  exception when foreign_key_violation then null; end;
end $$;
set local role anon;
select set_config('request.jwt.claim.sub','',true);
do $$ begin
  begin perform * from public.semesters; raise exception 'Anonymous read accepted';
  exception when insufficient_privilege then null; end;
end $$;
rollback;
