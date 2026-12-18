
begin;

-- NULL evidence identifies records created before this module. Never infer
-- historical grouping from today's settings.
alter table public.timetable_rules
  add column lecture_type text check (lecture_type in ('theory','practical')),
  add column batch text check (length(batch) between 1 and 120),
  add column room text check (length(room) between 1 and 120),
  add column teacher text check (length(teacher) between 1 and 240),
  add column periods smallint not null default 1 check (periods between 1 and 24),
  add column cadence smallint not null default 1 check (cadence in (1,2)),
  add column series_id uuid,
  add constraint rule_evidence_complete check ((lecture_type is null)=(series_id is null)),
  add column superseded_on date check (superseded_on between valid_from and valid_until);

alter table public.lecture_occurrences
  add column lecture_type text check (lecture_type in ('theory','practical')),
  add column batch text check (length(batch) between 1 and 120),
  add column room text check (length(room) between 1 and 120),
  add column teacher text check (length(teacher) between 1 and 240),
  add column periods smallint check (periods between 1 and 24),
  add column policy_id uuid,
  add column attendance_category text check (attendance_category in ('combined','theory','practical')),
  add column schedule_suppressed boolean not null default false,
  add constraint lecture_policy_fk foreign key(owner_id,course_id,policy_id)
    references public.attendance_policies(owner_id,course_id,id) deferrable initially deferred,
  add constraint lecture_evidence_complete check (
    (policy_id is null and attendance_category is null and periods is null and lecture_type is null)
    or (policy_id is not null and attendance_category is not null and periods is not null and lecture_type is not null)),
  add constraint lecture_suppressed_only_planned check (not schedule_suppressed or status='planned');

-- Allow a future replacement at the same instant while retaining the superseded
-- plan and its revisions. Confirmed or explicitly cancelled rows retain priority.
alter table public.lecture_occurrences drop constraint lecture_occurrences_owner_id_course_id_starts_at_key;
create unique index lecture_visible_start on public.lecture_occurrences(owner_id,course_id,starts_at)
  where not schedule_suppressed and status<>'rescheduled';
create index timetable_series on public.timetable_rules(owner_id,series_id);
create index lecture_academic_day on public.lecture_occurrences(owner_id,course_id,academic_date);
revoke insert, update on public.timetable_rules, public.lecture_occurrences, public.attendance_records from authenticated;

-- Resolve a civil timestamp using the zone's offsets on either side of a
-- transition. Earlier instant wins for folds. A gap has no valid candidate.
create function private.class_instant(local_value timestamp, zone text) returns timestamptz
language sql stable set search_path='' as $$
  select min(candidate)
  from (
    select (local_value - ((probe at time zone zone) - (probe at time zone 'UTC'))) at time zone 'UTC' as candidate
    from (values ((local_value at time zone 'UTC') - interval '2 days'),
                 ((local_value at time zone 'UTC') + interval '2 days')) as probes(probe)
  ) as resolved
  where candidate at time zone zone = local_value
$$;

create function private.class_allowed(s public.semesters, course uuid, group_name text, day date) returns boolean
language sql stable set search_path='' as $$
  select coalesce((
    select not e.teaching_suspended
    from public.academic_exceptions e
    where e.owner_id=s.owner_id and e.semester_id=s.id and e.archived_at is null
      and day between e.starts_on and e.ends_on
      and (e.weekdays is null or extract(isodow from day)::smallint=any(e.weekdays))
      and (e.course_id is null or e.course_id=course)
      and (e.batch is null or lower(btrim(e.batch))=lower(group_name))
    order by ((e.course_id is not null)::int+(e.batch is not null)::int+(e.weekdays is not null)::int) desc,
      e.teaching_suspended desc,e.id
    limit 1
  ),extract(isodow from day)::smallint=any(s.working_weekdays),false)
$$;

create function private.class_overlaps(s public.semesters, first_at timestamptz, last_at timestamptz, ignore_id uuid default null)
returns boolean language sql stable set search_path='' as $$
  select exists(
    select 1 from public.lecture_occurrences l join public.courses c on c.owner_id=l.owner_id and c.id=l.course_id
    where l.owner_id=s.owner_id and c.semester_id=s.id and not l.schedule_suppressed
      and l.status not in ('cancelled','rescheduled') and l.starts_at<last_at and l.ends_at>first_at
      and l.id is distinct from ignore_id
  )
$$;

create function private.save_class(s public.semesters, c public.courses, rule_id uuid, day date,
  local_start time, local_end time, kind text, group_name text, location text, instructor text, unit_count smallint,
  correction text, new_id uuid default gen_random_uuid()) returns uuid
language plpgsql set search_path='' as $$
declare first_at timestamptz; last_at timestamptz; pol public.attendance_policies; result uuid;
begin
  if s.timezone is null or day is null or day not between s.starts_on and s.ends_on or
     local_start is null or local_end is null or local_end<=local_start or kind is null or
     kind not in ('theory','practical') or (c.delivery_type<>'combined' and c.delivery_type<>kind) or
     unit_count is null or unit_count not between 1 and 24 then
    raise exception 'Check the class date, times, type and period count.' using errcode='23514';
  end if;
  first_at:=private.class_instant(day+local_start,s.timezone);
  last_at:=private.class_instant(day+local_end,s.timezone);
  if first_at is null or last_at is null or last_at<=first_at then
    raise exception 'That class time is invalid in the semester timezone on %.',day using errcode='23514';
  end if;
  -- The original dated outcome survives changes to its recurring rule, including
  -- moving a weekly class to a different time on the same day.
  if rule_id is not null and exists(
    select 1 from public.lecture_occurrences l
    left join public.timetable_rules origin on origin.owner_id=l.owner_id and origin.id=l.timetable_rule_id
    join public.timetable_rules active on active.owner_id=l.owner_id and active.id=rule_id
    where l.owner_id=s.owner_id and l.course_id=c.id and not l.schedule_suppressed
      and l.status in ('held','cancelled','rescheduled')
      and (l.starts_at=first_at or (l.academic_date=day and origin.series_id=active.series_id))
  ) then return null; end if;
  if private.class_overlaps(s,first_at,last_at) then
    raise exception 'A class already overlaps this time on %.',day using errcode='23514';
  end if;
  select * into pol from public.attendance_policies
   where owner_id=s.owner_id and course_id=c.id and effective_from<=day order by effective_from desc limit 1;
  if not found then raise exception 'Publish an attendance policy for this subject first.' using errcode='23514'; end if;
  insert into public.lecture_occurrences(id,owner_id,course_id,timetable_rule_id,academic_date,timezone,starts_at,ends_at,
    lecture_type,batch,room,teacher,periods,policy_id,attendance_category,correction_reason)
  values(new_id,s.owner_id,c.id,rule_id,day,s.timezone,first_at,last_at,kind,group_name,location,instructor,unit_count,
    pol.id,case when pol.separate_attendance then kind else 'combined' end,correction)
  on conflict(owner_id,timetable_rule_id,academic_date) where timetable_rule_id is not null do update
    set schedule_suppressed=false,correction_reason=excluded.correction_reason
    where lecture_occurrences.schedule_suppressed
  returning id into result;
  return result;
end $$;

-- Future calendar changes reconcile only unconfirmed plans. Suppression keeps
-- row IDs, the original schedule and revisions available for audit/export.
create function private.refresh_timetable(s public.semesters, first_day date, new_rule uuid default null)
returns void language plpgsql set search_path='' as $$
declare r public.timetable_rules; c public.courses; day date; last_day date; wave_start date;
begin
  if not exists(select 1 from public.timetable_rules r0 join public.courses c0
    on c0.owner_id=r0.owner_id and c0.id=r0.course_id
    where r0.owner_id=s.owner_id and c0.semester_id=s.id and r0.lecture_type is not null) then return; end if;

  update public.lecture_occurrences l set schedule_suppressed=true,correction_reason='Weekly schedule or teaching calendar changed'
  from public.timetable_rules tr,public.courses cr
  where l.owner_id=s.owner_id and tr.owner_id=l.owner_id and tr.id=l.timetable_rule_id
    and cr.owner_id=l.owner_id and cr.id=l.course_id and cr.semester_id=s.id and tr.lecture_type is not null
    and l.academic_date>=first_day and l.starts_at>statement_timestamp() and l.status='planned' and not l.schedule_suppressed
    and (tr.retired_at is not null or l.academic_date>=tr.superseded_on or cr.archived_at is not null
      or not private.class_allowed(s,l.course_id,l.batch,l.academic_date));

  for r in select tr.* from public.timetable_rules tr join public.courses cr on cr.owner_id=tr.owner_id and cr.id=tr.course_id
    where tr.owner_id=s.owner_id and cr.semester_id=s.id and cr.archived_at is null and tr.retired_at is null
      and tr.lecture_type is not null and tr.valid_until>=first_day
  loop
    select * into c from public.courses where owner_id=s.owner_id and id=r.course_id;
    last_day:=least(r.valid_until,r.superseded_on-1);
    wave_start:=r.valid_from-extract(isodow from r.valid_from)::int+1;
    for day in select greatest(first_day,r.valid_from)+offset_days
      from generate_series(0,last_day-greatest(first_day,r.valid_from)) as dates(offset_days)
      where extract(isodow from greatest(first_day,r.valid_from)+offset_days)=r.weekday
      and ((greatest(first_day,r.valid_from)+offset_days-wave_start)/7)%r.cadence=0
    loop
      if private.class_allowed(s,c.id,r.batch,day) and
        (r.id=new_rule or day>(statement_timestamp() at time zone s.timezone)::date or
           day+r.local_start>statement_timestamp() at time zone s.timezone) and
        not exists(select 1 from public.lecture_occurrences l where l.owner_id=s.owner_id and l.timetable_rule_id=r.id
          and l.academic_date=day and not l.schedule_suppressed) then
        perform private.save_class(s,c,r.id,day,r.local_start,r.local_end,r.lecture_type,r.batch,r.room,r.teacher,r.periods,'Generated from weekly timetable');
      end if;
    end loop;
  end loop;
end $$;

create function private.refresh_published_calendar() returns trigger
language plpgsql security definer set search_path='' as $$
declare s public.semesters;
begin
  select * into s from public.semesters where owner_id=new.owner_id and id=new.semester_id for update;
  perform private.refresh_timetable(s,(statement_timestamp() at time zone s.timezone)::date);
  return new;
end $$;
create trigger zz_refresh_published_calendar after update of status on public.onboarding_drafts
  for each row when (old.status='draft' and new.status='completed')
  execute function private.refresh_published_calendar();

create function public.academic_schedule_write(request_key uuid, body jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
  student uuid:=auth.uid(); previous private.account_requests; fingerprint bytea; result jsonb;
  s public.semesters; c public.courses; r public.timetable_rules; l public.lecture_occurrences;
  a public.attendance_records; op text:=body->>'operation'; entry jsonb; fields text[];
  local_today date; day date; from_day date; start_time time; end_time time; target uuid;
  reason text; outcome text;
begin
  if student is null or not public.account_session_live() then raise insufficient_privilege; end if;
  if request_key is null or jsonb_typeof(body) is distinct from 'object' or octet_length(body::text)>56000
    or body->>'semester_id' is null or op is null then raise invalid_parameter_value; end if;
  fields:=case op
    when 'rule' then array['course_id','rule_id','weekday','local_start','local_end','lecture_type','batch','room','teacher','periods','cadence','effective_on']
    when 'retire' then array['rule_id','effective_on']
    when 'extra' then array['course_id','date','local_start','local_end','lecture_type','batch','room','teacher','periods']
    when 'reschedule' then array['lecture_id','version','date','local_start','local_end','reason']
    when 'mark' then array['entries'] end;
  if fields is null or body-(fields||array['operation','semester_id'])<>'{}'::jsonb then raise invalid_parameter_value; end if;

  if not public.account_rate('write') then return jsonb_build_object('status',429); end if;
  fingerprint:=sha256(convert_to(body::text,'UTF8'));
  delete from private.account_requests where owner_id=student and expires_at<=now();
  insert into private.account_requests(owner_id,route,key,payload_hash)
    values(student,'academic_schedule',request_key,fingerprint) on conflict do nothing;
  select * into previous from private.account_requests where owner_id=student and route='academic_schedule' and key=request_key for update;
  if previous.payload_hash<>fingerprint then return jsonb_build_object('status',409); end if;
  if previous.response is not null then return previous.response; end if;

  select * into s from public.semesters where owner_id=student and id=(body->>'semester_id')::uuid and archived_at is null for update;
  if not found then return jsonb_build_object('status',404); end if;
  if s.onboarding_completed_at is null or s.timezone is null then
    raise exception 'Complete semester setup first.' using errcode='23514';
  end if;
  local_today:=(statement_timestamp() at time zone s.timezone)::date;

  if op in ('rule','retire') then
    from_day:=(body->>'effective_on')::date;
    if from_day is null or from_day<greatest(s.starts_on,local_today) or from_day>s.ends_on or s.ends_on-from_day>730 then
      raise exception 'Choose an effective date from today through the semester end, with at most two years remaining.' using errcode='23514';
    end if;
    if op='retire' or body->>'rule_id' is not null then
      select tr.* into r from public.timetable_rules tr join public.courses cr on cr.owner_id=tr.owner_id and cr.id=tr.course_id
        where tr.owner_id=student and tr.id=(body->>'rule_id')::uuid and cr.semester_id=s.id
          and tr.lecture_type is not null and tr.retired_at is null;
      if not found then return jsonb_build_object('status',404); end if;
      if r.superseded_on is not null then return jsonb_build_object('status',409); end if;
      if from_day<r.valid_from or from_day>r.valid_until then
        raise exception 'Choose a date within the weekly class validity.' using errcode='23514';
      end if;
      if exists(select 1 from public.lecture_occurrences lo where lo.owner_id=student and lo.timetable_rule_id=r.id
        and lo.academic_date=from_day and lo.starts_at<=statement_timestamp() and not lo.schedule_suppressed) then
        raise exception 'Choose an effective date after the class that has already started.' using errcode='23514';
      end if;
      update public.timetable_rules set superseded_on=from_day where owner_id=student and id=r.id;
    end if;
  end if;

  if op in ('rule','extra') then
    select * into c from public.courses where owner_id=student and semester_id=s.id and id=(body->>'course_id')::uuid and archived_at is null;
    if not found then raise exception 'Choose a published subject in this semester.' using errcode='23514'; end if;
    if body->>'lecture_type' is null or (c.delivery_type<>'combined' and c.delivery_type<>body->>'lecture_type') then
      raise exception 'Choose a lecture type offered by this subject.' using errcode='23514';
    end if;
  end if;
  if op in ('rule','extra','reschedule') then
    if coalesce(body->>'local_start','') !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' or
       coalesce(body->>'local_end','') !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' then raise invalid_parameter_value; end if;
    start_time:=(body->>'local_start')::time; end_time:=(body->>'local_end')::time;
    day:=(body->>'date')::date;
  end if;

  case op
  when 'rule' then
    if r.id is not null and r.course_id<>c.id then
      raise exception 'End this weekly class and add a new class to change subjects.' using errcode='23514';
    end if;
    if (select count(*) from public.timetable_rules tr join public.courses cr
        on cr.owner_id=tr.owner_id and cr.id=tr.course_id where tr.owner_id=student
        and cr.semester_id=s.id and tr.lecture_type is not null and tr.retired_at is null
        and tr.superseded_on is null)>=80 then
      raise exception 'This semester already has 80 weekly classes.' using errcode='23514';
    end if;
    if exists(select 1 from public.timetable_rules tr join public.courses cr
        on cr.owner_id=tr.owner_id and cr.id=tr.course_id where tr.owner_id=student and cr.semester_id=s.id
        and tr.retired_at is null and least(tr.valid_until,tr.superseded_on-1)>=from_day
        and tr.weekday=(body->>'weekday')::smallint and tr.local_start<end_time and tr.local_end>start_time
        and exists(select 1 from generate_series(0,13) d
          cross join lateral (select greatest(from_day,tr.valid_from)+d as overlap_day) x
          where overlap_day<=least(tr.valid_until,tr.superseded_on-1,s.ends_on)
          and extract(isodow from overlap_day)=tr.weekday
          and ((overlap_day-(tr.valid_from-extract(isodow from tr.valid_from)::int+1))/7)%tr.cadence=0
          and ((overlap_day-(from_day-extract(isodow from from_day)::int+1))/7)%((body->>'cadence')::smallint)=0)) then
      raise exception 'This weekly class overlaps another recurring class.' using errcode='23514';
    end if;
    insert into public.timetable_rules(owner_id,course_id,weekday,local_start,local_end,timezone,valid_from,valid_until,
      lecture_type,batch,room,teacher,periods,cadence,series_id)
    values(student,c.id,(body->>'weekday')::smallint,start_time,end_time,s.timezone,from_day,s.ends_on,body->>'lecture_type',
      nullif(btrim(body->>'batch'),''),nullif(btrim(body->>'room'),''),nullif(btrim(body->>'teacher'),''),(body->>'periods')::smallint,
      (body->>'cadence')::smallint,coalesce(r.series_id,gen_random_uuid())) returning id into target;
    perform private.refresh_timetable(s,from_day,case when r.id is null then target end);
  when 'retire' then
    perform private.refresh_timetable(s,from_day);
  when 'extra' then
    perform private.save_class(s,c,null,day,start_time,end_time,body->>'lecture_type',nullif(btrim(body->>'batch'),''),
      nullif(btrim(body->>'room'),''),nullif(btrim(body->>'teacher'),''),(body->>'periods')::smallint,'Extra class');
  when 'reschedule' then
    select lo.* into l from public.lecture_occurrences lo join public.courses cr on cr.id=lo.course_id and cr.owner_id=lo.owner_id
      where lo.owner_id=student and cr.semester_id=s.id and lo.id=(body->>'lecture_id')::uuid and not lo.schedule_suppressed;
    if not found then return jsonb_build_object('status',404); end if;
    if l.version is distinct from (body->>'version')::int then return jsonb_build_object('status',409); end if;
    if l.status not in ('planned','unknown') or l.policy_id is null or
      exists(select 1 from public.lecture_occurrences lo where lo.owner_id=student and lo.replacement_id=l.id) then
      raise exception 'Only an unconfirmed original class with a policy can be rescheduled.' using errcode='23514';
    end if;
    if day=l.academic_date and day+start_time=l.starts_at at time zone s.timezone and day+end_time=l.ends_at at time zone s.timezone then
      raise exception 'Choose a different date or time.' using errcode='23514';
    end if;
    reason:=btrim(body->>'reason');
    target:=gen_random_uuid();
    update public.lecture_occurrences set status='rescheduled',replacement_id=target,correction_reason=reason
      where owner_id=student and id=l.id;
    select * into c from public.courses where owner_id=student and id=l.course_id;
    -- The deferred replacement FK is checked at commit.

    perform private.save_class(s,c,null,day,start_time,end_time,l.lecture_type,l.batch,l.room,l.teacher,l.periods,reason,target);

  when 'mark' then
    if jsonb_typeof(body->'entries') is distinct from 'array' or jsonb_array_length(body->'entries') not between 1 and 100
      or (select count(distinct x->>'lecture_id') from jsonb_array_elements(body->'entries') x)<>jsonb_array_length(body->'entries')
    then raise invalid_parameter_value; end if;
    -- Validate all versions before any change, so a stale bulk submission has no partial result.
    for entry in select value from jsonb_array_elements(body->'entries') loop
      if jsonb_typeof(entry) is distinct from 'object' or entry-array['lecture_id','version','outcome','reason']<>'{}'::jsonb then raise invalid_parameter_value; end if;
      select lo.* into l from public.lecture_occurrences lo join public.courses cr on cr.id=lo.course_id and cr.owner_id=lo.owner_id
        where lo.owner_id=student and cr.semester_id=s.id and lo.id=(entry->>'lecture_id')::uuid and not lo.schedule_suppressed;
      if not found then return jsonb_build_object('status',404); end if;
      if l.version is distinct from (entry->>'version')::int then return jsonb_build_object('status',409); end if;
    end loop;
    for entry in select value from jsonb_array_elements(body->'entries') loop
      select * into l from public.lecture_occurrences where owner_id=student and id=(entry->>'lecture_id')::uuid;
      outcome:=entry->>'outcome'; reason:=btrim(entry->>'reason');
      if outcome is null or outcome not in ('present','absent','cancelled','unrecorded','held_unknown') or
        coalesce(length(reason),0) not between 1 and 500 or l.status='rescheduled' then raise invalid_parameter_value; end if;
      if outcome in ('present','absent','held_unknown') and (l.starts_at>statement_timestamp() or l.policy_id is null) then
        raise exception 'Only classes that have started and have attendance policy evidence can be marked held.' using errcode='23514';
      end if;
      if outcome<>'cancelled' and l.status='cancelled' and private.class_overlaps(s,l.starts_at,l.ends_at,l.id) then
        raise exception 'Reopening this class would overlap another class.' using errcode='23514';
      end if;
      if outcome='cancelled' then
        delete from public.attendance_records where owner_id=student and lecture_id=l.id returning * into a;
        if found then
          insert into public.academic_revisions(owner_id,entity_type,entity_id,operation,actor_id,before_value,after_value)
          values(student,'attendance_records',a.id,'DELETE',student,to_jsonb(a),jsonb_build_object('correction_reason',reason));
        end if;
      end if;
      update public.lecture_occurrences set correction_reason=reason,
        status=case when outcome='cancelled' then 'cancelled'
          when outcome in ('present','absent','held_unknown') or l.status='held' then 'held' else 'planned' end
      where owner_id=student and id=l.id;
      if outcome in ('present','absent','held_unknown') or (outcome='unrecorded' and l.status='held') then
        insert into public.attendance_records(owner_id,lecture_id,status,correction_reason)
        values(student,l.id,case when outcome in ('present','absent') then outcome else 'unknown' end,reason)
        on conflict(owner_id,lecture_id) do update set status=excluded.status,correction_reason=excluded.correction_reason;
      end if;
    end loop;
  end case;

  result:=jsonb_build_object('status',200,'data',jsonb_build_object('saved',true));
  update private.account_requests set response=result where owner_id=student and route='academic_schedule' and key=request_key;
  return result;
end $$;
revoke all on function public.academic_schedule_write(uuid,jsonb) from public,anon,authenticated;
grant execute on function public.academic_schedule_write(uuid,jsonb) to authenticated;
revoke all on all functions in schema private from public,anon,authenticated;
commit;
