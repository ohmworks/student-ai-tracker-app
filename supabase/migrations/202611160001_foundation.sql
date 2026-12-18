-- Apply using the migration owner in a dedicated Supabase project.
begin;
create schema if not exists private;
revoke all on schema private from public, anon, authenticated;

create table public.student_profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null default '' check (length(display_name) <= 120),
  timezone text not null default 'Asia/Kolkata',
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create table public.semesters (
  id uuid primary key default gen_random_uuid(), owner_id uuid not null default auth.uid() references public.student_profiles(id) on delete cascade,
  name text not null check (length(btrim(name)) between 1 and 120), starts_on date not null, ends_on date not null,
  archived_at timestamptz, created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  unique (owner_id,id), check (ends_on >= starts_on)
);
create table public.courses (
  id uuid primary key default gen_random_uuid(), owner_id uuid not null default auth.uid(), semester_id uuid not null,
  name text not null check (length(btrim(name)) between 1 and 120), code text not null check (length(btrim(code)) between 1 and 30),
  threshold_bps integer not null default 7500 check (threshold_bps between 1 and 10000), archived_at timestamptz,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  unique (owner_id,id), unique (owner_id,semester_id,code),
  foreign key (owner_id,semester_id) references public.semesters(owner_id,id) on delete cascade
);
create table public.timetable_rules (
  id uuid primary key default gen_random_uuid(), owner_id uuid not null default auth.uid(), course_id uuid not null,
  weekday smallint not null check (weekday between 1 and 7), local_start time not null, local_end time not null,
  timezone text not null, valid_from date not null, valid_until date not null, retired_at timestamptz,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  unique (owner_id,id), unique (owner_id,course_id,id),
  foreign key (owner_id,course_id) references public.courses(owner_id,id) on delete cascade,
  check (local_end > local_start), check (valid_until >= valid_from)
);
create table public.lecture_occurrences (
  id uuid primary key default gen_random_uuid(), owner_id uuid not null default auth.uid(), course_id uuid not null,
  timetable_rule_id uuid, academic_date date not null, timezone text not null,
  starts_at timestamptz not null, ends_at timestamptz not null,
  status text not null default 'planned' check (status in ('planned','held','cancelled','rescheduled','unknown')),
  replacement_id uuid, correction_reason text not null default 'Initial entry' check (length(btrim(correction_reason)) between 1 and 500),
  version integer not null default 1, created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  unique (owner_id,id), unique (owner_id,id,status), unique (owner_id,course_id,id),
  unique (owner_id,course_id,starts_at),
  foreign key (owner_id,course_id) references public.courses(owner_id,id) on delete cascade,
  foreign key (owner_id,course_id,timetable_rule_id) references public.timetable_rules(owner_id,course_id,id),
  foreign key (owner_id,course_id,replacement_id) references public.lecture_occurrences(owner_id,course_id,id) deferrable initially deferred,
  check (ends_at > starts_at), check (replacement_id is distinct from id),
  check ((status = 'rescheduled') = (replacement_id is not null))
);
create unique index lecture_rule_date on public.lecture_occurrences(owner_id,timetable_rule_id,academic_date) where timetable_rule_id is not null;
create table public.attendance_records (
  id uuid primary key default gen_random_uuid(), owner_id uuid not null default auth.uid(), lecture_id uuid not null,
  lecture_status text not null default 'held' check (lecture_status = 'held'),
  status text not null check (status in ('present','absent','unknown')),
  correction_reason text not null check (length(btrim(correction_reason)) between 1 and 500), version integer not null default 1,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  unique (owner_id,id), unique (owner_id,lecture_id),
  foreign key (owner_id,lecture_id,lecture_status) references public.lecture_occurrences(owner_id,id,status) on delete cascade deferrable initially deferred
);
create table public.assignments (
  id uuid primary key default gen_random_uuid(), owner_id uuid not null default auth.uid(), course_id uuid not null,
  title text not null check (length(btrim(title)) between 1 and 120), due_at timestamptz,
  status text not null default 'todo' check (status in ('todo','done')), archived_at timestamptz,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  unique (owner_id,id), foreign key (owner_id,course_id) references public.courses(owner_id,id) on delete cascade
);
create table public.academic_revisions (
  id bigint generated always as identity primary key, owner_id uuid not null references public.student_profiles(id) on delete cascade,
  entity_type text not null, entity_id uuid not null, operation text not null, actor_id uuid,
  before_value jsonb, after_value jsonb, created_at timestamptz not null default now()
);
create index revisions_owner_entity on public.academic_revisions(owner_id,entity_type,entity_id,created_at);
create index courses_semester on public.courses(owner_id,semester_id);
create index rules_course on public.timetable_rules(owner_id,course_id);
create index lectures_course_time on public.lecture_occurrences(owner_id,course_id,starts_at,id);
create index assignments_due on public.assignments(owner_id,due_at,id);
create index semesters_owner on public.semesters(owner_id,starts_on,id);

create function private.validate_academic_row() returns trigger language plpgsql set search_path = '' as $$
declare semester_start date; semester_end date; zone text;
begin
  if tg_op = 'INSERT' and tg_table_name in ('lecture_occurrences','attendance_records') then
    new.version := 1;
  end if;
  if tg_op = 'UPDATE' then
    if new.id <> old.id then raise exception 'Immutable identity' using errcode='23514'; end if;
    if (to_jsonb(new)->'owner_id') is distinct from (to_jsonb(old)->'owner_id') then raise exception 'Immutable owner' using errcode='23514'; end if;
    if (to_jsonb(new)->'semester_id') is distinct from (to_jsonb(old)->'semester_id') then raise exception 'Immutable semester' using errcode='23514'; end if;
    if (to_jsonb(new)->'course_id') is distinct from (to_jsonb(old)->'course_id') then raise exception 'Immutable course' using errcode='23514'; end if;
    if (to_jsonb(new)->'lecture_id') is distinct from (to_jsonb(old)->'lecture_id') then raise exception 'Immutable lecture' using errcode='23514'; end if;
    if tg_table_name = 'semesters' then
      if (new.starts_on <> old.starts_on or new.ends_on <> old.ends_on) and exists (select 1 from public.courses where owner_id=old.owner_id and semester_id=old.id) then raise exception 'Semester boundaries locked after courses exist' using errcode='23514'; end if;
    end if;
    if tg_table_name = 'timetable_rules' then
      if row(new.weekday,new.local_start,new.local_end,new.timezone,new.valid_from,new.valid_until) is distinct from row(old.weekday,old.local_start,old.local_end,old.timezone,old.valid_from,old.valid_until) then raise exception 'Retire and replace timetable rules' using errcode='23514'; end if;
    end if;
    new.updated_at := now();
    if tg_table_name in ('lecture_occurrences','attendance_records') then new.version := old.version + 1; end if;
  end if;
  if tg_table_name in ('student_profiles','timetable_rules','lecture_occurrences') then
    zone := new.timezone;
    if not exists (select 1 from pg_catalog.pg_timezone_names where name=zone and name !~ '^(posix|right)/') then raise exception 'Invalid timezone' using errcode='23514'; end if;
  end if;
  if tg_table_name in ('timetable_rules','lecture_occurrences') then
    select s.starts_on,s.ends_on into semester_start,semester_end from public.courses c join public.semesters s on s.owner_id=c.owner_id and s.id=c.semester_id where c.owner_id=new.owner_id and c.id=new.course_id;
    if tg_table_name='timetable_rules' then
      if new.valid_from < semester_start or new.valid_until > semester_end then raise exception 'Rule outside semester' using errcode='23514'; end if;
    else
      if new.academic_date <> (new.starts_at at time zone new.timezone)::date or new.academic_date < semester_start or new.academic_date > semester_end then raise exception 'Lecture outside academic date or semester' using errcode='23514'; end if;
      if new.status='held' and new.starts_at > now() then raise exception 'Future lecture cannot be held' using errcode='23514'; end if;
      if new.timetable_rule_id is not null and not exists (select 1 from public.timetable_rules r where r.owner_id=new.owner_id and r.course_id=new.course_id and r.id=new.timetable_rule_id and new.academic_date between r.valid_from and r.valid_until and extract(isodow from new.academic_date)=r.weekday) then raise exception 'Lecture incompatible with rule' using errcode='23514'; end if;
    end if;
  end if;
  return new;
end $$;

create function private.audit_academic_row() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.academic_revisions(owner_id,entity_type,entity_id,operation,actor_id,before_value,after_value)
  values (new.owner_id,tg_table_name,new.id,tg_op,auth.uid(),case when tg_op='UPDATE' then to_jsonb(old) else null end,to_jsonb(new));
  return new;
end $$;

do $$ declare t text; begin
  foreach t in array array['student_profiles','semesters','courses','timetable_rules','lecture_occurrences','attendance_records','assignments'] loop
    execute format('create trigger validate_row before insert or update on public.%I for each row execute function private.validate_academic_row()',t);
    execute format('alter table public.%I enable row level security',t);
    execute format('revoke all on public.%I from anon, authenticated',t);
    execute format('grant select, insert, update on public.%I to authenticated',t);
    if t='student_profiles' then
      execute format('create policy owner_read on public.%I for select to authenticated using (id=(select auth.uid()))',t);
      execute format('create policy owner_insert on public.%I for insert to authenticated with check (id=(select auth.uid()))',t);
      execute format('create policy owner_update on public.%I for update to authenticated using (id=(select auth.uid())) with check (id=(select auth.uid()))',t);
    else
      execute format('create policy owner_read on public.%I for select to authenticated using (owner_id=(select auth.uid()))',t);
      execute format('create policy owner_insert on public.%I for insert to authenticated with check (owner_id=(select auth.uid()))',t);
      execute format('create policy owner_update on public.%I for update to authenticated using (owner_id=(select auth.uid())) with check (owner_id=(select auth.uid()))',t);
      execute format('create trigger audit_row after insert or update on public.%I for each row execute function private.audit_academic_row()',t);
    end if;
  end loop;
end $$;
alter table public.academic_revisions enable row level security;
revoke all on public.academic_revisions from anon, authenticated;
grant select on public.academic_revisions to authenticated;
create policy owner_read on public.academic_revisions for select to authenticated using (owner_id=(select auth.uid()));
revoke all on all functions in schema private from public, anon, authenticated;
commit;
