-- Apply both migrations first. Only run on a disposable database.
begin;
insert into auth.users(id) values ('10000000-0000-4000-8000-000000000001'),('10000000-0000-4000-8000-000000000002');
insert into auth.sessions(id,user_id) values
 ('90000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000001'),
 ('90000000-0000-4000-8000-000000000002','10000000-0000-4000-8000-000000000002');
set local role authenticated;
select set_config('request.jwt.claim.sub','10000000-0000-4000-8000-000000000001',true);
select set_config('request.jwt.claims','{"sub":"10000000-0000-4000-8000-000000000001","session_id":"90000000-0000-4000-8000-000000000001"}',true);
insert into public.student_profiles(id) values (auth.uid()) on conflict do nothing;
insert into public.student_profiles(id) values (auth.uid()) on conflict do nothing;
do $$
declare
  initial_stamp timestamptz;
  first_result jsonb;
  next_result jsonb;
  payload jsonb;
begin
  if (select count(*) from public.student_profiles)<>1 then raise exception 'Duplicate bootstrap'; end if;
  select updated_at into initial_stamp from public.student_profiles;
  payload := jsonb_build_object('display_name','Student A','college','College A','expected_updated_at',initial_stamp);
  first_result := public.account_write('profile','60000000-0000-4000-8000-000000000001',payload);
  next_result := public.account_write('profile','60000000-0000-4000-8000-000000000001',payload);
  if (first_result->>'status')::int<>200 or next_result<>first_result then raise exception 'Write replay failed'; end if;
  if (public.account_write('profile','60000000-0000-4000-8000-000000000001','{"display_name":"Changed"}')->>'status')::int<>409 then raise exception 'Changed replay allowed'; end if;
  if (public.account_write('profile','60000000-0000-4000-8000-000000000002',payload)->>'status')::int<>409 then raise exception 'Stale write allowed'; end if;
  begin
    perform public.account_write('profile','60000000-0000-4000-8000-000000000003','{"id":"10000000-0000-4000-8000-000000000002"}');
    raise exception 'Forged profile identifier accepted';
  exception when invalid_parameter_value then null; end;
  begin
    update public.student_profiles set created_at=now() where id=auth.uid();
    raise exception 'Privileged field changed';
  exception when insufficient_privilege then null; end;
end $$;
do $$
declare
  body jsonb := '{"id":"20000000-0000-4000-8000-000000000001","name":"A history","starts_on":"2020-01-01","ends_on":"2020-12-31"}';
  result jsonb;
begin
  result := public.account_write('semester','60000000-0000-4000-8000-000000000004',body);
  if (result->>'status')::int<>201 or public.account_write('semester','60000000-0000-4000-8000-000000000004',body)<>result then
    raise exception 'Semester create replay failed';
  end if;
end $$;
insert into public.semesters(id,name,starts_on,ends_on) values ('20000000-0000-4000-8000-000000000003','A new','2021-01-01','2021-12-31');
insert into public.courses(id,semester_id,name,code) values ('30000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000001','A private course','A');
do $$ begin
  if (public.account_write('active','60000000-0000-4000-8000-000000000005','{"semester_id":"20000000-0000-4000-8000-000000000003"}')->>'status')::int<>200 then raise exception 'Switch failed'; end if;
  if (select semester_id from public.courses) <> '20000000-0000-4000-8000-000000000001' then raise exception 'History moved'; end if;
end $$;

select set_config('request.jwt.claim.sub','10000000-0000-4000-8000-000000000002',true);
select set_config('request.jwt.claims','{"sub":"10000000-0000-4000-8000-000000000002","session_id":"90000000-0000-4000-8000-000000000002"}',true);
insert into public.student_profiles(id,display_name) values (auth.uid(),'Student B');
insert into public.semesters(id,name,starts_on,ends_on) values ('20000000-0000-4000-8000-000000000002','B history','2020-01-01','2020-12-31');
insert into public.courses(id,semester_id,name,code) values ('30000000-0000-4000-8000-000000000002','20000000-0000-4000-8000-000000000002','B private course','B');
do $$ declare result jsonb; begin
  result := public.account_export();
  if jsonb_array_length(result->'semesters')<>1 or result::text like '%A private course%' or result::text like '%Student A%' then raise exception 'A data in B export'; end if;
  if (public.account_write('active','60000000-0000-4000-8000-000000000001','{"semester_id":"20000000-0000-4000-8000-000000000001"}')->>'status')::int<>404 then raise exception 'B selected A semester'; end if;
end $$;
select set_config('request.jwt.claim.sub','10000000-0000-4000-8000-000000000001',true);
select set_config('request.jwt.claims','{"sub":"10000000-0000-4000-8000-000000000001","session_id":"90000000-0000-4000-8000-000000000001"}',true);
do $$ declare result jsonb; begin
  result := public.account_export();
  if jsonb_array_length(result->'semesters')<>2 or result::text like '%B private course%' or result::text like '%Student B%' then raise exception 'B data in A export'; end if;
  if (public.account_write('active','60000000-0000-4000-8000-000000000006','{"semester_id":"20000000-0000-4000-8000-000000000002"}')->>'status')::int<>404 then raise exception 'A selected B semester'; end if;
  if not public.account_rate('sensitive') or not public.account_rate('sensitive') or not public.account_rate('sensitive') or public.account_rate('sensitive') then
    raise exception 'Sensitive limit failed';
  end if;
end $$;

reset role;
delete from auth.sessions where id='90000000-0000-4000-8000-000000000001';
set local role authenticated;
do $$ begin
  if public.account_session_live() or exists(select 1 from public.student_profiles) then
    raise exception 'Revoked session retained access';
  end if;
  begin
    if public.account_export() is not null then raise exception 'Revoked export allowed'; end if;
  exception when insufficient_privilege then null; end;
  begin
    perform public.account_write('profile','60000000-0000-4000-8000-000000000009','{"display_name":"Blocked"}');
    raise exception 'Revoked write allowed';
  exception when insufficient_privilege then null; end;
end $$;
select set_config('request.jwt.claims','{"sub":"10000000-0000-4000-8000-000000000001","session_id":"90000000-0000-4000-8000-000000000002"}',true);
do $$ begin
  if public.account_session_live() then raise exception 'Another owner session accepted'; end if;
end $$;
reset role;
set constraints all immediate;
delete from auth.users where id='10000000-0000-4000-8000-000000000001';
do $$ begin
  if (select count(*) from public.student_profiles where id in ('10000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000002'))<>1 or (select count(*) from public.semesters where owner_id in ('10000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000002'))<>1
    or (select count(*) from public.courses where owner_id in ('10000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000002'))<>1 or exists(select 1 from private.account_requests where owner_id='10000000-0000-4000-8000-000000000001')
    or exists(select 1 from public.academic_revisions where owner_id='10000000-0000-4000-8000-000000000001')
    then raise exception 'Deletion cascade failed'; end if;
end $$;
set local role anon;
do $$ begin
  begin
    perform public.account_export();
    raise exception 'Anonymous export accepted';
  exception when insufficient_privilege then null; end;
end $$;
rollback;
