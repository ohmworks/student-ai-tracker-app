begin;
alter table public.onboarding_drafts add column base_semester_updated_at timestamptz;

create function private.semester_stamp() returns trigger language plpgsql set search_path='' as $$
begin new.updated_at:=greatest(clock_timestamp(),old.updated_at+interval '1 microsecond'); return new; end $$;
create trigger zz_semester_stamp before update on public.semesters for each row execute function private.semester_stamp();
create function private.touch_semester() returns trigger language plpgsql security definer set search_path='' as $$
declare sid uuid;
begin
 if tg_table_name='courses' or tg_table_name='academic_exceptions' then sid:=new.semester_id;
 else select semester_id into sid from public.courses where owner_id=new.owner_id and id=new.course_id; end if;
 update public.semesters set updated_at=clock_timestamp() where owner_id=new.owner_id and id=sid;
 return new;
end $$;
do $$ declare t text; begin
 foreach t in array array['courses','academic_exceptions','attendance_policies','opening_attendance_balances'] loop
 execute format('create trigger zz_touch_semester after insert or update on public.%I for each row execute function private.touch_semester()',t);
 end loop;
end $$;

-- Validate the complete proposal in the database, including calls made directly
-- to PostgREST. Table constraints supply bounded values and ownership checks too.
create function private.validate_onboarding_payload(p jsonb) returns void language plpgsql set search_path='' as $$
declare x jsonb; s jsonb:=p->'semester'; start_date date; end_date date; n text;
begin
 if jsonb_typeof(p) is distinct from 'object' or p-array['semester','identity','courses','exceptions','policy','balances']<>'{}'::jsonb then raise check_violation; end if;
 foreach n in array array['semester','identity','policy'] loop
 if jsonb_typeof(p->n) is distinct from 'object' then raise check_violation; end if; end loop;
 foreach n in array array['courses','exceptions','balances'] loop
 if jsonb_typeof(p->n) is distinct from 'array' or jsonb_array_length(p->n)>200 then raise check_violation; end if; end loop;
 if jsonb_array_length(p->'courses') not between 1 and 100 or jsonb_array_length(p->'exceptions')>100 then raise check_violation; end if;
 if coalesce(length(btrim(s->>'name')),0) not between 1 and 120 or coalesce(length(btrim(s->>'academic_year')),0) not between 1 and 120 or
    coalesce(s->>'starts_on','') !~ '^\d{4}-\d{2}-\d{2}$' or coalesce(s->>'ends_on','') !~ '^\d{4}-\d{2}-\d{2}$' or
    not exists(select 1 from pg_catalog.pg_timezone_names where name=s->>'timezone' and name !~ '^(posix|right)/') then raise check_violation; end if;
 start_date:=(s->>'starts_on')::date;end_date:=(s->>'ends_on')::date;
 if end_date<start_date or jsonb_typeof(s->'working_weekdays') is distinct from 'array' or jsonb_array_length(s->'working_weekdays') not between 1 and 7 then raise check_violation; end if;
 if exists(select 1 from jsonb_array_elements_text(s->'working_weekdays') v where v !~ '^[1-7]$') or
    (select count(distinct v) from jsonb_array_elements_text(s->'working_weekdays') v)<>jsonb_array_length(s->'working_weekdays') then raise check_violation; end if;
 if coalesce(p->'policy'->>'counting_unit','') not in ('session','period') or coalesce(p->'policy'->>'excused_handling','') not in ('exclude','absence') then raise check_violation; end if;
 foreach n in array array['courses','exceptions','balances'] loop
 if (select count(distinct v->>'id') from jsonb_array_elements(p->n) v)<>jsonb_array_length(p->n) then raise check_violation; end if; end loop;
 for x in select value from jsonb_array_elements(p->'courses') loop
  if coalesce(x->>'id','')='' or coalesce(length(btrim(x->>'name')),0) not between 1 and 120 or coalesce(length(btrim(x->>'code')),0) not between 1 and 30 or
    coalesce(x->>'delivery_type','') not in ('theory','practical','combined') or jsonb_typeof(x->'separate_attendance') is distinct from 'boolean' or
    coalesce(x->>'threshold_bps','') !~ '^\d+$' or (x->>'threshold_bps')::int not between 1 and 10000 or
    (coalesce(x->>'credits','')<>'' and (x->>'credits') !~ '^\d+(\.\d{1,2})?$') then raise check_violation; end if;
 end loop;
 if (select count(distinct btrim(v->>'code')) from jsonb_array_elements(p->'courses') v)<>jsonb_array_length(p->'courses') then raise unique_violation; end if;
 for x in select value from jsonb_array_elements(p->'exceptions') loop
  if coalesce(x->>'starts_on','') !~ '^\d{4}-\d{2}-\d{2}$' or coalesce(x->>'ends_on','') !~ '^\d{4}-\d{2}-\d{2}$' or
    (x->>'starts_on')::date<start_date or (x->>'ends_on')::date>end_date or (x->>'ends_on')::date<(x->>'starts_on')::date or
    jsonb_typeof(x->'teaching_suspended') is distinct from 'boolean' or jsonb_typeof(x->'weekdays') is distinct from 'array' then raise check_violation; end if;
  if nullif(x->>'course_id','') is not null and not exists(select 1 from jsonb_array_elements(p->'courses') c where c->>'id'=x->>'course_id') then raise check_violation; end if;
 end loop;
 for x in select value from jsonb_array_elements(p->'balances') loop
  if not exists(select 1 from jsonb_array_elements(p->'courses') c where c->>'id'=x->>'course_id') or
    coalesce(x->>'cutoff_on','') !~ '^\d{4}-\d{2}-\d{2}$' or (x->>'cutoff_on')::date<start_date or (x->>'cutoff_on')::date>end_date then raise check_violation; end if;
  foreach n in array array['conducted','attended','excused'] loop if coalesce(x->>n,'') !~ '^\d+$' then raise check_violation; end if; end loop;
 end loop;
end $$;

create function public.onboarding_finish(request_key uuid, body jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare student uuid:=auth.uid(); previous private.account_requests; d public.onboarding_drafts; s public.semesters;
 p jsonb; x jsonb; c public.courses; pol public.attendance_policies; sid uuid; result jsonb; fingerprint bytea;
begin
 if student is null or not public.account_session_live() then raise insufficient_privilege; end if;
 if request_key is null or jsonb_typeof(body) is distinct from 'object' or
    body-array['id','expected_version','set_active']<>'{}'::jsonb or coalesce(body->>'expected_version','') !~ '^[1-9][0-9]*$' or
    jsonb_typeof(body->'set_active') is distinct from 'boolean' or body->>'id' is null then raise invalid_parameter_value; end if;
 if not public.account_rate('write') then return jsonb_build_object('status',429); end if;
 delete from private.account_requests where owner_id=student and expires_at<=now();
 fingerprint:=sha256(convert_to(body::text,'UTF8'));
 insert into private.account_requests(owner_id,route,key,payload_hash) values(student,'onboarding_finish',request_key,fingerprint) on conflict do nothing;
 select * into previous from private.account_requests where owner_id=student and route='onboarding_finish' and key=request_key for update;
 if previous.payload_hash<>fingerprint then return jsonb_build_object('status',409); end if;
 if previous.response is not null then return previous.response; end if;
 perform 1 from public.student_profiles where id=student for update;
 select * into d from public.onboarding_drafts where owner_id=student and id=(body->>'id')::uuid for update;
 if not found then return jsonb_build_object('status',404); end if;
 if d.status='completed' and d.version=(body->>'expected_version')::int+1 then
   return jsonb_build_object('status',200,'data',jsonb_build_object('semester_id',d.semester_id,'completed',true));
 end if;
 if d.status<>'draft' or d.version<>(body->>'expected_version')::int then return jsonb_build_object('status',409); end if;
 p:=d.payload; perform private.validate_onboarding_payload(p);
 if d.semester_id is not null then
  select * into s from public.semesters where owner_id=student and id=d.semester_id and archived_at is null for update;
  if not found then return jsonb_build_object('status',404); end if;
  if d.base_semester_updated_at is distinct from s.updated_at then return jsonb_build_object('status',409); end if;
  sid:=s.id;
  update public.semesters set name=btrim(p->'semester'->>'name'),academic_year=btrim(p->'semester'->>'academic_year'),
   starts_on=(p->'semester'->>'starts_on')::date,ends_on=(p->'semester'->>'ends_on')::date,timezone=p->'semester'->>'timezone',
   working_weekdays=array(select v::smallint from jsonb_array_elements_text(p->'semester'->'working_weekdays') v),
   institution=nullif(p->'semester'->>'institution',''),program=nullif(p->'semester'->>'program',''),
   branch=nullif(p->'identity'->>'branch',''),section=nullif(p->'identity'->>'section',''),lab_batch=nullif(p->'identity'->>'lab_batch',''),student_identifier=nullif(p->'identity'->>'student_identifier','')
   where owner_id=student and id=sid;
 else
  sid:=gen_random_uuid();
  insert into public.semesters(id,owner_id,name,academic_year,starts_on,ends_on,timezone,working_weekdays,institution,program,branch,section,lab_batch,student_identifier)
  values(sid,student,btrim(p->'semester'->>'name'),btrim(p->'semester'->>'academic_year'),(p->'semester'->>'starts_on')::date,(p->'semester'->>'ends_on')::date,p->'semester'->>'timezone',
    array(select v::smallint from jsonb_array_elements_text(p->'semester'->'working_weekdays') v),nullif(p->'semester'->>'institution',''),nullif(p->'semester'->>'program',''),
    nullif(p->'identity'->>'branch',''),nullif(p->'identity'->>'section',''),nullif(p->'identity'->>'lab_batch',''),nullif(p->'identity'->>'student_identifier',''));
 end if;
 -- An omitted published course is not an implicit delete/archive operation.
 if exists(select 1 from public.courses a where a.owner_id=student and a.semester_id=sid and a.archived_at is null and not exists(select 1 from jsonb_array_elements(p->'courses') b where (b->>'id')::uuid=a.id)) then
  raise exception 'Include existing subjects; historical subjects cannot be removed by onboarding' using errcode='23514'; end if;
 for x in select value from jsonb_array_elements(p->'courses') loop
  select * into c from public.courses where id=(x->>'id')::uuid for update;
  if found then
   if c.owner_id<>student or c.semester_id<>sid or c.archived_at is not null then raise insufficient_privilege; end if;
   if c.separate_attendance<>(x->>'separate_attendance')::boolean then raise exception 'Published attendance grouping requires a policy revision' using errcode='23514'; end if;
   update public.courses set name=btrim(x->>'name'),code=btrim(x->>'code'),threshold_bps=(x->>'threshold_bps')::int,delivery_type=x->>'delivery_type',credits=nullif(x->>'credits','')::numeric,instructor=nullif(x->>'instructor','') where owner_id=student and id=c.id returning * into c;
  else
   insert into public.courses(id,owner_id,semester_id,name,code,threshold_bps,delivery_type,credits,instructor,separate_attendance)
   values((x->>'id')::uuid,student,sid,btrim(x->>'name'),btrim(x->>'code'),(x->>'threshold_bps')::int,x->>'delivery_type',nullif(x->>'credits','')::numeric,nullif(x->>'instructor',''),(x->>'separate_attendance')::boolean) returning * into c;
  end if;
  select * into pol from public.attendance_policies where owner_id=student and course_id=c.id and retired_at is null order by revision desc limit 1;
  if found then
   if pol.counting_unit<>p->'policy'->>'counting_unit' or pol.excused_handling<>p->'policy'->>'excused_handling' then raise exception 'Published policy changes require a future-effective policy revision' using errcode='23514'; end if;
  else
   insert into public.attendance_policies(owner_id,course_id,revision,effective_from,counting_unit,excused_handling,separate_attendance,threshold_bps)
   values(student,c.id,1,(p->'semester'->>'starts_on')::date,p->'policy'->>'counting_unit',p->'policy'->>'excused_handling',c.separate_attendance,c.threshold_bps);
  end if;
 end loop;
 -- All referenced IDs are constrained to this owner and semester before upsert.
 for x in select value from jsonb_array_elements(p->'exceptions') loop
  if exists(select 1 from public.academic_exceptions where id=(x->>'id')::uuid and (owner_id<>student or semester_id<>sid)) then raise insufficient_privilege; end if;
  insert into public.academic_exceptions(id,owner_id,semester_id,course_id,batch,name,starts_on,ends_on,category,teaching_suspended,weekdays)
  values((x->>'id')::uuid,student,sid,nullif(x->>'course_id','')::uuid,nullif(x->>'batch',''),btrim(x->>'name'),(x->>'starts_on')::date,(x->>'ends_on')::date,x->>'category',(x->>'teaching_suspended')::boolean,
    case when jsonb_array_length(x->'weekdays')=0 then null else array(select v::smallint from jsonb_array_elements_text(x->'weekdays') v) end)
  on conflict(id) do update set name=excluded.name,batch=excluded.batch,starts_on=excluded.starts_on,ends_on=excluded.ends_on,category=excluded.category,teaching_suspended=excluded.teaching_suspended,weekdays=excluded.weekdays,archived_at=null;
 end loop;
 update public.academic_exceptions a set archived_at=now() where owner_id=student and semester_id=sid and archived_at is null and not exists(select 1 from jsonb_array_elements(p->'exceptions') proposed where (proposed->>'id')::uuid=a.id);
 if exists(select 1 from public.opening_attendance_balances b join public.courses cr on cr.owner_id=b.owner_id and cr.id=b.course_id where cr.owner_id=student and cr.semester_id=sid and not exists(select 1 from jsonb_array_elements(p->'balances') proposed where (proposed->>'id')::uuid=b.id)) then raise exception 'Existing opening balances require an explicit correction, not removal' using errcode='23514'; end if;
 for x in select value from jsonb_array_elements(p->'balances') loop
  if exists(select 1 from public.opening_attendance_balances where id=(x->>'id')::uuid and (owner_id<>student or course_id<>(x->>'course_id')::uuid)) then raise insufficient_privilege; end if;
  select * into pol from public.attendance_policies where owner_id=student and course_id=(x->>'course_id')::uuid and effective_from<=(x->>'cutoff_on')::date order by effective_from desc limit 1;
  if not found then raise check_violation; end if;
  insert into public.opening_attendance_balances(id,owner_id,course_id,policy_id,category,cutoff_on,conducted,attended,excused,source,correction_reason)
  values((x->>'id')::uuid,student,(x->>'course_id')::uuid,pol.id,x->>'category',(x->>'cutoff_on')::date,(x->>'conducted')::int,(x->>'attended')::int,(x->>'excused')::int,nullif(x->>'source',''),'Reviewed academic setup')
  on conflict(id) do update set policy_id=excluded.policy_id,category=excluded.category,cutoff_on=excluded.cutoff_on,conducted=excluded.conducted,attended=excluded.attended,excused=excluded.excused,source=excluded.source,correction_reason=excluded.correction_reason;
 end loop;
 update public.semesters set onboarding_completed_at=coalesce(onboarding_completed_at,now()) where owner_id=student and id=sid;
 update public.onboarding_drafts set status='completed',completed_at=now(),semester_id=sid,step=7 where owner_id=student and id=d.id;
 if (body->>'set_active')::boolean then update public.student_profiles set active_semester_id=sid where id=student; end if;
 result:=jsonb_build_object('status',200,'data',jsonb_build_object('semester_id',sid,'completed',true));
 update private.account_requests set response=result where owner_id=student and route='onboarding_finish' and key=request_key;
 return result;
end $$;
revoke all on function public.onboarding_finish(uuid,jsonb) from public,anon,authenticated;
grant execute on function public.onboarding_finish(uuid,jsonb) to authenticated;
create or replace function private.validate_onboarding_row() returns trigger language plpgsql set search_path='' as $$
declare s public.semesters; c public.courses; p public.attendance_policies;
begin
  if tg_op='UPDATE' then
    if new.id<>old.id or new.owner_id<>old.owner_id then raise check_violation; end if;
    if (to_jsonb(new)->'course_id') is distinct from (to_jsonb(old)->'course_id') or
       ((to_jsonb(new)->'semester_id') is distinct from (to_jsonb(old)->'semester_id') and not (tg_table_name='onboarding_drafts' and to_jsonb(old)->>'semester_id' is null and to_jsonb(old)->>'status'='draft' and to_jsonb(new)->>'status'='completed')) then raise check_violation; end if;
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

create or replace function public.onboarding_save(request_key uuid, body jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare student uuid:=auth.uid(); previous private.account_requests; d public.onboarding_drafts; result jsonb; fingerprint bytea;
begin
  if student is null or not public.account_session_live() then raise insufficient_privilege; end if;
  if request_key is null or jsonb_typeof(body) is distinct from 'object' or
    body-array['id','semester_id','step','payload','expected_version','discard','semester_updated_at']<>'{}'::jsonb or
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
    if body->>'semester_id' is not null and (body->>'semester_updated_at')::timestamptz is distinct from (select updated_at from public.semesters where owner_id=student and id=(body->>'semester_id')::uuid) then return jsonb_build_object('status',409); end if;
    insert into public.onboarding_drafts(id,owner_id,semester_id,step,payload,base_semester_updated_at)
      values((body->>'id')::uuid,student,(body->>'semester_id')::uuid,(body->>'step')::smallint,body->'payload',(body->>'semester_updated_at')::timestamptz)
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
create or replace function private.audit_academic_row() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op='UPDATE' and tg_table_name='semesters' and to_jsonb(new)-'updated_at'=to_jsonb(old)-'updated_at' then return new; end if;
  insert into public.academic_revisions(owner_id,entity_type,entity_id,operation,actor_id,before_value,after_value)
  values (new.owner_id,tg_table_name,new.id,tg_op,auth.uid(),case when tg_op='UPDATE' then to_jsonb(old) else null end,to_jsonb(new));
  return new;
end $$;


create function public.onboarding_context(semester uuid) returns jsonb
language sql stable security invoker set search_path='' as $$
 select jsonb_build_object('semester_updated_at',s.updated_at,'payload',jsonb_build_object(
  'semester',jsonb_build_object('name',s.name,'academic_year',coalesce(s.academic_year,''),'starts_on',s.starts_on,'ends_on',s.ends_on,'timezone',coalesce(s.timezone,sp.timezone),'working_weekdays',coalesce(s.working_weekdays,array[1,2,3,4,5]::smallint[]),'institution',coalesce(s.institution,''),'program',coalesce(s.program,'')),
  'identity',jsonb_build_object('branch',coalesce(s.branch,''),'section',coalesce(s.section,''),'lab_batch',coalesce(s.lab_batch,''),'student_identifier',coalesce(s.student_identifier,'')),
  'courses',coalesce((select jsonb_agg(jsonb_build_object('id',c.id,'name',c.name,'code',c.code,'delivery_type',c.delivery_type,'credits',coalesce(c.credits::text,''),'instructor',coalesce(c.instructor,''),'threshold_bps',c.threshold_bps,'separate_attendance',c.separate_attendance) order by c.created_at,c.id) from public.courses c where c.owner_id=s.owner_id and c.semester_id=s.id and c.archived_at is null),'[]'::jsonb),
  'exceptions',coalesce((select jsonb_agg(jsonb_build_object('id',e.id,'name',e.name,'starts_on',e.starts_on,'ends_on',e.ends_on,'category',e.category,'teaching_suspended',e.teaching_suspended,'course_id',coalesce(e.course_id::text,''),'batch',coalesce(e.batch,''),'weekdays',coalesce(e.weekdays,'{}'::smallint[])) order by e.starts_on,e.id) from public.academic_exceptions e where e.owner_id=s.owner_id and e.semester_id=s.id and e.archived_at is null),'[]'::jsonb),
  'policy',jsonb_build_object('default_threshold_bps',sp.attendance_target_bps,'counting_unit',coalesce((select ap.counting_unit from public.attendance_policies ap join public.courses c on c.owner_id=ap.owner_id and c.id=ap.course_id where c.owner_id=s.owner_id and c.semester_id=s.id and c.archived_at is null and ap.retired_at is null order by ap.created_at,ap.id limit 1),'session'),'excused_handling',coalesce((select ap.excused_handling from public.attendance_policies ap join public.courses c on c.owner_id=ap.owner_id and c.id=ap.course_id where c.owner_id=s.owner_id and c.semester_id=s.id and c.archived_at is null and ap.retired_at is null order by ap.created_at,ap.id limit 1),'absence')),
  'balances',coalesce((select jsonb_agg(jsonb_build_object('id',b.id,'course_id',b.course_id,'category',b.category,'conducted',b.conducted::text,'attended',b.attended::text,'excused',b.excused::text,'cutoff_on',b.cutoff_on,'source',coalesce(b.source,'')) order by b.id) from public.opening_attendance_balances b join public.courses c on c.owner_id=b.owner_id and c.id=b.course_id where c.owner_id=s.owner_id and c.semester_id=s.id),'[]'::jsonb)
 )) from public.semesters s join public.student_profiles sp on sp.id=s.owner_id
 where s.id=semester and s.owner_id=auth.uid() and s.archived_at is null and public.account_session_live()
$$;
revoke all on function public.onboarding_context(uuid) from public,anon,authenticated;
grant execute on function public.onboarding_context(uuid) to authenticated;
commit;



