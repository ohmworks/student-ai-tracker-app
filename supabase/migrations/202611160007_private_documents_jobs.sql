begin;

-- Keeping bounded originals in private PostgreSQL storage makes upload, quota
-- reservation, erasure and backup atomic. No object URLs or orphan files exist.
create table private.block_b_documents (
  id uuid primary key, owner_id uuid not null references public.student_profiles(id) on delete cascade,
  semester_id uuid not null, course_id uuid, kind text not null check(kind in ('timetable','notes','question')),
  filename text not null check(length(filename) between 1 and 160),
  mime text not null check(mime in ('application/pdf','image/jpeg','image/png')),
  bytes bytea not null check(octet_length(bytes) between 1 and 3145728),
  pages integer not null check(pages between 1 and 15),
  state text not null default 'queued' check(state in ('queued','ready','failed')),
  extraction jsonb, error_code text, created_at timestamptz not null default now(), activated_at timestamptz,
  unique(owner_id,id),
  foreign key(owner_id,semester_id) references public.semesters(owner_id,id) on delete cascade,
  foreign key(owner_id,course_id) references public.courses(owner_id,id) on delete cascade,
  check ((kind='timetable')=(course_id is null)),
  check (kind<>'question' or mime<>'application/pdf')
);
create index block_b_documents_owner on private.block_b_documents(owner_id,semester_id,course_id);
create table private.block_b_jobs (
  id uuid primary key default gen_random_uuid(), owner_id uuid not null references public.student_profiles(id) on delete cascade,
  document_id uuid, kind text not null check(kind in ('document','classroom','push')),
  dedupe text not null, state text not null default 'queued' check(state in ('queued','running','ready','failed')),
  attempts integer not null default 0, run_after timestamptz not null default now(), lease uuid, lease_until timestamptz,
  error_code text, created_at timestamptz not null default now(),
  unique(owner_id,kind,dedupe),
  foreign key(owner_id,document_id) references private.block_b_documents(owner_id,id) on delete cascade
);
create index block_b_jobs_due on private.block_b_jobs(state,run_after);
create table private.block_b_usage (
  owner_id uuid not null references public.student_profiles(id) on delete cascade,
  bucket text not null, day date not null, hits integer not null, primary key(owner_id,bucket,day)
);
create function private.block_b_budget(student uuid, meter text, cap int) returns boolean
language sql set search_path='' as $$
  with spent as (
    insert into private.block_b_usage as u values(student,meter,(now() at time zone 'UTC')::date,1)
    on conflict(owner_id,bucket,day) do update set hits=u.hits+1 where u.hits<cap returning 1
  ) select exists(select 1 from spent)
$$;
create function private.block_b_student() returns uuid language plpgsql stable set search_path='' as $$
begin
  if auth.uid() is null or not public.account_session_live() then raise insufficient_privilege; end if;
  return auth.uid();
end $$;

-- Service callers have already checked the verified live session and file
-- structure. Ownership and quota checks are independently enforced here.
create function public.block_b_upload(student uuid, input jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare doc uuid:=(input->>'id')::uuid; sem uuid:=(input->>'semester_id')::uuid;
  subject uuid:=(input->>'course_id')::uuid; purpose text:=input->>'kind';
  content bytea:=decode(input->>'base64','base64'); previous private.block_b_documents;
begin
  perform 1 from public.student_profiles where id=student for update;
  if not found then raise insufficient_privilege; end if;
  if not exists(select 1 from public.semesters where owner_id=student and id=sem and archived_at is null and onboarding_completed_at is not null)
    or (purpose<>'timetable' and not exists(select 1 from public.courses where owner_id=student and id=subject and semester_id=sem and archived_at is null))
    then raise insufficient_privilege; end if;
  select * into previous from private.block_b_documents where owner_id=student and id=doc;
  if found then
    if previous.bytes<>content or previous.kind<>purpose or previous.semester_id<>sem or previous.course_id is distinct from subject then
      raise unique_violation;
    end if;
    return jsonb_build_object('id',doc,'state',previous.state);
  end if;
  if (select coalesce(sum(octet_length(bytes)),0)+octet_length(content)>32*1024*1024 or count(*)>=50
      from private.block_b_documents where owner_id=student)
    or not private.block_b_budget(student,'upload',20) then
    return jsonb_build_object('limited',true);
  end if;
  insert into private.block_b_documents(id,owner_id,semester_id,course_id,kind,filename,mime,bytes,pages,state)
    values(doc,student,sem,subject,purpose,input->>'filename',input->>'mime',content,(input->>'pages')::int,
      case when purpose='question' then 'ready' else 'queued' end);
  if purpose<>'question' then
    insert into private.block_b_jobs(owner_id,document_id,kind,dedupe) values(student,doc,'document',doc::text);
  end if;
  return jsonb_build_object('id',doc,'state',case when purpose='question' then 'ready' else 'queued' end);
end $$;
create function public.block_b_allow_upload() returns boolean
language sql security definer set search_path='' as $$
  select private.block_b_budget(private.block_b_student(),'upload_intake',60)
$$;
revoke all on function public.block_b_allow_upload() from public,anon,authenticated;
grant execute on function public.block_b_allow_upload() to authenticated;

create function public.block_b_original(document uuid) returns jsonb
language sql security definer set search_path='' as $$
  select jsonb_build_object('filename',filename,'mime',mime,'base64',encode(bytes,'base64'))
    from private.block_b_documents where owner_id=private.block_b_student() and id=document
$$;
create function public.block_b_document_action(document uuid, action text, request_key uuid) returns boolean
language plpgsql security definer set search_path='' as $$
declare student uuid:=private.block_b_student();
begin
  if not public.account_rate('write') then return false; end if;
  if action='delete' then
    delete from private.block_b_documents where owner_id=student and id=document;
    return found;
  end if;
  if action<>'retry' then raise invalid_parameter_value; end if;
  update private.block_b_documents set state='queued',error_code=null where owner_id=student and id=document and state='failed';
  if not found then
    return exists(select 1 from private.block_b_jobs where owner_id=student and document_id=document and dedupe=request_key::text);
  end if;
  if not private.block_b_budget(student,'document_retry',10) then raise unique_violation; end if;
  insert into private.block_b_jobs(owner_id,document_id,kind,dedupe) values(student,document,'document',request_key::text)
    on conflict do nothing;
  if not found then raise unique_violation; end if;
  return true;
end $$;

create function public.block_b_claim() returns jsonb
language plpgsql security definer set search_path='' as $$
declare job private.block_b_jobs; doc private.block_b_documents;
begin
  with expired as (
    update private.block_b_jobs set state=case when attempts>=4 then 'failed' else 'queued' end,
      lease=null,lease_until=null,error_code='lease_expired',run_after=now()+make_interval(secs=>15*attempts)
      where state='running' and lease_until<=now() returning owner_id,document_id,state
  )
  update private.block_b_documents d set state='failed',error_code='lease_expired'
    from expired e where e.owner_id=d.owner_id and e.document_id=d.id and e.state='failed';
  select j.* into job from private.block_b_jobs j
    where j.state='queued' and j.run_after<=now()
      and (select count(*) from private.block_b_jobs a where a.owner_id=j.owner_id and a.state='running')<2
    order by j.run_after,j.id limit 1 for update of j skip locked;
  if not found then return null; end if;
  -- Serialize claims for the same owner, without blocking the job queue.
  if not pg_try_advisory_xact_lock(hashtextextended(job.owner_id::text,712)) then return null; end if;
  if (select count(*) from private.block_b_jobs where owner_id=job.owner_id and state='running')>=2 then return null; end if;
  update private.block_b_jobs set state='running',attempts=attempts+1,lease=gen_random_uuid(),lease_until=now()+interval '110 seconds'
    where id=job.id returning * into job;
  if job.kind='document' then
    select * into doc from private.block_b_documents where id=job.document_id and owner_id=job.owner_id;
    if not found then raise foreign_key_violation; end if;
  end if;
  return to_jsonb(job) || case when job.kind='document' then jsonb_build_object('document',
    (to_jsonb(doc)-'bytes')||jsonb_build_object('base64',encode(doc.bytes,'base64'))) else '{}'::jsonb end;
end $$;

create function public.block_b_finish_document(job_id uuid, token uuid, result jsonb, code text, retry_seconds int)
returns boolean language plpgsql security definer set search_path='' as $$
declare job private.block_b_jobs; next_state text;
begin
  select * into job from private.block_b_jobs where id=job_id and kind='document' and state='running'
    and lease=token and lease_until>now() for update;
  if not found then return false; end if;
  next_state:=case when code is null then 'ready' when retry_seconds is not null and job.attempts<4 then 'queued' else 'failed' end;
  if code is null and (result is null or octet_length(result::text)>160000) then raise invalid_parameter_value; end if;
  update private.block_b_documents set state=next_state,extraction=result,error_code=code
    where owner_id=job.owner_id and id=job.document_id;
  update private.block_b_jobs set state=next_state,error_code=code,lease=null,lease_until=null,
    run_after=now()+make_interval(secs=>least(3600,greatest(coalesce(retry_seconds,0),15*2^(job.attempts-1)::int)))
    where id=job.id;
  return true;
end $$;
create function public.block_b_prune() returns void
language sql security definer set search_path='' as $$
  delete from private.block_b_documents where
    (kind in ('question','timetable') and created_at<now()-interval '7 days');
  delete from private.block_b_jobs where state in ('ready','failed') and created_at<now()-interval '30 days';
  delete from private.block_b_usage where day<(now() at time zone 'UTC')::date-30;
$$;

revoke all on function public.block_b_upload(uuid,jsonb), public.block_b_claim(),
  public.block_b_finish_document(uuid,uuid,jsonb,text,int), public.block_b_prune() from public,anon,authenticated;
grant execute on function public.block_b_upload(uuid,jsonb), public.block_b_claim(),
  public.block_b_finish_document(uuid,uuid,jsonb,text,int), public.block_b_prune() to service_role;
revoke all on function public.block_b_original(uuid), public.block_b_document_action(uuid,text,uuid) from public,anon,authenticated;
grant execute on function public.block_b_original(uuid), public.block_b_document_action(uuid,text,uuid) to authenticated;
commit;
