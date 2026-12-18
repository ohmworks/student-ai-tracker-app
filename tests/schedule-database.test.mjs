
import test from 'node:test';
import assert from 'node:assert/strict';
import { academicDate, computing, createDatabase, extra, identity, migrate, other, otherCourse, owner,
  rpc, secondSemester, seedSchedule, semester, sessionFor, statistics, weekly } from './fixtures/schedule-db.mjs';

test('additive schedule migration and two-account timetable and attendance transactions', async () => {
  const db = await createDatabase();
  const day = academicDate;
  const say = (body,key) => rpc(db,'academic_schedule_write',body,key);
  const query = async (text,args) => (await db.query(text,args)).rows;
  const ok = async body => assert.equal((await say(body)).status,200);
  const mark = (lecture,outcome) => ({ lecture_id:lecture.id,version:lecture.version,outcome,reason:'Verified class outcome' });
  const submit = entries => ({ operation:'mark',semester_id:semester,entries });
  try {
    await migrate(db,5);
    await seedSchedule(db);
    const [{ id:legacy }] = await query(`insert into public.lecture_occurrences(owner_id,course_id,academic_date,timezone,starts_at,ends_at,status)
      values ($1,$2,$3,'Asia/Kolkata',$3::date+time '13:00' at time zone 'Asia/Kolkata',
        $3::date+time '14:00' at time zone 'Asia/Kolkata','held') returning id`,[owner,computing,day(-9)]);
    await db.query("insert into public.attendance_records(owner_id,lecture_id,status,correction_reason) values ($1,$2,'present','Legacy entry')",[owner,legacy]);
    await db.exec(await (await import('node:fs/promises')).readFile(new URL('../supabase/migrations/202611160006_timetable_attendance.sql',import.meta.url),'utf8'));
    assert.deepEqual(await query('select l.id,l.policy_id,a.status from public.lecture_occurrences l join public.attendance_records a on l.id=a.lecture_id where l.id=$1',[legacy]),
      [{ id:legacy,policy_id:null,status:'present' }]);
    const [dst] = await query(`select private.class_instant('2026-03-08 02:30','America/New_York') as gap,
      private.class_instant('2026-11-01 01:30','America/New_York') as fold,
      private.class_instant('2026-11-16 00:10','Asia/Kolkata') as crossover`);
    assert.equal(dst.gap,null);
    assert.equal(dst.fold.toISOString(),'2026-11-01T05:30:00.000Z');
    assert.equal(dst.crossover.toISOString(),'2026-11-15T18:40:00.000Z');

    await db.query(`insert into public.academic_exceptions(owner_id,semester_id,name,starts_on,ends_on,category,teaching_suspended,course_id,batch)
       values ($1,$2,'Holiday',$3,$4,'holiday',true,null,null),
       ($1,$2,'Batch makeup',$3,$3,'working_day',false,$5,'b2'),
       ($1,$2,'Non-teaching day',$6,$6,'non_teaching',true,null,null)`,[owner,semester,day(3),day(4),computing,day(17)]);
    await identity(db,owner);
    const template = weekly(day(3),{cadence:2});
    const key = crypto.randomUUID();
    assert.deepEqual(await say(template,key),{ status:200,data:{saved:true} });
    assert.deepEqual(await say(template,key),{ status:200,data:{saved:true} });
    assert.equal((await say({...template,room:'Different'},key)).status,409);
    await assert.rejects(()=>say(template),/overlap/);
    await ok(weekly(day(10),{cadence:2,lecture_type:'practical'}));
    await ok(weekly(day(4),{course_id:statistics,local_start:'11:00',local_end:'12:00',periods:1,cadence:2}));
    await assert.rejects(()=>say(weekly(day(3),{course_id:statistics,local_start:'09:45',local_end:'10:15'})),/overlap/);
    const initial = await query(`select academic_date::text,l.id,l.status,l.course_id,l.periods,l.attendance_category,p.counting_unit
      from public.lecture_occurrences l join public.attendance_policies p on p.id=l.policy_id order by academic_date`);
    assert.deepEqual(initial.filter(row=>row.attendance_category==='theory').map(row=>row.academic_date),[day(3),day(31),day(45)]);
    assert.ok(initial.some(row=>row.academic_date===day(10)&&row.attendance_category==='practical'));
    assert.ok(!initial.some(row=>row.academic_date===day(4)));
    assert.ok(initial.every(row=>row.status==='planned' && row.counting_unit==='period' && row.periods===(row.course_id===computing?2:1)));

    await ok(extra(day(-7)));
    await ok(extra(day(-1)));
    await assert.rejects(()=>say(extra(day(-1),{course_id:statistics,local_start:'10:00',local_end:'11:00'})),/overlap/);
    await assert.rejects(()=>say(extra(day(46))),/class date/);
    await assert.rejects(()=>say(extra(day(5),{course_id:otherCourse})),/published subject/);
    const [cutoff, held, future] = await query(`select id,version,academic_date::text from public.lecture_occurrences
      where academic_date in ($1,$2,$3) and course_id=$4 order by academic_date`,[day(-7),day(-1),day(3),computing]);
    await assert.rejects(()=>say(submit([mark(held,'present'),mark(future,'absent')])),/have started/);
    assert.deepEqual(await query('select status,version from public.lecture_occurrences where id=$1',[held.id]),[{ status:'planned',version:1 }]);
    assert.equal((await say(submit([mark(cutoff,'present'),{...mark(held,'absent'),version:2}]))).status,409);
    await ok(submit([mark(cutoff,'absent'),mark(held,'present')]));
    const heldStats = await query(`select a.status,l.attendance_category,l.periods,l.version from public.lecture_occurrences l
      join public.attendance_records a on a.lecture_id=l.id where l.id=$1`,[held.id]);
    assert.deepEqual(heldStats,[{ status:'present',attendance_category:'theory',periods:2,version:2 }]);

    const [{ timetable_rule_id:rule }] = await query('select timetable_rule_id from public.lecture_occurrences where id=$1',[future.id]);
    await ok(weekly(day(24),{rule_id:rule,cadence:2,local_start:'10:30',local_end:'12:00'}));
    const preserved = await query('select status,version,schedule_suppressed from public.lecture_occurrences where id=$1',[future.id]);
    assert.deepEqual(preserved,[{status:'planned',version:1,schedule_suppressed:false}]);
    assert.equal((await query('select count(*)::int as total from public.lecture_occurrences where timetable_rule_id=$1 and schedule_suppressed',[rule]))[0].total,2);
    assert.deepEqual(await query('select version,status from public.lecture_occurrences where id=$1',[held.id]),[{version:2,status:'held'}]);

    await ok({ operation:'reschedule',semester_id:semester,lecture_id:future.id,version:future.version,
      date:day(4),local_start:'14:00',local_end:'15:30',reason:'Room closed' });
    const [linked] = await query(`select l.status, replacement.academic_date::text, replacement.policy_id
      from public.lecture_occurrences l join public.lecture_occurrences replacement on l.replacement_id=replacement.id where l.id=$1`,[future.id]);
    assert.equal(linked.status,'rescheduled'); assert.equal(linked.academic_date,day(4)); assert.ok(linked.policy_id);
    await ok(submit([mark({...held,version:2},'cancelled')]));
    assert.equal((await query('select count(*)::int as total from public.attendance_records where lecture_id=$1',[held.id]))[0].total,0);
    assert.ok((await query("select 1 from public.academic_revisions where operation='DELETE' and before_value->>'lecture_id'=$1",[held.id])).length);
    await ok(submit([mark({...held,version:3},'absent')]));
    assert.equal((await query('select status from public.attendance_records where lecture_id=$1',[held.id]))[0].status,'absent');

    // A later weekly edit cannot resurrect a date that was already cancelled.
    await ok(weekly(day(6),{ local_start:'16:00',local_end:'17:00',course_id:statistics }));
    const [closed] = await query(`select id,version,timetable_rule_id from public.lecture_occurrences where
      academic_date=$1 and course_id=$2 and room='B-204' and extract(hour from starts_at at time zone timezone)=16`,[day(20),statistics]);
    await ok(submit([mark(closed,'cancelled')]));
    await ok(weekly(day(20),{ rule_id:closed.timetable_rule_id,course_id:statistics,local_start:'17:00',local_end:'18:00' }));
    assert.deepEqual(await query(`select id,status from public.lecture_occurrences
      where academic_date=$1 and course_id=$2 and not schedule_suppressed`,[day(20),statistics]),[
      { id:closed.id,status:'cancelled' },
    ]);
    const [replacementRule] = await query(`select id from public.timetable_rules
      where course_id=$1 and valid_from=$2 and superseded_on is null`,[statistics,day(20)]);
    await ok({ operation:'retire',semester_id:semester,rule_id:replacementRule.id,effective_on:day(34) });
    const activeReplacementDates = await query(`select academic_date::text from public.lecture_occurrences
      where timetable_rule_id=$1 and not schedule_suppressed order by academic_date`,[replacementRule.id]);
    assert.deepEqual(activeReplacementDates,[{ academic_date:day(27) }]);
    // Republish teaching exceptions through the actual onboarding transaction.
    const [{ context }] = await query('select public.onboarding_context($1) as context',[semester]);
    const payload = context.payload;
    const exceptionDate = day(24);
    payload.exceptions.push({ id:crypto.randomUUID(),name:'New campus closure',starts_on:exceptionDate,ends_on:exceptionDate,category:'holiday',
      course_id:'',batch:'',weekdays:[],teaching_suspended:true });
    const draftId = crypto.randomUUID();
    const [{updated_at:stamp}] = await query('select updated_at::text from public.semesters where id=$1',[semester]);
    const saved = await rpc(db,'onboarding_save',{ id:draftId,semester_id:semester,semester_updated_at:stamp,step:7,expected_version:0,payload });
    assert.equal(saved.status,200);
    const finish = await rpc(db,'onboarding_finish',{ id:draftId,expected_version:1,set_active:false });
    assert.equal(finish.status,200);
    assert.equal((await query(`select count(*)::int as total from public.lecture_occurrences
      where academic_date=$1 and not schedule_suppressed and lecture_type='theory'`,[exceptionDate]))[0].total,0);
    assert.equal((await query('select status from public.attendance_records where lecture_id=$1',[held.id]))[0].status,'absent');
    const [{ result:exported }] = await query('select public.account_export() as result');
    assert.ok(exported.lecture_occurrences.some(lecture=>lecture.policy_id && lecture.attendance_category==='practical'));
    await assert.rejects(()=>query('update public.lecture_occurrences set correction_reason=\'bypass\' where id=$1',[held.id]),error=>error.code==='42501');

    await identity(db,other);
    assert.deepEqual(await query('select * from public.lecture_occurrences'),[]);
    assert.deepEqual(await query('select * from public.timetable_rules'),[]);
    assert.deepEqual(await query('select * from public.attendance_records'),[]);
    assert.equal((await say(submit([mark({...held,version:4},'present')]))).status,404);
    assert.equal((await say({...submit([mark({...held,version:4},'present')]),semester_id:secondSemester})).status,404);
    await ok(extra(day(1),{ semester_id:secondSemester,course_id:otherCourse,periods:1 }));
    await identity(db,owner);
    assert.deepEqual(await query('select id from public.lecture_occurrences where course_id=$1',[otherCourse]),[]);
    await db.exec('reset role');
    await db.query('delete from auth.sessions where id=$1',[sessionFor(owner)]);
    await identity(db,owner);
    assert.deepEqual(await query('select * from public.lecture_occurrences'),[]);
    await assert.rejects(()=>say(extra(day(1))),error=>error.code==='42501');
    await db.exec('reset role');
    await db.query('delete from auth.users where id=$1',[owner]);
    assert.equal((await query('select count(*)::int as n from public.lecture_occurrences'))[0].n,1);
  } finally {
    await db.close();
  }
});
