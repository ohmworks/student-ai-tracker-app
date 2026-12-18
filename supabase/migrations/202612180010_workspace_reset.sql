begin;
-- Owner-scoped workspace reset. Keeps auth.users, student_profiles, rate limits
-- (account_limits) and daily AI/upload budgets (block_b_usage) so a reset cannot
-- be used to bypass abuse controls. Original documents live in private.block_b_documents
-- (bytea), so no storage objects remain. Classroom tokens are revoked by the caller
-- through block_b_classroom_connect before this runs.
create function private.account_workspace_tables() returns text[] language sql immutable set search_path='' as $$
  select array['private.block_b_turns','private.block_b_jobs','private.block_b_documents','private.block_b_sessions',
    'private.block_b_topics','private.block_b_classroom_map','private.block_b_classroom','private.block_b_oauth_state',
    'private.block_b_inbox','private.block_b_preferences','private.block_b_subscriptions',
    'public.attendance_records','public.lecture_occurrences','public.opening_attendance_balances',
    'public.academic_exceptions','public.onboarding_drafts','public.assignments','public.timetable_rules',
    'public.attendance_policies','public.courses','public.semesters','public.academic_revisions','private.account_requests']
$$;

create function public.account_workspace_counts() returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare student uuid:=private.block_b_student(); t text; n bigint; result jsonb:='{}';
begin
  foreach t in array private.account_workspace_tables() loop
    execute format('select count(*) from %s where owner_id=$1',t) into n using student;
    result:=result||jsonb_build_object(t,n);
  end loop;
  return result;
end $$;

create function public.account_reset(confirmation text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare student uuid:=private.block_b_student(); t text; n bigint; result jsonb:='{}';
begin
  if confirmation is distinct from 'RESET' then raise invalid_parameter_value; end if;
  perform 1 from public.student_profiles where id=student for update;
  if not found then return result; end if;
  -- Children first; same-owner composite keys keep every statement inside one student.
  foreach t in array private.account_workspace_tables() loop
    if t='public.semesters' then update public.student_profiles set active_semester_id=null where id=student; end if;
    execute format('delete from %s where owner_id=$1',t) using student;
    get diagnostics n = row_count;
    result:=result||jsonb_build_object(t,n);
  end loop;
  return result;
end $$;

revoke all on function private.account_workspace_tables() from public,anon,authenticated;
revoke all on function public.account_workspace_counts(), public.account_reset(text) from public,anon,authenticated;
grant execute on function public.account_workspace_counts(), public.account_reset(text) to authenticated;
commit;
