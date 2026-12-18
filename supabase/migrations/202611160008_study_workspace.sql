begin;
alter table public.assignments
  add column kind text not null default 'assignment' check(kind in ('assignment','project','practical','exam')),
  add column priority smallint not null default 2 check(priority between 1 and 3),
  add column effort_minutes integer not null default 60 check(effort_minutes between 5 and 6000),
  add column link text check(length(link)<=800 and link ~ '^https?://'),
  add column reminder_minutes integer default 60 check(reminder_minutes between 0 and 10080),
  add column external_course text, add column external_work text, add column submission_state text,
  add column external_due_at timestamptz, add column due_override boolean not null default false,
  add constraint assignment_classroom_identity unique(owner_id,external_course,external_work);
revoke insert,update on public.assignments from authenticated;

create table private.block_b_topics (
  id uuid primary key, owner_id uuid not null, course_id uuid not null,
  title text not null check(length(btrim(title)) between 1 and 120),
  progress int not null default 0 check(progress between 0 and 100),
  practice text not null default '' check(length(practice)<=2000),
  unique(owner_id,id), foreign key(owner_id,course_id) references public.courses(owner_id,id) on delete cascade
);
create table private.block_b_sessions (
  id uuid primary key, owner_id uuid not null, course_id uuid not null,
  title text not null check(length(btrim(title)) between 1 and 120),
  kind text not null check(kind in ('study','revision','practice')),
  starts_at timestamptz not null, ends_at timestamptz not null,
  assignment_id uuid, reminder_minutes int default 10 check(reminder_minutes between 0 and 10080),
  done boolean not null default false,
  foreign key(owner_id,course_id) references public.courses(owner_id,id) on delete cascade,
  foreign key(owner_id,assignment_id) references public.assignments(owner_id,id) on delete cascade,
  check(ends_at>starts_at and ends_at-starts_at<=interval '8 hours')
);
create index block_b_session_times on private.block_b_sessions(owner_id,starts_at,ends_at);
create function private.block_b_avoid_overlap() returns trigger language plpgsql set search_path='' as $$
begin
  perform pg_advisory_xact_lock(hashtextextended(new.owner_id::text,733));
  if tg_table_name='lecture_occurrences' then
    if new.status in ('cancelled','rescheduled') or new.schedule_suppressed then return new; end if;
    if exists(select 1 from private.block_b_sessions s where s.owner_id=new.owner_id
      and s.starts_at<new.ends_at and s.ends_at>new.starts_at) then
      raise exception 'This class overlaps a saved study session. Move the study session first.' using errcode='23514';
    end if;
  elsif exists(select 1 from private.block_b_sessions s where s.owner_id=new.owner_id and s.id<>new.id
      and s.starts_at<new.ends_at and s.ends_at>new.starts_at)
    or exists(select 1 from public.lecture_occurrences l where l.owner_id=new.owner_id and not l.schedule_suppressed
      and l.status not in ('cancelled','rescheduled') and l.starts_at<new.ends_at and l.ends_at>new.starts_at) then
    raise exception 'A study session overlaps a class or another session.' using errcode='23514';
  end if;
  return new;
end $$;
create trigger block_b_session_overlap before insert or update of starts_at,ends_at
  on private.block_b_sessions for each row execute function private.block_b_avoid_overlap();
create trigger block_b_lecture_overlap before insert or update of starts_at,ends_at,status,schedule_suppressed
  on public.lecture_occurrences for each row execute function private.block_b_avoid_overlap();

create table private.block_b_turns (
  id uuid primary key default gen_random_uuid(), owner_id uuid not null, course_id uuid not null,
  question text not null check(length(question)<=3000), answer text,
  mode text not null check(mode in ('short','hints','steps')), grounded boolean not null,
  sources jsonb not null default '[]', state text not null default 'pending' check(state in ('pending','ready','failed')),
  created_at timestamptz not null default now(),
  foreign key(owner_id,course_id) references public.courses(owner_id,id) on delete cascade
);
create function private.block_b_remove_notes_history() returns trigger language plpgsql set search_path='' as $$
begin
  if old.kind='notes' then
    delete from private.block_b_turns t where t.owner_id=old.owner_id and t.course_id=old.course_id
      and t.sources @> jsonb_build_array(jsonb_build_object('id',old.id));
  end if;
  return old;
end $$;
create trigger block_b_remove_notes_history before delete on private.block_b_documents
  for each row execute function private.block_b_remove_notes_history();

create function public.block_b_ask(course uuid, question text, mode text, grounded boolean, image uuid, request_key uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare student uuid:=private.block_b_student(); sources jsonb:='[]'; picture jsonb; history jsonb; query tsquery;
begin
  perform 1 from public.courses where owner_id=student and id=course and archived_at is null for update;
  if not found then raise insufficient_privilege; end if;
  if exists(select 1 from private.block_b_turns where owner_id=student and id=request_key) then return '{"duplicate":true}'; end if;
  if (select count(*) from private.block_b_turns where owner_id=student and course_id=course)>=500
    or not private.block_b_budget(student,'tutor',30) then return '{"limited":true}'; end if;
  if image is not null then
    select jsonb_build_object('mime',mime,'base64',encode(bytes,'base64')) into picture from private.block_b_documents
      where owner_id=student and course_id=course and id=image and kind='question' and state='ready';
    if picture is null then raise insufficient_privilege; end if;
  end if;
  if grounded then
    query:=websearch_to_tsquery('english',left(regexp_replace(question,'[^[:alnum:] ]',' ','g'),1000));
    -- Rank by the number of question terms present, after owner and subject filtering.
    select coalesce(jsonb_agg(sub.source),'[]') into sources from (
      select jsonb_build_object('id',d.id,'name',d.filename,'page',(p->>'page')::int,'text',left(p->>'text',4200)) source
      from private.block_b_documents d cross join lateral jsonb_array_elements(coalesce(d.extraction->'pages','[]')) p
      cross join lateral (select to_tsvector('english',p->>'text') as terms) t
      cross join lateral (select count(*) score from unnest(tsvector_to_array(to_tsvector('english',question))) term
        where term=any(tsvector_to_array(t.terms))) r
      where d.owner_id=student and d.course_id=course and d.kind='notes' and d.state='ready' and r.score>0
      order by r.score desc,ts_rank(t.terms,query) desc,d.id,(p->>'page')::int limit 5
    ) sub;
    if sources='[]' then return '{"no_sources":true}'; end if;
  else
    select coalesce(jsonb_agg(jsonb_build_object('question',t.question,'answer',left(t.answer,2000)) order by t.created_at),'[]') into history
      from (select v.question,v.answer,v.created_at from private.block_b_turns v where owner_id=student
        and course_id=course and state='ready' and not v.grounded order by created_at desc limit 4) t;
  end if;
  insert into private.block_b_turns(id,owner_id,course_id,question,mode,grounded)
    values(request_key,student,course,question,mode,grounded);
  return jsonb_build_object('turn',request_key,'sources',sources,'image',picture,'history',history);
end $$;
create function public.block_b_answer(student uuid, turn uuid, answer_text text, references_used jsonb) returns boolean
language plpgsql security definer set search_path='' as $$
declare item private.block_b_turns; ref jsonb;
begin
  select * into item from private.block_b_turns where id=turn and owner_id=student and state='pending' for update;
  if not found then return false; end if;
  if answer_text is not null then
    for ref in select * from jsonb_array_elements(references_used) loop
      perform 1 from private.block_b_documents where owner_id=student and id=(ref->>'id')::uuid and course_id=item.course_id
        and state='ready' and kind='notes' and exists(select 1 from jsonb_array_elements(extraction->'pages') pg
          where pg->>'page'=ref->>'page') for share;
      if not found then return false; end if;
    end loop;
  end if;
  update private.block_b_turns set state=case when answer_text is null then 'failed' else 'ready' end,
    answer=left(answer_text,12000),sources=coalesce(references_used,'[]') where id=turn and owner_id=student;
  return true;
end $$;

create function public.block_b_mutate(request_key uuid, input jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare student uuid:=private.block_b_student(); sem uuid:=(input->>'semester_id')::uuid;
  op text:=input->>'operation'; zone text; subject uuid; target uuid; entry jsonb;
  first_at timestamptz; last_at timestamptz; linked uuid; previous private.account_requests; step jsonb;
  row_number int:=0; result jsonb:='{"status":200}';
begin
  if request_key is null or octet_length(input::text)>56000 then raise invalid_parameter_value; end if;
  if not public.account_rate('write') then return '{"status":429}'; end if;
  delete from private.account_requests where owner_id=student and expires_at<=now();
  insert into private.account_requests(owner_id,route,key,payload_hash)
    values(student,'block_b',request_key,sha256(convert_to(input::text,'UTF8'))) on conflict do nothing;
  select * into previous from private.account_requests where owner_id=student and route='block_b' and key=request_key for update;
  if previous.payload_hash<>sha256(convert_to(input::text,'UTF8')) then return '{"status":409}'; end if;
  if previous.response is not null then return previous.response; end if;
  select p.timezone into zone from public.student_profiles p join public.semesters s on s.owner_id=p.id
    where p.id=student and s.id=sem and s.archived_at is null and s.onboarding_completed_at is not null for update of s;
  if not found then return '{"status":404}'; end if;
  if op='activate' then
    target:=(input->>'document')::uuid;
    perform 1 from private.block_b_documents where owner_id=student and semester_id=sem and id=target
      and kind='timetable' and state='ready' and activated_at is null for update;
    if not found then return '{"status":409}'; end if;
    if jsonb_array_length(input->'rows') not between 1 and 25 then raise invalid_parameter_value; end if;
    for entry in select value from jsonb_array_elements(input->'rows') loop
      row_number:=row_number+1;
      step:=public.academic_schedule_write(md5(request_key::text||':import:'||row_number::text)::uuid,
        entry||jsonb_build_object('operation','rule','semester_id',sem));
      if step->>'status'='429' then raise exception 'Too many schedule changes. Wait a minute and retry.' using errcode='23514'; end if;
      if step->>'status'<>'200' then raise exception 'A timetable row could not be activated.' using errcode='23514'; end if;
    end loop;
    update private.block_b_documents set activated_at=now() where owner_id=student and id=target;
  elsif op='sessions' then
    if jsonb_array_length(input->'rows') not between 1 and 30 then raise invalid_parameter_value; end if;
    perform pg_advisory_xact_lock(hashtextextended(student::text,733));
    if (select count(*) from private.block_b_sessions where owner_id=student)>=1500 then return '{"status":429}'; end if;
    for entry in select value from jsonb_array_elements(input->'rows') loop
      subject:=(entry->>'course_id')::uuid;
      target:=(entry->>'id')::uuid;
      linked:=(entry->>'assignment_id')::uuid;
      if not exists(select 1 from public.courses where id=subject and owner_id=student and semester_id=sem and archived_at is null)
        or (linked is not null and not exists(select 1 from public.assignments where owner_id=student and id=linked and course_id=subject and archived_at is null))
        then raise insufficient_privilege; end if;
      first_at:=private.class_instant((entry->>'start')::timestamp,zone);
      last_at:=private.class_instant((entry->>'end')::timestamp,zone);
      if first_at is null or last_at is null then raise exception 'A selected local study time does not exist.' using errcode='23514'; end if;
      if entry->>'id' is null then
        insert into private.block_b_sessions(id,owner_id,course_id,title,kind,assignment_id,starts_at,ends_at,reminder_minutes,done)
          values(gen_random_uuid(),student,subject,entry->>'title',entry->>'kind',linked,first_at,last_at,
            (entry->>'reminder_minutes')::int,(entry->>'done')::boolean);
      else
        update private.block_b_sessions set title=entry->>'title',kind=entry->>'kind',starts_at=first_at,ends_at=last_at,
          reminder_minutes=(entry->>'reminder_minutes')::int,done=(entry->>'done')::boolean
          where owner_id=student and id=target and course_id=subject;
        if not found then raise insufficient_privilege; end if;
      end if;
    end loop;
  else
    subject:=(input->>'course_id')::uuid; target:=(input->>'id')::uuid;
    if not exists(select 1 from public.courses where id=subject and owner_id=student and semester_id=sem and archived_at is null)
      then raise insufficient_privilege; end if;
    case op
      when 'task' then
        first_at:=private.class_instant((input->>'due')::timestamp,zone);
        if input->>'due' is not null and first_at is null then
          raise exception 'That deadline does not exist in your timezone. Choose a different time.' using errcode='23514';
        end if;
        if target is null then
          if (select count(*) from public.assignments where owner_id=student and course_id=subject and archived_at is null)>=500
            then return '{"status":429}'; end if;
          insert into public.assignments(owner_id,course_id,title,due_at,kind,priority,effort_minutes,status,link,reminder_minutes)
            values(student,subject,input->>'title',first_at,input->>'kind',(input->>'priority')::smallint,
              (input->>'effort_minutes')::int,input->>'status',input->>'link',(input->>'reminder_minutes')::int);
        else
          update public.assignments set title=input->>'title',due_at=case when coalesce((input->>'keep_due')::boolean,false) then due_at else first_at end,kind=input->>'kind',priority=(input->>'priority')::smallint,
            effort_minutes=(input->>'effort_minutes')::int,status=input->>'status',link=input->>'link',
            reminder_minutes=(input->>'reminder_minutes')::int,
            due_override=due_override or (not coalesce((input->>'keep_due')::boolean,false) and external_work is not null and due_at is distinct from first_at)
            where owner_id=student and course_id=subject and id=target and archived_at is null;
          if not found then return '{"status":404}'; end if;
        end if;
      when 'archive_task' then
        update public.assignments set archived_at=now() where owner_id=student and course_id=subject and id=target and archived_at is null;
      when 'remove_session' then
        delete from private.block_b_sessions where owner_id=student and course_id=subject and id=target;
      when 'topic' then
        if target is null then
          if (select count(*) from private.block_b_topics where owner_id=student and course_id=subject)>=100 then return '{"status":429}'; end if;
          insert into private.block_b_topics values(gen_random_uuid(),student,subject,input->>'title',(input->>'progress')::int,input->>'practice');
        else
          update private.block_b_topics set title=input->>'title',progress=(input->>'progress')::int,practice=input->>'practice'
            where owner_id=student and course_id=subject and id=target;
          if not found then return '{"status":404}'; end if;
        end if;
      when 'remove_topic' then
        delete from private.block_b_topics where owner_id=student and course_id=subject and id=target;
      else raise invalid_parameter_value;
    end case;
  end if;
  update private.account_requests set response=result where owner_id=student and route='block_b' and key=request_key;
  return result;
end $$;

create function public.block_b_workspace(semester uuid, view_name text, selected_course uuid default null) returns jsonb
language plpgsql security definer set search_path='' as $$
declare student uuid:=private.block_b_student(); ids uuid[];
begin
  select coalesce(array_agg(id),'{}') into ids from public.courses
    where owner_id=student and semester_id=semester and archived_at is null;
  return case view_name
  when 'documents' then jsonb_build_object('documents',coalesce((select jsonb_agg(
    (to_jsonb(d)-'bytes'-'owner_id')||case when d.kind='notes' then jsonb_build_object('extraction',null,'warning',d.extraction->>'warning','indexed_pages',jsonb_array_length(d.extraction->'pages')) else '{}'::jsonb end
    order by d.created_at desc) from private.block_b_documents d where owner_id=student and semester_id=semester
    and ((selected_course is null and kind='timetable') or (course_id=selected_course and course_id=any(ids) and kind='notes'))),'[]'))
  when 'tutor' then jsonb_build_object('turns',coalesce((select jsonb_agg(to_jsonb(t)-'owner_id' order by t.created_at) from
    (select * from private.block_b_turns where owner_id=student and course_id=selected_course and course_id=any(ids)
      order by created_at desc limit 40) t),'[]'))
  when 'work' then jsonb_build_object(
    'tasks',coalesce((select jsonb_agg(to_jsonb(a)-'owner_id' order by a.due_at nulls last,a.id)
      from public.assignments a where owner_id=student and course_id=any(ids) and archived_at is null),'[]'),
    'sessions',coalesce((select jsonb_agg(to_jsonb(s)-'owner_id' order by s.starts_at,s.id)
      from private.block_b_sessions s where owner_id=student and course_id=any(ids)),'[]'),
    'topics',coalesce((select jsonb_agg(to_jsonb(t)-'owner_id' order by t.title,t.id)
      from private.block_b_topics t where owner_id=student and course_id=any(ids)),'[]'),
    'busy',coalesce((select jsonb_agg(jsonb_build_object('starts_at',b.starts_at,'ends_at',b.ends_at)) from (
      select l.starts_at,l.ends_at from public.lecture_occurrences l where l.owner_id=student and not l.schedule_suppressed
        and l.status not in ('cancelled','rescheduled') and l.ends_at>now() and l.starts_at<now()+interval '31 days'
      union all select s.starts_at,s.ends_at from private.block_b_sessions s where s.owner_id=student
        and s.ends_at>now() and s.starts_at<now()+interval '31 days') b),'[]'))
  else '{}'::jsonb end;
end $$;

alter function public.account_export() rename to block_b_baseline_export;
revoke all on function public.block_b_baseline_export() from public,anon,authenticated;
create function public.account_export() returns jsonb
language plpgsql security definer set search_path='' as $$
declare student uuid:=private.block_b_student();
begin
  return public.block_b_baseline_export() || jsonb_build_object('block_b',jsonb_build_object(
    'documents',coalesce((select jsonb_agg(to_jsonb(d)-'owner_id'-'bytes') from private.block_b_documents d where owner_id=student),'[]'),
    'jobs',coalesce((select jsonb_agg(to_jsonb(j)-'owner_id'-'lease'-'dedupe') from private.block_b_jobs j where owner_id=student),'[]'),
    'usage',coalesce((select jsonb_agg(to_jsonb(u)-'owner_id') from private.block_b_usage u where owner_id=student),'[]'),
    'tutor_turns',coalesce((select jsonb_agg(to_jsonb(t)-'owner_id') from private.block_b_turns t where owner_id=student),'[]'),
    'study_sessions',coalesce((select jsonb_agg(to_jsonb(s)-'owner_id') from private.block_b_sessions s where owner_id=student),'[]'),
    'topics',coalesce((select jsonb_agg(to_jsonb(t)-'owner_id') from private.block_b_topics t where owner_id=student),'[]')
  ));
end $$;
revoke all on function public.account_export(), public.block_b_workspace(uuid,text,uuid),
  public.block_b_mutate(uuid,jsonb),public.block_b_ask(uuid,text,text,boolean,uuid,uuid) from public,anon,authenticated;
grant execute on function public.account_export(), public.block_b_workspace(uuid,text,uuid),
  public.block_b_mutate(uuid,jsonb),public.block_b_ask(uuid,text,text,boolean,uuid,uuid) to authenticated;
revoke all on function public.block_b_answer(uuid,uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.block_b_answer(uuid,uuid,text,jsonb) to service_role;
commit;
