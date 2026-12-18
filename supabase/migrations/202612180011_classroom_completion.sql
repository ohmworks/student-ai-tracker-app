begin;
-- Classroom completion: provider title/link tracking, removed coursework, submission-driven
-- completion, an owner-scoped inline claim (no cron needed) and a richer read model.
alter table public.assignments add column external_title text, add column external_removed_at timestamptz;

-- Claims the student's due Classroom job for an inline (request-time) sync. A stale connection
-- is queued first, so page loads and "Sync now" work without a separately deployed scheduler.
create function public.block_b_claim_classroom(student uuid, force boolean default false) returns jsonb
language plpgsql security definer set search_path='' as $$
declare job private.block_b_jobs; connection private.block_b_classroom;
begin
  select * into connection from private.block_b_classroom where owner_id=student for update;
  if not found or connection.sync_status='reconnect' then return null; end if;
  update private.block_b_jobs set state=case when attempts>=4 then 'failed' else 'queued' end,
    lease=null,lease_until=null,error_code='lease_expired',run_after=now()
    where owner_id=student and kind='classroom' and state='running' and lease_until<=now();
  if connection.next_poll<=now() or force then
    perform private.block_b_enqueue_classroom(student);
    update private.block_b_jobs set run_after=now() where owner_id=student and kind='classroom' and state='queued' and force;
    update private.block_b_classroom set next_poll=now()+interval '30 minutes',sync_status='queued' where owner_id=student;
  elsif connection.sync_status='queued' and not exists(select 1 from private.block_b_jobs
    where owner_id=student and kind='classroom' and state in ('queued','running')) then
    update private.block_b_classroom set sync_status='failed',error_code=coalesce(error_code,'google_unavailable') where owner_id=student;
    return null;
  end if;
  if not pg_try_advisory_xact_lock(hashtextextended(student::text,712)) then return null; end if;
  if (select count(*) from private.block_b_jobs where owner_id=student and state='running')>=2 then return null; end if;
  select * into job from private.block_b_jobs where owner_id=student and kind='classroom' and state='queued' and run_after<=now()
    order by run_after,id limit 1 for update skip locked;
  if not found then return null; end if;
  update private.block_b_jobs set state='running',attempts=attempts+1,lease=gen_random_uuid(),lease_until=now()+interval '110 seconds'
    where id=job.id returning * into job;
  return to_jsonb(job);
end $$;

create or replace function public.block_b_classroom_view() returns jsonb
language sql security definer set search_path='' as $$
  select (to_jsonb(c)-'credential'-'generation'-'google_subject'-'owner_id')||jsonb_build_object('mappings',
    coalesce((select jsonb_agg(to_jsonb(m)-'owner_id') from private.block_b_classroom_map m where m.owner_id=c.owner_id),'[]'),
    'imported',coalesce((select jsonb_object_agg(x.external_course,x.total) from (select a.external_course,count(*) total
      from public.assignments a where a.owner_id=c.owner_id and a.external_work is not null and a.archived_at is null
      group by a.external_course) x),'{}'),
    'upcoming',coalesce((select jsonb_agg(jsonb_build_object('id',a.id,'course_id',a.course_id,'external_course',a.external_course,
      'title',a.title,'due_at',a.due_at,'status',a.status,'link',a.link,'submission_state',a.submission_state) order by a.due_at nulls last,a.title)
      from (select * from public.assignments a where a.owner_id=c.owner_id and a.external_work is not null and a.archived_at is null
        and (a.due_at is null or a.due_at>=now()-interval '1 day') order by a.due_at nulls last,a.title limit 15) a),'[]'))
    from private.block_b_classroom c where owner_id=private.block_b_student()
$$;

create or replace function public.block_b_finish_integration(job_id uuid, token uuid, result jsonb, code text, retry_seconds int) returns boolean
language plpgsql security definer set search_path='' as $$
declare job private.block_b_jobs; connection private.block_b_classroom; stage text; entry jsonb; subject uuid; external_id text;
  finished constant text[]:=array['TURNED_IN','RETURNED'];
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
      for entry in select value from jsonb_array_elements(coalesce(result->'work','[]')) loop
        external_id:=entry->>'course';
        select m.course_id into subject from private.block_b_classroom_map m join public.courses c
          on c.owner_id=m.owner_id and c.id=m.course_id and c.archived_at is null
          where m.owner_id=job.owner_id and m.external_course=external_id;
        if subject is null then continue; end if;
        insert into public.assignments as a(owner_id,course_id,title,due_at,link,external_course,external_work,external_due_at,
          submission_state,external_title,status)
          values(job.owner_id,subject,entry->>'title',(entry->>'due')::timestamptz,entry->>'link',external_id,entry->>'id',
            (entry->>'due')::timestamptz,entry->>'submission',entry->>'title',
            case when entry->>'submission'=any(finished) then 'done' else 'todo' end)
        on conflict(owner_id,external_course,external_work) do update set
          due_at=case when a.due_override then a.due_at else excluded.external_due_at end,
          external_due_at=excluded.external_due_at, submission_state=excluded.submission_state,
          -- A local title or link edit is kept; untouched provider values follow Classroom.
          title=case when a.title=a.external_title then excluded.title else a.title end, external_title=excluded.external_title,
          link=case when a.link is null or a.link like 'https://classroom.google.com/%' then excluded.link else a.link end,
          -- Turning work in completes the task once; reopening it locally afterwards is respected.
          status=case when excluded.submission_state=any(finished) and coalesce(a.submission_state,'')<>all(finished)
            then 'done' else a.status end,
          archived_at=case when a.external_removed_at is not null then null else a.archived_at end, external_removed_at=null
          where (a.external_due_at,a.submission_state,a.external_title,a.link,a.external_removed_at) is distinct from
            (excluded.external_due_at,excluded.submission_state,excluded.external_title,excluded.link,null);
      end loop;
      -- Coursework deleted or unpublished in a fully read course leaves the tracker (restored if republished).
      update public.assignments a set archived_at=now(),external_removed_at=now()
        where a.owner_id=job.owner_id and a.archived_at is null and a.external_work is not null
          and a.external_course in (select jsonb_array_elements_text(coalesce(result->'courses','[]')))
          and not exists(select 1 from jsonb_array_elements(coalesce(result->'work','[]')) w
            where w->>'course'=a.external_course and w->>'id'=a.external_work);
    end if;
    update private.block_b_classroom set
      sync_status=case when code='reconnect' then 'reconnect' else stage end,error_code=coalesce(code,result->>'warning'),
      catalog=case when code is null then coalesce(result->'catalog','[]') else catalog end,
      last_sync=case when code is null then now() else last_sync end,
      next_poll=now()+case when stage='failed' then interval '60 minutes' else interval '30 minutes' end
    where owner_id=job.owner_id;
  end if;
  update private.block_b_jobs set state=stage,lease=null,lease_until=null,error_code=code,
    run_after=now()+make_interval(secs=>least(86400,greatest(coalesce(retry_seconds,0),15*2^(job.attempts-1)::int))) where id=job.id;
  return true;
end $$;

revoke all on function public.block_b_claim_classroom(uuid,boolean) from public,anon,authenticated;
grant execute on function public.block_b_claim_classroom(uuid,boolean) to service_role;
commit;
