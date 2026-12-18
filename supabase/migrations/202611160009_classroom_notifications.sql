begin;
create table private.block_b_oauth_state (
  digest text primary key, owner_id uuid not null references public.student_profiles(id) on delete cascade,
  session_id text not null, verifier text not null, expires_at timestamptz not null default now()+interval '10 minutes'
);
create table private.block_b_classroom (
  owner_id uuid primary key references public.student_profiles(id) on delete cascade, google_subject text not null,
  credential text not null, generation uuid not null default gen_random_uuid(),
  catalog jsonb not null default '[]', last_sync timestamptz, next_poll timestamptz not null default now(),
  sync_status text not null default 'queued', error_code text
);
create table private.block_b_classroom_map (
  owner_id uuid not null references private.block_b_classroom(owner_id) on delete cascade,
  external_course text not null, course_id uuid not null, primary key(owner_id,external_course),
  foreign key(owner_id,course_id) references public.courses(owner_id,id) on delete cascade
);
create function private.block_b_enqueue_classroom(student uuid) returns void language sql set search_path='' as $$
  insert into private.block_b_jobs(owner_id,kind,dedupe)
  select student,'classroom',gen_random_uuid()::text where not exists(select 1 from private.block_b_jobs
    where owner_id=student and kind='classroom' and state in ('queued','running'))
$$;
create function public.block_b_oauth(digest_value text, verifier_value text default null) returns text
language plpgsql security definer set search_path='' as $$
declare student uuid:=private.block_b_student(); proof text; sid text:=auth.jwt()->>'session_id';
begin
  if digest_value !~ '^[0-9a-f]{64}$' or sid is null then raise invalid_parameter_value; end if;
  if verifier_value is not null then
    if verifier_value !~ '^[A-Za-z0-9_-]{43,128}$' or not private.block_b_budget(student,'oauth',15) then return null; end if;
    insert into private.block_b_oauth_state(digest,owner_id,session_id,verifier) values(digest_value,student,sid,verifier_value);
    return 'ok';
  end if;
  delete from private.block_b_oauth_state where digest=digest_value and owner_id=student
    and session_id=sid and expires_at>now() returning verifier into proof;
  return proof;
end $$;
create function public.block_b_classroom_connect(student uuid, google_id text, encrypted text) returns text
language plpgsql security definer set search_path='' as $$
declare old_connection private.block_b_classroom;
begin
  perform 1 from public.student_profiles where id=student for update;
  if not found then raise insufficient_privilege; end if;
  select * into old_connection from private.block_b_classroom where owner_id=student for update;
  delete from private.block_b_jobs where owner_id=student and kind='classroom';
  if old_connection.google_subject is distinct from google_id then
    delete from private.block_b_classroom where owner_id=student;
  end if;
  if encrypted is not null then
    insert into private.block_b_classroom(owner_id,google_subject,credential) values(student,google_id,encrypted)
    on conflict(owner_id) do update set credential=excluded.credential,generation=gen_random_uuid(),
      sync_status='queued',next_poll=now(),error_code=null;
    perform private.block_b_enqueue_classroom(student);
  end if;
  return old_connection.credential;
end $$;
create function public.block_b_classroom_credential(student uuid) returns text
language sql security definer set search_path='' as $$
  select credential from private.block_b_classroom where owner_id=student
$$;
revoke all on function public.block_b_classroom_credential(uuid) from public,anon,authenticated;
grant execute on function public.block_b_classroom_credential(uuid) to service_role;

create function public.block_b_classroom_view() returns jsonb
language sql security definer set search_path='' as $$
  select (to_jsonb(c)-'credential'-'generation'-'google_subject'-'owner_id')||jsonb_build_object('mappings',
    coalesce((select jsonb_agg(to_jsonb(m)-'owner_id') from private.block_b_classroom_map m where m.owner_id=c.owner_id),'[]'))
    from private.block_b_classroom c where owner_id=private.block_b_student()
$$;
create function public.block_b_classroom_manage(action text, external_course_id text, local_course uuid) returns boolean
language plpgsql security definer set search_path='' as $$
declare student uuid:=private.block_b_student(); connection private.block_b_classroom;
begin
  if not public.account_rate('write') then return false; end if;
  perform 1 from public.student_profiles where id=student for update;
  select * into connection from private.block_b_classroom where owner_id=student for update;
  if not found or connection.sync_status='reconnect' then return false; end if;
  if action='map' then
    if not exists(select 1 from jsonb_array_elements(connection.catalog) c where c->>'id'=external_course_id)
      or (local_course is not null and not exists(select 1 from public.courses where owner_id=student and id=local_course and archived_at is null))
      then raise insufficient_privilege; end if;
    if local_course is null then
      delete from private.block_b_classroom_map where owner_id=student and external_course=external_course_id;
    else
      if (select count(*) from private.block_b_classroom_map where owner_id=student)>=10
        and not exists(select 1 from private.block_b_classroom_map where owner_id=student and external_course=external_course_id) then
        return false;
      end if;
      insert into private.block_b_classroom_map values(student,external_course_id,local_course)
        on conflict(owner_id,external_course) do update set course_id=excluded.course_id;
    end if;
    -- Invalidate a sync taken against an earlier set of mappings.
    delete from private.block_b_jobs where owner_id=student and kind='classroom' and state in ('queued','running');
    update private.block_b_classroom set generation=gen_random_uuid() where owner_id=student;
  elsif action<>'refresh' then raise invalid_parameter_value;
  elsif not private.block_b_budget(student,'classroom_refresh',30) then return false;
  end if;
  perform private.block_b_enqueue_classroom(student);
  update private.block_b_classroom set sync_status='queued' where owner_id=student;
  return true;
end $$;
create function public.block_b_classroom_payload(job_id uuid, token uuid) returns jsonb
language sql security definer set search_path='' as $$
  select jsonb_build_object('credential',c.credential,'generation',c.generation,'mappings',coalesce(
    (select jsonb_agg(to_jsonb(m)-'owner_id') from private.block_b_classroom_map m where m.owner_id=j.owner_id),'[]'))
  from private.block_b_jobs j join private.block_b_classroom c on c.owner_id=j.owner_id
  where j.id=job_id and j.kind='classroom' and j.state='running' and j.lease=token and j.lease_until>now()
$$;

create function public.block_b_classroom_rotate(job_id uuid, token uuid, generation uuid, credential text)
returns boolean language plpgsql security definer set search_path='' as $$
declare student uuid;
begin
  select j.owner_id into student from private.block_b_jobs j where j.id=job_id and j.kind='classroom'
    and j.state='running' and j.lease=token and j.lease_until>now() for update;
  if not found then return false; end if;
  update private.block_b_classroom c set credential=block_b_classroom_rotate.credential
    where c.owner_id=student and c.generation=block_b_classroom_rotate.generation;
  return found;
end $$;
revoke all on function public.block_b_classroom_rotate(uuid,uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.block_b_classroom_rotate(uuid,uuid,uuid,text) to service_role;

create table private.block_b_preferences (
  owner_id uuid primary key references public.student_profiles(id) on delete cascade,
  attendance_time time, quiet_start time, quiet_end time, check((quiet_start is null)=(quiet_end is null)),
  check(quiet_start<>quiet_end)
);
create table private.block_b_inbox (
  id uuid primary key default gen_random_uuid(), owner_id uuid not null references public.student_profiles(id) on delete cascade,
  category text not null check(category in ('attendance','task','study')),
  source_id uuid, due_at timestamptz not null, available_at timestamptz not null, title text not null,
  dedupe text not null, read_at timestamptz, snoozed_until timestamptz, delivery_no int not null default 0,
  unique(owner_id,dedupe)
);
create index block_b_inbox_due on private.block_b_inbox(owner_id,available_at);
create table private.block_b_subscriptions (
  id uuid primary key default gen_random_uuid(), owner_id uuid not null references public.student_profiles(id) on delete cascade,
  endpoint text not null check(endpoint ~ '^https://(fcm[.]googleapis[.]com|updates[.]push[.]services[.]mozilla[.]com|web[.]push[.]apple[.]com|[a-z0-9-]+[.]notify[.]windows[.]com)/'),
  public_key text not null, auth_key text not null, unique(owner_id,endpoint)
);
create function private.block_b_quiet(moment timestamptz, zone text, quiet_first time, quiet_last time) returns timestamptz
language plpgsql stable set search_path='' as $$
declare local_now timestamp:=moment at time zone zone; day date:=local_now::date; local_clock time:=local_now::time;
begin
  if (quiet_first<quiet_last and local_clock>=quiet_first and local_clock<quiet_last)
    or (quiet_first>quiet_last and (local_clock>=quiet_first or local_clock<quiet_last)) then
    if quiet_first>quiet_last and local_clock>=quiet_first then day:=day+1; end if;
    return greatest(moment,coalesce(private.class_instant(day+quiet_last,zone),(day+quiet_last) at time zone zone));
  end if;
  return moment;
end $$;
create function private.block_b_reminder_current(n private.block_b_inbox) returns boolean
language sql stable set search_path='' as $$
  select case n.category
  when 'task' then exists(select 1 from public.assignments a join public.courses c on c.owner_id=a.owner_id and c.id=a.course_id
    where a.owner_id=n.owner_id and a.id=n.source_id and a.due_at=n.due_at and a.status='todo' and a.archived_at is null and c.archived_at is null
      and a.reminder_minutes::text=split_part(n.dedupe,':',4))
  when 'study' then exists(select 1 from private.block_b_sessions s join public.courses c on c.owner_id=s.owner_id and c.id=s.course_id
    where s.owner_id=n.owner_id and s.id=n.source_id and s.starts_at=n.due_at and not s.done and c.archived_at is null
      and s.reminder_minutes::text=split_part(n.dedupe,':',4))
  else exists(select 1 from public.student_profiles p join private.block_b_preferences f on f.owner_id=p.id
    where p.id=n.owner_id and p.reminders_enabled and f.attendance_time is not null
      and f.attendance_time=(n.due_at at time zone p.timezone)::time
      and n.due_at>=now()-interval '36 hours')
  end
$$;
create function private.block_b_materialize(student uuid default null) returns void
language plpgsql set search_path='' as $$
begin
  with due as (
    select p.id owner_id,'attendance' category,null::uuid source_id,x.moment due_at,x.moment trigger_at,
      'Check today’s attendance' title,'attendance:'||(now() at time zone p.timezone)::date dedupe
    from public.student_profiles p join private.block_b_preferences f on f.owner_id=p.id
    cross join lateral (select private.class_instant((now() at time zone p.timezone)::date+f.attendance_time,p.timezone) moment) x
    where p.reminders_enabled and f.attendance_time is not null and (student is null or p.id=student)
    union all
    select a.owner_id,'task',a.id,a.due_at,a.due_at-make_interval(mins=>a.reminder_minutes),
      case when a.kind='exam' then 'Exam · ' else 'Deadline · ' end||a.title,
      'task:'||a.id||':'||extract(epoch from a.due_at)||':'||a.reminder_minutes
    from public.assignments a join public.courses c on c.owner_id=a.owner_id and c.id=a.course_id
    where a.status='todo' and a.archived_at is null and c.archived_at is null and a.reminder_minutes is not null and (student is null or a.owner_id=student)
      and a.due_at between now()-interval '1 day' and now()+interval '8 days'
    union all
    select s.owner_id,'study',s.id,s.starts_at,s.starts_at-make_interval(mins=>s.reminder_minutes),'Study session · '||s.title,
      'study:'||s.id||':'||extract(epoch from s.starts_at)||':'||s.reminder_minutes
    from private.block_b_sessions s join public.courses c on c.owner_id=s.owner_id and c.id=s.course_id
    where not s.done and c.archived_at is null and s.reminder_minutes is not null and (student is null or s.owner_id=student)
      and s.starts_at between now()-interval '1 day' and now()+interval '8 days'
  )
  insert into private.block_b_inbox(owner_id,category,source_id,due_at,available_at,title,dedupe)
  select d.owner_id,d.category,d.source_id,d.due_at,
    private.block_b_quiet(d.trigger_at,p.timezone,f.quiet_start,f.quiet_end),d.title,d.dedupe
  from due d join public.student_profiles p on p.id=d.owner_id left join private.block_b_preferences f on f.owner_id=p.id
  where d.trigger_at<=now() and d.trigger_at>=now()-interval '1 day'
  on conflict(owner_id,dedupe) do nothing;
end $$;
create function public.block_b_inbox_view() returns jsonb
language plpgsql security definer set search_path='' as $$
declare student uuid:=private.block_b_student();
begin
  perform private.block_b_materialize(student);
  return jsonb_build_object(
    'preferences',(select to_jsonb(f)-'owner_id' from private.block_b_preferences f where owner_id=student),
    'items',coalesce((select jsonb_agg(to_jsonb(n)-'owner_id'-'dedupe' order by n.due_at desc)
      from (select * from private.block_b_inbox where owner_id=student and available_at<=now()
        and coalesce(snoozed_until,'-infinity')<=now()
        and (read_at is not null or private.block_b_reminder_current(block_b_inbox)) order by due_at desc limit 100) n),'[]'),
    'subscriptions',(select count(*) from private.block_b_subscriptions where owner_id=student));
end $$;
create function public.block_b_inbox_manage(input jsonb) returns boolean
language plpgsql security definer set search_path='' as $$
declare student uuid:=private.block_b_student(); action text:=input->>'operation'; target uuid:=(input->>'id')::uuid;
begin
  if not public.account_rate('write') then return false; end if;
  perform 1 from public.student_profiles where id=student for update;
  case action
  when 'preferences' then
    insert into private.block_b_preferences values(student,(input->>'attendance_time')::time,(input->>'quiet_start')::time,(input->>'quiet_end')::time)
      on conflict(owner_id) do update set attendance_time=excluded.attendance_time,quiet_start=excluded.quiet_start,quiet_end=excluded.quiet_end;
    delete from private.block_b_inbox where owner_id=student and category='attendance' and read_at is null
      and not private.block_b_reminder_current(block_b_inbox);
    update private.block_b_inbox n set available_at=private.block_b_quiet(now(),p.timezone,f.quiet_start,f.quiet_end)
      from public.student_profiles p,private.block_b_preferences f where n.owner_id=student and p.id=student and f.owner_id=student
        and n.read_at is null and n.available_at>now();
  when 'read' then
    update private.block_b_inbox set read_at=now() where owner_id=student and id=target;
  when 'snooze' then
    if (input->>'minutes')::int not between 5 and 1440 then raise invalid_parameter_value; end if;
    update private.block_b_inbox set snoozed_until=now()+make_interval(mins=>(input->>'minutes')::int),delivery_no=delivery_no+1,read_at=null
      where owner_id=student and id=target;
  when 'subscribe' then
    if length(input->>'endpoint')>2048 or (input->>'public_key') !~ '^[A-Za-z0-9_-]{87}$'
      or (input->>'auth_key') !~ '^[A-Za-z0-9_-]{22}$' then raise invalid_parameter_value; end if;
    if (select count(*) from private.block_b_subscriptions where owner_id=student)>=10
      and not exists(select 1 from private.block_b_subscriptions where owner_id=student and endpoint=input->>'endpoint') then return false; end if;
    insert into private.block_b_subscriptions(owner_id,endpoint,public_key,auth_key)
      values(student,input->>'endpoint',input->>'public_key',input->>'auth_key')
    on conflict(owner_id,endpoint) do update set public_key=excluded.public_key,auth_key=excluded.auth_key;
  when 'unsubscribe' then
    delete from private.block_b_subscriptions where owner_id=student and endpoint=input->>'endpoint';
  else raise invalid_parameter_value;
  end case;
  return found;
end $$;
create function public.block_b_tick(schedule_push boolean) returns void
language plpgsql security definer set search_path='' as $$
declare student uuid;
begin
  delete from private.block_b_oauth_state where expires_at<=now();
  delete from private.block_b_inbox where due_at<now()-interval '60 days';
  update private.block_b_turns set state='failed' where state='pending' and created_at<now()-interval '5 minutes';
  for student in select owner_id from private.block_b_classroom where next_poll<=now() and sync_status<>'reconnect'
    order by next_poll limit 50 for update skip locked loop
    perform private.block_b_enqueue_classroom(student);
    update private.block_b_classroom set next_poll=now()+interval '30 minutes',sync_status='queued' where owner_id=student;
  end loop;
  perform private.block_b_materialize();
  if schedule_push then
    insert into private.block_b_jobs(owner_id,kind,dedupe)
    select n.owner_id,'push',n.id||':'||s.id||':'||n.delivery_no from private.block_b_inbox n
      join private.block_b_subscriptions s on s.owner_id=n.owner_id
      join public.student_profiles p on p.id=n.owner_id
      left join private.block_b_preferences f on f.owner_id=n.owner_id
    where n.read_at is null and n.available_at<=now() and coalesce(n.snoozed_until,'-infinity')<=now()
      and greatest(n.available_at,coalesce(n.snoozed_until,'-infinity'))>=now()-interval '6 hours'
      and private.block_b_quiet(now(),p.timezone,f.quiet_start,f.quiet_end)=now()
      and private.block_b_reminder_current(n)
    on conflict do nothing;
  end if;
end $$;
create function public.block_b_push_payload(job_id uuid, token uuid) returns jsonb
language sql security definer set search_path='' as $$
  select jsonb_build_object('endpoint',s.endpoint,'public_key',s.public_key,'auth_key',s.auth_key,'tag',n.id,'subscription',s.id,
    'quiet_until',private.block_b_quiet(now(),p.timezone,f.quiet_start,f.quiet_end))
  from private.block_b_jobs j join private.block_b_inbox n on n.owner_id=j.owner_id and n.id=split_part(j.dedupe,':',1)::uuid
  join private.block_b_subscriptions s on s.owner_id=j.owner_id and s.id=split_part(j.dedupe,':',2)::uuid
  join public.student_profiles p on p.id=j.owner_id left join private.block_b_preferences f on f.owner_id=j.owner_id
  where j.id=job_id and j.kind='push' and j.state='running' and j.lease=token and j.lease_until>now()
    and n.delivery_no::text=split_part(j.dedupe,':',3) and n.read_at is null and n.available_at<=now()
    and coalesce(n.snoozed_until,'-infinity')<=now() and private.block_b_reminder_current(n)
$$;

create function public.block_b_finish_integration(job_id uuid, token uuid, result jsonb, code text, retry_seconds int) returns boolean
language plpgsql security definer set search_path='' as $$
declare job private.block_b_jobs; connection private.block_b_classroom; stage text; entry jsonb; subject uuid; external_id text;
begin
  select * into job from private.block_b_jobs where id=job_id and kind in ('classroom','push') and state='running'
    and lease=token and lease_until>now() for update;
  if not found then return false; end if;
  stage:=case when code is null then 'ready' when retry_seconds is not null and job.attempts<4 then 'queued' else 'failed' end;
  if job.kind='push' and code='expired_subscription' then
    delete from private.block_b_subscriptions where owner_id=job.owner_id and id=split_part(job.dedupe,':',2)::uuid;
  elsif job.kind='classroom' then
    select * into connection from private.block_b_classroom where owner_id=job.owner_id for update;
    if not found then return false; end if;
    if result->>'generation' is not null and connection.generation<>(result->>'generation')::uuid then return false; end if;
    if result->>'credential' is not null then
      update private.block_b_classroom set credential=result->>'credential' where owner_id=job.owner_id;
    end if;
    if code is null then
      for entry in select value from jsonb_array_elements(result->'work') loop
        external_id:=entry->>'course';
        select m.course_id into subject from private.block_b_classroom_map m join public.courses c
          on c.owner_id=m.owner_id and c.id=m.course_id and c.archived_at is null
          where m.owner_id=job.owner_id and m.external_course=external_id;
        if subject is null then continue; end if;
        insert into public.assignments as a(owner_id,course_id,title,due_at,link,external_course,external_work,external_due_at,submission_state)
          values(job.owner_id,subject,entry->>'title',(entry->>'due')::timestamptz,entry->>'link',external_id,entry->>'id',
            (entry->>'due')::timestamptz,entry->>'submission')
        on conflict(owner_id,external_course,external_work) do update set
          due_at=case when a.due_override then a.due_at else excluded.external_due_at end,
          external_due_at=excluded.external_due_at, submission_state=excluded.submission_state
          where (a.external_due_at,a.submission_state) is distinct from (excluded.external_due_at,excluded.submission_state);
      end loop;
    end if;
    update private.block_b_classroom set
      sync_status=case when code='reconnect' then 'reconnect' else stage end,error_code=coalesce(code,result->>'warning'),
      catalog=case when code is null then result->'catalog' else catalog end,
      last_sync=case when code is null then now() else last_sync end,
      next_poll=now()+case when stage='failed' then interval '60 minutes' else interval '30 minutes' end
    where owner_id=job.owner_id;
  end if;
  update private.block_b_jobs set state=stage,lease=null,lease_until=null,error_code=code,
    run_after=now()+make_interval(secs=>least(86400,greatest(coalesce(retry_seconds,0),15*2^(job.attempts-1)::int))) where id=job.id;
  return true;
end $$;

alter function public.account_export() rename to block_b_study_export;
revoke all on function public.block_b_study_export() from public,anon,authenticated;
create function public.account_export() returns jsonb
language plpgsql security definer set search_path='' as $$
declare student uuid:=private.block_b_student(); baseline jsonb:=public.block_b_study_export();
begin
  return jsonb_set(baseline,'{block_b}',(baseline->'block_b')||jsonb_build_object(
    'classroom',public.block_b_classroom_view(),
    'notification_preferences',(select to_jsonb(f)-'owner_id' from private.block_b_preferences f where owner_id=student),
    'notifications',coalesce((select jsonb_agg(to_jsonb(n)-'owner_id') from private.block_b_inbox n where owner_id=student),'[]'),
    'push_subscriptions',coalesce((select jsonb_agg(jsonb_build_object('id',s.id,'provider',split_part(s.endpoint,'/',3)))
      from private.block_b_subscriptions s where owner_id=student),'[]')));
end $$;
revoke all on function public.account_export(), public.block_b_oauth(text,text),public.block_b_classroom_view(),
  public.block_b_classroom_manage(text,text,uuid),public.block_b_inbox_view(),public.block_b_inbox_manage(jsonb) from public,anon,authenticated;
grant execute on function public.account_export(),public.block_b_oauth(text,text),public.block_b_classroom_view(),
  public.block_b_classroom_manage(text,text,uuid),public.block_b_inbox_view(),public.block_b_inbox_manage(jsonb) to authenticated;
revoke all on function public.block_b_tick(boolean),public.block_b_push_payload(uuid,uuid),public.block_b_classroom_payload(uuid,uuid),
  public.block_b_classroom_connect(uuid,text,text),public.block_b_finish_integration(uuid,uuid,jsonb,text,int)
  from public,anon,authenticated;
grant execute on function public.block_b_tick(boolean),public.block_b_push_payload(uuid,uuid),public.block_b_classroom_payload(uuid,uuid),
  public.block_b_classroom_connect(uuid,text,text),public.block_b_finish_integration(uuid,uuid,jsonb,text,int) to service_role;
commit;
