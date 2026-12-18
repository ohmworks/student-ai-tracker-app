begin;
alter table public.student_profiles
  add column college text check (length(btrim(college)) between 1 and 120),
  add column university text check (length(btrim(university)) between 1 and 120),
  add column course_branch text check (length(btrim(course_branch)) between 1 and 120),
  add column academic_year text check (length(btrim(academic_year)) between 1 and 120),
  add column enrollment_number text check (length(btrim(enrollment_number)) between 1 and 120),
  add column attendance_target_bps integer not null default 7500 check (attendance_target_bps between 1 and 10000),
  add column reminders_enabled boolean not null default false,
  add column active_semester_id uuid,
  add constraint own_active_semester foreign key (id,active_semester_id)
    references public.semesters(owner_id,id) on delete set null (active_semester_id);

revoke insert, update on public.student_profiles from authenticated;
grant insert(id,display_name,timezone), update(display_name,timezone,college,university,course_branch,
  academic_year,enrollment_number,attendance_target_bps,reminders_enabled)
  on public.student_profiles to authenticated;

create function private.account_profile_timestamp() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.updated_at := greatest(clock_timestamp(), old.updated_at + interval '1 microsecond');
  return new;
end $$;
revoke all on function private.account_profile_timestamp() from public,anon,authenticated;
create trigger zz_account_profile_timestamp before update on public.student_profiles
  for each row execute function private.account_profile_timestamp();

create table private.account_requests (
  owner_id uuid references auth.users(id) on delete cascade,
  route text not null,
  key uuid not null,
  payload_hash bytea not null,
  response jsonb,
  expires_at timestamptz not null default now() + interval '24 hours',
  primary key(owner_id,route,key)
);
create table private.account_limits (
  owner_id uuid references auth.users(id) on delete cascade,
  bucket text,
  minute timestamptz,
  hits integer not null,
  primary key(owner_id,bucket)
);
revoke all on private.account_requests, private.account_limits from public,anon,authenticated;

create function public.account_session_live() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists(select 1 from auth.sessions s
    where s.id=(auth.jwt()->>'session_id')::uuid and s.user_id=auth.uid()
      and (s.not_after is null or s.not_after>now()))
$$;
revoke all on function public.account_session_live() from public,anon,authenticated;
grant execute on function public.account_session_live() to authenticated;
do $$
declare t text;
begin
  foreach t in array array['student_profiles','semesters','courses','timetable_rules',
      'lecture_occurrences','attendance_records','assignments','academic_revisions'] loop
    execute format('create policy live_session on public.%I as restrictive for all to authenticated
      using ((select public.account_session_live())) with check ((select public.account_session_live()))',t);
  end loop;
end $$;

create function public.account_rate(bucket text) returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  student uuid := auth.uid();
  slot timestamptz := date_trunc('minute',now());
  cap integer;
  accepted integer;
begin
  if student is null or not public.account_session_live() then return false; end if;
  cap := case bucket when 'write' then 60 when 'sensitive' then 3 when 'export' then 3 end;
  if cap is null then return false; end if;
  insert into private.account_limits as l values(student,bucket,slot,1)
  on conflict on constraint account_limits_pkey do update
    set minute=excluded.minute, hits=case when l.minute=slot then l.hits+1 else 1 end
    where l.minute<>slot or l.hits<cap
  returning hits into accepted;
  return accepted is not null;
end $$;

create function public.account_write(operation text, request_key uuid, body jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  student uuid := auth.uid();
  previous private.account_requests;
  profile public.student_profiles;
  semester public.semesters;
  fields public.student_profiles;
  result jsonb;
  fingerprint bytea;
begin
  if student is null or not public.account_session_live() then raise insufficient_privilege; end if;
  if operation is null or operation not in ('profile','semester','active')
    or jsonb_typeof(body) is distinct from 'object' or octet_length(body::text)>4096 then
    raise invalid_parameter_value;
  end if;
  if body - (case operation when 'profile' then array['display_name','timezone','college','university','course_branch',
      'academic_year','enrollment_number','attendance_target_bps','reminders_enabled','expected_updated_at']
    when 'active' then array['semester_id'] else array['id','name','starts_on','ends_on'] end) <> '{}'::jsonb then
    raise invalid_parameter_value;
  end if;
  if not public.account_rate('write') then return jsonb_build_object('status',429); end if;
  delete from private.account_requests where owner_id=student and expires_at<=now();
  fingerprint := sha256(convert_to(body::text,'UTF8'));
  insert into private.account_requests(owner_id,route,key,payload_hash) values(student,operation,request_key,fingerprint)
    on conflict do nothing;
  select * into previous from private.account_requests
    where owner_id=student and route=operation and key=request_key for update;
  if previous.payload_hash<>fingerprint then return jsonb_build_object('status',409); end if;
  if previous.response is not null then return previous.response; end if;

  insert into public.student_profiles(id) values(student) on conflict do nothing;
  select * into profile from public.student_profiles where id=student for update;
  if operation='profile' then
    if body ? 'expected_updated_at' and profile.updated_at<>(body->>'expected_updated_at')::timestamptz then
      result := jsonb_build_object('status',409);
    else
      fields := jsonb_populate_record(profile,body - 'expected_updated_at');
      update public.student_profiles set display_name=fields.display_name,timezone=fields.timezone,
        college=fields.college,university=fields.university,course_branch=fields.course_branch,
        academic_year=fields.academic_year,enrollment_number=fields.enrollment_number,
        attendance_target_bps=fields.attendance_target_bps,reminders_enabled=fields.reminders_enabled
        where id=student returning * into profile;
      result := jsonb_build_object('status',200,'data',to_jsonb(profile));
    end if;
  elsif operation='active' then
    perform 1 from public.semesters where owner_id=student and id=(body->>'semester_id')::uuid and archived_at is null for share;
    if not found then
      result := jsonb_build_object('status',404);
    else
      update public.student_profiles set active_semester_id=(body->>'semester_id')::uuid where id=student returning * into profile;
      result := jsonb_build_object('status',200,'data',to_jsonb(profile));
    end if;
  else
    insert into public.semesters(id,owner_id,name,starts_on,ends_on)
      values((body->>'id')::uuid,student,body->>'name',(body->>'starts_on')::date,(body->>'ends_on')::date)
      on conflict do nothing returning * into semester;
    if semester.id is null then
      result := jsonb_build_object('status',409);
    else
      result := jsonb_build_object('status',201,'data',to_jsonb(semester)-'owner_id');
    end if;
  end if;
  update private.account_requests set response=result where owner_id=student and route=operation and key=request_key;
  return result;
end $$;
revoke all on function public.account_rate(text), public.account_write(text,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.account_rate(text), public.account_write(text,uuid,jsonb) to authenticated;
create function public.account_export() returns jsonb
language sql stable security invoker set search_path = '' as $$
  select jsonb_build_object(
    'format_version',1,'exported_at',now(),
    'profile',(select to_jsonb(p) from public.student_profiles p where p.id=auth.uid()),
    'semesters', coalesce((select jsonb_agg(to_jsonb(r) - 'owner_id' order by r.id) from public.semesters r where r.owner_id=auth.uid()),'[]'::jsonb),
    'courses', coalesce((select jsonb_agg(to_jsonb(r) - 'owner_id' order by r.id) from public.courses r where r.owner_id=auth.uid()),'[]'::jsonb),
    'timetable_rules', coalesce((select jsonb_agg(to_jsonb(r) - 'owner_id' order by r.id) from public.timetable_rules r where r.owner_id=auth.uid()),'[]'::jsonb),
    'lecture_occurrences', coalesce((select jsonb_agg(to_jsonb(r) - 'owner_id' order by r.id) from public.lecture_occurrences r where r.owner_id=auth.uid()),'[]'::jsonb),
    'attendance_records', coalesce((select jsonb_agg(to_jsonb(r) - 'owner_id' order by r.id) from public.attendance_records r where r.owner_id=auth.uid()),'[]'::jsonb),
    'assignments', coalesce((select jsonb_agg(to_jsonb(r) - 'owner_id' order by r.id) from public.assignments r where r.owner_id=auth.uid()),'[]'::jsonb),
    'academic_revisions', coalesce((select jsonb_agg(to_jsonb(r) || jsonb_build_object('id',r.id::text) order by r.id) from public.academic_revisions r where r.owner_id=auth.uid()),'[]'::jsonb)
  ) where public.account_session_live()
$$;
revoke all on function public.account_export() from public,anon,authenticated;
grant execute on function public.account_export() to authenticated;
commit;
