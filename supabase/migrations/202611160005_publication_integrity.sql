begin;
-- Existing exception identities cannot silently change course scope during upsert.
create function private.guard_exception_scope() returns trigger language plpgsql set search_path='' as $$
begin
 if exists(select 1 from public.academic_exceptions e where e.id=new.id and e.course_id is distinct from new.course_id) then
  raise exception 'Create a replacement exception to change its course scope' using errcode='23514'; end if;
 if new.weekdays is not null and cardinality(new.weekdays)<>(select count(distinct d) from unnest(new.weekdays) d) then raise check_violation; end if;
 return new;
end $$;
create trigger guard_exception_scope before insert or update on public.academic_exceptions for each row execute function private.guard_exception_scope();
create or replace function private.validate_semester_configuration() returns trigger language plpgsql set search_path='' as $$
begin
  if new.timezone is not null and not exists(select 1 from pg_catalog.pg_timezone_names where name=new.timezone and name !~ '^(posix|right)/') then raise check_violation; end if;
  if new.working_weekdays is not null and cardinality(new.working_weekdays)<>(select count(distinct d) from unnest(new.working_weekdays) d) then raise check_violation; end if;
  if tg_op='UPDATE' and exists(select 1 from public.courses where owner_id=old.owner_id and semester_id=old.id) and new.timezone is distinct from old.timezone and not (
    old.timezone is null and
    not exists(select 1 from public.timetable_rules r join public.courses c on c.owner_id=r.owner_id and c.id=r.course_id where c.owner_id=old.owner_id and c.semester_id=old.id and r.timezone<>new.timezone) and
    not exists(select 1 from public.lecture_occurrences l join public.courses c on c.owner_id=l.owner_id and c.id=l.course_id where c.owner_id=old.owner_id and c.semester_id=old.id and l.timezone<>new.timezone)
  ) then
    raise exception 'Historical semester timezone is locked' using errcode='23514'; end if;
  if exists(select 1 from public.academic_exceptions where owner_id=new.owner_id and semester_id=new.id and (starts_on<new.starts_on or ends_on>new.ends_on)) then raise check_violation; end if;
  return new;
end $$;

revoke all on all functions in schema private from public,anon,authenticated;
commit;
