import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { academicDate, computing, createDatabase, identity, migrate, other, otherCourse, owner, secondSemester,
  seedSchedule, semester } from './fixtures/schedule-db.mjs';

const counts = async db => (await db.query('select public.account_workspace_counts() as c')).rows[0].c;
const total = values => Object.values(values).reduce((sum, value) => sum + Number(value), 0);

async function seedStudy(db, student, sem, course) {
  const at = academicDate(-3) + 'T09:00:00Z', end = academicDate(-3) + 'T10:00:00Z';
  await db.exec(`reset role;
    insert into public.timetable_rules(owner_id,course_id,weekday,local_start,local_end,timezone,valid_from,valid_until)
      values('${student}','${course}',1,'09:00','10:00','Asia/Kolkata','${academicDate(-20)}','${academicDate(20)}');
    insert into public.lecture_occurrences(id,owner_id,course_id,academic_date,timezone,starts_at,ends_at,status)
      values(gen_random_uuid(),'${student}','${course}','${academicDate(-2)}','Asia/Kolkata','${academicDate(-2)}T03:30:00Z','${academicDate(-2)}T04:30:00Z','held');
    insert into public.attendance_records(owner_id,lecture_id,status,correction_reason)
      select owner_id,id,'present','Marked' from public.lecture_occurrences where owner_id='${student}';
    insert into public.assignments(owner_id,course_id,title) values('${student}','${course}','Lab report');
    insert into private.block_b_topics(id,owner_id,course_id,title) values(gen_random_uuid(),'${student}','${course}','Stacks');
    insert into private.block_b_sessions(id,owner_id,course_id,title,kind,starts_at,ends_at)
      values(gen_random_uuid(),'${student}','${course}','Revise','study','${at}','${end}');
    insert into private.block_b_documents(id,owner_id,semester_id,course_id,kind,filename,mime,bytes,pages)
      values(gen_random_uuid(),'${student}','${sem}','${course}','notes','n.pdf','application/pdf','\\x01',1);
    insert into private.block_b_jobs(owner_id,document_id,kind,dedupe) select owner_id,id,'document',id::text from private.block_b_documents where owner_id='${student}';
    insert into private.block_b_turns(owner_id,course_id,question,mode,grounded) values('${student}','${course}','What is a stack?','short',false);
    insert into private.block_b_classroom(owner_id,google_subject,credential) values('${student}','g-${student}','sealed');
    insert into private.block_b_classroom_map values('${student}','ext-1','${course}');
    insert into private.block_b_preferences(owner_id,attendance_time) values('${student}','18:00');
    insert into private.block_b_inbox(owner_id,category,due_at,available_at,title,dedupe) values('${student}','task',now(),now(),'Due','d1');
    insert into private.block_b_usage values('${student}','tutor',current_date,3);`);
}

test('workspace reset removes only the caller\'s academic and study data', async () => {
  const db = await createDatabase();
  try {
    await db.exec('create role service_role nologin');
    await migrate(db, 9);
    await db.exec(await readFile(new URL('../supabase/migrations/202612180010_workspace_reset.sql', import.meta.url), 'utf8'));
    await seedSchedule(db);
    await seedStudy(db, owner, semester, computing);
    await seedStudy(db, other, secondSemester, otherCourse);

    await identity(db, other);
    const before = await counts(db);
    assert.ok(total(before) > 10);
    await identity(db, owner);
    const mine = await counts(db);
    assert.equal(mine['public.semesters'], 1);
    assert.equal(mine['private.block_b_classroom'], 1);

    await assert.rejects(() => db.query("select public.account_reset('reset')"), { code: '22023' });
    await assert.rejects(() => db.query('select public.account_reset(null)'), { code: '22023' });
    const removed = (await db.query("select public.account_reset('RESET') as r")).rows[0].r;
    assert.equal(removed['public.courses'], 2);
    assert.equal(removed['private.block_b_documents'], 1);
    assert.equal(total(await counts(db)), 0);
    const profile = (await db.query('select display_name,active_semester_id from public.student_profiles')).rows[0];
    assert.deepEqual(profile, { display_name: 'Avery Shah', active_semester_id: null });
    // Repeat resets are harmless.
    assert.equal(total((await db.query("select public.account_reset('RESET') as r")).rows[0].r), 0);

    await identity(db, other);
    assert.deepEqual(await counts(db), before);
    await db.exec('reset role');
    assert.equal((await db.query(`select count(*)::int n from private.block_b_usage where owner_id='${owner}'`)).rows[0].n, 1);
    assert.equal((await db.query(`select active_semester_id from public.student_profiles where id='${other}'`)).rows[0].active_semester_id, secondSemester);

    await db.query("select set_config('request.jwt.claims',$1,false)", [JSON.stringify({ sub: owner, session_id: crypto.randomUUID() })]);
    await db.exec('set role authenticated');
    await assert.rejects(() => db.query("select public.account_reset('RESET')"), { code: '42501' });
    await db.exec('reset role; set role anon');
    await assert.rejects(() => db.query("select public.account_reset('RESET')"), { code: '42501' });
  } finally { await db.close(); }
});
