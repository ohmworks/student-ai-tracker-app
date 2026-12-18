-- Disposable local database only; all fixtures roll back.
begin;
insert into auth.users(id) values ('10000000-0000-4000-8000-000000000001'),('10000000-0000-4000-8000-000000000002');
insert into auth.sessions(id,user_id) values ('90000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000001'),('90000000-0000-4000-8000-000000000002','10000000-0000-4000-8000-000000000002');
insert into public.student_profiles(id) select id from auth.users where id in ('10000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000002');
insert into public.semesters(id,owner_id,name,starts_on,ends_on,timezone,working_weekdays) values
 ('20000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000001','Fictional autumn','2026-07-01','2026-12-01','Asia/Kolkata',array[1,2,3,4,5]),
 ('20000000-0000-4000-8000-000000000002','10000000-0000-4000-8000-000000000002','Fictional spring','2026-01-01','2026-06-01','Asia/Kolkata',array[1,2,3,4,5]);
insert into public.courses(id,owner_id,semester_id,name,code,delivery_type,separate_attendance) values
 ('30000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000001','Fictional computing','CS1','combined',true);
insert into public.attendance_policies(id,owner_id,course_id,revision,effective_from,counting_unit,excused_handling,separate_attendance,threshold_bps) values
 ('40000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000001','30000000-0000-4000-8000-000000000001',1,'2026-07-01','period','exclude',true,7500);
insert into public.opening_attendance_balances(owner_id,course_id,policy_id,category,cutoff_on,conducted,attended,excused,correction_reason) values
 ('10000000-0000-4000-8000-000000000001','30000000-0000-4000-8000-000000000001','40000000-0000-4000-8000-000000000001','theory','2026-09-01',20,15,2,'Fictional registrar import'),
 ('10000000-0000-4000-8000-000000000001','30000000-0000-4000-8000-000000000001','40000000-0000-4000-8000-000000000001','practical','2026-09-01',10,8,0,'Fictional lab import');
insert into public.academic_exceptions(owner_id,semester_id,name,starts_on,ends_on,category,teaching_suspended,batch) values
 ('10000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000001','Fictional holiday','2026-08-01','2026-08-01','holiday',true,null),
 ('10000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000001','Fictional break','2026-08-01','2026-08-05','break',true,null),
 ('10000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000001','Fictional makeup','2026-08-01','2026-08-01','working_day',false,'B2');
do $$ begin
  begin
    insert into public.opening_attendance_balances(owner_id,course_id,policy_id,category,cutoff_on,conducted,attended,correction_reason)
    select owner_id,course_id,policy_id,category,cutoff_on,conducted,attended,'Duplicate' from public.opening_attendance_balances limit 1;
    raise exception 'Duplicate opening accepted'; exception when unique_violation then null; end;
  begin
    update public.opening_attendance_balances set attended=conducted+1;
    raise exception 'Invalid balance accepted'; exception when check_violation then null; end;
  begin
    update public.opening_attendance_balances set category='combined';
    raise exception 'Invalid scope accepted'; exception when check_violation then null; end;
  begin
    update public.opening_attendance_balances set cutoff_on='2027-01-01';
    raise exception 'Invalid cutoff accepted'; exception when check_violation then null; end;
  begin
    update public.attendance_policies set counting_unit='session';
    raise exception 'Historical policy overwritten'; exception when check_violation then null; end;
  begin
    insert into public.academic_exceptions(owner_id,semester_id,name,starts_on,ends_on,category,teaching_suspended)
      values('10000000-0000-4000-8000-000000000002','20000000-0000-4000-8000-000000000001','Cross owner','2026-08-01','2026-08-01','holiday',true);
    raise exception 'Cross owner accepted'; exception when foreign_key_violation then null; end;
  begin
    update public.academic_exceptions set ends_on='2027-01-01';
    raise exception 'Out of bounds exception accepted'; exception when check_violation then null; end;
end $$;
set local role authenticated;
select set_config('request.jwt.claim.sub','10000000-0000-4000-8000-000000000001',true);
select set_config('request.jwt.claims','{"session_id":"90000000-0000-4000-8000-000000000001"}',true);
do $$ declare b jsonb; r jsonb; begin
 b:='{"id":"50000000-0000-4000-8000-000000000001","step":3,"expected_version":0,"payload":{"identity":{"section":"A","lab_batch":"B2"}}}';
 r:=public.onboarding_save('60000000-0000-4000-8000-000000000001',b);
 if r->>'status'<>'200' or public.onboarding_save('60000000-0000-4000-8000-000000000001',b)<>r then raise exception 'Draft retry failed'; end if;
 if public.onboarding_save('60000000-0000-4000-8000-000000000002',b)->>'status'<>'409' then raise exception 'Stale write accepted'; end if;
 b:=jsonb_set(b,'{expected_version}','1');
 if public.onboarding_save('60000000-0000-4000-8000-000000000003',b)->'data'->>'version'<>'2' then raise exception 'Draft version failed'; end if;
 if jsonb_array_length(public.account_export()->'onboarding_drafts')<>1 or jsonb_array_length(public.account_export()->'opening_attendance_balances')<>2 then raise exception 'Incomplete export'; end if;
 begin
   update public.onboarding_drafts set status='completed',completed_at=now();
   raise exception 'Forged completion accepted'; exception when insufficient_privilege then null; end;
 begin
   update public.semesters set onboarding_completed_at=now();
   raise exception 'Forged semester completion accepted'; exception when insufficient_privilege then null; end;
end $$;
select set_config('request.jwt.claim.sub','10000000-0000-4000-8000-000000000002',true);
select set_config('request.jwt.claims','{"session_id":"90000000-0000-4000-8000-000000000002"}',true);
do $$ begin
 if exists(select 1 from public.onboarding_drafts) or exists(select 1 from public.attendance_policies) or exists(select 1 from public.opening_attendance_balances) or exists(select 1 from public.academic_exceptions) then raise exception 'Cross owner read'; end if;
 if public.onboarding_save('60000000-0000-4000-8000-000000000004','{"id":"50000000-0000-4000-8000-000000000002","semester_id":"20000000-0000-4000-8000-000000000001","step":1,"expected_version":0,"payload":{}}')->>'status'<>'404' then raise exception 'Cross owner draft'; end if;
end $$;
reset role;
delete from auth.sessions where user_id='10000000-0000-4000-8000-000000000001';
set local role authenticated;
select set_config('request.jwt.claim.sub','10000000-0000-4000-8000-000000000001',true);
select set_config('request.jwt.claims','{"session_id":"90000000-0000-4000-8000-000000000001"}',true);
do $$ begin
 if exists(select 1 from public.onboarding_drafts) or exists(select 1 from public.opening_attendance_balances) then raise exception 'Revoked read'; end if;
 begin
 perform public.onboarding_save(gen_random_uuid(),'{"id":"50000000-0000-4000-8000-000000000001","step":1,"expected_version":2,"payload":{}}');
 raise exception 'Revoked save'; exception when insufficient_privilege then null; end;
end $$;
reset role;
delete from auth.users where id='10000000-0000-4000-8000-000000000001';
do $$ begin
 if exists(select 1 from public.onboarding_drafts where owner_id='10000000-0000-4000-8000-000000000001') or exists(select 1 from public.attendance_policies where owner_id='10000000-0000-4000-8000-000000000001') or exists(select 1 from public.opening_attendance_balances where owner_id='10000000-0000-4000-8000-000000000001') or exists(select 1 from public.academic_exceptions where owner_id='10000000-0000-4000-8000-000000000001') then raise exception 'Erasure incomplete'; end if;
end $$;
rollback;
