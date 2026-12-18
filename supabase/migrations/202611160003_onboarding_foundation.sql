begin;
-- Existing dates and timezone-dependent history are deliberately not backfilled.
alter table public.semesters
  add column academic_year text check (length(btrim(academic_year)) between 1 and 120),
  add column timezone text,
  add column working_weekdays smallint[],
  add column institution text check (length(institution)<=120),
  add column program text check (length(program)<=120),
  add column branch text check (length(branch)<=120),
  add column section text check (length(section)<=120),
  add column lab_batch text check (length(lab_batch)<=120),
  add column student_identifier text check (length(student_identifier)<=120),
  add column onboarding_completed_at timestamptz,
  add constraint semester_weekdays check (working_weekdays is null or
    (cardinality(working_weekdays) between 1 and 7 and working_weekdays <@ array[1,2,3,4,5,6,7]::smallint[] and array_position(working_weekdays,null) is null));
alter table public.courses
  add column delivery_type text not null default 'theory' check (delivery_type in ('theory','practical','combined')),
  add column credits numeric(5,2) check (credits between 0 and 100),
  add column instructor text check (length(instructor)<=240),
  add column separate_attendance boolean not null default false,
  add constraint separate_requires_combined check (not separate_attendance or delivery_type='combined'),
  add constraint courses_owner_semester_id unique(owner_id,semester_id,id);

-- Policies are immutable snapshots. A future policy mutation retires and replaces
-- the snapshot; existing balances and occurrences retain their original policy.
create table public.attendance_policies (
  id uuid primary key default gen_random_uuid(), owner_id uuid not null default auth.uid(), course_id uuid not null,
  revision integer not null check (revision>0), effective_from date not null,
  counting_unit text not null check (counting_unit in ('session','period')),
  excused_handling text not null check (excused_handling in ('exclude','absence')),
  separate_attendance boolean not null default false,
  threshold_bps integer not null check (threshold_bps between 1 and 10000),
  rounding text not null default 'display_only' check (rounding='display_only'),
  retired_at timestamptz,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  unique(owner_id,id), unique(owner_id,course_id,id), unique(owner_id,course_id,revision), unique(owner_id,course_id,effective_from),
  foreign key(owner_id,course_id) references public.courses(owner_id,id) on delete cascade
);
create table public.academic_exceptions (
  id uuid primary key default gen_random_uuid(), owner_id uuid not null default auth.uid(), semester_id uuid not null,
  course_id uuid, batch text check (length(btrim(batch)) between 1 and 120),
  name text not null check (length(btrim(name)) between 1 and 120),
  starts_on date not null, ends_on date not null check(ends_on>=starts_on),
  category text not null check(category in ('holiday','break','exam','non_teaching','working_day')),
  teaching_suspended boolean not null,
  weekdays smallint[] check (weekdays is null or (cardinality(weekdays) between 1 and 7 and weekdays <@ array[1,2,3,4,5,6,7]::smallint[] and array_position(weekdays,null) is null)),
  version integer not null default 1 check(version>0), archived_at timestamptz,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  unique(owner_id,id),
  foreign key(owner_id,semester_id) references public.semesters(owner_id,id) on delete cascade,
  foreign key(owner_id,semester_id,course_id) references public.courses(owner_id,semester_id,id) on delete cascade,
  check(category<>'working_day' or not teaching_suspended)
);
create table public.opening_attendance_balances (
  id uuid primary key default gen_random_uuid(), owner_id uuid not null default auth.uid(), course_id uuid not null, policy_id uuid not null,
  category text not null check(category in ('combined','theory','practical')),
  cutoff_on date not null,
  conducted integer not null check(conducted between 0 and 1000000),
  attended integer not null check(attended between 0 and conducted),
  excused integer not null default 0 check(excused between 0 and conducted and attended+excused<=conducted),
  source text check(length(source)<=500), correction_reason text not null check(length(btrim(correction_reason)) between 1 and 500),
  version integer not null default 1 check(version>0),
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  unique(owner_id,id), unique(owner_id,course_id,category),
  foreign key(owner_id,course_id) references public.courses(owner_id,id) on delete cascade,
  foreign key(owner_id,course_id,policy_id) references public.attendance_policies(owner_id,course_id,id) on delete cascade
);
create table public.onboarding_drafts (
  id uuid primary key default gen_random_uuid(), owner_id uuid not null default auth.uid() references public.student_profiles(id) on delete cascade,
  semester_id uuid, step smallint not null default 1 check(step between 1 and 7),
  payload jsonb not null default '{}' check(jsonb_typeof(payload)='object' and octet_length(payload::text)<=48000),
  status text not null default 'draft' check(status in ('draft','discarded','completed')),
  completed_at timestamptz,
  version integer not null default 1 check(version>0),
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  unique(owner_id,id), foreign key(owner_id,semester_id) references public.semesters(owner_id,id) on delete cascade,
  check((status='completed')=(completed_at is not null)), check(status<>'completed' or semester_id is not null)
);
create unique index one_semester_draft on public.onboarding_drafts(owner_id,semester_id) where status='draft' and semester_id is not null;
create unique index one_new_semester_draft on public.onboarding_drafts(owner_id) where status='draft' and semester_id is null;
create index drafts_owner_updated on public.onboarding_drafts(owner_id,updated_at desc);
create index exceptions_semester_dates on public.academic_exceptions(owner_id,semester_id,starts_on,ends_on);
create index policies_course on public.attendance_policies(owner_id,course_id,effective_from);

create function private.validate_onboarding_row() returns trigger language plpgsql set search_path='' as $$
declare s public.semesters; c public.courses; p public.attendance_policies;
begin
  if tg_op='UPDATE' then
    if new.id<>old.id or new.owner_id<>old.owner_id then raise check_violation; end if;
    if (to_jsonb(new)->'course_id') is distinct from (to_jsonb(old)->'course_id') or
       (to_jsonb(new)->'semester_id') is distinct from (to_jsonb(old)->'semester_id') then raise check_violation; end if;
    if tg_table_name='attendance_policies' and (to_jsonb(new)-array['retired_at','updated_at']) is distinct from
      (to_jsonb(old)-array['retired_at','updated_at']) then raise exception 'Replace policy snapshots; do not rewrite history' using errcode='23514'; end if;
    new.updated_at:=clock_timestamp();
    if tg_table_name<>'attendance_policies' then new.version:=old.version+1; end if;
  end if;
  if tg_table_name='academic_exceptions' then
    select * into s from public.semesters where owner_id=new.owner_id and id=new.semester_id for share;
    if new.starts_on<s.starts_on or new.ends_on>s.ends_on then raise exception 'Exception outside semester' using errcode='23514'; end if;
  elsif tg_table_name in ('opening_attendance_balances','attendance_policies') then
    select * into c from public.courses where owner_id=new.owner_id and id=new.course_id for share;
    select * into s from public.semesters where owner_id=c.owner_id and id=c.semester_id for share;
    if tg_table_name='attendance_policies' then
      if new.effective_from<s.starts_on or new.effective_from>s.ends_on or new.separate_attendance<>c.separate_attendance then raise check_violation; end if;
    else
      select * into p from public.attendance_policies where owner_id=new.owner_id and course_id=new.course_id and id=new.policy_id for share;
      if new.cutoff_on<s.starts_on or new.cutoff_on>s.ends_on or new.cutoff_on<p.effective_from or
        (p.separate_attendance and new.category not in ('theory','practical')) or
        (not p.separate_attendance and new.category<>'combined') then raise check_violation; end if;
      if exists(select 1 from public.attendance_policies where owner_id=new.owner_id and course_id=new.course_id and effective_from>p.effective_from and effective_from<=new.cutoff_on) then
        raise exception 'Opening balance cannot span policy revisions' using errcode='23514'; end if;
    end if;
  end if;
  return new;
end $$;
create function private.validate_semester_configuration() returns trigger language plpgsql set search_path='' as $$
begin
  if new.timezone is not null and not exists(select 1 from pg_catalog.pg_timezone_names where name=new.timezone and name !~ '^(posix|right)/') then raise check_violation; end if;
  if new.working_weekdays is not null and cardinality(new.working_weekdays)<>(select count(distinct d) from unnest(new.working_weekdays) d) then raise check_violation; end if;
  if tg_op='UPDATE' and exists(select 1 from public.courses where owner_id=old.owner_id and semester_id=old.id) and new.timezone is distinct from old.timezone then
    raise exception 'Historical semester timezone is locked' using errcode='23514'; end if;
  if exists(select 1 from public.academic_exceptions where owner_id=new.owner_id and semester_id=new.id and (starts_on<new.starts_on or ends_on>new.ends_on)) then raise check_violation; end if;
  return new;
end $$;
create trigger semester_configuration before insert or update on public.semesters for each row execute function private.validate_semester_configuration();
-- Block 2 table-wide grants would otherwise expose completion and new settings.
revoke insert,update on public.semesters from authenticated;
grant insert(id,owner_id,name,starts_on,ends_on), update(name,starts_on,ends_on,archived_at) on public.semesters to authenticated;
revoke insert,update on public.courses from authenticated;
grant insert(id,owner_id,semester_id,name,code,threshold_bps,archived_at), update(name,code,threshold_bps,archived_at) on public.courses to authenticated;

do $$ declare t text; begin
  foreach t in array array['attendance_policies','academic_exceptions','opening_attendance_balances','onboarding_drafts'] loop
    execute format('alter table public.%I enable row level security',t);
    execute format('revoke all on public.%I from public,anon,authenticated',t);
    execute format('grant select on public.%I to authenticated',t);
    execute format('create policy owner_read on public.%I for select to authenticated using(owner_id=(select auth.uid()))',t);
    execute format('create policy live_session on public.%I as restrictive for all to authenticated using((select public.account_session_live())) with check((select public.account_session_live()))',t);
    execute format('create trigger validate_onboarding before insert or update on public.%I for each row execute function private.validate_onboarding_row()',t);
    if t<>'onboarding_drafts' then
      execute format('create trigger audit_row after insert or update on public.%I for each row execute function private.audit_academic_row()',t);
    end if;
  end loop;
end $$;

-- Only durable draft saving is exposed until hosted schema generation and the
-- atomic completion/course mutation release gate have been satisfied.
create function public.onboarding_save(request_key uuid, body jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare student uuid:=auth.uid(); previous private.account_requests; d public.onboarding_drafts; result jsonb; fingerprint bytea;
begin
  if student is null or not public.account_session_live() then raise insufficient_privilege; end if;
  if request_key is null or jsonb_typeof(body) is distinct from 'object' or
    body-array['id','semester_id','step','payload','expected_version','discard']<>'{}'::jsonb or
    not (body ?& array['id','step','payload','expected_version']) or
    jsonb_typeof(body->'id') is distinct from 'string' or
    jsonb_typeof(body->'expected_version') is distinct from 'number' or
    jsonb_typeof(body->'step') is distinct from 'number' or
    (body->>'expected_version') !~ '^[0-9]+$' or (body->>'step') !~ '^[1-7]$' or
    jsonb_typeof(body->'payload') is distinct from 'object' or octet_length(body::text)>50000 or
    (body->>'expected_version')::int<0 or (body->>'step')::int not between 1 and 7 then raise invalid_parameter_value; end if;
  if not public.account_rate('write') then return jsonb_build_object('status',429); end if;
  delete from private.account_requests where owner_id=student and expires_at<=now();
  fingerprint:=sha256(convert_to(body::text,'UTF8'));
  insert into private.account_requests(owner_id,route,key,payload_hash) values(student,'onboarding_save',request_key,fingerprint) on conflict do nothing;
  select * into previous from private.account_requests where owner_id=student and route='onboarding_save' and key=request_key for update;
  if previous.payload_hash<>fingerprint then return jsonb_build_object('status',409); end if;
  if previous.response is not null then return previous.response; end if;
  -- The profile lock serializes distinct request keys, including first saves.
  perform 1 from public.student_profiles where id=student for update;
  if not found then raise foreign_key_violation; end if;
  if body->>'semester_id' is not null then
    perform 1 from public.semesters where owner_id=student and id=(body->>'semester_id')::uuid and archived_at is null for share;
    if not found then return jsonb_build_object('status',404); end if;
  end if;
  select * into d from public.onboarding_drafts where owner_id=student and id=(body->>'id')::uuid for update;
  if d.id is null then
    if (body->>'expected_version')::int<>0 or coalesce((body->>'discard')::boolean,false) then return jsonb_build_object('status',409); end if;
    insert into public.onboarding_drafts(id,owner_id,semester_id,step,payload)
      values((body->>'id')::uuid,student,(body->>'semester_id')::uuid,(body->>'step')::smallint,body->'payload')
      on conflict do nothing returning * into d;
    if d.id is null then return jsonb_build_object('status',409); end if;
  else
    if d.status<>'draft' or d.version<>(body->>'expected_version')::int or d.semester_id is distinct from (body->>'semester_id')::uuid then return jsonb_build_object('status',409); end if;
    update public.onboarding_drafts set step=(body->>'step')::smallint,payload=body->'payload',
      status=case when coalesce((body->>'discard')::boolean,false) then 'discarded' else 'draft' end
      where owner_id=student and id=d.id returning * into d;
  end if;
  result:=jsonb_build_object('status',200,'data',to_jsonb(d)-'owner_id');
  update private.account_requests set response=result where owner_id=student and route='onboarding_save' and key=request_key;
  return result;
end $$;
revoke all on all functions in schema private from public,anon,authenticated;
revoke all on function public.onboarding_save(uuid,jsonb) from public,anon,authenticated;
grant execute on function public.onboarding_save(uuid,jsonb) to authenticated;
create or replace function public.account_export() returns jsonb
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
    'attendance_policies',coalesce((select jsonb_agg(to_jsonb(r)-'owner_id' order by r.id) from public.attendance_policies r where r.owner_id=auth.uid()),'[]'::jsonb),
    'academic_exceptions',coalesce((select jsonb_agg(to_jsonb(r)-'owner_id' order by r.id) from public.academic_exceptions r where r.owner_id=auth.uid()),'[]'::jsonb),
    'opening_attendance_balances',coalesce((select jsonb_agg(to_jsonb(r)-'owner_id' order by r.id) from public.opening_attendance_balances r where r.owner_id=auth.uid()),'[]'::jsonb),
    'onboarding_drafts',coalesce((select jsonb_agg(to_jsonb(r)-'owner_id' order by r.id) from public.onboarding_drafts r where r.owner_id=auth.uid()),'[]'::jsonb),
    'academic_revisions', coalesce((select jsonb_agg(to_jsonb(r) || jsonb_build_object('id',r.id::text) order by r.id) from public.academic_revisions r where r.owner_id=auth.uid()),'[]'::jsonb)
  ) where public.account_session_live()
$$;
revoke all on function public.account_export() from public,anon,authenticated;
grant execute on function public.account_export() to authenticated;
commit;


